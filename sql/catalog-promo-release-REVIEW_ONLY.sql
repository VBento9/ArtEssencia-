-- Candidate for coordinated release; not installed. Run in one transaction.
-- Legacy compatibility is excluded after owner-authorised deactivation; retain historic records.
DO $release_guard$
BEGIN
 IF to_regclass('public.artessencia_promo_codes') IS NULL THEN
  RAISE EXCEPTION 'Missing legacy table: verify production schema or synthetic fixture';
 END IF;
 IF EXISTS (SELECT 1 FROM public.artessencia_promo_codes WHERE active AND (ends_at IS NULL OR ends_at>=now())) THEN
  RAISE EXCEPTION 'Active legacy codes: reconcile before release';
 END IF;
END $release_guard$;

-- Source: sql/catalog-promo-reserve-money-REVIEW_ONLY.sql | blob e9e226bbb333c8935e771f9309c6a8332f4393fd
-- CANDIDATE ONLY: private reservation primitive for fixed-price monetary benefits.
-- Never expose directly to browser; caller must use server-validated canonical request lines.
-- This is not a complete migration: conversion and release must be implemented before wiring.
create or replace function ae_promo_private.reserve_catalog_money_v1(
 p_owner uuid,p_request uuid,p_code text,p_phone text,p_lines jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ae_promo_campaigns_v1%rowtype;
 r public.ae_promo_codes_v1%rowtype; q public.artessencia_shop_event_requests%rowtype;
 line jsonb; k text; client text; sub numeric:=0; eligible numeric:=0;
 amount numeric; discount numeric; exposure numeric; v jsonb; result jsonb;
 gift jsonb; benefit jsonb; gift_line jsonb; custom_benefit jsonb; units integer;
 today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
 -- Serialize all code choices for the same request; then acquire the same campaign/code locks as checkout_v2.
 select * into q from public.artessencia_shop_event_requests
 where user_id=p_owner and request_id=p_request for update;
 if not found or q.status not in ('new','reviewing') then raise exception 'PROMO_REQUEST_UNAVAILABLE';end if;
 k:=upper(btrim(coalesce(p_code,'')));
 if length(k) not between 1 and 100 then raise exception 'PROMO_UNAVAILABLE';end if;
 client:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
 if left(client,2)='00' then client:=substr(client,3);end if;
 if length(client)=9 then client:='351'||client;end if;
 if length(client) not between 9 and 15 then raise exception 'PROMO_CONTACT_REQUIRED';end if;
 client:='PHONE:'||client;
 select campaign_id into c.id from public.ae_promo_codes_v1 where code=k and user_id=p_owner;
 select * into c from public.ae_promo_campaigns_v1 where id=c.id and user_id=p_owner for update;
 if not found then raise exception 'PROMO_UNAVAILABLE';end if;
 select * into r from public.ae_promo_codes_v1 where code=k and user_id=p_owner and campaign_id=c.id for update;
 if not found then raise exception 'PROMO_UNAVAILABLE';end if;
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'PROMO_LINES_INVALID';end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then raise exception 'PROMO_LINES_INVALID';end if;
 -- Snapshot contains only canonical, server-validated lines. Replay must match exactly.
 if r.state='reserved' and r.application->>'reservationKind'='catalog_request' and r.application->>'requestId'=p_request::text then
  if r.customer_id is distinct from client or r.application->'requestLines' is distinct from p_lines then raise exception 'PROMO_REPLAY_CONFLICT';end if;
  return r.application;
 end if;
 if exists(select 1 from public.ae_promo_codes_v1 z where z.user_id=p_owner and z.state='reserved' and z.application->>'reservationKind'='catalog_request' and z.application->>'requestId'=p_request::text) then raise exception 'PROMO_REQUEST_ALREADY_RESERVED';end if;
 if r.state not in ('generated','printed','delivered') or c.data->>'start' is null or c.data->>'end' is null or c.data->>'state' is distinct from 'active' or today<(c.data->>'start')::date or today>(c.data->>'end')::date or today>r.expires then raise exception 'PROMO_UNAVAILABLE';end if;
 if coalesce((c.data->>'perCustomer')::int,1)>0 and (select count(*) from public.ae_promo_codes_v1 z where z.user_id=p_owner and z.campaign_id=c.id and z.customer_id=client and z.state in ('reserved','used'))>=coalesce((c.data->>'perCustomer')::int,1) then raise exception 'PROMO_CUSTOMER_LIMIT';end if;
 for line in select value from jsonb_array_elements(p_lines) loop
  if jsonb_typeof(line) is distinct from 'object' or line->>'price_mode' is distinct from 'fixed' or nullif(line->>'product_ref','') is null or jsonb_typeof(line->'quantity') is distinct from 'number' or jsonb_typeof(line->'unit_price') is distinct from 'number' then raise exception 'PROMO_PRICE_PENDING';end if;
  if (line->>'quantity')::numeric not between 1 and 9999 or trunc((line->>'quantity')::numeric)<>(line->>'quantity')::numeric or (line->>'unit_price')::numeric not between 0 and 100000 then raise exception 'PROMO_LINES_INVALID';end if;
  amount:=round((line->>'quantity')::numeric*(line->>'unit_price')::numeric,2);sub:=sub+amount;
  if coalesce(jsonb_array_length(c.data->'eligibleProducts'),0)=0 or c.data->'eligibleProducts' ? (line->>'product_ref') then eligible:=eligible+amount;end if;
 end loop;
 if sub<coalesce((c.data->>'minimumCents')::numeric,0)/100 or eligible<=0 then raise exception 'PROMO_ORDER_NOT_ELIGIBLE';end if;
 v:=r.prize;
 case v->>'kind'
 when 'percent','fixed','voucher' then
  if jsonb_typeof(v->'value') is distinct from 'number' or (v->>'value')::numeric<=0 then raise exception 'PROMO_UNAVAILABLE';end if;
  discount:=least(eligible,case when v->>'kind'='percent' then round(eligible*(v->>'value')::numeric/10000,2) else (v->>'value')::numeric/100 end);
  if discount<=0 then raise exception 'PROMO_ORDER_NOT_ELIGIBLE';end if;
 when 'product','products' then
  begin
   select data into strict gift from public.artessencia_v1_products where user_id=p_owner and data->>'code'=v->>'productCode';
  exception when no_data_found or too_many_rows then raise exception 'PROMO_GIFT_UNAVAILABLE';end;
  units:=coalesce((v->>'units')::integer,1);
  if units not between 1 and 100 or gift->'active'='false'::jsonb or gift->'archivedV1803'='true'::jsonb or nullif(btrim(gift->>'name'),'') is null then raise exception 'PROMO_GIFT_UNAVAILABLE';end if;
  discount:=0;
  benefit:=jsonb_build_object('kind','product','label',gift->>'name','units',units,'variant',coalesce(v->>'variant',''));
  gift_line:=jsonb_build_object('code',gift->>'code','name',gift->>'name','type','product','qty',units,'price',0,'cost',(v->>'costCents')::numeric/100/units,'variant',v->>'variant','promoGiftCode',r.code,'promoCostEstimate',true,'costBreakdownSnapshotV1769',v->'costSnapshot','readyStockTracked',false,'directSaleOptionsV19158',coalesce(v->'options','{}'::jsonb));
 when 'custom' then
  if nullif(btrim(v->>'label'),'') is null then raise exception 'PROMO_UNAVAILABLE';end if;
  discount:=0;
  benefit:=jsonb_build_object('kind','custom','label',v->>'label');
  custom_benefit:=jsonb_build_object('label',v->>'label','instructions',coalesce(v->>'instructions',v->>'variant',''),'status','pending');
 else
  -- Os portes dependem do serviço de entrega acordado no Backoffice.
  raise exception 'PROMO_ORDER_NOT_ELIGIBLE';
 end case;
 select coalesce(sum(coalesce((z.application->>'discount')::numeric,0)+coalesce((z.prize->>'costCents')::numeric,0)/100),0) into exposure from public.ae_promo_codes_v1 z where z.user_id=p_owner and z.campaign_id=c.id and z.state in ('reserved','used');
 if c.data->>'budgetCents' is null or exposure+discount+coalesce((v->>'costCents')::numeric,0)/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'PROMO_BUDGET_EXCEEDED';end if;
 result:=jsonb_build_object('reservationKind','catalog_request','requestId',p_request,'requestLines',p_lines,'previousState',r.state,'previousCustomer',r.customer_id,'code',r.code,'campaignId',c.id,'subtotal',sub,'discount',discount,'total',sub-discount)||jsonb_strip_nulls(jsonb_build_object('benefit',benefit,'giftLine',gift_line,'customBenefit',custom_benefit));
 update public.ae_promo_codes_v1 set state='reserved',redemption_order_id=null,customer_id=client,application=result,updated_at=now() where code=r.code and user_id=p_owner;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(p_owner,r.code,c.id,'reserved',p_owner,jsonb_build_object('reservationKind','catalog_request','requestId',p_request,'actor','public_catalog'));
 return result;
end $$;
revoke all on function ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;

-- Source: sql/catalog-promo-transfer-money-REVIEW_ONLY.sql | blob 6dfcf7a24b43d9029952b0cb81b893eada4cde12
-- REVIEW ONLY. Private primitives; caller must wrap the existing confirmation/cancellation RPC in one transaction.
create or replace function ae_promo_private.transfer_catalog_money_v1(p_request uuid,p_order uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); q public.artessencia_shop_event_requests%rowtype;
 r public.ae_promo_codes_v1%rowtype; o public.artessencia_v1_orders%rowtype;
 cid uuid; k text; snap jsonb; line jsonb; original jsonb; i int; sub numeric; discount numeric; base jsonb; result jsonb; final_items jsonb;
begin
 if u is null then raise exception 'AUTH_REQUIRED';end if;
 select * into q from public.artessencia_shop_event_requests where user_id=u and request_id=p_request for update;
 if not found or q.status not in ('new','reviewing','converted') then raise exception 'PROMO_REQUEST_UNAVAILABLE';end if;
 select code,campaign_id into k,cid from public.ae_promo_codes_v1 where user_id=u and application->>'requestId'=p_request::text and state in ('reserved','used');
 if not found then return null;end if;
 perform 1 from public.ae_promo_campaigns_v1 where user_id=u and id=cid for update;
 select * into r from public.ae_promo_codes_v1 where user_id=u and code=k for update;
 if r.application->>'requestId' is distinct from p_request::text then raise exception 'PROMO_LINK_INVALID';end if;
 select * into o from public.artessencia_v1_orders where user_id=u and id=p_order for update;
 if not found or o.data->>'sourceCatalogRequestId' is distinct from p_request::text or o.data->>'source' is distinct from 'catalog_contact' then raise exception 'PROMO_ORDER_LINK_INVALID';end if;
 if r.redemption_order_id=p_order::text and r.state in ('reserved','used') and o.data#>>'{campaignPromo,code}'=r.code then return r.application;end if;
 if r.state is distinct from 'reserved' or r.redemption_order_id is not null or r.application->>'reservationKind' is distinct from 'catalog_request' or q.status not in ('new','reviewing') then raise exception 'PROMO_RESERVATION_INVALID';end if;
 snap:=r.application;sub:=(snap->>'subtotal')::numeric;discount:=(snap->>'discount')::numeric;
 if o.status is distinct from 'Confirmada' or o.total is distinct from sub or coalesce((o.data->>'total')::numeric,-1)<>sub or coalesce((o.data->>'discountTotal')::numeric,0)<>0 or coalesce((o.data->>'paid')::numeric,0)<>0 or o.data?'campaignPromo' or coalesce(o.data->>'promoCode','')<>'' then raise exception 'PROMO_ORDER_CONFLICT';end if;
 if jsonb_typeof(o.data->'items') is distinct from 'array' or jsonb_array_length(o.data->'items')<>jsonb_array_length(snap->'requestLines') then raise exception 'PROMO_ORDER_LINES_CHANGED';end if;
 for i in 0..jsonb_array_length(snap->'requestLines')-1 loop
  line:=o.data->'items'->i;original:=snap->'requestLines'->i;
  if upper(line->>'code') is distinct from upper(original->>'product_ref') or line->'qty' is distinct from original->'quantity' or line->'price' is distinct from original->'unit_price' then raise exception 'PROMO_ORDER_LINES_CHANGED';end if;
 end loop;
 base:=jsonb_build_object('items',o.data->'items','total',sub,'subtotal',sub,'discountTotal',0,'promoCode','','promoCodes','[]'::jsonb);
 final_items:=o.data->'items';
 if snap ? 'giftLine' then final_items:=final_items||jsonb_build_array(snap->'giftLine');end if;
 result:=snap||jsonb_build_object('reservationKind','catalog_order','prize',r.prize,'items',final_items,'orderDiscountTotal',discount,'base',base,'customBenefit',snap->'customBenefit');
 update public.ae_promo_codes_v1 set redemption_order_id=p_order::text,application=result,updated_at=now() where code=k and user_id=u;
 update public.artessencia_v1_orders set total=sub-discount,data=data||jsonb_strip_nulls(jsonb_build_object('promoCustomBenefit',snap->'customBenefit'))||jsonb_build_object('items',final_items,'subtotal',sub,'total',sub-discount,'discountTotal',discount,'promoCode',k,'promoPreviousCode','','promoCodes',jsonb_build_array(k),'campaignPromo',jsonb_build_object('code',k,'campaignId',cid)) where user_id=u and id=p_order;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(u,k,cid,'catalog_transferred',u,jsonb_build_object('requestId',p_request,'orderId',p_order));
 return result;
end $$;
revoke all on function ae_promo_private.transfer_catalog_money_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- Called only by the authenticated request cancellation transaction, before changing request status.
create or replace function ae_promo_private.release_catalog_money_v1(p_request uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); q public.artessencia_shop_event_requests%rowtype; r public.ae_promo_codes_v1%rowtype; k text; cid uuid; restored text;
begin
 if u is null then raise exception 'AUTH_REQUIRED';end if;
 select * into q from public.artessencia_shop_event_requests where user_id=u and request_id=p_request for update;
 if not found or q.status not in ('new','reviewing') then raise exception 'PROMO_REQUEST_UNAVAILABLE';end if;
 select code,campaign_id into k,cid from public.ae_promo_codes_v1 where user_id=u and application->>'requestId'=p_request::text and application->>'reservationKind'='catalog_request' and state='reserved';
 if not found then return false;end if;
 perform 1 from public.ae_promo_campaigns_v1 where user_id=u and id=cid for update;
 select * into r from public.ae_promo_codes_v1 where user_id=u and code=k for update;
 if r.state is distinct from 'reserved' or r.redemption_order_id is not null or r.application->>'requestId' is distinct from p_request::text or r.application->>'reservationKind' is distinct from 'catalog_request' then raise exception 'PROMO_LINK_INVALID';end if;
 restored:=case when r.expires<(now() at time zone 'Europe/Lisbon')::date then 'expired' else r.application->>'previousState' end;
 if restored not in ('generated','printed','delivered','expired') or restored is null then raise exception 'PROMO_STATE_INVALID';end if;
 update public.ae_promo_codes_v1 set state=restored,customer_id=r.application->>'previousCustomer',redemption_order_id=null,application=null,updated_at=now() where code=k and user_id=u;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(u,k,cid,'reservation_released',u,jsonb_build_object('requestId',p_request,'reason','catalog_request_cancelled','restoredState',restored));
 return true;
end $$;
revoke all on function ae_promo_private.release_catalog_money_v1(uuid) from public,anon,authenticated,service_role;

-- Source: sql/catalog-promo-rpc-integration-REVIEW_ONLY.sql | blob 693e22b9fc65c765bc4268d5ee41e4bc66425551
-- REVIEW ONLY. Exact production RPC definitions inspected 02/12/2026, modified in isolated branch.
-- Requires reserve/transfer primitives. Confirmation privilege change requires review and RLS parity tests.
-- Do not apply until cancellation, public abuse limits and compatibility tests are complete.
CREATE OR REPLACE FUNCTION public.catalog_submit_order_v2(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_owner uuid; v_id uuid; v_existing uuid; v_delivery date; v_delivery_text text;
 v_name text; v_phone text; v_email text; v_message text;
 v_kind text; v_code text; v_product text; v_token text;
 v_requested jsonb; v_public_product jsonb; v_quantity numeric; v_colors jsonb; v_fragrance text; v_mode text; v_price numeric; v_color jsonb;
 v_multi boolean:=p_payload#>'{requested_order,version}'='2'::jsonb;
 v_lines jsonb:='[]'; v_source jsonb; v_catalog jsonb; v_total integer:=0;
 v_promo text; v_fingerprint text; v_prior jsonb; v_application jsonb;
 v_personalization jsonb; v_products jsonb := '[]'::jsonb;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Pedido inválido'; end if;
 if pg_catalog.octet_length(p_payload::text)>(case when v_multi then 64000 else 5000 end) then raise exception 'Pedido demasiado extenso'; end if;
 if coalesce(p_payload->>'website','') <> '' then raise exception 'Pedido inválido'; end if;
 if coalesce(p_payload->>'privacy_consent','false') <> 'true' then raise exception 'Consentimento obrigatório'; end if;
 select user_id into v_owner from public.store_owner where active is true order by created_at limit 1;
 if v_owner is null then raise exception 'Receção de pedidos indisponível'; end if;
 v_name := pg_catalog.btrim(coalesce(p_payload->>'name',''));
 v_phone := pg_catalog.regexp_replace(coalesce(p_payload->>'phone',''),'[^0-9+]','','g');
 v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(p_payload->>'email','')));
 v_message := pg_catalog.btrim(coalesce(p_payload->>'message',''));
 v_kind := pg_catalog.btrim(coalesce(p_payload->>'kind',''));
 v_code := pg_catalog.upper(pg_catalog.btrim(coalesce(p_payload->>'product_ref','')));
 v_token := pg_catalog.btrim(coalesce(p_payload->>'client_request_id',''));
 if p_payload ? 'promo_code' and jsonb_typeof(p_payload->'promo_code') is distinct from 'string' then raise exception 'Código promocional inválido';end if;
 v_promo:=upper(btrim(coalesce(p_payload->>'promo_code','')));
 if length(v_promo)>100 then raise exception 'Código promocional inválido';end if;
 v_fingerprint:=encode(sha256(convert_to((p_payload-'promo_code'-'website'||jsonb_build_object('promo_code',v_promo))::text,'UTF8')),'hex');
 if length(v_name) not between 2 and 120 then raise exception 'Nome inválido'; end if;
 if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Telemóvel inválido'; end if;
 if length(v_email)>180 or (v_email <> '' and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
 then raise exception 'Email inválido'; end if;
 if length(v_message) not between 10 and 1500 then raise exception 'Mensagem inválida'; end if;
 if v_kind <> 'order' or not coalesce(v_multi,false) then raise exception 'Encomenda completa obrigatória'; end if;
 if length(v_code)>45 then raise exception 'Referência demasiado extensa'; end if;
 if v_token !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
 then raise exception 'Identificador de pedido inválido'; end if;
 -- Recover an already committed request before checking the live catalogue or lead times.
 -- Serialize replay by request token, even across different contact numbers.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('catalog-token:'||v_owner::text||':'||v_token,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text||':'||v_phone,0));
 select request_id,personalization into v_existing,v_prior from public.artessencia_shop_event_requests
 where user_id=v_owner and personalization->>'source'='catalog'
 and personalization->>'request_kind'='catalog_contact'
 and personalization->>'client_request_id'=v_token
 limit 1;
 if v_existing is not null then
  if v_prior ? 'submissionFingerprint' then
   if v_prior->>'submissionFingerprint' is distinct from v_fingerprint then raise exception 'O pedido já foi enviado com dados diferentes';end if;
  elsif v_promo<>'' then raise exception 'O pedido já foi enviado. Cria um novo pedido para aplicar um código';end if;
  return v_existing;
 end if;
 if v_multi then
  if v_kind<>'order' or jsonb_typeof(p_payload#>'{requested_order,items}') is distinct from 'array' then raise exception 'Lista de artigos inválida';end if;
  if jsonb_array_length(p_payload#>'{requested_order,items}') not between 1 and 50 then raise exception 'Seleciona entre 1 e 50 linhas';end if;
 end if;
 if v_code <> '' and not coalesce(v_multi,false) then
  select name into v_product from public.store_products
  where upper(code)=v_code and active=true limit 1;
  if v_product is null then raise exception 'Artigo não encontrado no catálogo'; end if;
  v_products := pg_catalog.jsonb_build_array(v_code || ' — ' || v_product);
 end if;
 -- New structured orders use the same public catalog source as the customer.
 if p_payload ? 'requested_order' then
  v_catalog:=public.store_public_catalog_v1()->'products';
  for v_source in select value from jsonb_array_elements(case when v_multi then p_payload#>'{requested_order,items}' else jsonb_build_array(p_payload->'requested_order') end) loop
  v_price:=null;
  v_requested:=v_source;
  if v_multi then v_code:=upper(btrim(coalesce(v_source->>'product_ref','')));end if;
  if v_kind<>'order' or v_code='' or jsonb_typeof(v_requested) is distinct from 'object' or v_requested->'version' is distinct from '1'::jsonb
    or jsonb_typeof(v_requested->'quantity') is distinct from 'number'
    or jsonb_typeof(v_requested->'colors') is distinct from 'array'
    or jsonb_typeof(v_requested->'fragrance') is distinct from 'string' then raise exception 'Dados de encomenda inválidos'; end if;
  v_quantity:=(v_requested->>'quantity')::numeric;
  if v_quantity not between 1 and 9999 or trunc(v_quantity)<>v_quantity then raise exception 'Quantidade inválida'; end if;
  select value into v_public_product from jsonb_array_elements(v_catalog) where upper(value->>'code')=v_code limit 1;
  if v_public_product is null then raise exception 'Artigo indisponível no catálogo'; end if;
  v_colors:=v_requested->'colors'; v_fragrance:=v_requested->>'fragrance';
  if jsonb_array_length(v_colors)>coalesce((v_public_product#>>'{personalization,colors,max}')::int,0)
    or length(v_fragrance)>200 then raise exception 'Personalização inválida'; end if;
  for v_color in select value from jsonb_array_elements(v_colors) loop
   if jsonb_typeof(v_color)<>'string' or not exists(select 1 from jsonb_array_elements(coalesce(v_public_product#>'{personalization,colors,palette}','[]'::jsonb)) c where c->'name'=v_color)
   then raise exception 'Cor indisponível'; end if;
  end loop;
  if jsonb_array_length(v_colors)<>(select count(distinct value) from jsonb_array_elements(v_colors)) then raise exception 'Cores repetidas'; end if;
  if v_fragrance<>'' and (coalesce(v_public_product#>>'{personalization,fragrance,enabled}','false')<>'true'
    or not (coalesce(v_public_product#>'{personalization,fragrance,options}','[]'::jsonb) ? v_fragrance)) then raise exception 'Fragrância indisponível'; end if;
  v_mode:=coalesce(v_public_product#>>'{personalization,pricing,mode}','fixed');
  if v_mode not in ('fixed','from','quote') then v_mode:='fixed'; end if;
  if v_mode='fixed' then
   if jsonb_typeof(v_public_product->'price_direct')='number' then v_price:=(v_public_product->>'price_direct')::numeric; end if;
   if v_price is null or v_price<0 then v_price:=null;v_mode:='quote';end if;
  end if;
  if v_requested->>'price_mode' is distinct from v_mode or v_requested->'unit_price' is distinct from coalesce(to_jsonb(v_price),'null'::jsonb) then
   raise exception 'O preço do catálogo mudou. Atualiza o artigo e revê a encomenda.';
  end if;
  v_requested:=jsonb_build_object('version',1,'quantity',v_quantity,'colors',v_colors,'fragrance',v_fragrance,'price_mode',v_mode,'unit_price',v_price);
  if v_multi then
   v_lines:=v_lines||jsonb_build_array(v_requested||jsonb_build_object('product_ref',v_code));
   v_products:=v_products||jsonb_build_array(v_code||' — '||coalesce(v_public_product->>'name',v_code));
   v_total:=v_total+v_quantity::int;
  end if;
  end loop;
  if v_multi then
   v_requested:=jsonb_build_object('version',2,'items',v_lines);
   v_quantity:=v_total; v_code:='';
  end if;
 end if;
 -- Encerramento do Catálogo impede novas encomendas; não consulta o estado da Loja.
 -- Uma repetição de um pedido já recebido mantém a referência original.
 if v_kind='order' and exists (
  select 1 from public.store_settings
  where key='catalog_status'
    and (lower(btrim(coalesce(value->>'mode','open')))='closed'
         or value->'enabled'='false'::jsonb)
 ) then raise exception 'Catálogo temporariamente fechado a novas encomendas'; end if;
 v_delivery_text:=coalesce(p_payload->>'delivery_date','');
 if v_delivery_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Indica a data pretendida de entrega'; end if;
 begin v_delivery:=v_delivery_text::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Data pretendida inválida'; end;
 -- Antecedência em dias de calendário de Lisboa, pela soma de unidades já validada.
 if v_delivery < (now() at time zone 'Europe/Lisbon')::date + (case when v_total<=4 then 2 when v_total<=10 then 6 else 7 end)
 then raise exception 'A data pretendida não respeita a antecedência mínima da encomenda (% artigos: % dias)',v_total,(case when v_total<=4 then 2 when v_total<=10 then 6 else 7 end); end if;
 if exists(select 1 from public.artessencia_shop_event_requests
   where user_id=v_owner and phone=v_phone and created_at>now()-interval '90 seconds')
 then raise exception 'Já recebemos um pedido deste contacto. Aguarda antes de enviar outro.'; end if;
 if (select count(*) from public.artessencia_shop_event_requests
   where user_id=v_owner and phone=v_phone and created_at>now()-interval '15 minutes')>=3
 then raise exception 'Demasiados pedidos num curto período.'; end if;
 if (select count(*) from public.artessencia_shop_event_requests
   where user_id=v_owner and phone=v_phone and created_at>now()-interval '24 hours')>=8
 then raise exception 'Limite diário de pedidos atingido.'; end if;
 v_personalization := pg_catalog.jsonb_build_object(
   'source','catalog','request_kind','catalog_contact','intent',v_kind,
   'product_ref',nullif(v_code,''),'client_request_id',v_token,
   'privacy_consent',true,'requested_delivery_date',v_delivery,'submissionFingerprint',v_fingerprint
 );
 if v_requested is not null then v_personalization:=v_personalization||jsonb_build_object('requested_order',v_requested); end if;
 insert into public.artessencia_shop_event_requests (
  user_id,customer_name,phone,email,event_type,event_date,unidade_qty,
  products,personalization,notes,status,created_at,updated_at
 ) values (
  v_owner,v_name,v_phone,nullif(v_email,''),
  case v_kind when 'order' then 'Interesse em encomendar'
  when 'favorites' then 'Informação sobre favoritos'
  else 'Pedido de informação' end,
  v_delivery,v_quantity::integer,v_products,v_personalization,v_message,'new',now(),now()
 ) returning request_id into v_id;
 if v_promo<>'' then
  begin
   v_application:=ae_promo_private.reserve_catalog_money_v1(v_owner,v_id,v_promo,v_phone,v_lines);
  exception when sqlstate 'P0001' then
   -- Hide campaign/customer/budget details from unauthenticated callers.
   raise exception 'Código promocional indisponível para esta encomenda';
  end;
  update public.artessencia_shop_event_requests set personalization=personalization||jsonb_build_object('catalogPromotion',jsonb_build_object('code',v_promo,'subtotal',v_application->'subtotal','discount',v_application->'discount','total',v_application->'total','state','reserved')||jsonb_strip_nulls(jsonb_build_object('benefit',v_application->'benefit'))) where user_id=v_owner and request_id=v_id;
  if not found then raise exception 'Não foi possível registar a promoção';end if;
 end if;
 return v_id;
end;
$function$
;
revoke all on function public.catalog_submit_order_v2(jsonb) from public,authenticated;
grant execute on function public.catalog_submit_order_v2(jsonb) to anon,service_role;

CREATE OR REPLACE FUNCTION public.artessencia_confirm_catalog_order_v1(p_request uuid, p_order jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid();
 r public.artessencia_shop_event_requests%rowtype;
 o public.artessencia_v1_orders%rowtype;
 rid uuid;
 item jsonb;
 amount numeric:=0;
 delivery_date date;
 product_ref text;
 matched boolean:=false;
 payload jsonb; promo_application jsonb;
 line_index integer; original jsonb; requested jsonb; expected_colors text;
begin
 if u is null then raise exception 'Inicia sessão para confirmar a encomenda.'; end if;
 if not exists(select 1 from public.store_owner where user_id=u and active) then raise exception 'Acesso reservado ao proprietário.';end if;
 select * into r from public.artessencia_shop_event_requests
 where user_id=u and request_id=p_request and personalization->>'request_kind'='catalog_contact'
 and personalization->>'intent'='order' for update;
 if not found then raise exception 'Pedido de encomenda não encontrado.'; end if;
 select * into o from public.artessencia_v1_orders
 where user_id=u and data->>'sourceCatalogRequestId'=p_request::text;
 if found then return jsonb_build_object('order',o.data||jsonb_build_object('_rid',o.id),'reused',true); end if;
 if r.status not in ('new','reviewing') or nullif(r.personalization->>'linked_order_id','') is not null
 then raise exception 'Pedido indisponível para confirmação.'; end if;
 if jsonb_typeof(p_order) is distinct from 'object' or octet_length(p_order::text)>100000
 or coalesce(p_order->>'id','') !~ '^AS-[0-9]{4}-[0-9]{4,}$'
 or coalesce(p_order->>'delivery','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or coalesce(p_order->>'payment','') not in ('Dinheiro','MB Way','Transferência','Outro')
 or jsonb_typeof(p_order->'items') is distinct from 'array' then raise exception 'Revê os dados da encomenda.';end if;
 if jsonb_array_length(p_order->'items') not between 1 and 100 then raise exception 'Indica os produtos.';end if;
 delivery_date:=(p_order->>'delivery')::date;
 if delivery_date<current_date then raise exception 'Data de entrega anterior a hoje.';end if;
 product_ref:=nullif(r.personalization->>'product_ref','');
 for item in select value from jsonb_array_elements(p_order->'items') loop
 if jsonb_typeof(item) is distinct from 'object' or nullif(item->>'code','') is null
 or nullif(item->>'name','') is null or jsonb_typeof(item->'qty') is distinct from 'number'
 or jsonb_typeof(item->'price') is distinct from 'number' then raise exception 'Linha de produto inválida.';end if;
 if (item->>'qty')::numeric not between 1 and 10000 or (item->>'qty')::numeric<>trunc((item->>'qty')::numeric)
 or (item->>'price')::numeric not between 0 and 100000 then raise exception 'Quantidade ou preço inválido.';end if;
 if upper(item->>'code')=upper(product_ref) then matched:=true;end if;
 amount:=amount+(item->>'qty')::numeric*(item->>'price')::numeric;
 end loop;
 if product_ref is not null and not matched then raise exception 'O artigo original deve constar da encomenda.';end if;
 requested:=r.personalization->'requested_order';
 if requested->'version' in ('1'::jsonb,'2'::jsonb) then
  if jsonb_array_length(p_order->'items')<>(case when requested->'version'='2'::jsonb then jsonb_array_length(requested->'items') else 1 end)
  then raise exception 'Confirma todas as linhas do pedido original.';end if;
  for line_index in 0..jsonb_array_length(p_order->'items')-1 loop
   original:=case when requested->'version'='2'::jsonb then requested->'items'->line_index else requested end;
   item:=p_order->'items'->line_index;
  select coalesce(string_agg(value,', ' order by ord),'') into expected_colors from jsonb_array_elements_text(original->'colors') with ordinality as c(value,ord);
  if upper(item->>'code') is distinct from upper(coalesce(original->>'product_ref',product_ref))
    or item->'qty' is distinct from original->'quantity'
    or (expected_colors<>'' and coalesce(item->>'color','')<>expected_colors)
    or (coalesce(original->>'fragrance','')<>'' and coalesce(item->>'fragrance','')<>original->>'fragrance')
    or (original->>'price_mode'='fixed' and item->'price' is distinct from original->'unit_price')
  then raise exception 'Os dados da confirmação divergem do pedido original. Contacta o cliente.';end if;
  end loop;
 end if;
 amount:=round(amount,2);
 rid:=gen_random_uuid();
 payload:=jsonb_build_object('_rid',rid,'id',p_order->>'id','client',r.customer_name,'contact',coalesce(r.phone,''),'email',coalesce(r.email,''),
 'created',current_date,'delivery',delivery_date,'payment',p_order->>'payment','status','Confirmada',
 'source','catalog_contact','sourceCatalogRequestId',p_request,'notes',left(coalesce(p_order->>'notes',''),4000),
 'requestedCatalogOrder',requested,'items',p_order->'items','subtotal',amount,'total',amount,'discountTotal',0,'paid',0,
 'box','','boxes',0,'boxCostSnapshot',0,'paymentHistory','[]'::jsonb);
 insert into public.artessencia_v1_orders(id,user_id,client_id,status,order_date,due_at,subtotal,total,notes,data)
 values(rid,u,null,'Confirmada',current_date,(delivery_date::text||'T12:00:00Z')::timestamptz,amount,amount,payload->>'notes',payload)
 returning * into o;
 -- Existing authenticated owner check remains mandatory; the private helper is not publicly executable.
 promo_application:=ae_promo_private.transfer_catalog_money_v1(p_request,o.id);
 if (r.personalization ? 'catalogPromotion') and promo_application is null then raise exception 'Reserva promocional em falta';end if;
 if promo_application is not null then
  select * into strict o from public.artessencia_v1_orders where user_id=u and id=rid;
 end if;
 update public.artessencia_shop_event_requests set status='converted',updated_at=now(),
 personalization=personalization||jsonb_build_object('linked_order_id',o.data->>'id','linked_order_rid',o.id)||case when promo_application is not null then jsonb_build_object('catalogPromotion',coalesce(personalization->'catalogPromotion','{}'::jsonb)||jsonb_build_object('state','transferred')) else '{}'::jsonb end
 where user_id=u and request_id=p_request;
 if not found then raise exception 'Não foi possível associar o pedido.';end if;
 return jsonb_build_object('order',o.data,'reused',false);
end;
$function$
;
revoke all on function public.artessencia_confirm_catalog_order_v1(uuid,jsonb) from public,anon;
grant execute on function public.artessencia_confirm_catalog_order_v1(uuid,jsonb) to authenticated,service_role;

-- Source: sql/catalog-promo-request-guard-REVIEW_ONLY.sql | blob e63a1997b33d8b1746e7f006cb324de1980952e6
-- REVIEW ONLY. Integrate with existing owner-authenticated direct status updates.
-- No public RPC or direct table permission added.
create or replace function ae_promo_private.guard_catalog_money_request_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare r public.ae_promo_codes_v1%rowtype;
begin
 select * into r from public.ae_promo_codes_v1
 where user_id=old.user_id and application->>'requestId'=old.request_id::text
 and application->>'reservationKind' in ('catalog_request','catalog_order')
 and state in ('reserved','used');
 if not found then
  if tg_op='DELETE' then return old;end if;
  return new;
 end if;
 if tg_op='DELETE' then raise exception 'PROMO_REQUEST_HISTORY_PROTECTED';end if;
 if new.user_id is distinct from old.user_id or new.request_id is distinct from old.request_id then raise exception 'PROMO_REQUEST_LINK_PROTECTED';end if;
 if new.status is not distinct from old.status then return new;end if;
 if auth.uid() is distinct from old.user_id then raise exception 'AUTH_REQUIRED';end if;
 if old.status in ('new','reviewing') and new.status='dismissed' then
  if r.application->>'reservationKind' is distinct from 'catalog_request' or r.redemption_order_id is not null or r.state is distinct from 'reserved' then raise exception 'PROMO_RESERVATION_INVALID';end if;
  if not ae_promo_private.release_catalog_money_v1(old.request_id) then raise exception 'PROMO_RELEASE_FAILED';end if;
  new.personalization:=coalesce(new.personalization,'{}'::jsonb)||jsonb_build_object('catalogPromotion',coalesce(old.personalization->'catalogPromotion','{}'::jsonb)||jsonb_build_object('state','released'));
  return new;
 end if;
 if old.status in ('new','reviewing') and new.status='converted' then
  if r.application->>'reservationKind' is distinct from 'catalog_order' or r.redemption_order_id is null or new.personalization->>'linked_order_rid' is distinct from r.redemption_order_id then raise exception 'PROMO_TRANSFER_REQUIRED';end if;
  return new;
 end if;
 if old.status in ('new','reviewing') and new.status in ('new','reviewing') and r.application->>'reservationKind'='catalog_request' then return new;end if;
 raise exception 'PROMO_REQUEST_STATUS_PROTECTED';
end $$;
revoke all on function ae_promo_private.guard_catalog_money_request_v1() from public,anon,authenticated,service_role;
drop trigger if exists ae_catalog_money_request_guard_v1 on public.artessencia_shop_event_requests;
create trigger ae_catalog_money_request_guard_v1
before update or delete on public.artessencia_shop_event_requests
for each row execute function ae_promo_private.guard_catalog_money_request_v1();

-- Source: sql/catalog-promo-quote-response-REVIEW_ONLY.sql | blob b16cc286704f27560ada18c4b299a07e19fedb28
-- REVIEW ONLY. Load after all four candidate SQL files. Do not publish without abuse controls.
-- Reuse the same private calculation in quote mode; it is not directly executable by client roles.
-- CANDIDATE ONLY: private reservation primitive for fixed-price monetary benefits.
-- Never expose directly to browser; caller must use server-validated canonical request lines.
-- This is not a complete migration: conversion and release must be implemented before wiring.
create or replace function ae_promo_private.reserve_catalog_money_v1(
 p_owner uuid,p_request uuid,p_code text,p_phone text,p_lines jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ae_promo_campaigns_v1%rowtype;
 r public.ae_promo_codes_v1%rowtype; q public.artessencia_shop_event_requests%rowtype;
 line jsonb; k text; client text; sub numeric:=0; eligible numeric:=0;
 amount numeric; discount numeric; exposure numeric; v jsonb; result jsonb;
 gift jsonb; benefit jsonb; gift_line jsonb; custom_benefit jsonb; units integer;
 today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
 -- Serialize all code choices for the same request; then acquire the same campaign/code locks as checkout_v2.
 if p_request is not null then
  select * into q from public.artessencia_shop_event_requests where user_id=p_owner and request_id=p_request for update;
  if not found or q.status not in ('new','reviewing') then raise exception 'PROMO_REQUEST_UNAVAILABLE';end if;
 end if;
 k:=upper(btrim(coalesce(p_code,'')));
 if length(k) not between 1 and 100 then raise exception 'PROMO_UNAVAILABLE';end if;
 client:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
 if left(client,2)='00' then client:=substr(client,3);end if;
 if length(client)=9 then client:='351'||client;end if;
 if length(client) not between 9 and 15 then raise exception 'PROMO_CONTACT_REQUIRED';end if;
 client:='PHONE:'||client;
 select campaign_id into c.id from public.ae_promo_codes_v1 where code=k and user_id=p_owner;
 select * into c from public.ae_promo_campaigns_v1 where id=c.id and user_id=p_owner for update;
 if not found then raise exception 'PROMO_UNAVAILABLE';end if;
 select * into r from public.ae_promo_codes_v1 where code=k and user_id=p_owner and campaign_id=c.id for update;
 if not found then raise exception 'PROMO_UNAVAILABLE';end if;
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'PROMO_LINES_INVALID';end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then raise exception 'PROMO_LINES_INVALID';end if;
 -- Snapshot contains only canonical, server-validated lines. Replay must match exactly.
 if r.state='reserved' and r.application->>'reservationKind'='catalog_request' and r.application->>'requestId'=p_request::text then
  if r.customer_id is distinct from client or r.application->'requestLines' is distinct from p_lines then raise exception 'PROMO_REPLAY_CONFLICT';end if;
  return r.application;
 end if;
 if exists(select 1 from public.ae_promo_codes_v1 z where z.user_id=p_owner and z.state='reserved' and z.application->>'reservationKind'='catalog_request' and z.application->>'requestId'=p_request::text) then raise exception 'PROMO_REQUEST_ALREADY_RESERVED';end if;
 if r.state not in ('generated','printed','delivered') or c.data->>'start' is null or c.data->>'end' is null or c.data->>'state' is distinct from 'active' or today<(c.data->>'start')::date or today>(c.data->>'end')::date or today>r.expires then raise exception 'PROMO_UNAVAILABLE';end if;
 if coalesce((c.data->>'perCustomer')::int,1)>0 and (select count(*) from public.ae_promo_codes_v1 z where z.user_id=p_owner and z.campaign_id=c.id and z.customer_id=client and z.state in ('reserved','used'))>=coalesce((c.data->>'perCustomer')::int,1) then raise exception 'PROMO_CUSTOMER_LIMIT';end if;
 for line in select value from jsonb_array_elements(p_lines) loop
  if jsonb_typeof(line) is distinct from 'object' or line->>'price_mode' is distinct from 'fixed' or nullif(line->>'product_ref','') is null or jsonb_typeof(line->'quantity') is distinct from 'number' or jsonb_typeof(line->'unit_price') is distinct from 'number' then raise exception 'PROMO_PRICE_PENDING';end if;
  if (line->>'quantity')::numeric not between 1 and 9999 or trunc((line->>'quantity')::numeric)<>(line->>'quantity')::numeric or (line->>'unit_price')::numeric not between 0 and 100000 then raise exception 'PROMO_LINES_INVALID';end if;
  amount:=round((line->>'quantity')::numeric*(line->>'unit_price')::numeric,2);sub:=sub+amount;
  if coalesce(jsonb_array_length(c.data->'eligibleProducts'),0)=0 or c.data->'eligibleProducts' ? (line->>'product_ref') then eligible:=eligible+amount;end if;
 end loop;
 if sub<coalesce((c.data->>'minimumCents')::numeric,0)/100 or eligible<=0 then raise exception 'PROMO_ORDER_NOT_ELIGIBLE';end if;
 v:=r.prize;
 case v->>'kind'
 when 'percent','fixed','voucher' then
  if jsonb_typeof(v->'value') is distinct from 'number' or (v->>'value')::numeric<=0 then raise exception 'PROMO_UNAVAILABLE';end if;
  discount:=least(eligible,case when v->>'kind'='percent' then round(eligible*(v->>'value')::numeric/10000,2) else (v->>'value')::numeric/100 end);
  if discount<=0 then raise exception 'PROMO_ORDER_NOT_ELIGIBLE';end if;
 when 'product','products' then
  begin
   select data into strict gift from public.artessencia_v1_products where user_id=p_owner and data->>'code'=v->>'productCode';
  exception when no_data_found or too_many_rows then raise exception 'PROMO_GIFT_UNAVAILABLE';end;
  units:=coalesce((v->>'units')::integer,1);
  if units not between 1 and 100 or gift->'active'='false'::jsonb or gift->'archivedV1803'='true'::jsonb or nullif(btrim(gift->>'name'),'') is null then raise exception 'PROMO_GIFT_UNAVAILABLE';end if;
  discount:=0;
  benefit:=jsonb_build_object('kind','product','label',gift->>'name','units',units,'variant',coalesce(v->>'variant',''));
  gift_line:=jsonb_build_object('code',gift->>'code','name',gift->>'name','type','product','qty',units,'price',0,'cost',(v->>'costCents')::numeric/100/units,'variant',v->>'variant','promoGiftCode',r.code,'promoCostEstimate',true,'costBreakdownSnapshotV1769',v->'costSnapshot','readyStockTracked',false,'directSaleOptionsV19158',coalesce(v->'options','{}'::jsonb));
 when 'custom' then
  if nullif(btrim(v->>'label'),'') is null then raise exception 'PROMO_UNAVAILABLE';end if;
  discount:=0;
  benefit:=jsonb_build_object('kind','custom','label',v->>'label');
  custom_benefit:=jsonb_build_object('label',v->>'label','instructions',coalesce(v->>'instructions',v->>'variant',''),'status','pending');
 else
  -- Os portes dependem do serviço de entrega acordado no Backoffice.
  raise exception 'PROMO_ORDER_NOT_ELIGIBLE';
 end case;
 select coalesce(sum(coalesce((z.application->>'discount')::numeric,0)+coalesce((z.prize->>'costCents')::numeric,0)/100),0) into exposure from public.ae_promo_codes_v1 z where z.user_id=p_owner and z.campaign_id=c.id and z.state in ('reserved','used');
 if c.data->>'budgetCents' is null or exposure+discount+coalesce((v->>'costCents')::numeric,0)/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'PROMO_BUDGET_EXCEEDED';end if;
 result:=jsonb_build_object('reservationKind','catalog_request','requestId',p_request,'requestLines',p_lines,'previousState',r.state,'previousCustomer',r.customer_id,'code',r.code,'campaignId',c.id,'subtotal',sub,'discount',discount,'total',sub-discount)||jsonb_strip_nulls(jsonb_build_object('benefit',benefit,'giftLine',gift_line,'customBenefit',custom_benefit));
 -- Null request is a private quote: no reservation, event, or budget mutation.
 if p_request is null then return result;end if;
 update public.ae_promo_codes_v1 set state='reserved',redemption_order_id=null,customer_id=client,application=result,updated_at=now() where code=r.code and user_id=p_owner;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(p_owner,r.code,c.id,'reserved',p_owner,jsonb_build_object('reservationKind','catalog_request','requestId',p_request,'actor','public_catalog'));
 return result;
end $$;
revoke all on function ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;

create or replace function public.catalog_quote_promo_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_owner uuid; v_phone text; v_promo text; v_application jsonb;
 v_kind text:='order'; v_multi boolean:=true; v_code text; v_requested jsonb;
 v_public_product jsonb; v_quantity numeric; v_colors jsonb; v_fragrance text;
 v_mode text; v_price numeric; v_color jsonb; v_lines jsonb:='[]'; v_source jsonb;
 v_catalog jsonb; v_total integer:=0; v_products jsonb:='[]';
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>64000
 or jsonb_typeof(p_payload->'promo_code') is distinct from 'string'
 or jsonb_typeof(p_payload#>'{requested_order,items}') is distinct from 'array'
 or p_payload#>'{requested_order,version}' is distinct from '2'::jsonb then raise exception 'Código promocional indisponível para esta encomenda';end if;
 if jsonb_array_length(p_payload#>'{requested_order,items}') not between 1 and 50 then raise exception 'Código promocional indisponível para esta encomenda';end if;
 v_phone:=regexp_replace(coalesce(p_payload->>'phone',''),'[^0-9+]','','g');
 v_promo:=upper(btrim(p_payload->>'promo_code'));
 if v_phone !~ '^\+?[0-9]{9,15}$' or length(v_promo) not between 1 and 100 then raise exception 'Código promocional indisponível para esta encomenda';end if;
 select user_id into v_owner from public.store_owner where active is true order by created_at limit 1;
 if v_owner is null or exists(select 1 from public.store_settings where key='catalog_status' and (lower(btrim(coalesce(value->>'mode','open')))='closed' or value->'enabled'='false'::jsonb)) then raise exception 'Código promocional indisponível para esta encomenda';end if;
   v_catalog:=public.store_public_catalog_v1()->'products';
  for v_source in select value from jsonb_array_elements(case when v_multi then p_payload#>'{requested_order,items}' else jsonb_build_array(p_payload->'requested_order') end) loop
  v_price:=null;
  v_requested:=v_source;
  if v_multi then v_code:=upper(btrim(coalesce(v_source->>'product_ref','')));end if;
  if v_kind<>'order' or v_code='' or jsonb_typeof(v_requested) is distinct from 'object' or v_requested->'version' is distinct from '1'::jsonb
    or jsonb_typeof(v_requested->'quantity') is distinct from 'number'
    or jsonb_typeof(v_requested->'colors') is distinct from 'array'
    or jsonb_typeof(v_requested->'fragrance') is distinct from 'string' then raise exception 'Dados de encomenda inválidos'; end if;
  v_quantity:=(v_requested->>'quantity')::numeric;
  if v_quantity not between 1 and 9999 or trunc(v_quantity)<>v_quantity then raise exception 'Quantidade inválida'; end if;
  select value into v_public_product from jsonb_array_elements(v_catalog) where upper(value->>'code')=v_code limit 1;
  if v_public_product is null then raise exception 'Artigo indisponível no catálogo'; end if;
  v_colors:=v_requested->'colors'; v_fragrance:=v_requested->>'fragrance';
  if jsonb_array_length(v_colors)>coalesce((v_public_product#>>'{personalization,colors,max}')::int,0)
    or length(v_fragrance)>200 then raise exception 'Personalização inválida'; end if;
  for v_color in select value from jsonb_array_elements(v_colors) loop
   if jsonb_typeof(v_color)<>'string' or not exists(select 1 from jsonb_array_elements(coalesce(v_public_product#>'{personalization,colors,palette}','[]'::jsonb)) c where c->'name'=v_color)
   then raise exception 'Cor indisponível'; end if;
  end loop;
  if jsonb_array_length(v_colors)<>(select count(distinct value) from jsonb_array_elements(v_colors)) then raise exception 'Cores repetidas'; end if;
  if v_fragrance<>'' and (coalesce(v_public_product#>>'{personalization,fragrance,enabled}','false')<>'true'
    or not (coalesce(v_public_product#>'{personalization,fragrance,options}','[]'::jsonb) ? v_fragrance)) then raise exception 'Fragrância indisponível'; end if;
  v_mode:=coalesce(v_public_product#>>'{personalization,pricing,mode}','fixed');
  if v_mode not in ('fixed','from','quote') then v_mode:='fixed'; end if;
  if v_mode='fixed' then
   if jsonb_typeof(v_public_product->'price_direct')='number' then v_price:=(v_public_product->>'price_direct')::numeric; end if;
   if v_price is null or v_price<0 then v_price:=null;v_mode:='quote';end if;
  end if;
  if v_requested->>'price_mode' is distinct from v_mode or v_requested->'unit_price' is distinct from coalesce(to_jsonb(v_price),'null'::jsonb) then
   raise exception 'O preço do catálogo mudou. Atualiza o artigo e revê a encomenda.';
  end if;
  v_requested:=jsonb_build_object('version',1,'quantity',v_quantity,'colors',v_colors,'fragrance',v_fragrance,'price_mode',v_mode,'unit_price',v_price);
  if v_multi then
   v_lines:=v_lines||jsonb_build_array(v_requested||jsonb_build_object('product_ref',v_code));
   v_products:=v_products||jsonb_build_array(v_code||' — '||coalesce(v_public_product->>'name',v_code));
   v_total:=v_total+v_quantity::int;
  end if;
  end loop;

 v_application:=ae_promo_private.reserve_catalog_money_v1(v_owner,null,v_promo,v_phone,v_lines);
 return jsonb_build_object('code',v_promo,'subtotal',v_application->'subtotal','discount',v_application->'discount','total',v_application->'total','reserved',false)||jsonb_strip_nulls(jsonb_build_object('benefit',v_application->'benefit'));
exception when sqlstate 'P0001' then raise exception 'Código promocional indisponível para esta encomenda';
end $$;
revoke all on function public.catalog_quote_promo_v1(jsonb) from public,anon,authenticated,service_role;
-- Candidate intentionally not executable by anonymous users until rate limiting is installed and tested.

create or replace function public.catalog_submit_promo_order_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_promotion jsonb; v_code text; v_owner uuid;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_payload->'promo_code') is distinct from 'string' then raise exception 'Código promocional indisponível para esta encomenda';end if;
 v_code:=upper(btrim(p_payload->>'promo_code'));
 if length(v_code) not between 1 and 100 then raise exception 'Código promocional indisponível para esta encomenda';end if;
 select user_id into v_owner from public.store_owner where active is true order by created_at limit 1;
 v_id:=public.catalog_submit_order_v2(p_payload);
 select personalization->'catalogPromotion' into v_promotion from public.artessencia_shop_event_requests where user_id=v_owner and request_id=v_id and personalization->>'client_request_id'=p_payload->>'client_request_id';
 if v_promotion->>'code' is distinct from v_code then raise exception 'Código promocional indisponível para esta encomenda';end if;
 -- Expected monetary quote must match if supplied; mismatch rolls back submission and reservation.
 if p_payload ? 'expected_discount' and p_payload->'expected_discount' is distinct from v_promotion->'discount' then raise exception 'O desconto foi alterado. Valida novamente o código.';end if;
 if (p_payload->'expected_benefit') is distinct from (v_promotion->'benefit') then raise exception 'O desconto foi alterado. Valida novamente o código.';end if;
 return jsonb_build_object('request_id',v_id,'promotion',jsonb_build_object('code',v_code,'subtotal',v_promotion->'subtotal','discount',v_promotion->'discount','total',v_promotion->'total')||jsonb_strip_nulls(jsonb_build_object('benefit',v_promotion->'benefit')));
end $$;
revoke all on function public.catalog_submit_promo_order_v1(jsonb) from public,anon,authenticated,service_role;
-- Keep disabled until integrated tests, role checks and abuse controls pass.

-- Source: sql/catalog-promo-rate-limit-REVIEW_ONLY.sql | blob ca0fcdd58e0aea7ed31ba7111617195fd0d8f455
-- REVIEW ONLY. Load after candidate reservation, RPC integration and quote-response SQL.
-- Fixed-window counters shared by quote and submit. Failed attempts commit as JSON errors,
-- while a failed order/reservation is rolled back in an inner exception block.
create table ae_promo_private.catalog_promo_attempts_v1 (
 bucket text not null, window_start timestamptz not null, attempts integer not null check(attempts>0),
 primary key(bucket,window_start)
);
alter table ae_promo_private.catalog_promo_attempts_v1 enable row level security;
revoke all on ae_promo_private.catalog_promo_attempts_v1 from public,anon,authenticated,service_role;

create or replace function ae_promo_private.catalog_promo_allow_v1(p_phone text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare w timestamptz:=date_bin(interval '10 minutes',clock_timestamp(),'2000-01-01 00:00:00+00'::timestamptz); n int; k text; phone text;
begin
 -- Serialize the global bucket first; no dependence on client-supplied IP headers.
 insert into ae_promo_private.catalog_promo_attempts_v1 as a values('global',w,1)
 on conflict(bucket,window_start) do update set attempts=least(a.attempts+1,121) returning attempts into n;
 if n>120 then return false;end if;
 delete from ae_promo_private.catalog_promo_attempts_v1 where window_start<w-interval '24 hours';
 phone:=regexp_replace(coalesce(left(p_phone,64),''),'[^0-9]','','g');
 if left(phone,2)='00' then phone:=substr(phone,3);end if;
 if length(phone)=9 then phone:='351'||phone;end if;
 if length(phone) not between 9 and 15 then return false;end if;
 k:='phone:'||encode(sha256(convert_to(phone,'UTF8')),'hex');
 insert into ae_promo_private.catalog_promo_attempts_v1 as a values(k,w,1)
 on conflict(bucket,window_start) do update set attempts=least(a.attempts+1,11) returning attempts into n;
 return n<=10;
end $$;
revoke all on function ae_promo_private.catalog_promo_allow_v1(text) from public,anon,authenticated,service_role;

-- Move the old entry point into private schema. Old public clients retain UUID response
-- for ordinary orders, but cannot bypass promotional wrappers by adding a code.
alter function public.catalog_submit_order_v2(jsonb) set schema ae_promo_private;
alter function ae_promo_private.catalog_submit_order_v2(jsonb) rename to catalog_submit_order_core_v2;
revoke all on function ae_promo_private.catalog_submit_order_core_v2(jsonb) from public,anon,authenticated,service_role;
create function public.catalog_submit_order_v2(p_payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if coalesce(btrim(p_payload->>'promo_code'),'')<>'' then raise exception 'Utiliza a validação promocional do Catálogo';end if;
 return ae_promo_private.catalog_submit_order_core_v2(p_payload);
end $$;
revoke all on function public.catalog_submit_order_v2(jsonb) from public,authenticated;
grant execute on function public.catalog_submit_order_v2(jsonb) to anon,service_role;

alter function public.catalog_quote_promo_v1(jsonb) set schema ae_promo_private;
alter function ae_promo_private.catalog_quote_promo_v1(jsonb) rename to catalog_quote_core_v1;
revoke all on function ae_promo_private.catalog_quote_core_v1(jsonb) from public,anon,authenticated,service_role;
create or replace function ae_promo_private.submit_promo_core_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_promotion jsonb; v_code text; v_owner uuid;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_payload->'promo_code') is distinct from 'string' then raise exception 'Código promocional indisponível para esta encomenda';end if;
 v_code:=upper(btrim(p_payload->>'promo_code'));
 if length(v_code) not between 1 and 100 then raise exception 'Código promocional indisponível para esta encomenda';end if;
 select user_id into v_owner from public.store_owner where active is true order by created_at limit 1;
 v_id:=ae_promo_private.catalog_submit_order_core_v2(p_payload);
 select personalization->'catalogPromotion' into v_promotion from public.artessencia_shop_event_requests where user_id=v_owner and request_id=v_id and personalization->>'client_request_id'=p_payload->>'client_request_id';
 if v_promotion->>'code' is distinct from v_code then raise exception 'Código promocional indisponível para esta encomenda';end if;
 -- Expected monetary quote must match if supplied; mismatch rolls back submission and reservation.
 if jsonb_typeof(p_payload->'expected_discount') is distinct from 'number' or p_payload->'expected_discount' is distinct from v_promotion->'discount' then raise exception 'O desconto foi alterado. Valida novamente o código.';end if;
 if (p_payload->'expected_benefit') is distinct from (v_promotion->'benefit') then raise exception 'O desconto foi alterado. Valida novamente o código.';end if;
 return jsonb_build_object('request_id',v_id,'promotion',jsonb_build_object('code',v_code,'subtotal',v_promotion->'subtotal','discount',v_promotion->'discount','total',v_promotion->'total')||jsonb_strip_nulls(jsonb_build_object('benefit',v_promotion->'benefit')));
end $$;

revoke all on function ae_promo_private.submit_promo_core_v1(jsonb) from public,anon,authenticated,service_role;
create or replace function public.catalog_quote_promo_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not ae_promo_private.catalog_promo_allow_v1(p_payload->>'phone') then return jsonb_build_object('error','PROMO_RATE_LIMIT');end if;
 begin
  return ae_promo_private.catalog_quote_core_v1(p_payload);
 exception when sqlstate 'P0001' then return jsonb_build_object('error','PROMO_REJECTED');
 end;
end $$;
create or replace function public.catalog_submit_promo_order_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not ae_promo_private.catalog_promo_allow_v1(p_payload->>'phone') then return jsonb_build_object('error','PROMO_RATE_LIMIT');end if;
 begin
  return ae_promo_private.submit_promo_core_v1(p_payload);
 exception when sqlstate 'P0001' then
  return jsonb_build_object('error',case when sqlerrm='O desconto foi alterado. Valida novamente o código.' then 'PROMO_CHANGED' else 'PROMO_REJECTED' end);
 end;
end $$;
-- Keep public promotion entry points closed until tests and release approval.
revoke all on function public.catalog_quote_promo_v1(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.catalog_submit_promo_order_v1(jsonb) from public,anon,authenticated,service_role;

-- Public catalogue entry points only; private primitives remain revoked.
grant execute on function public.catalog_quote_promo_v1(jsonb),public.catalog_submit_promo_order_v1(jsonb) to anon;
