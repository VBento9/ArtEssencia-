-- Pré-encomendas em Encomendas. Instalar em transação após catalog_ready_order_v1.
-- A disponibilidade por aroma usa o mesmo mínimo demonstrável da consulta pública.
create function ae_promo_private.ready_options_v1(u uuid, st jsonb, firm_only boolean default false)
returns table(code text,id text,name text,physical numeric,reserved numeric,free numeric)
language sql stable security invoker set search_path='' as $options$
 with docs as materialized (
  select data||jsonb_build_object('status',status) doc,status,data->>'source' src
  from public.artessencia_v1_orders where user_id=u
 ), holds as (
  select item->>'code' sku,coalesce(item#>>'{fragranceSelectionV1,0,id}','') ref,
    sum((item->>'qty')::numeric) n
  from docs d cross join lateral jsonb_array_elements(d.doc->'items') item
  where d.status not in ('Entregue','Cancelado','Cancelada') and item->>'fulfillment'='ready'
  group by 1,2
 ), snapshots as materialized (
  select coalesce(jsonb_agg(doc) filter(where src='direct_sale'),'[]') as sales,
   coalesce(jsonb_agg(doc) filter(where not jsonb_path_exists(doc,'$.items[*] ? (@.fulfillment == "ready")')),'[]') as known
  from docs
 ), physical_by_aroma as (
  select key sku,x->>'id' ref,x->>'name' label,(x->>'qty')::numeric n
  from snapshots, lateral jsonb_each(ae_promo_private.catalog_ready_units_v1(st#-'{settings,readyShopsV1}',sales)) z,
    lateral jsonb_array_elements(z.value) x
 ), distributable as (
  select key sku,x->>'id' ref,(x->>'qty')::numeric n from snapshots,
   lateral jsonb_each(ae_promo_private.catalog_ready_units_v1(st,case when firm_only then sales else known end)) z,lateral jsonb_array_elements(z.value) x
 ), plain as (
  -- Sem fragrância apenas se a ficha existe e a receita e os lotes não indicam aroma.
  select p.data->>'code' sku,public.artessencia_ready_balance_v1(st,p.data->>'code') n,
   coalesce((select sum((j->>'qty')::numeric) from jsonb_array_elements(st#>'{settings,readyShopsV1}') shop,
     lateral jsonb_array_elements(shop->'items') j where j->>'code'=p.data->>'code'),0) elsewhere
  from public.artessencia_v1_products p
  where p.user_id=u and p.data->>'code' is not null
    and jsonb_typeof(st->'productRecipes'->(p.data->>'code'))='array'
    and not exists(select from jsonb_array_elements(st->'productRecipes'->(p.data->>'code')) r
      where lower(translate(btrim(r->>'item'),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)')
    and not exists(select from jsonb_array_elements(st->'productionRuns') r,
        lateral jsonb_array_elements(r->'products') l where r->>'kind'='ready_stock'
        and l->>'code'=p.data->>'code' and coalesce(r->'fragranceSelectionV1','[]')<>'[]')
 ), balances as (
  select a.sku,a.ref,a.label,a.n,coalesce(b.n,0) as eligible
   from physical_by_aroma a left join distributable b using(sku,ref)
  union all select sku,'','',n,n-elsewhere from plain where n is not null
 )
 select coalesce(b.sku,h.sku),coalesce(b.ref,h.ref),coalesce(b.label,''),coalesce(b.n,0),
   coalesce(h.n,0),coalesce(b.eligible,0)-coalesce(h.n,0)
 from balances b full join holds h using(sku,ref)
$options$;
revoke all on function ae_promo_private.ready_options_v1(uuid,jsonb,boolean) from public,anon,authenticated;

create function public.artessencia_ready_options_v1()
returns jsonb language sql stable security definer set search_path='' as $show$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.code,x.name),'[]')
 from public.artessencia_v1_state s cross join lateral ae_promo_private.ready_options_v1(s.user_id,s.data) x
 where s.user_id=auth.uid() and (x.free>0 or x.reserved>0 or x.physical>0)
$show$;

-- Todos os escritores de stock (incluindo vendas diretas de outro dispositivo)
-- têm de respeitar o saldo reservado. O bloqueio do estado é comum às operações.
create function ae_promo_private.ready_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $guard$
declare
 u uuid:=case when tg_op='DELETE' then old.user_id else new.user_id end;
 st jsonb; was boolean:=false; now_ready boolean:=false;
begin
 if tg_table_name='artessencia_v1_state' then
  if old.data->'cash' is distinct from new.data->'cash' and exists(
   select from jsonb_array_elements(old.data->'cash') previous
    where previous->>'paymentId' like 'PAY-%-RES' and
      (select jsonb_agg(x) from jsonb_array_elements(new.data->'cash') x
        where x->>'paymentId'=previous->>'paymentId') is distinct from jsonb_build_array(previous)
  ) then raise exception 'READY_CASH_HISTORY_PROTECTED';end if;
  if old.data->'productionRuns' is not distinct from new.data->'productionRuns'
    and old.data#>'{settings,readyShopsV1}' is not distinct from new.data#>'{settings,readyShopsV1}'
    and old.data->'productRecipes' is not distinct from new.data->'productRecipes'
    and old.data#>'{settings,manualFragranceLibraryV1}' is not distinct from new.data#>'{settings,manualFragranceLibraryV1}'
   then return null;end if;
  st:=new.data;
 else
  if tg_op<>'INSERT' then was:=coalesce(jsonb_path_exists(old.data,'$.items[*] ? (@.fulfillment == "ready")'),false);end if;
  if tg_op<>'DELETE' then now_ready:=coalesce(jsonb_path_exists(new.data,'$.items[*] ? (@.fulfillment == "ready")'),false);end if;
  if was and tg_op='DELETE' then raise exception 'READY_HISTORY_PROTECTED';end if;
  if tg_op='DELETE' then return null;end if;
  if not (was or now_ready or coalesce(new.data->>'source','')='direct_sale') then return null;end if;
  if tg_op='UPDATE' and (was or now_ready) then
   if was<>now_ready or old.user_id<>new.user_id or old.data->>'id' is distinct from new.data->>'id'
     or old.data->'readyTokenV1' is distinct from new.data->'readyTokenV1'
     or old.data->'readyRequestV1' is distinct from new.data->'readyRequestV1'
     or (old.data?'technicalSnapshotV1757' and old.data->'technicalSnapshotV1757' is distinct from new.data->'technicalSnapshotV1757')
     or (old.data->'items' is distinct from new.data->'items' and coalesce(current_setting('artessencia.reservation',true),'')<>'order')
     or old.status in ('Entregue','Cancelado','Cancelada') and old.status<>new.status
     or (new.status in ('Entregue','Cancelado','Cancelada') and new.status<>old.status
          or old.data->'readyIssueV1' is distinct from new.data->'readyIssueV1'
          or old.data->'paymentHistory' is distinct from new.data->'paymentHistory'
          or old.data->'readyActionsV1' is distinct from new.data->'readyActionsV1'
          or old.data->'paid' is distinct from new.data->'paid')
        and coalesce(current_setting('artessencia.reservation',true),'')<>'order'
   then raise exception 'READY_HISTORY_PROTECTED';end if;
  end if;
  if now_ready and (new.status is distinct from new.data->>'status'
    or (tg_op='INSERT' and (new.status not in ('Confirmada','Pronta')
       or new.data?'readyIssueV1' or new.data?'readyActionsV1' or new.data->'paid' is distinct from '0'::jsonb))
    or (tg_op='INSERT' and coalesce(current_setting('artessencia.reservation',true),'')<>'order'
       and not exists(select from public.artessencia_shop_event_requests r where r.user_id=u
         and r.request_id::text=new.data->>'sourceCatalogRequestId' and r.status in ('new','reviewing')
         and r.personalization#>'{requested_order,items}'=new.data#>'{requestedCatalogOrder,items}')))
  then raise exception 'READY_HISTORY_PROTECTED';end if;
  if now_ready and new.status in ('Cancelado','Cancelada') then return null; end if;
  select data into strict st from public.artessencia_v1_state where user_id=u for update;
 end if;
 if exists(select from public.artessencia_v1_orders o where o.user_id=u and o.status not in ('Cancelado','Cancelada','Entregue')
     and jsonb_path_exists(o.data,'$.items[*] ? (@.fulfillment == "ready")'))
    and exists(select from ae_promo_private.ready_options_v1(u,st,true) x where x.reserved>0 and x.free<0)
 then raise exception 'READY_STOCK_UNAVAILABLE';end if;
 return null;
end
$guard$;
revoke all on function ae_promo_private.ready_guard_v1() from public,anon,authenticated;
create trigger ready_reservations_guard after insert or update or delete on public.artessencia_v1_orders
 for each row execute function ae_promo_private.ready_guard_v1();
create trigger ready_reservations_stock after update of data on public.artessencia_v1_state
 for each row execute function ae_promo_private.ready_guard_v1();
create unique index ready_reservation_token_idx on public.artessencia_v1_orders(user_id,(data->>'readyTokenV1'))
 where data?'readyTokenV1';

create function public.artessencia_ready_order_result_v1(p_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $result$
declare u uuid:=auth.uid(); doc jsonb;
begin
 if u is null or p_token is null then raise exception 'READY_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('ready:'||u::text||p_token::text,0));
 select data into doc from public.artessencia_v1_orders where user_id=u and data?'readyTokenV1' and data->>'readyTokenV1'=p_token::text;
 if found then return jsonb_build_object('order',doc,'reused',true);end if;
 return null;
end
$result$;

-- Estado, histórico, Caixa e saídas ficam na mesma transação do titular.
create function public.artessencia_ready_action_v1(p_order_id uuid,p_token uuid,p_action text,
 p_amount numeric,p_method text,p_expected_paid numeric,p_expected_status text)
returns jsonb language plpgsql security definer set search_path='' as $action$
declare
 u uuid:=auth.uid(); o public.artessencia_v1_orders%rowtype; s public.artessencia_v1_state%rowtype;
 st jsonb; doc jsonb; req jsonb; paid numeric; target text; pay jsonb; pid text;
 stamp timestamptz:=clock_timestamp(); today date:=(stamp at time zone 'Europe/Lisbon')::date;
 sales jsonb; fifo jsonb; entries jsonb:='[]'; movement jsonb; item jsonb; idx int:=0;
 ticket text; ready_only boolean;
begin
 if u is null or p_token is null or p_action is null or p_action not in ('pay','collect','cancel','pack','correct')
  or p_amount is null or (p_amount<0 and p_action<>'correct') or round(p_amount,2)<>p_amount then raise exception 'READY_INVALID';end if;
 select * into strict s from public.artessencia_v1_state where user_id=u for update;
 select * into strict o from public.artessencia_v1_orders where user_id=u and id=p_order_id for update;
 doc:=o.data;st:=s.data;paid:=coalesce((doc->>'paid')::numeric,0);
 if not jsonb_path_exists(doc,'$.items[*] ? (@.fulfillment == "ready")') then raise exception 'READY_INVALID';end if;
 req:=jsonb_build_object('action',p_action,'amount',p_amount,'method',p_method);
 if (doc->'readyActionsV1')?p_token::text then
  if doc#>array['readyActionsV1',p_token::text] is distinct from req then raise exception 'READY_TOKEN_CHANGED';end if;
  return jsonb_build_object('order',doc,'reused',true);
 end if;
 if paid is distinct from p_expected_paid or o.status is distinct from p_expected_status
   or (o.status in ('Cancelado','Cancelada') and not (p_action='correct' and p_amount<0)) or (o.status='Entregue' and p_action not in ('pay','correct'))
   then raise exception 'READY_ORDER_CHANGED';end if;
 ready_only:=not exists(select from jsonb_array_elements(doc->'items') i
    where i->>'fulfillment' is distinct from 'ready' and coalesce(i->>'type','') not in ('quote_discount','quote_adjustment','quote_extra'))
    and not exists(select from jsonb_array_elements(doc#>'{catalogExtrasV1,items}') e where nullif(e->>'stock_ref','') is not null)
    and (coalesce((doc->>'boxes')::numeric,0)=0
      or not exists(select from jsonb_array_elements(st->'stock') x where x->>'name'=doc->>'box')
      or exists(select from jsonb_array_elements(doc#>'{catalogExtrasV1,items}') e where e->'replaces_box'='true'));
 if p_action='pack' and (not ready_only or o.status<>'Confirmada') then raise exception 'READY_ORDER_CHANGED';end if;
 if p_action='collect' and (o.status<>'Pronta' or
    (not ready_only and not exists(select from jsonb_array_elements(st->'productionRuns') r where r->'orders' ? (doc->>'id'))))
   then raise exception 'READY_PRODUCTION_REQUIRED';end if;
 if (p_action='pay' and p_amount<=0) or (p_action in ('pack','cancel') and p_amount<>0)
   or o.total is null or (p_amount<>0 and (paid+p_amount<0 or paid+p_amount>o.total or
       coalesce(p_method,'') not in ('MB Way','Transferência','Dinheiro','Outro','Multibanco')))
   then raise exception 'READY_PAYMENT_INVALID';end if;
 if p_amount<>0 then
  pid:='PAY-'||p_token::text||'-RES';
  if exists(select from jsonb_array_elements(st->'cash') m where m->>'paymentId'=pid)
   then raise exception 'READY_TOKEN_CHANGED';end if;
  pay:=jsonb_build_object('id',pid,'date',stamp,'localDate',today,'amount',p_amount,'method',p_method,'type',case when p_action='correct' then 'correction' else 'payment' end);
  doc:=doc||jsonb_build_object('paid',paid+p_amount,'payment',p_method,
      'paymentHistory',coalesce(doc->'paymentHistory','[]')||jsonb_build_array(pay));
  st:=jsonb_set(st,'{cash}',coalesce(st->'cash','[]')||jsonb_build_array(jsonb_build_object(
   'id','CASH-'||pid,'date',today,'type',case when p_amount<0 then 'Saída' else 'Entrada' end,'desc','Pagamento encomenda '||(doc->>'id'),
   'method',p_method,'value',abs(p_amount),'source',case when p_action='correct' then 'order_payment_correction' else 'order_payment' end,'orderId',doc->>'id','paymentId',pid)));
 end if;
 target:=case p_action when 'pack' then 'Pronta' when 'collect' then 'Entregue' when 'cancel' then 'Cancelado' else o.status end;
 if p_action='collect' then
  if doc?'readyIssueV1' then raise exception 'READY_ORDER_CHANGED';end if;
  ticket:='LEV-'||o.id::text;
  select coalesce(jsonb_agg(q.data order by q.created_at,q.id),'[]') into sales
   from public.artessencia_v1_orders q where q.user_id=u and q.data->>'source'='direct_sale';
  for item in select value from jsonb_array_elements(doc->'items') loop
   idx:=idx+1;
   if item->>'fulfillment'='ready' then
    fifo:=public.artessencia_fifo_cost_v20261202(st->'productionRuns',sales,item->>'code',(item->>'qty')::numeric);
    if coalesce((fifo->>'available')::numeric,0)<(item->>'qty')::numeric then raise exception 'READY_STOCK_UNAVAILABLE';end if;
    item:=item||jsonb_build_object('cost',fifo->'cost','readyCostLotsV20261202',fifo->'lots',
      'readyCostStatusV20261202',case when fifo->>'cost' is null then 'unknown' else 'fifo_estimated' end);
    if fifo->>'cost' is not null then
     item:=item||jsonb_build_object('costBreakdownSnapshotV1769',jsonb_build_object(
      'version',1,'materials',fifo->'materials','labor',fifo->'labor','fixed',fifo->'fixed',
      'other',fifo->'other','total',fifo->'cost','source','ready_stock_fifo','estimated',true));
    end if;
    -- Uma única saída de acabados. O leitor FIFO existente reconhece correct_down.
    movement:=jsonb_build_object('kind','ready_stock','mode','correct_down','id',ticket||'-'||idx,
     'readyIssueV1',ticket,'createdAt',stamp,'date',today,'total',item->'qty','orders','[]'::jsonb,
     'reason','Levantamento '||(doc->>'id'),'fragranceSelectionV1',item->'fragranceSelectionV1',
     'products',jsonb_build_array(jsonb_build_object('code',item->>'code','qty',item->'qty','name',item->>'name')));
    st:=jsonb_set(st,'{productionRuns}',(st->'productionRuns')||jsonb_build_array(movement));
   end if;
   entries:=entries||jsonb_build_array(item);
  end loop;
  doc:=doc||jsonb_build_object('deliveredAt',stamp,'readyIssueV1',ticket,'items',entries);
 elsif p_action='cancel' then
  doc:=doc||jsonb_build_object('voidedAt',stamp,'voidedPaid',paid,'voidedFrom',o.status);
 elsif p_action='pack' then doc:=doc||jsonb_build_object('readyAt',stamp);
 end if;
 if target<>o.status then
  doc:=doc||jsonb_build_object('status',target,'statusHistory',coalesce(doc->'statusHistory','[]')||
     jsonb_build_array(jsonb_build_object('from',o.status,'to',target,'date',stamp,'source','ready_order')));
 end if;
 doc:=doc||jsonb_build_object('readyActionsV1',coalesce(doc->'readyActionsV1','{}')||jsonb_build_object(p_token::text,req));
 perform set_config('artessencia.reservation','order',true);
 update public.artessencia_v1_orders set data=doc,status=target,updated_at=stamp where user_id=u and id=o.id returning data into doc;
 if st is distinct from s.data then
  perform set_config('artessencia.ready_writer','stock',true);
  update public.artessencia_v1_state set data=st,revision=s.revision+1,updated_at=stamp where user_id=u;
  perform set_config('artessencia.ready_writer','',true);
 end if;
 perform set_config('artessencia.reservation','',true);
 return jsonb_build_object('order',doc,'reused',false);
end
$action$;

create function public.artessencia_reserve_ready_v1(p_token uuid,p_order jsonb)
returns jsonb language plpgsql security definer set search_path='' as $reserve$
declare
 u uuid:=auth.uid(); rid uuid:=gen_random_uuid(); cid uuid; customer jsonb; st jsonb; doc jsonb;
 stamp timestamptz:=clock_timestamp(); today date:=(stamp at time zone 'Europe/Lisbon')::date;
 due date; fingerprint text; line jsonb; product jsonb; entries jsonb:='[]'; opts jsonb;
 price numeric; qty int; amount numeric:=0; paid numeric; choice jsonb; item_id text; label text;
 aroma text; code text; available numeric; dose numeric; needed jsonb:='{}'; demand numeric; docs jsonb;
 frozen jsonb:='[]'; recipe jsonb; made boolean;
 mixed boolean:=false; has_ready boolean:=false; order_status text;
begin
 if u is null or p_token is null or coalesce(p_order->>'id','')!~'^AS-[0-9]{4}-[0-9]{4,}$'
   or octet_length(p_order::text)>100000 or jsonb_typeof(p_order->'items') is distinct from 'array'
   or jsonb_array_length(p_order->'items') not between 1 and 50
   or coalesce(p_order->>'payment','') not in ('MB Way','Transferência','Dinheiro','Outro')
   or coalesce(p_order->>'delivery','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   or jsonb_typeof(p_order->'paid') is distinct from 'number' then raise exception 'READY_INVALID';end if;
 fingerprint:=md5(p_order::text);
 doc:=public.artessencia_ready_order_result_v1(p_token);
 if doc is not null then
  if doc#>>'{order,readyRequestV1}' is distinct from fingerprint then raise exception 'READY_TOKEN_CHANGED';end if;
  return doc;
 end if;
 due:=(p_order->>'delivery')::date;
 if due<today then raise exception 'READY_INVALID';end if;
 paid:=(p_order->>'paid')::numeric;
 cid:=(p_order->>'client_id')::uuid;
 select data into strict st from public.artessencia_v1_state where user_id=u for update;
 if exists(select from public.artessencia_v1_orders q where q.user_id=u and q.data->>'id'=p_order->>'id') then raise exception 'READY_ORDER_CHANGED';end if;
 select c.data||jsonb_build_object('name',coalesce(c.name,c.data->>'name'),'phone',coalesce(c.phone,c.data->>'phone'),'email',coalesce(c.email,c.data->>'email'))
   into customer from public.artessencia_v1_clients c where c.id=cid and c.user_id=u for share;
 if customer is null or customer->>'name' is distinct from p_order->>'client' or nullif(customer->>'name','') is null
   or customer->>'archived'='true' then raise exception 'READY_CLIENT_CHANGED';end if;
 select coalesce(jsonb_agg(q.data||jsonb_build_object('status',q.status)),'[]') into docs from public.artessencia_v1_orders q where q.user_id=u;
 opts:=public.artessencia_ready_options_v1();
 for line in select value from jsonb_array_elements(p_order->'items') loop
  code:=line->>'code';
  if jsonb_typeof(line->'qty') is distinct from 'number' or (line->>'qty')!~'^[1-9][0-9]{0,3}$'
   or jsonb_typeof(line->'fragranceSelectionV1') is distinct from 'array'
   or jsonb_array_length(line->'fragranceSelectionV1')>1 or line?'type' then raise exception 'READY_INVALID';end if;
  qty:=(line->>'qty')::int;
  select p.data into strict product from public.artessencia_v1_products p where p.user_id=u and p.data->>'code'=code for share;
  price:=round((product->>'price')::numeric,2);
  if product->>'active'='false' or product->>'archivedV1803'='true' or price is null or price<=0
    or to_jsonb(price) is distinct from line->'price' or line->>'name' is distinct from product->>'name'
    then raise exception 'READY_PRODUCT_CHANGED'; end if;
  choice:=line#>'{fragranceSelectionV1,0}';item_id:=coalesce(choice->>'id','');label:=coalesce(choice->>'name','');
  if coalesce(line->>'fragrance','')<>label or (choice is not null and
    (item_id='' or label='' or choice->'qty' is distinct from line->'qty')) then raise exception 'READY_INVALID';end if;
  if line->>'fulfillment'='ready' then
   has_ready:=true;
   if not exists(select from jsonb_array_elements(opts) x where x->>'code'=code and x->>'id'=item_id
     and x->>'name'=label and (x->>'free')::numeric>=qty) then raise exception 'READY_STOCK_UNAVAILABLE';end if;
   line:=jsonb_build_object('code',code,'name',product->>'name','category',product->>'category','qty',qty,'price',price,
     'fulfillment','ready','fragrance',label,'readyStockTracked',true,'fragranceLibraryPolicyV1','already_accounted',
     'fragranceSelectionV1',case when choice is null then '[]'::jsonb else
     jsonb_build_array(jsonb_build_object('id',item_id,'name',label,'qty',qty)) end);
  elsif line->>'fulfillment'='make' then
   mixed:=true;
   made:=product->'manufactured' is distinct from 'false'::jsonb;
   select coalesce(jsonb_agg(jsonb_build_object('item',r->>'item','qtyPerUnit',r->'qty',
     'unit',coalesce((select min(x->>'unit') from jsonb_array_elements(st->'stock') x
                  where x->>'name'=r->>'item'),'')) order by seq),'[]')
    into recipe from jsonb_array_elements(st->'productRecipes'->code) with ordinality as q(r,seq)
    where made and nullif(r->>'item','') is not null and (r->>'qty')::numeric>0;
   if made and recipe='[]' then raise exception 'READY_PRODUCTION_UNAVAILABLE';end if;
   frozen:=frozen||jsonb_build_array(jsonb_build_object('index',jsonb_array_length(entries),'code',code,
    'name',product->>'name','qty',qty,'manufactured',made,'materialsCaptured',true,'materials',recipe));
   line:=line-'fragranceLibraryPolicyV1'-'readyStockTracked';
   if choice is not null or exists(select from jsonb_array_elements(st->'productRecipes'->code) r
      where lower(translate(btrim(r->>'item'),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)') then
    dose:=public.artessencia_catalog_fragrance_dose_v1(st,code);
    available:=public.artessencia_catalog_fragrance_usable_v1(st,docs,item_id);
    demand:=coalesce((needed->>item_id)::numeric,0)+dose*qty;
    if item_id='' or dose is null or available is null or available<demand
     or choice->>'unit' is distinct from 'ml' or (choice->>'quantityPerUnit')::numeric*1000 is distinct from dose
     or not exists(select from jsonb_array_elements(st#>'{settings,manualFragranceLibraryV1}') f where f->>'id'=item_id and f->>'name'=label)
      then raise exception 'READY_PRODUCTION_UNAVAILABLE';end if;
    needed:=jsonb_set(needed,array[item_id],to_jsonb(demand));
   end if;
  else raise exception 'READY_INVALID';end if;
  amount:=amount+price*qty;entries:=entries||jsonb_build_array(line);
 end loop;
 if not has_ready then raise exception 'READY_INVALID';end if;
 if paid<0 or paid>amount or paid<>round(paid,2) then raise exception 'READY_PAYMENT_INVALID';end if;
 order_status:=case when mixed then 'Confirmada' else 'Pronta' end;
 doc:=jsonb_build_object('_rid',rid,'id',p_order->>'id','source','ready_order','clientId',customer->>'id',
  'client',customer->>'name','contact',coalesce(customer->>'phone',''),'email',coalesce(customer->>'email',''),
  'created',today,'delivery',due,'deliveryMethod','pickup','status',order_status,'confirmedAt',stamp,
  'items',entries,'payment',p_order->>'payment','paid',0,'paymentHistory','[]'::jsonb,'subtotal',amount,'total',amount,
  'discountTotal',0,'notes',left(coalesce(p_order->>'notes',''),1000),'box','','boxes',0,'boxCostSnapshot',0,
  'readyTokenV1',p_token,'readyRequestV1',fingerprint);
 if not mixed then doc:=doc||jsonb_build_object('readyAt',stamp);
 else doc:=doc||jsonb_build_object('technicalSnapshotV1757',jsonb_build_object('version',1,'capturedAt',stamp,'lines',frozen));end if;
 perform set_config('artessencia.reservation','order',true);
 insert into public.artessencia_v1_orders(id,user_id,client_id,status,order_date,due_at,subtotal,total,notes,data,created_at,updated_at)
 values(rid,u,cid,order_status,today,(due::text||'T12:00:00Z')::timestamptz,amount,amount,doc->>'notes',doc,stamp,stamp);
 perform set_config('artessencia.reservation','',true);
 if paid>0 then return public.artessencia_ready_action_v1(rid,p_token,'pay',paid,p_order->>'payment',0,order_status);end if;
 return jsonb_build_object('order',doc,'reused',false);
end
$reserve$;
do $grants$
declare f regprocedure;
begin
 foreach f in array array['public.artessencia_ready_order_result_v1(uuid)'::regprocedure,
  'public.artessencia_ready_options_v1()'::regprocedure,'public.artessencia_reserve_ready_v1(uuid,jsonb)'::regprocedure,
  'public.artessencia_ready_action_v1(uuid,uuid,text,numeric,text,numeric,text)'::regprocedure] loop
   execute format('revoke all on function %s from public,anon,authenticated',f);
   execute format('grant execute on function %s to authenticated',f);
 end loop;
end $grants$;
