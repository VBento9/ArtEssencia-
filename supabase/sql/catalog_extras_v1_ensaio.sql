-- ArtEssencia. Proposta para ensaio. Depende de catalog_submit_order_v2,
-- catalog_submit_promo_order_v1, artessencia_confirm_catalog_order_v1 e filas do Catálogo.
-- Sem preencher opções fictícias e sem alterar preços ou dados de pedidos anteriores.
begin;
create table ae_promo_private.catalog_extras_config_v1 (
 user_id uuid primary key references auth.users(id),
 revision integer not null check (revision>0),
 config jsonb not null, updated_at timestamptz not null default now()
);
create table ae_promo_private.catalog_extras_request_v1 (
 request_id uuid primary key references public.artessencia_shop_event_requests(request_id) on delete cascade,
 user_id uuid not null, selection jsonb not null, snapshot jsonb not null
);
alter table ae_promo_private.catalog_extras_config_v1 enable row level security;
alter table ae_promo_private.catalog_extras_request_v1 enable row level security;
revoke all on ae_promo_private.catalog_extras_config_v1,ae_promo_private.catalog_extras_request_v1 from public,anon,authenticated;

-- Única origem das fotos públicas. Sem acesso de escrita para quem visita o Catálogo.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('catalog-extras','catalog-extras',true,524288,array['image/jpeg','image/webp']);

create function public.catalog_extras_owner_v1() returns boolean language sql stable security definer set search_path=''
as $$ select auth.uid() is not null and auth.uid()=(select user_id from public.store_owner where active order by created_at limit 1) $$;
revoke all on function public.catalog_extras_owner_v1() from public,anon,authenticated;
grant execute on function public.catalog_extras_owner_v1() to authenticated;
create policy catalog_extras_insert_v1 on storage.objects for insert to authenticated
with check (
 bucket_id='catalog-extras' and (select public.catalog_extras_owner_v1())
 and split_part(name,'/',1)=(select auth.uid())::text
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(webp|jpg)$'
);

create function public.catalog_extras_admin_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if public.catalog_extras_owner_v1() is not true then raise exception 'AUTH_REQUIRED'; end if;
 return coalesce((select config||jsonb_build_object('revision',revision) from ae_promo_private.catalog_extras_config_v1 where user_id=auth.uid()),
 '{"revision":0,"standard":{"name":"Apresentação padrão","description":"Incluída no preço","image":""},"options":[]}'::jsonb);
end $$;

create function public.catalog_extras_save_v1(p_expected_revision integer,p_config jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); entry jsonb; names text[]:='{}'; ids text[]:='{}'; img text; next_version int;
begin
 if public.catalog_extras_owner_v1() is not true then raise exception 'AUTH_REQUIRED'; end if;
 if jsonb_typeof(p_config) is distinct from 'object' or octet_length(p_config::text)>90000
 or jsonb_typeof(p_config->'standard') is distinct from 'object' or jsonb_typeof(p_config->'options') is distinct from 'array'
 or p_config-array['standard','options']<>'{}'::jsonb then raise exception 'EXTRAS_INVALID'; end if;
 if jsonb_array_length(p_config->'options')>30 or (p_config->'standard')-array['name','description','image']<>'{}'::jsonb then raise exception 'EXTRAS_INVALID'; end if;
 for entry in select value from jsonb_array_elements(jsonb_build_array(p_config->'standard')||(p_config->'options')) loop
  if jsonb_typeof(entry) is distinct from 'object'
    or jsonb_typeof(entry->'name') is distinct from 'string' or length(btrim(entry->>'name')) not between 1 and 80
    or length(entry->>'name')>80 or (entry->>'name')~'[[:cntrl:]]'
    or lower(btrim(entry->>'name'))=any(names)
    or jsonb_typeof(entry->'description') is distinct from 'string' or length(entry->>'description')>220
    or jsonb_typeof(entry->'image') is distinct from 'string' then raise exception 'EXTRAS_INVALID'; end if;
  img:=entry->>'image';
  if img<>'' and (img !~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/catalog-extras/'||u::text||'/[a-f0-9-]{36}\.(webp|jpg)$')
   or not exists(select 1 from storage.objects where bucket_id='catalog-extras' and name=split_part(img,'/catalog-extras/',2))) then raise exception 'EXTRAS_INVALID'; end if;
  if cardinality(names)>0 then
   if entry-array['id','name','description','image','price_cents','cost_cents','stock_ref','max_qty','active']<>'{}'::jsonb
    or coalesce(entry->>'id','')!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or (entry->>'id')=any(ids)
    or jsonb_typeof(entry->'active') is distinct from 'boolean'
    or jsonb_typeof(entry->'stock_ref') is distinct from 'string' or length(entry->>'stock_ref')>200
    or jsonb_typeof(entry->'price_cents') is distinct from 'number' or (entry->>'price_cents')!~'^[0-9]{1,6}$'
    or jsonb_typeof(entry->'cost_cents') is distinct from 'number' or (entry->>'cost_cents')!~'^[0-9]{1,6}$'
    or jsonb_typeof(entry->'max_qty') is distinct from 'number' or (entry->>'max_qty')!~'^[1-9][0-9]?$'
   then raise exception 'EXTRAS_INVALID'; end if;
   ids:=array_append(ids,entry->>'id');
  end if;
  names:=array_append(names,lower(btrim(entry->>'name')));
 end loop;
 if p_expected_revision=0 then
  insert into ae_promo_private.catalog_extras_config_v1(user_id,revision,config) values(u,1,p_config)
  on conflict do nothing returning revision into next_version;
 else
  update ae_promo_private.catalog_extras_config_v1 set config=p_config,revision=revision+1,updated_at=now()
  where user_id=u and revision=p_expected_revision returning revision into next_version;
 end if;
 if next_version is null then raise exception 'EXTRAS_CHANGED'; end if;
 return p_config||jsonb_build_object('revision',next_version);
end $$;

create function public.catalog_extras_public_v1() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('revision',c.revision,'standard',c.config->'standard',
 'options',coalesce((select jsonb_agg(jsonb_build_object('id',v->'id','name',v->'name','description',v->'description',
 'image',v->'image','price_cents',v->'price_cents','max_qty',v->'max_qty') order by pos)
 from jsonb_array_elements(c.config->'options') with ordinality as a(v,pos) where v->'active'='true'::jsonb),'[]'::jsonb))
 from ae_promo_private.catalog_extras_config_v1 c where c.user_id=(select user_id from public.store_owner where active order by created_at limit 1)),
 '{"revision":0,"options":[]}'::jsonb)
$$;

-- Seleção, validação, criação e reserva promocional na mesma transação.
-- O identificador já existente é verificado pela função original, incluindo a assinatura de todo o pedido.
create function public.catalog_submit_with_extras_v1(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid; k uuid; result jsonb; choice jsonb:=p_payload->'extras'; cfg jsonb; rev int;
 line jsonb; opt jsonb; qty int; total int:=0; cost int:=0; lines jsonb:='[]'; ids text[]:='{}';
 snap jsonb; tok text:=btrim(p_payload->>'client_request_id'); prior uuid;
begin
 if octet_length(p_payload::text)>64000 or p_payload->>'kind' is distinct from 'order'
   or p_payload#>'{requested_order,version}' is distinct from '2'::jsonb
   or length(coalesce(tok,''))<>36 or jsonb_typeof(choice) is distinct from 'object' then raise exception 'EXTRAS_INVALID'; end if;
 if choice-array['revision','items']<>'{}'::jsonb or jsonb_typeof(choice->'revision') is distinct from 'number'
   or jsonb_typeof(choice->'items') is distinct from 'array' then raise exception 'EXTRAS_INVALID'; end if;
 if jsonb_array_length(choice->'items')>30 then raise exception 'EXTRAS_INVALID'; end if;
 select user_id into strict u from public.store_owner where active order by created_at limit 1;
 perform pg_advisory_xact_lock(hashtextextended('catalog-token:'||u::text||':'||tok,0));
 select request_id into prior from public.artessencia_shop_event_requests
 where user_id=u and personalization->>'client_request_id'=tok and personalization->>'source'='catalog'
 and personalization->>'request_kind'='catalog_contact' limit 1;
 if prior is not null then
  if not exists(select 1 from ae_promo_private.catalog_extras_request_v1 where user_id=u and request_id=prior and selection=choice)
  then raise exception 'EXTRAS_CONFLICT'; end if;
 else
  select revision,config into rev,cfg from ae_promo_private.catalog_extras_config_v1 where user_id=u for share;
  if rev is null or choice->'revision' is distinct from to_jsonb(rev) then raise exception 'EXTRAS_CHANGED'; end if;
  for line in select value from jsonb_array_elements(choice->'items') loop
   if jsonb_typeof(line) is distinct from 'object' or jsonb_typeof(line->'id') is distinct from 'string'
    or (line->>'id')=any(ids) or line-array['id','qty','price_cents']<>'{}'::jsonb
    or jsonb_typeof(line->'qty') is distinct from 'number' or (line->>'qty')!~'^[1-9][0-9]?$' then raise exception 'EXTRAS_INVALID'; end if;
   select value into opt from jsonb_array_elements(cfg->'options') where value->>'id'=line->>'id' and value->'active'='true'::jsonb;
   if opt is null or line->'price_cents' is distinct from opt->'price_cents' then raise exception 'EXTRAS_CHANGED'; end if;
   qty:=(line->>'qty')::int;
   if qty>(opt->>'max_qty')::int then raise exception 'EXTRAS_INVALID'; end if;
   lines:=lines||jsonb_build_array((opt-array['image','description','active','max_qty'])||jsonb_build_object('qty',qty));
   total:=total+qty*(opt->>'price_cents')::int;
   cost:=cost+qty*(opt->>'cost_cents')::int;
   ids:=array_append(ids,line->>'id');
  end loop;
  snap:=jsonb_build_object('revision',rev,'standard',(cfg->'standard')-'image','items',lines,'total_cents',total,'cost_cents',cost);
 end if;
 if coalesce(btrim(p_payload->>'promo_code'),'')<>'' then
  result:=public.catalog_submit_promo_order_v1(p_payload);
  if result?'error' then return result; end if;
  k:=(result->>'request_id')::uuid;
 else
  k:=public.catalog_submit_order_v2(p_payload);
  result:=jsonb_build_object('request_id',k);
 end if;
 if prior is not null then
  if prior is distinct from k then raise exception 'EXTRAS_INVALID'; end if;
  return result;
 end if;
 insert into ae_promo_private.catalog_extras_request_v1(request_id,user_id,selection,snapshot) values(k,u,choice,snap);
 update public.artessencia_shop_event_requests set personalization=personalization||jsonb_build_object('catalogExtrasV1',snap)
 where request_id=k and user_id=u and personalization->>'client_request_id'=tok
 and personalization->>'intent'='order' and not(personalization?'catalogExtrasV1');
 if not found then raise exception 'EXTRAS_INVALID'; end if;
 return result;
end $$;

-- A validação dos artigos, datas e reservas promocionais continua na RPC anterior.
create function public.artessencia_confirm_catalog_extras_v1(p_request uuid,p_order jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); snap jsonb; shown jsonb; result jsonb; doc jsonb; rid uuid;
 original_total numeric; supplement numeric; new_total numeric; v_code text;
begin
 if u is null or not exists(select 1 from public.store_owner where user_id=u and active) then raise exception 'AUTH_REQUIRED'; end if;
 select x.snapshot,r.personalization->'catalogExtrasV1' into snap,shown
 from public.artessencia_shop_event_requests r join ae_promo_private.catalog_extras_request_v1 x using(request_id,user_id)
 where r.user_id=u and r.request_id=p_request for update of r;
 if snap is null or shown is distinct from snap then raise exception 'EXTRAS_INVALID'; end if;
 result:=public.artessencia_confirm_catalog_order_v1(p_request,p_order);
 doc:=result->'order';
 if doc->>'sourceCatalogRequestId' is distinct from p_request::text then raise exception 'EXTRAS_INVALID'; end if;
 if result->'reused'='true'::jsonb then
  if doc->'catalogExtrasV1' is distinct from snap then raise exception 'EXTRAS_INVALID'; end if;
  return result;
 end if;
 rid:=(doc->>'_rid')::uuid;
 original_total:=(doc->>'total')::numeric;
 supplement:=(snap->>'total_cents')::numeric/100;
 new_total:=round(original_total+supplement,2);
 v_code:=doc#>>'{campaignPromo,code}';
 if v_code is not null and supplement>0 then
  -- O desconto e o valor dos artigos da reserva permanecem iguais. A aplicação e a
  -- sua base de reposição comparam o valor final com o da encomenda persistida.
  update public.ae_promo_codes_v1 a set application=jsonb_set(
      a.application||jsonb_build_object('total',new_total,'catalogExtrasCents',snap->'total_cents'),
      '{base,total}',to_jsonb(round((a.application#>>'{base,total}')::numeric+supplement,2))),updated_at=now()
  where a.user_id=u and a.code=v_code and a.redemption_order_id=rid::text
    and a.application->>'reservationKind'='catalog_order' and a.application->>'requestId'=p_request::text
    and a.application->'items'=doc->'items' and (a.application->>'total')::numeric=original_total
    and jsonb_typeof(a.application#>'{base,total}')='number';
  if not found then raise exception 'EXTRAS_PROMO_CONFLICT'; end if;
 end if;
 update public.artessencia_v1_orders o set total=new_total,
   data=o.data||jsonb_build_object('catalogExtrasV1',snap,'total',new_total)
 where o.user_id=u and o.id=rid and o.total=original_total and o.data->>'sourceCatalogRequestId'=p_request::text
 returning o.data into doc;
 if not found then raise exception 'EXTRAS_INVALID'; end if;
 return jsonb_set(result,'{order}',doc);
end $$;

-- Protege pedidos de um Backoffice antigo que tente confirmar sem o suplemento.
create function ae_promo_private.catalog_extras_integrity_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare snap jsonb;
begin
 if new.status is distinct from 'converted' or old.status='converted' then return null; end if;
 select snapshot into snap from ae_promo_private.catalog_extras_request_v1
 where request_id=new.request_id and user_id=new.user_id;
 if snap is not null and not exists(
  select 1 from public.artessencia_v1_orders o where o.user_id=new.user_id
   and o.id::text=new.personalization->>'linked_order_rid'
   and o.data->>'sourceCatalogRequestId'=new.request_id::text
   and o.data->'catalogExtrasV1'=snap
   and o.total=(o.data->>'total')::numeric
   and o.total=greatest(0,(o.data->>'subtotal')::numeric-coalesce((o.data->>'discountTotal')::numeric,0))+(snap->>'total_cents')::numeric/100
 ) then raise exception 'EXTRAS_UPDATE_REQUIRED'; end if;
 return null;
end $$;
create constraint trigger catalog_extras_confirmation_v1 after update of status on public.artessencia_shop_event_requests
 deferrable initially deferred for each row execute function ae_promo_private.catalog_extras_integrity_v1();

-- Uma sincronização posterior não pode tirar os extras nem cobrá-los outra vez.
create function ae_promo_private.catalog_extras_preserve_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare snap jsonb:=old.data->'catalogExtrasV1';
begin
 if snap is null then return new; end if;
 if new.data->'catalogExtrasV1' is distinct from snap
    or new.data->>'sourceCatalogRequestId' is distinct from old.data->>'sourceCatalogRequestId'
    or jsonb_typeof(new.data->'subtotal') is distinct from 'number'
    or jsonb_typeof(new.data->'total') is distinct from 'number'
    or new.total is distinct from round((new.data->>'total')::numeric,2)
    or new.total is distinct from round(greatest(0,(new.data->>'subtotal')::numeric-coalesce((new.data->>'discountTotal')::numeric,0))+(snap->>'total_cents')::numeric/100,2)
 then raise exception 'EXTRAS_ORDER_CHANGED'; end if;
 return new;
end $$;
create trigger catalog_extras_preserve_v1 before update of data,total on public.artessencia_v1_orders
 for each row when (old.data?'catalogExtrasV1') execute function ae_promo_private.catalog_extras_preserve_v1();

-- Os enfileiramentos de receção e confirmação existentes são diferidos até ao commit.
-- A fila recebe apenas as colunas comerciais e nunca o custo ou referências de stock dos sacos.
create function ae_promo_private.catalog_extras_mail_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare x jsonb; visible jsonb;
begin
 select snapshot into x from ae_promo_private.catalog_extras_request_v1
 where request_id=new.request_id and user_id=new.user_id;
 if x is null then return new; end if;
 select jsonb_build_object('revision',x->'revision','standard',x->'standard','total_cents',x->'total_cents',
  'items',coalesce(jsonb_agg(jsonb_build_object('id',v->'id','name',v->'name','qty',v->'qty','price_cents',v->'price_cents') order by pos),'[]'::jsonb))
 into visible from jsonb_array_elements(x->'items') with ordinality as a(v,pos);
 if new.kind='receipt' then
  new.snapshot:=jsonb_set(new.snapshot,'{personalization,catalogExtrasV1}',visible);
 elsif new.kind='confirmation' then
  new.snapshot:=jsonb_set(new.snapshot,'{order,catalogExtrasV1}',visible);
 end if;
 return new;
end $$;
create trigger catalog_extras_mail_v1 before insert on ae_promo_private.catalog_receipt_queue_v1
 for each row execute function ae_promo_private.catalog_extras_mail_v1();

revoke all on function ae_promo_private.catalog_extras_preserve_v1(),ae_promo_private.catalog_extras_integrity_v1(),
 ae_promo_private.catalog_extras_mail_v1() from public,anon,authenticated;
revoke all on function public.catalog_extras_admin_v1(),public.catalog_extras_save_v1(integer,jsonb),
 public.artessencia_confirm_catalog_extras_v1(uuid,jsonb),public.catalog_extras_public_v1(),
 public.catalog_submit_with_extras_v1(jsonb) from public,anon,authenticated;
grant execute on function public.catalog_extras_admin_v1(),public.catalog_extras_save_v1(integer,jsonb),
 public.artessencia_confirm_catalog_extras_v1(uuid,jsonb) to authenticated;
grant execute on function public.catalog_extras_public_v1(),public.catalog_submit_with_extras_v1(jsonb) to anon,authenticated;
commit;
