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
