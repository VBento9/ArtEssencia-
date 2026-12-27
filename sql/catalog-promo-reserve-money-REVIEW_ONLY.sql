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
