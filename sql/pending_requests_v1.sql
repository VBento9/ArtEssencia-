-- Ensaio local. Aplicar numa única transação após validação e autorização.
-- Os pedidos não fazem parte das encomendas, da Caixa nem do estado operacional.
create table public.artessencia_pending_requests_v1 (
  user_id uuid not null,
  id uuid not null,
  revision integer not null check (revision > 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  primary key(user_id, id)
);
alter table public.artessencia_pending_requests_v1 enable row level security;
revoke all on public.artessencia_pending_requests_v1 from public, anon, authenticated;
grant select on public.artessencia_pending_requests_v1 to authenticated;
create policy pending_requests_read_own_v1 on public.artessencia_pending_requests_v1
  for select to authenticated using (user_id = (select auth.uid()));

-- As funções escrevem com permissões do proprietário. A conta é sempre a
-- do JWT e todos os acessos a dados usam essa conta, incluindo as repetições.
create function public.artessencia_save_request_v1(
  p_account uuid, p_id uuid, p_revision integer, p_data jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $save$
declare
  actor uuid := auth.uid();
  r public.artessencia_pending_requests_v1%rowtype;
  fields jsonb;
  previous jsonb := '[]';
  stamp timestamptz;
  state text := coalesce(p_data->>'status','pending');
  action text := 'created';
  item jsonb;
  dt text;
begin
  if actor is null or actor is distinct from p_account then raise exception 'AUTH_REQUIRED'; end if;
  if p_id is null or p_revision is null or p_revision < 0 or jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'REQUEST_INVALID';
  end if;
  fields := p_data - 'history' - 'target';
  if state not in ('pending','waiting','ready','archived') or octet_length(fields::text) > 131072 then
    raise exception 'REQUEST_INVALID';
  end if;
  fields := fields || jsonb_build_object('status',state,'items',coalesce(fields->'items','[]'::jsonb));
  if exists (
    select from jsonb_each(fields) f where f.key <> 'items' and
      (f.key not in ('client','contact','email','personalization','desiredDate','notes','nextAction','followUp','status')
       or jsonb_typeof(f.value) <> 'string')
  ) or jsonb_typeof(fields->'items') is distinct from 'array' then raise exception 'REQUEST_INVALID'; end if;
  if jsonb_array_length(fields->'items') > 100 then raise exception 'REQUEST_INVALID'; end if;
  for item in select value from jsonb_array_elements(fields->'items') loop
    if jsonb_typeof(item) <> 'object' or item - array['code','name','qty'] <> '{}'::jsonb
      or (item ? 'code' and jsonb_typeof(item->'code') <> 'string')
      or (item ? 'name' and jsonb_typeof(item->'name') <> 'string')
      or (item ? 'qty' and (jsonb_typeof(item->'qty') not in ('string','number')
          or (item->>'qty') !~ '^([1-9][0-9]{0,5})?$')) then raise exception 'REQUEST_INVALID'; end if;
  end loop;
  foreach dt in array array[fields->>'desiredDate',fields->>'followUp'] loop
    if nullif(dt,'') is not null and (dt !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or dt::date is null) then
      raise exception 'REQUEST_INVALID';
    end if;
  end loop;

  if p_revision > 0 then
    select * into r from public.artessencia_pending_requests_v1
      where user_id=actor and id=p_id for update;
    if not found or r.revision <> p_revision then raise exception 'REQUEST_CONFLICT'; end if;
    if r.data->>'status'='converted' then raise exception 'REQUEST_CONVERTED'; end if;
    previous := r.data->'history';
    action := case
      when r.data->>'status'=state then 'edited'
      when state='archived' then 'archived'
      when r.data->>'status'='archived' then 'restored'
      else 'status' end;
  end if;
  stamp := clock_timestamp();
  fields := fields || jsonb_build_object('history',previous || jsonb_build_array(
    jsonb_build_object('date',stamp,'status',state,'action',action,'snapshot',fields)));
  if p_revision = 0 then
    insert into public.artessencia_pending_requests_v1(user_id,id,revision,data,updated_at)
      values(actor,p_id,1,fields,stamp) on conflict do nothing returning * into r;
    if not found then raise exception 'REQUEST_CONFLICT'; end if;
  else
    update public.artessencia_pending_requests_v1 set data=fields,updated_at=stamp,revision=revision+1
      where user_id=actor and id=p_id and revision=p_revision returning * into strict r;
  end if;
  return to_jsonb(r) - 'user_id';
exception when datetime_field_overflow or invalid_datetime_format then raise exception 'REQUEST_INVALID';
end
$save$;
revoke all on function public.artessencia_save_request_v1(uuid,uuid,integer,jsonb) from public, anon, authenticated;
grant execute on function public.artessencia_save_request_v1(uuid,uuid,integer,jsonb) to authenticated;

create function public.artessencia_convert_request_v1(
  p_account uuid, p_id uuid, p_revision integer, p_kind text, p_document jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $convert$
declare
  actor uuid := auth.uid();
  r public.artessencia_pending_requests_v1%rowtype;
  d jsonb;
  stamp timestamptz;
  today date;
  due date;
  expiry date;
  rid uuid;
  ref text := p_document->>'id';
  is_order boolean := p_kind='order';
  doc jsonb;
  client_row public.artessencia_v1_clients%rowtype;
  cid uuid;
  customer jsonb;
  client_name text;
  phone text;
  phone_key text;
  mail text;
  note text;
  n integer;
  expected jsonb;
  line jsonb;
  product jsonb;
  price numeric;
  amount numeric := 0;
  entries jsonb := '[]';
begin
  if actor is null or actor is distinct from p_account then raise exception 'AUTH_REQUIRED'; end if;
  if p_kind is null or p_kind not in ('order','quote') or p_id is null or coalesce(p_revision,0)<1 then
    raise exception 'REQUEST_INVALID';
  end if;
  -- Bloqueio comum a ambos os destinos. Uma segunda sessão já encontra o destino.
  select * into r from public.artessencia_pending_requests_v1
    where user_id=actor and id=p_id for update;
  if not found then raise exception 'REQUEST_CONFLICT'; end if;
  d := r.data;
  if d->>'status'='converted' then
    if d#>>'{target,kind}' is distinct from p_kind then raise exception 'REQUEST_CONVERTED'; end if;
    if p_revision not in (r.revision-1,r.revision) then raise exception 'REQUEST_CONFLICT'; end if;
    rid := (d#>>'{target,rid}')::uuid;
    if is_order then
      select data,client_id into doc,cid from public.artessencia_v1_orders where user_id=actor and id=rid;
    else
      select data,client_id into doc,cid from public.artessencia_v1_quotes where user_id=actor and id=rid;
    end if;
    -- Uma eliminação posterior não reabre o pedido nem recria o documento.
    if doc->>'sourcePendingRequestId' is distinct from p_id::text
      or doc->>'id' is distinct from d#>>'{target,id}' then raise exception 'REQUEST_TARGET_MISSING'; end if;
    select data||jsonb_build_object('_rid',id) into customer from public.artessencia_v1_clients
      where user_id=actor and id=cid;
    return jsonb_build_object('request',to_jsonb(r)-'user_id','kind',p_kind,'reused',true,
      'document',doc||jsonb_build_object('_rid',rid),'client',customer);
  end if;
  if r.revision<>p_revision then raise exception 'REQUEST_CONFLICT'; end if;
  if d->>'status' is distinct from 'ready' then raise exception 'REQUEST_NOT_READY'; end if;

  stamp := clock_timestamp();
  today := (stamp at time zone 'Europe/Lisbon')::date;
  client_name := btrim(coalesce(d->>'client',''));
  phone := btrim(coalesce(d->>'contact',''));
  mail := btrim(coalesce(d->>'email',''));
  phone_key := regexp_replace(regexp_replace(phone,'[^0-9]','','g'),'^(00)?351([0-9]{9})$','\2');
  due := nullif(d->>'desiredDate','')::date;
  note := concat_ws(E'\n','Personalização: '||nullif(btrim(d->>'personalization',E' \t\n\r'),''),
    nullif(btrim(d->>'notes',E' \t\n\r'),''));

  if jsonb_typeof(p_document) is distinct from 'object' or octet_length(p_document::text)>524288
    or client_name='' or (phone='' and (is_order or mail=''))
    or (phone<>'' and phone !~ '^[+0-9[:space:]().-]+$')
    or (phone<>'' and not (phone_key ~ '^[0-9]{9}$' or regexp_replace(phone,'[[:space:]().-]','','g') ~ '^\+[0-9]{7,15}$'))
    or (mail<>'' and mail !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$')
    or due is null or due<today
    or p_document->>'client' is distinct from client_name
    or coalesce(p_document->>'contact','')<>phone or coalesce(p_document->>'email','')<>mail
    or coalesce(p_document->>'notes','')<>note or p_document->>'created' is distinct from to_char(today,'YYYY-MM-DD')
    or coalesce(p_document->'paymentHistory','[]')<>'[]'::jsonb
    or coalesce(p_document->'paid','0')<>'0'::jsonb or coalesce(p_document->'depositPaid','0')<>'0'::jsonb
    or p_document->>'orderId' is not null or coalesce(p_document->>'promoCode','')<>''
    or jsonb_typeof(p_document->'items') is distinct from 'array' then raise exception 'REQUEST_DOCUMENT_INVALID';
  end if;
  if jsonb_array_length(d->'items')=0
     or jsonb_array_length(p_document->'items')<>jsonb_array_length(d->'items') then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
  if is_order then
    if coalesce(ref,'') !~ '^AS-[0-9]{4}-[0-9]{4,10}$' or p_document->>'status' is distinct from 'Pedido'
      or p_document->>'delivery' is distinct from d->>'desiredDate'
      or coalesce(p_document->'discountTotal','0')<>'0'::jsonb then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
  else
    if coalesce(ref,'') !~ '^ORC-[0-9]{4}-[0-9]{4,10}$' or p_document->>'status' is distinct from 'Rascunho'
      or p_document->>'eventDate' is distinct from d->>'desiredDate'
      or coalesce(p_document->>'validUntil','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or coalesce(p_document->'discount','0')<>'0'::jsonb or p_document->>'paymentTerms' is distinct from '50_50'
      or p_document->'depositPct' is distinct from '50'::jsonb
      or coalesce(p_document->>'balanceDays','') !~ '^[0-3]$' then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
    expiry := (p_document->>'validUntil')::date;
    if expiry not between today and due then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
  end if;

  -- Confere as linhas pela mesma ordem da revisão aprovada. Campos de stock,
  -- campanhas e reservas não são transportados para o documento.
  for n in 0..jsonb_array_length(d->'items')-1 loop
    expected := d->'items'->n;
    line := p_document->'items'->n;
    if coalesce(expected->>'code','')='' or expected->>'code' is distinct from line->>'code'
      or coalesce(expected->>'qty','') !~ '^[1-9][0-9]{0,5}$'
      or jsonb_typeof(line->'qty') is distinct from 'number' or line->>'qty' is distinct from expected->>'qty'
      or line ?| array['fulfillment','readyStockTracked','fragranceSelectionV1','promoGiftCode']
      or coalesce(line->>'type','product')<>'product' then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
    begin
      select p.data into strict product from public.artessencia_v1_products p
        where p.user_id=actor and p.data->>'code'=expected->>'code' for share;
    exception when no_data_found or too_many_rows then raise exception 'REQUEST_PRODUCT_CHANGED';
    end;
    price := round((product->>'price')::numeric,2);
    if product->>'active'='false' or product->>'archivedV1803'='true' or price is null or price<=0
      or price>1000000 or line->'price' is distinct from to_jsonb(price)
      or nullif(product->>'name','') is null or line->>'name' is distinct from product->>'name'
      then raise exception 'REQUEST_PRODUCT_CHANGED'; end if;
    amount := amount + price*(line->>'qty')::integer;
    if amount>9999999999.99 then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
    select jsonb_object_agg(f.key,f.value) into line from jsonb_each(line) f
      where f.key in ('name','code','qty','price','cost','costBreakdownSnapshotV1769','costSnapshotSource','costSnapshotAt');
    entries := entries || jsonb_build_array(line || case when is_order
      then jsonb_build_object('category',coalesce(product->>'category','')) else '{"type":"product"}'::jsonb end);
  end loop;
  if is_order and (p_document->'subtotal' is distinct from to_jsonb(amount)
    or p_document->'total' is distinct from to_jsonb(amount)) then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;

  -- Duas conversões de pedidos distintos da mesma conta podem escolher a mesma
  -- referência ou o mesmo cliente em simultâneo. Revalidar antes de inserir.
  perform pg_advisory_xact_lock(hashtextextended('pending-request:'||actor::text,0));
  if (is_order and exists(select from public.artessencia_v1_orders where user_id=actor and
      (data->>'id'=ref or data->>'sourcePendingRequestId'=p_id::text)))
    or (not is_order and exists(select from public.artessencia_v1_quotes where user_id=actor and
      (data->>'id'=ref or data->>'sourcePendingRequestId'=p_id::text))) then raise exception 'REQUEST_REFERENCE_CONFLICT';
  end if;

  -- A ficha existente nunca é alterada. Um contacto ambíguo exige revisão.
  begin
    select c.* into strict client_row from public.artessencia_v1_clients c where c.user_id=actor and (
      (phone_key<>'' and regexp_replace(regexp_replace(coalesce(c.phone,c.data->>'phone',''),'[^0-9]','','g'),
        '^(00)?351([0-9]{9})$','\2')=phone_key)
      or (mail<>'' and lower(btrim(coalesce(c.email,c.data->>'email','')))=lower(mail))
    ) for share;
    if coalesce(client_row.data->>'id','')='' or client_row.data->>'archived'='true'
      or nullif(client_row.data->>'deletedAt','') is not null
      or lower(regexp_replace(btrim(coalesce(nullif(client_row.name,''),client_row.data->>'name','')),'[[:space:]]+',' ','g'))
         <>lower(regexp_replace(client_name,'[[:space:]]+',' ','g'))
      or (phone_key<>'' and regexp_replace(regexp_replace(coalesce(client_row.phone,client_row.data->>'phone',''),'[^0-9]','','g'),
        '^(00)?351([0-9]{9})$','\2')<>phone_key) then raise exception 'REQUEST_CLIENT_AMBIGUOUS'; end if;
    cid := client_row.id;
    customer := client_row.data || jsonb_build_object('_rid',cid);
  exception
    when too_many_rows then raise exception 'REQUEST_CLIENT_AMBIGUOUS';
    when no_data_found then
      cid := gen_random_uuid();
      customer := jsonb_build_object('id','CLI-'||cid,'_rid',cid,'name',client_name,'phone',phone,
        'email',lower(mail),'notes','','created',today,'source','order');
      insert into public.artessencia_v1_clients(id,user_id,name,phone,email,notes,data)
        values(cid,actor,client_name,nullif(phone,''),nullif(lower(mail),''),null,customer);
  end;

  rid := gen_random_uuid();
  doc := jsonb_build_object('id',ref,'_rid',rid,'sourcePendingRequestId',p_id,
    'created',today,'clientId',customer->>'id','client',client_name,'contact',phone,'email',mail,
    'notes',note,'items',entries,'box','','boxes',0,'boxCostSnapshot',0,'paymentHistory','[]'::jsonb);
  if is_order then
    doc := doc || jsonb_build_object('status','Pedido','payment','Dinheiro','paid',0,'delivery',due,
      'total',amount,'subtotal',amount,'discountTotal',0,'promoCode','');
    insert into public.artessencia_v1_orders(id,user_id,client_id,status,order_date,due_at,subtotal,total,notes,data)
      values(rid,actor,cid,'Pedido',today,(due::timestamp + interval '12 hours') at time zone 'UTC',amount,amount,nullif(note,''),doc)
      returning data into strict doc;
  else
    doc := doc || jsonb_build_object('status','Rascunho','paymentMethod','MB Way','eventDate',due,'validUntil',expiry,
      'paymentTerms','50_50','depositPct',50,'balanceDays',(p_document->>'balanceDays')::integer,
      'orderId',null,'depositPaid',0,'discount',0,'discountType','none','discountValue',0,
      'statusHistory',jsonb_build_array(jsonb_build_object('date',stamp,'status','Rascunho','source','create')));
    insert into public.artessencia_v1_quotes(id,user_id,client_id,status,quote_date,valid_until,subtotal,total,notes,data)
      values(rid,actor,cid,'Rascunho',today,expiry,amount,amount,nullif(note,''),doc)
      returning data into strict doc;
  end if;
  d := (d-'history') || jsonb_build_object('status','converted','target',jsonb_build_object('kind',p_kind,'id',ref,'rid',rid));
  d := d || jsonb_build_object('history',r.data->'history' || jsonb_build_array(
    jsonb_build_object('date',stamp,'status','converted','action','converted','snapshot',d)));
  update public.artessencia_pending_requests_v1 set revision=revision+1,data=d,updated_at=stamp
    where user_id=actor and id=p_id and revision=p_revision returning * into strict r;
  return jsonb_build_object('request',to_jsonb(r)-'user_id','kind',p_kind,'reused',false,
    'document',doc,'client',customer);
exception
  when unique_violation then raise exception 'REQUEST_REFERENCE_CONFLICT';
  when datetime_field_overflow or invalid_datetime_format or invalid_text_representation then raise exception 'REQUEST_DOCUMENT_INVALID';
end
$convert$;
revoke all on function public.artessencia_convert_request_v1(uuid,uuid,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.artessencia_convert_request_v1(uuid,uuid,integer,text,jsonb) to authenticated;

-- Rota opcional e explícita. A RPC já existente continua responsável por validar
-- as peças livres e os preços, efetuar a reserva e registar o eventual pagamento.
create function public.artessencia_reserve_request_v1(
  p_account uuid,p_id uuid,p_revision integer,p_token uuid,p_order jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $reserve$
declare
  actor uuid := auth.uid();
  r public.artessencia_pending_requests_v1%rowtype;
  d jsonb;
  result jsonb;
  phone_key text;
  mail text;
  stamp timestamptz;
begin
  if actor is null or actor is distinct from p_account then raise exception 'AUTH_REQUIRED'; end if;
  if p_id is null or p_token is null or coalesce(p_revision,0)<1 then raise exception 'REQUEST_INVALID'; end if;
  select * into r from public.artessencia_pending_requests_v1 where user_id=actor and id=p_id for update;
  if not found then raise exception 'REQUEST_CONFLICT'; end if;
  d := r.data;
  if d->>'status'='converted' then
    if d#>>'{target,kind}' is distinct from 'reservation' then raise exception 'REQUEST_CONVERTED'; end if;
    select jsonb_build_object('order',o.data,'reused',true) into result from public.artessencia_v1_orders o
      where o.user_id=actor and o.id=(d#>>'{target,rid}')::uuid and o.data->>'id'=d#>>'{target,id}';
    if not found then raise exception 'REQUEST_TARGET_MISSING'; end if;
    if result#>>'{order,readyTokenV1}' is distinct from p_token::text then raise exception 'REQUEST_CONVERTED'; end if;
    return result;
  end if;
  if r.revision<>p_revision then raise exception 'REQUEST_CONFLICT'; end if;
  if d->>'status' is distinct from 'ready' then raise exception 'REQUEST_NOT_READY'; end if;

  if jsonb_typeof(p_order->'items') is distinct from 'array' or octet_length(p_order::text)>100000
    or nullif(d->>'desiredDate','') is null or p_order->>'delivery' is distinct from d->>'desiredDate'
    or nullif(btrim(d->>'client'),'') is null
    or lower(regexp_replace(btrim(coalesce(p_order->>'client','')),'[[:space:]]+',' ','g'))
      <>lower(regexp_replace(btrim(d->>'client'),'[[:space:]]+',' ','g')) then raise exception 'REQUEST_DOCUMENT_INVALID';
  end if;
  phone_key := regexp_replace(regexp_replace(coalesce(d->>'contact',''),'[^0-9]','','g'),'^(00)?351([0-9]{9})$','\2');
  mail := lower(btrim(coalesce(d->>'email','')));
  perform 1 from public.artessencia_v1_clients c
    where c.user_id=actor and c.id=(p_order->>'client_id')::uuid and coalesce(c.name,c.data->>'name')=p_order->>'client'
      and nullif(c.data->>'deletedAt','') is null and c.data->>'archived' is distinct from 'true'
      and case when phone_key<>'' then
        regexp_replace(regexp_replace(coalesce(c.phone,c.data->>'phone',''),'[^0-9]','','g'),'^(00)?351([0-9]{9})$','\2')=phone_key
        else mail<>'' and lower(btrim(coalesce(c.email,c.data->>'email','')))=mail end
    for share;
  if not found then raise exception 'REQUEST_CLIENT_AMBIGUOUS'; end if;

  -- Unidades prontas e unidades a fabricar da mesma referência podem estar
  -- divididas por várias linhas ou fragrâncias. Comparar a soma por produto.
  if jsonb_array_length(d->'items')=0 or exists(
    select from jsonb_array_elements((d->'items')||(p_order->'items')) i
      where coalesce(i->>'code','')='' or coalesce(i->>'qty','') !~ '^[1-9][0-9]{0,5}$'
  ) then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;
  if exists(
    select from (
      select i->>'code' sku,(i->>'qty')::int qty from jsonb_array_elements(d->'items') i
      union all
      select i->>'code',-(i->>'qty')::int from jsonb_array_elements(p_order->'items') i
    ) lines group by sku having sum(qty)<>0
  ) then raise exception 'REQUEST_DOCUMENT_INVALID'; end if;

  result := public.artessencia_reserve_ready_v1(p_token,p_order);
  if result->'reused' is distinct from 'false'::jsonb
     or result#>>'{order,id}' is distinct from p_order->>'id'
     or result#>>'{order,_rid}' is null or result#>>'{order,readyTokenV1}' is distinct from p_token::text
    then raise exception 'REQUEST_REFERENCE_CONFLICT'; end if;
  stamp := clock_timestamp();
  d := (d-'history') || jsonb_build_object('status','converted','target',jsonb_build_object(
    'kind','reservation','id',result#>>'{order,id}','rid',result#>>'{order,_rid}'));
  d := d || jsonb_build_object('history',r.data->'history' || jsonb_build_array(
    jsonb_build_object('date',stamp,'status','converted','action','converted','snapshot',d)));
  update public.artessencia_pending_requests_v1 set revision=revision+1,data=d,updated_at=stamp
    where user_id=actor and id=p_id and revision=p_revision returning * into strict r;
  return result;
end
$reserve$;
revoke all on function public.artessencia_reserve_request_v1(uuid,uuid,integer,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.artessencia_reserve_request_v1(uuid,uuid,integer,uuid,jsonb) to authenticated;
