-- Issue #320 / PR #321: consolidated candidate, NOT approved for deployment.
-- Sources: tested definitions in isolated migrations 20261206003416 through 20261206005238.
-- This is a production delta, not the isolated schema-parity migrations.
-- Existing legacy rewards are retained; no UPDATE/INSERT of customer or campaign data here.
-- Operational gate: an active launch challenge needs an explicitly approved compatible
-- dedicated engine campaign and association before exposing new reward issuance.
-- Existing legacy redemptions remain untouched and are reported separately as unverified.
begin;
set local search_path = public, pg_catalog;
-- Reject unexpected baseline rather than overwrite newer business logic.
do $preflight$
begin
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.checkout_v2(text, uuid, text, jsonb)'))) is distinct from '2e6b6bd62f17184abe7d35d57c93e755' then raise exception 'launch migration baseline mismatch: checkout_v2';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.expire_codes()'))) is distinct from '9d78c616630542e32e978e3c72313e96' then raise exception 'launch migration baseline mismatch: expire_codes';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.guard_order()'))) is distinct from 'a20ff2a711d32c6ef54bbc6de3518856' then raise exception 'launch migration baseline mismatch: guard_order';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.release_catalog_money_v1(uuid)'))) is distinct from '5bbc0c7231380a0640a6dc81420f3c34' then raise exception 'launch migration baseline mismatch: release_catalog_money_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.reserve_catalog_money_v1(uuid, uuid, text, text, jsonb)'))) is distinct from 'c7fcc804951ef40acfeb13d137c03aba' then raise exception 'launch migration baseline mismatch: reserve_catalog_money_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_claim_v1(uuid, text)'))) is distinct from '76db6920e1952d1ee21f8e6ef8716364' then raise exception 'launch migration baseline mismatch: artessencia_catalog_launch_claim_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_progress_v1(uuid, text, integer, text)'))) is distinct from 'b9b07b5c32409a3a5a133b4c3d558fff' then raise exception 'launch migration baseline mismatch: artessencia_catalog_launch_progress_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_stats_admin_v1()'))) is distinct from 'dedde50f3317505d46bd9bfe786a8cee' then raise exception 'launch migration baseline mismatch: artessencia_catalog_launch_stats_admin_v1';end if;
 if to_regprocedure('artessencia_private.check_public_action_rate_v1(text,text,integer,interval)') is null then raise exception 'missing rate limiter';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and ((table_name='artessencia_catalog_launch_config' and column_name='engine_campaign_id') or (table_name='artessencia_catalog_launch_challenges' and column_name='engine_code'))) then raise exception 'launch schema already changed; inspect before applying';end if;
end $preflight$;
alter table public.artessencia_catalog_launch_config add column engine_campaign_id uuid references public.ae_promo_campaigns_v1(id) on delete restrict;
alter table public.artessencia_catalog_launch_challenges add column engine_code text unique references public.ae_promo_codes_v1(code) on delete restrict;
alter table public.artessencia_catalog_launch_challenges add constraint launch_reward_single_source check (promo_id is null or engine_code is null);

CREATE OR REPLACE FUNCTION ae_promo_private.launch_reward_guard_v1(p_prize jsonb, p_client text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if p_prize->>'rewardSource' is distinct from 'catalog_launch' then return;end if;
 if nullif(p_prize->>'assignedCustomerKey','') is null or p_client is distinct from p_prize->>'assignedCustomerKey' then raise exception 'PROMO_CUSTOMER_MISMATCH';end if;
 if nullif(p_prize->>'validUntil','') is null or (p_prize->>'validUntil')::timestamptz<=now() then raise exception 'PROMO_UNAVAILABLE';end if;
 if p_prize->>'kind' not in ('fixed','percent') then raise exception 'PROMO_UNAVAILABLE';end if;
 if p_prize?'maxDiscountCents' and (jsonb_typeof(p_prize->'maxDiscountCents') is distinct from 'number' or (p_prize->>'maxDiscountCents')::numeric<=0) then raise exception 'PROMO_UNAVAILABLE';end if;
end $function$
;
revoke all on function ae_promo_private.launch_reward_guard_v1(jsonb, text) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION ae_promo_private.checkout_v2(p_code text, p_order uuid, p_action text, p_draft jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; o public.artessencia_v1_orders%rowtype; product jsonb; line jsonb; items jsonb; base jsonb; result jsonb; sub numeric:=0; eligible numeric:=0; discount numeric:=0; previous_discount numeric:=0; shipping numeric:=0; extras numeric:=0; base_total numeric:=0; custom_benefit jsonb; amount numeric; units integer; available numeric; state_data jsonb; own_units numeric; client text; used_count integer; today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 select campaign_id into c.id from public.ae_promo_codes_v1 where code=upper(trim(p_code)) and user_id=a;
 select * into c from public.ae_promo_campaigns_v1 where id=c.id and user_id=a for update;
 if not found then raise exception 'CODE_NOT_FOUND';end if;
 select * into r from public.ae_promo_codes_v1 where code=upper(trim(p_code)) and user_id=a for update;
 if p_action not in ('preview','reserve','quote') or p_action is null then raise exception 'INVALID_ACTION';end if;
 if p_action='quote' then
  if jsonb_typeof(p_draft) is distinct from 'object' or p_draft->>'source' is distinct from 'direct_sale' then raise exception 'INVALID_QUOTE_DRAFT';end if;
  o.id:=p_order;o.user_id:=a;o.data:=p_draft;o.total:=(p_draft->>'subtotal')::numeric;o.status:='Pedido';
 else
  if p_draft is not null then raise exception 'DRAFT_NOT_ALLOWED';end if;
  select * into o from public.artessencia_v1_orders where id=p_order and user_id=a for update;
  if not found then raise exception 'ORDER_NOT_FOUND';end if;
 end if;
 if r.redemption_order_id=p_order::text and r.state in ('reserved','used') then return jsonb_build_object('ok',true,'replayed',true,'application',r.application,'order',o.data);end if;
 if r.state not in ('generated','printed','delivered') then raise exception 'CODE_UNAVAILABLE';end if;
 if c.data->>'state'<>'active' or today<(c.data->>'start')::date or today>r.expires then raise exception 'CAMPAIGN_NOT_VALID';end if;
 if p_action='quote' then o.data:=o.data||jsonb_build_object('paid',0,'promoCode','');end if;
 previous_discount:=coalesce((o.data->>'discountTotal')::numeric,0);
 if coalesce(o.status,'') not in ('Pedido','Confirmada','Em produção','Produção','Pronta') or o.data?'campaignPromo' or ((coalesce(o.data->>'promoCode','')<>'' or previous_discount<>0) and c.data->'stackable' is distinct from 'true'::jsonb) then raise exception 'ORDER_PROMOTION_CONFLICT';end if;
 -- An accumulated discount applies to the remaining value; a second campaign code is not allowed.
 if jsonb_typeof(o.data->'items') is distinct from 'array' then raise exception 'ORDER_ITEMS_REQUIRED';end if;
 client:=regexp_replace(coalesce(o.data->>'contact',''),'[^0-9]','','g');
 if left(client,2)='00' then client:=substr(client,3);end if;
 if length(client)=9 then client:='351'||client;end if;
 if client<>'' then client:='PHONE:'||client;else client:=case when coalesce(o.data->>'clientId','')<>'' then 'ID:'||(o.data->>'clientId') else null end;end if;
 perform ae_promo_private.launch_reward_guard_v1(r.prize,client);
 if coalesce((c.data->>'perCustomer')::integer,1)>0 then
  if client is null then raise exception 'CUSTOMER_REQUIRED';end if;
  select count(*) into used_count from public.ae_promo_codes_v1 where user_id=a and campaign_id=c.id and customer_id=client and state in ('reserved','used');
  if used_count>=coalesce((c.data->>'perCustomer')::integer,1) then raise exception 'CUSTOMER_LIMIT';end if;
 end if;
 items:=o.data->'items';
 for line in select value from jsonb_array_elements(items) loop
  if coalesce((line->>'qty')::numeric,0)<=0 or ((line->>'qty')::numeric='NaN'::numeric or (line->>'qty')::numeric>100000) or coalesce((line->>'price')::numeric,-1)<0 or ((line->>'price')::numeric='NaN'::numeric or (line->>'price')::numeric>1000000) then raise exception 'INVALID_ORDER_LINE';end if;
  if p_action='quote' then
   select data into product from public.artessencia_v1_products where user_id=a and data->>'code'=line->>'code';
   if product is null or product->'active'='false'::jsonb or product->'archivedV1803'='true'::jsonb or round((product->>'price')::numeric,2) is distinct from (line->>'price')::numeric or (line->>'qty')::numeric<>trunc((line->>'qty')::numeric) then raise exception 'PRODUCT_CHANGED';end if;
  end if;
  amount:=round((line->>'qty')::numeric*(line->>'price')::numeric,2);sub:=sub+amount;
  if coalesce(jsonb_array_length(c.data->'eligibleProducts'),0)=0 or c.data->'eligibleProducts' ? (line->>'code') then eligible:=eligible+amount;end if;
 end loop;
 if sub<((c.data->>'minimumCents')::numeric/100) or eligible<=0 then raise exception 'ORDER_NOT_ELIGIBLE';end if;
 if o.data->>'source'='online_store' then shipping:=greatest(0,coalesce((o.data->>'fulfillmentFee')::numeric,(o.data->>'deliveryFee')::numeric,0));extras:=greatest(0,coalesce((o.data->>'thematicExtra')::numeric,0));end if;
 base_total:=sub+shipping+extras;
 if previous_discount<0 or previous_discount>base_total or o.total is distinct from base_total-previous_discount or coalesce((o.data->>'total')::numeric,base_total-previous_discount) is distinct from base_total-previous_discount then raise exception 'ORDER_TOTAL_CONFLICT';end if;
 eligible:=least(eligible,greatest(0,sub-previous_discount));
 case r.prize->>'kind'
 when 'percent' then discount:=least(eligible,round(eligible*(r.prize->>'value')::numeric/10000,2));
 when 'fixed' then discount:=least(eligible,(r.prize->>'value')::numeric/100);
 when 'voucher' then discount:=least(eligible,(r.prize->>'value')::numeric/100);
 when 'product','products' then
  if o.data->>'source' is distinct from 'direct_sale' and (o.status='Pronta' or exists(select 1 from public.artessencia_v1_state s cross join lateral jsonb_array_elements(coalesce(s.data->'productionRuns','[]')) run where s.user_id=a and run->'orders' ? (o.data->>'id'))) then raise exception 'OFFER_REQUIRES_UNPRODUCED_ORDER';end if;
  begin
   select data into strict product from public.artessencia_v1_products where user_id=a and data->>'code'=r.prize->>'productCode';
  exception when no_data_found then raise exception 'PRIZE_PRODUCT_UNAVAILABLE';when too_many_rows then raise exception 'AMBIGUOUS_PRIZE_PRODUCT';end;
  if product->'active'='false'::jsonb or product->'archivedV1803'='true'::jsonb then raise exception 'PRIZE_PRODUCT_UNAVAILABLE';end if;
  units:=coalesce((r.prize->>'units')::integer,1);
  if units not between 1 and 100 then raise exception 'INVALID_GIFT_QUANTITY';end if;
  if o.data->>'source'='direct_sale' then
   select data into state_data from public.artessencia_v1_state where user_id=a;
   available:=public.artessencia_ready_balance_v1(state_data,product->>'code');
   select coalesce(sum((x->>'qty')::numeric),0) into own_units from jsonb_array_elements(o.data->'items') x where x->>'code'=product->>'code';
   if available is null or available<units+(case when p_action='quote' then own_units else 0 end) then raise exception 'INSUFFICIENT_READY_GIFT_STOCK';end if;
  end if;
  items:=items||jsonb_build_array(jsonb_build_object('code',product->>'code','name',product->>'name','type','product','qty',units,'price',0,'cost',(r.prize->>'costCents')::numeric/100/units,'variant',r.prize->>'variant','promoGiftCode',r.code,'promoCostEstimate',true,'costBreakdownSnapshotV1769',r.prize->'costSnapshot','readyStockTracked',o.data->>'source'='direct_sale','directSaleOptionsV19158',coalesce(r.prize->'options','{}'::jsonb)));
 when 'shipping' then
  if shipping<=0 then raise exception 'NO_SHIPPING_FEE';end if;discount:=least(shipping,greatest(0,base_total-previous_discount));
 when 'custom' then
  custom_benefit:=jsonb_build_object('label',r.prize->>'label','instructions',coalesce(r.prize->>'instructions',r.prize->>'variant',''),'status',case when o.data->>'source'='direct_sale' and o.data->'promoCustomPrepared'='true'::jsonb then 'prepared' else 'pending' end);

 else raise exception 'INVALID_PRIZE';end case;
 if r.prize->>'rewardSource'='catalog_launch' and r.prize?'maxDiscountCents' then discount:=least(discount,(r.prize->>'maxDiscountCents')::numeric/100);end if;
 if coalesce((o.data->>'paid')::numeric,0)>base_total-previous_discount-discount then raise exception 'PAYMENT_EXCEEDS_DISCOUNTED_TOTAL';end if;
 -- A hard maximum reserves the full economic exposure, including discounts.
 select coalesce(sum(coalesce((application->>'discount')::numeric,0)+coalesce((prize->>'costCents')::numeric/100,0)),0) into amount from public.ae_promo_codes_v1 where campaign_id=c.id and state in ('reserved','used');
 if amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;
 base:=jsonb_build_object('items',o.data->'items','total',base_total-previous_discount,'discountTotal',previous_discount,'subtotal',sub,'promoCode',coalesce(o.data->>'promoCode',''),'promoCodes',coalesce(o.data->'promoCodes','[]'::jsonb));
 result:=jsonb_build_object('code',r.code,'campaignId',c.id,'prize',r.prize,'items',items,'subtotal',sub,'discount',discount,'orderDiscountTotal',previous_discount+discount,'total',base_total-previous_discount-discount,'base',base,'customBenefit',custom_benefit);
 if p_action in ('preview','quote') then return jsonb_build_object('ok',true,'application',result);end if;
 update public.ae_promo_codes_v1 set state='reserved',redemption_order_id=p_order::text,customer_id=client,application=result,updated_at=now() where code=r.code;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,c.id,'reserved',a,jsonb_build_object('orderId',p_order));
 update public.artessencia_v1_orders set total=base_total-previous_discount-discount,data=data||jsonb_build_object('items',items,'subtotal',sub,'discountTotal',previous_discount+discount,'total',base_total-previous_discount-discount,'promoPreviousCode',coalesce(o.data->>'promoCode',''),'promoCodes',case when coalesce(o.data->>'promoCode','')<>'' then jsonb_build_array(o.data->>'promoCode',r.code) else jsonb_build_array(r.code) end,'promoCode',r.code,'campaignPromo',jsonb_build_object('code',r.code,'campaignId',c.id))||case when custom_benefit is not null then jsonb_build_object('promoCustomBenefit',custom_benefit) else '{}'::jsonb end where id=p_order and user_id=a returning data into product;
 return jsonb_build_object('ok',true,'application',result,'order',product);
end $function$
;

CREATE OR REPLACE FUNCTION ae_promo_private.reserve_catalog_money_v1(p_owner uuid, p_request uuid, p_code text, p_phone text, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 perform ae_promo_private.launch_reward_guard_v1(r.prize,client);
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
  if v->>'rewardSource'='catalog_launch' and v?'maxDiscountCents' then discount:=least(discount,(v->>'maxDiscountCents')::numeric/100);end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION ae_promo_private.release_catalog_money_v1(p_request uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 restored:=case when (r.expires<(now() at time zone 'Europe/Lisbon')::date or (r.prize->>'rewardSource'='catalog_launch' and (r.prize->>'validUntil')::timestamptz<=now())) then 'expired' else r.application->>'previousState' end;
 if restored not in ('generated','printed','delivered','expired') or restored is null then raise exception 'PROMO_STATE_INVALID';end if;
 update public.ae_promo_codes_v1 set state=restored,customer_id=r.application->>'previousCustomer',redemption_order_id=null,application=null,updated_at=now() where code=k and user_id=u;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(u,k,cid,'reservation_released',u,jsonb_build_object('requestId',p_request,'reason','catalog_request_cancelled','restoredState',restored));
 return true;
end $function$
;

CREATE OR REPLACE FUNCTION ae_promo_private.guard_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.ae_promo_codes_v1%rowtype; promo_code text; prior jsonb; incurred boolean:=false;
begin
 promo_code:=case when TG_OP='DELETE' then OLD.data#>>'{campaignPromo,code}' else coalesce(OLD.data#>>'{campaignPromo,code}',NEW.data#>>'{campaignPromo,code}') end;
 if promo_code is null then if TG_OP='DELETE' then return OLD;else return NEW;end if;end if;
 select * into r from public.ae_promo_codes_v1 where ae_promo_codes_v1.code=promo_code and user_id=OLD.user_id for update;
 if not found or r.redemption_order_id<>OLD.id::text then raise exception 'PROMOTION_LINK_INVALID';end if;
 if TG_OP='DELETE' then raise exception 'PROMOTION_HISTORY_PROTECTED';end if;
 if NEW.status='Cancelado' and r.state='reserved' then
  incurred:=NEW.data#>>'{promoCustomBenefit,status}'='prepared' or (r.prize->>'kind' in ('product','products') and exists(select 1 from public.artessencia_v1_state s cross join lateral jsonb_array_elements(coalesce(s.data->'productionRuns','[]')) run where s.user_id=r.user_id and run->'orders' ? (OLD.data->>'id')));
  incurred:=coalesce(incurred,false);
 end if;
 if NEW.status='Cancelado' and r.state='reserved' and not incurred then
  prior:=r.application->'base';NEW.total:=(prior->>'total')::numeric;NEW.data:=(NEW.data-'campaignPromo'-'promoCode'-'promoCustomBenefit'-'promoPreviousCode'-'promoCodes')||prior;
  update public.ae_promo_codes_v1 set state=case when r.prize->>'rewardSource'='catalog_launch' and (r.expires<(now() at time zone 'Europe/Lisbon')::date or (r.prize->>'validUntil')::timestamptz<=now()) then 'expired' when origin_order_id is null then 'generated' else 'delivered' end,redemption_order_id=null,application=null,updated_at=now() where ae_promo_codes_v1.code=r.code;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(r.user_id,r.code,r.campaign_id,'reservation_released',coalesce(auth.uid(),r.user_id),jsonb_build_object('orderId',OLD.id,'reason','order_cancelled'));
  return NEW;
 end if;
 if NEW.data#>>'{campaignPromo,code}' is distinct from r.code or NEW.data->'items' is distinct from r.application->'items' or NEW.total is distinct from (r.application->>'total')::numeric or (NEW.data->>'total')::numeric is distinct from NEW.total or (NEW.data->>'discountTotal')::numeric is distinct from coalesce((r.application->>'orderDiscountTotal')::numeric,(r.application->>'discount')::numeric) then raise exception 'PROMOTION_FINANCIAL_SNAPSHOT_CHANGED';end if;
 if NEW.status in ('Pronta','Entregue') and NEW.data#>>'{promoCustomBenefit,status}'='pending' then raise exception 'CUSTOM_BENEFIT_NOT_PREPARED';end if;
 if r.state='reserved' and (incurred or NEW.status in ('Entregue','Concluído') or coalesce((NEW.data->>'paid')::numeric,0)>=NEW.total) then
  update public.ae_promo_codes_v1 set state='used',updated_at=now() where ae_promo_codes_v1.code=r.code;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(r.user_id,r.code,r.campaign_id,'used',coalesce(auth.uid(),r.user_id),jsonb_build_object('orderId',OLD.id,'total',NEW.total,'discount',r.application->'discount','reason',case when incurred then 'cancelled_after_offer_preparation' else 'payment_or_completion' end));
 end if;
 return NEW;
end $function$
;

CREATE OR REPLACE FUNCTION ae_promo_private.expire_codes()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid:=auth.uid(); cid uuid; code_row public.ae_promo_codes_v1%rowtype; n integer:=0;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 for cid in select id from public.ae_promo_campaigns_v1 where user_id=a order by id for update loop
  for code_row in select * from public.ae_promo_codes_v1 where user_id=a and campaign_id=cid and (expires<(now() at time zone 'Europe/Lisbon')::date or (prize->>'rewardSource'='catalog_launch' and (prize->>'validUntil')::timestamptz<=now())) and state in ('generated','printed','delivered') order by code for update loop
   update public.ae_promo_codes_v1 set state='expired',updated_at=clock_timestamp() where code=code_row.code;
   insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,code_row.code,cid,'expired',a,jsonb_build_object('previousState',code_row.state,'expiry',code_row.expires));n:=n+1;
  end loop;
 end loop;
 return jsonb_build_object('expired',n);
end $function$
;

CREATE OR REPLACE FUNCTION ae_promo_private.launch_stats_v1(p_owner uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with cfg as (
 select * from public.artessencia_catalog_launch_config where owner_id=p_owner
), participant as (
 select c.*, e.code current_code,e.state engine_state,e.prize,e.application,e.expires,e.redemption_order_id,
 p.code legacy_code,p.active legacy_active,p.ends_at legacy_ends_at,
 case when e.code is not null then
  case when e.state in ('generated','printed','delivered') and (e.expires<(now() at time zone 'Europe/Lisbon')::date or (e.prize->>'validUntil')::timestamptz<=now()) then 'expired'
       when e.state in ('generated','printed','delivered') then 'available' else e.state end
  when p.id is not null then 'legacy_unverified' else null end as effective_state,
 ev.created_at used_at
 from public.artessencia_catalog_launch_challenges c
 left join public.ae_promo_codes_v1 e on e.code=c.engine_code and e.user_id=c.owner_id
 left join public.artessencia_promo_codes p on p.id=c.promo_id and p.owner_id=c.owner_id
 left join lateral (select x.created_at from public.ae_promo_events_v1 x where x.user_id=c.owner_id and x.code=e.code and x.action='used' order by x.created_at desc,x.id desc limit 1) ev on true
 where c.owner_id=p_owner
), counts as (
 select count(*) started,count(*) filter(where completed_at is not null) completed,
 count(*) filter(where claimed_at is not null) claimed,
 count(*) filter(where current_code is not null) engine_claimed,
 count(*) filter(where promo_id is not null) legacy_claimed,
 count(*) filter(where effective_state='available') available,
 count(*) filter(where effective_state='reserved') reserved,
 count(*) filter(where effective_state='used') used,
 count(*) filter(where effective_state='expired') expired,
 count(*) filter(where effective_state='void') voided,
 coalesce(sum((application->>'discount')::numeric) filter(where effective_state='used'),0) discount_total
 from participant
), budget as (
 select c.id,(c.data->>'budgetCents')::numeric/100 budget_total,
 coalesce(sum(case when e.state='used' then coalesce((e.application->>'discount')::numeric,0)*100
 when e.state in ('generated','printed','delivered') and e.prize->>'rewardSource'='catalog_launch' and (e.expires<(now() at time zone 'Europe/Lisbon')::date or (e.prize->>'validUntil')::timestamptz<=now()) then 0 when e.state not in ('void','expired') then (e.prize->>'maxDiscountCents')::numeric else 0 end),0)/100 committed,
 coalesce(sum((e.application->>'discount')::numeric) filter(where e.state='reserved'),0) reserved_discount,
 coalesce(sum((e.application->>'discount')::numeric) filter(where e.state='used'),0) used_discount,
 count(*) filter(where e.code is not null and e.state not in ('void','expired','used') and e.prize->>'maxDiscountCents' is null) unpriced_codes
 from cfg join public.ae_promo_campaigns_v1 c on c.id=cfg.engine_campaign_id and c.user_id=p_owner
 left join public.ae_promo_codes_v1 e on e.campaign_id=c.id and e.user_id=p_owner
 group by c.id,c.data
)
select jsonb_build_object(
 'started',n.started,'completed',n.completed,'claimed',n.claimed,'used',n.used,
 'engine_claimed',n.engine_claimed,'legacy_claimed',n.legacy_claimed,'legacy_usage_verified',false,
 'available',n.available,'reserved',n.reserved,'expired',n.expired,'voided',n.voided,
 'discount_total',n.discount_total,
 'completion_rate',case when n.started>0 then round(n.completed*100.0/n.started,2) end,
 'redemption_rate',case when n.engine_claimed>0 then round(n.used*100.0/n.engine_claimed,2) end,
 'required_favorites',coalesce((select required_favorites from cfg),3),
 'engine_campaign_id',(select id from budget),
 'budget_total',(select budget_total from budget),
 'budget_committed',(select case when unpriced_codes=0 then committed end from budget),
 'budget_available',(select case when unpriced_codes=0 then greatest(0,budget_total-committed) end from budget),
 'budget_reserved_discount',(select reserved_discount from budget),
 'budget_used_discount',(select used_discount from budget),
 'budget_incomplete',coalesce((select unpriced_codes>0 from budget),true),
 'participants',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'phone',customer_phone,'installed',installed,'shared',shared,'favorites_count',favorites_count,'notifications',notifications,
 'completed_at',completed_at,'claimed_at',claimed_at,'code',coalesce(current_code,legacy_code),
 'promo_active',case when current_code is not null then effective_state='available' else legacy_active end,
 'promo_ends_at',case when current_code is not null then (prize->>'validUntil')::timestamptz else legacy_ends_at end,
 'promo_state',effective_state,'code_source',case when current_code is not null then 'engine' when promo_id is not null then 'legacy' end,
 'used_at',used_at,'channel',case when engine_state='used' then case when application->>'reservationKind'='catalog_order' then 'CATALOG' else 'DIRECT' end end,
 'discount_total',case when engine_state='used' then (application->>'discount')::numeric end
 ) order by completed_at desc,id) from participant where completed_at is not null),'[]'::jsonb)
) from counts n;
$function$
;
revoke all on function ae_promo_private.launch_stats_v1(uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION ae_promo_private.validate_launch_config_v1(p_cfg artessencia_catalog_launch_config)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.ae_promo_campaigns_v1%rowtype; d jsonb; p jsonb; k text; v numeric; cap numeric; today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
 if p_cfg.engine_campaign_id is null then raise exception 'launch campaign not configured';end if;
 select * into c from public.ae_promo_campaigns_v1 where id=p_cfg.engine_campaign_id and user_id=p_cfg.owner_id for update;
 if not found then raise exception 'launch campaign ownership conflict';end if;
 d:=c.data;
 if d->>'state' is distinct from 'active' or d->>'distribution' is distinct from 'manual' or d->'stackable' is distinct from 'false'::jsonb or d->'perCustomer' is distinct from '1'::jsonb then raise exception 'launch campaign mode conflict';end if;
 if jsonb_typeof(d->'budgetCents') is distinct from 'number' or jsonb_typeof(d->'quantity') is distinct from 'number' then raise exception 'launch campaign limits invalid';end if;
 if (d->>'budgetCents')::numeric<=0 or (d->>'quantity')::numeric not between 1 and 10000 or trunc((d->>'quantity')::numeric)<>(d->>'quantity')::numeric then raise exception 'launch campaign limits invalid';end if;
 if coalesce(d->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(d->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'launch campaign dates invalid';end if;
 if today<(d->>'start')::date or today>(d->>'end')::date then raise exception 'launch campaign dates invalid';end if;
 if p_cfg.validity_days not between 1 and 365 or (d->>'end')::date < ((now()+make_interval(days=>p_cfg.validity_days)) at time zone 'Europe/Lisbon')::date then raise exception 'launch campaign validity conflict';end if;
 if p_cfg.discount_value<=0 or p_cfg.discount_value='NaN'::numeric or p_cfg.min_order<0 or p_cfg.min_order='NaN'::numeric or (p_cfg.max_discount is not null and (p_cfg.max_discount<=0 or p_cfg.max_discount='NaN'::numeric)) then raise exception 'launch campaign discount invalid';end if;
 if p_cfg.discount_type='FIXED' then k:='fixed';cap:=least(round(p_cfg.discount_value*100),coalesce(round(p_cfg.max_discount*100),round(p_cfg.discount_value*100)));
 elsif p_cfg.discount_type='PERCENT' and p_cfg.discount_value<=100 and p_cfg.max_discount>0 then k:='percent';cap:=round(p_cfg.max_discount*100);
 else raise exception 'launch campaign discount cap required';end if;
 v:=round(p_cfg.discount_value*100);
 if cap<=0 or v<=0 then raise exception 'launch campaign discount invalid';end if;
 if jsonb_typeof(d->'prizes') is distinct from 'array' then raise exception 'launch campaign prize conflict';end if;
 if jsonb_array_length(d->'prizes')<>1 then raise exception 'launch campaign prize conflict';end if;
 p:=d->'prizes'->0;
 if p->>'kind' is distinct from k or jsonb_typeof(p->'value') is distinct from 'number' or jsonb_typeof(p->'costCents') is distinct from 'number' or jsonb_typeof(p->'quantity') is distinct from 'number' or jsonb_typeof(d->'minimumCents') is distinct from 'number' then raise exception 'launch campaign prize conflict';end if;
 if (p->>'value')::numeric is distinct from v or (p->>'costCents')::numeric<>0 or (p->>'quantity')::numeric not between 1 and 10000 or trunc((p->>'quantity')::numeric)<>(p->>'quantity')::numeric or (d->>'minimumCents')::numeric is distinct from round(p_cfg.min_order*100) then raise exception 'launch campaign prize conflict';end if;
 if cap>(d->>'budgetCents')::numeric then raise exception 'launch campaign budget insufficient';end if;
 if exists(select 1 from public.ae_promo_codes_v1 where campaign_id=c.id and prize->>'rewardSource' is distinct from 'catalog_launch') then raise exception 'launch campaign must be dedicated';end if;
end $function$
;
revoke all on function ae_promo_private.validate_launch_config_v1(public.artessencia_catalog_launch_config) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION ae_promo_private.guard_launch_config_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' then
  if old.engine_campaign_id is not null and new.engine_campaign_id is distinct from old.engine_campaign_id and exists(select 1 from public.ae_promo_codes_v1 where user_id=old.owner_id and campaign_id=old.engine_campaign_id and prize->>'rewardSource'='catalog_launch') then raise exception 'launch campaign history protected';end if;
  if (new.engine_campaign_id,new.enabled,new.discount_type,new.discount_value,new.max_discount,new.min_order,new.validity_days) is not distinct from (old.engine_campaign_id,old.enabled,old.discount_type,old.discount_value,old.max_discount,old.min_order,old.validity_days) then return new;end if;
  if not new.enabled and new.engine_campaign_id is not distinct from old.engine_campaign_id then return new;end if;
 end if;
 if new.enabled or new.engine_campaign_id is not null then perform ae_promo_private.validate_launch_config_v1(new);end if;
 return new;
end $function$
;
revoke all on function ae_promo_private.guard_launch_config_v1() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.artessencia_catalog_launch_claim_v1(p_visitor_id uuid, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_owner uuid;
  v_cfg public.artessencia_catalog_launch_config%rowtype;
  v_ch public.artessencia_catalog_launch_challenges%rowtype;
  v_digits text;
  v_key text;
  v_code text;
  v_campaign public.ae_promo_campaigns_v1%rowtype;
  v_prize jsonb;
  v_expiry timestamptz;
  v_today date:=(now() at time zone 'Europe/Lisbon')::date;
  v_limit numeric;
  v_committed numeric;
  i integer:=0;
begin
  if p_visitor_id is null then raise exception 'invalid visitor'; end if;

  if not artessencia_private.check_public_action_rate_v1(
    'launch-claim-visitor',p_visitor_id::text,20,interval '1 hour'
  ) then raise exception 'too many claim attempts'; end if;

  select user_id into v_owner
  from public.store_owner
  where active=true
  order by created_at
  limit 1;

  if v_owner is null then raise exception 'campaign unavailable'; end if;

  select * into v_cfg
  from public.artessencia_catalog_launch_config
  where owner_id=v_owner and enabled=true for share;

  if not found
     or (v_cfg.starts_at is not null and now()<v_cfg.starts_at)
     or (v_cfg.ends_at is not null and now()>v_cfg.ends_at) then
    raise exception 'campaign unavailable';
  end if;

  select * into v_ch
  from public.artessencia_catalog_launch_challenges
  where owner_id=v_owner and visitor_id=p_visitor_id
  for update;

  if not found or v_ch.completed_at is null then raise exception 'challenge incomplete'; end if;

  v_digits:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  if left(v_digits,2)='00' then v_digits:=substr(v_digits,3);end if;
  if length(v_digits)<9 or length(v_digits)>15 then raise exception 'invalid phone'; end if;
  if length(v_digits)=9 then v_digits:='351'||v_digits; end if;
  v_key:='p:'||v_digits;

  if not artessencia_private.check_public_action_rate_v1(
    'launch-claim-phone',v_key,10,interval '1 hour'
  ) then raise exception 'too many claim attempts'; end if;

  if (
    select count(*) from public.artessencia_catalog_launch_challenges
    where owner_id=v_owner and claimed_at>now()-interval '1 hour'
  ) >= 100 then raise exception 'campaign temporarily busy'; end if;

  perform pg_advisory_xact_lock(
    hashtext('artessencia-launch-phone-'||v_owner::text||'-'||v_key)
  );

  if v_ch.engine_code is not null or v_ch.promo_id is not null then
    if v_ch.customer_key is distinct from v_key then raise exception 'reward already claimed';end if;
    return jsonb_build_object(
      'ok',true,
      'code',coalesce(v_ch.engine_code,(select code from public.artessencia_promo_codes where id=v_ch.promo_id)),
      'already_claimed',true
    );
  end if;

  if exists(
    select 1
    from public.artessencia_catalog_launch_challenges c
    where c.owner_id=v_owner
      and c.customer_key=v_key
      and c.claimed_at is not null
      and c.id<>v_ch.id
  ) then raise exception 'reward already claimed'; end if;

  -- A designated owner-controlled campaign is required. No implicit budget or campaign creation.
  select * into v_campaign from public.ae_promo_campaigns_v1 where id=v_cfg.engine_campaign_id and user_id=v_owner for update;
  if not found or v_campaign.data->>'state' is distinct from 'active'
     or v_campaign.data->>'distribution' is distinct from 'manual'
     or v_campaign.data->>'start' is null or v_campaign.data->>'end' is null
     or v_today<(v_campaign.data->>'start')::date
     or (v_campaign.data->>'perCustomer')::integer is distinct from 1
     or (v_campaign.data->>'minimumCents')::numeric is distinct from round(v_cfg.min_order*100)
     or coalesce((v_campaign.data->>'budgetCents')::numeric,0)<=0
     or coalesce((v_campaign.data->>'quantity')::integer,0)<=0
     or v_campaign.data->'stackable' is distinct from 'false'::jsonb
  then raise exception 'launch campaign not configured';end if;
  v_expiry:=now()+make_interval(days=>v_cfg.validity_days);
  if (v_campaign.data->>'end')::date < (v_expiry at time zone 'Europe/Lisbon')::date then raise exception 'launch campaign validity conflict';end if;
  if v_cfg.discount_type='FIXED' then
    v_limit:=least(round(v_cfg.discount_value*100),coalesce(round(v_cfg.max_discount*100),round(v_cfg.discount_value*100)));
    v_prize:=jsonb_build_object('kind','fixed','value',round(v_cfg.discount_value*100));
  elsif v_cfg.discount_type='PERCENT' and v_cfg.discount_value<=100 and v_cfg.max_discount>0 then
    v_limit:=round(v_cfg.max_discount*100);
    v_prize:=jsonb_build_object('kind','percent','value',round(v_cfg.discount_value*100));
  else raise exception 'launch campaign discount cap required';end if;
  if v_limit<=0 then raise exception 'launch campaign discount invalid';end if;
  if jsonb_typeof(v_campaign.data->'prizes') is distinct from 'array' or jsonb_array_length(v_campaign.data->'prizes')<>1
     or v_campaign.data->'prizes'->0->>'kind' is distinct from v_prize->>'kind'
     or (v_campaign.data->'prizes'->0->>'value')::numeric is distinct from (v_prize->>'value')::numeric
     or coalesce((v_campaign.data->'prizes'->0->>'costCents')::numeric,0)<>0
  then raise exception 'launch campaign prize conflict';end if;
  if exists(select 1 from public.ae_promo_codes_v1 where campaign_id=v_campaign.id and prize->>'rewardSource' is distinct from 'catalog_launch') then raise exception 'launch campaign must be dedicated';end if;
  if (select count(*) from public.ae_promo_codes_v1 where campaign_id=v_campaign.id)>=least((v_campaign.data->>'quantity')::integer,coalesce((v_campaign.data->'prizes'->0->>'quantity')::integer,0)) then raise exception 'launch campaign quantity exhausted';end if;
  -- The campaign row is already locked; expire only unreserved launch rewards.
  with expired as (
    update public.ae_promo_codes_v1 set state='expired',updated_at=now()
    where user_id=v_owner and campaign_id=v_campaign.id and prize->>'rewardSource'='catalog_launch' and state in ('generated','printed','delivered') and (expires<(now() at time zone 'Europe/Lisbon')::date or (prize->>'rewardSource'='catalog_launch' and (prize->>'validUntil')::timestamptz<=now()))
    returning code,campaign_id,expires
  ) insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details)
    select v_owner,code,campaign_id,'expired',v_owner,jsonb_build_object('reason','launch_reward_expired','expiry',expires) from expired;
  select coalesce(sum(case when state='used' then coalesce((application->>'discount')::numeric,0)*100 else (prize->>'maxDiscountCents')::numeric end),0)
    into v_committed from public.ae_promo_codes_v1 where campaign_id=v_campaign.id and state not in ('void','expired');
  if v_committed+v_limit>(v_campaign.data->>'budgetCents')::numeric then raise exception 'launch campaign budget exhausted';end if;
  v_prize:=v_prize||jsonb_build_object('costCents',0,'rewardSource','catalog_launch','assignedCustomerKey','PHONE:'||v_digits,'validUntil',v_expiry,'maxDiscountCents',v_limit,'challengeId',v_ch.id);
  loop
    i:=i+1;
    if i>20 then raise exception 'could not generate code';end if;
    v_code:='AE-LANC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    begin
      insert into public.ae_promo_codes_v1(code,user_id,campaign_id,prize,expires,state)
      values(v_code,v_owner,v_campaign.id,v_prize,(v_expiry at time zone 'Europe/Lisbon')::date,'generated');
      exit;
    exception when unique_violation then null;end;
  end loop;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details)
  values(v_owner,v_code,v_campaign.id,'generated',v_owner,jsonb_build_object('source','catalog_launch','challengeId',v_ch.id));

  update public.artessencia_catalog_launch_challenges
  set claimed_at=now(),
      customer_phone=p_phone,
      customer_key=v_key,
      engine_code=v_code,
      updated_at=now()
  where id=v_ch.id;

  return jsonb_build_object(
    'ok',true,
    'code',v_code,
    'already_claimed',false
  );
end
$function$
;

CREATE OR REPLACE FUNCTION public.artessencia_catalog_launch_progress_v1(p_visitor_id uuid, p_action text DEFAULT NULL::text, p_value integer DEFAULT NULL::integer, p_source text DEFAULT 'catalog'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_owner uuid;
 v_cfg public.artessencia_catalog_launch_config%rowtype;
 v_ch public.artessencia_catalog_launch_challenges%rowtype;
 v_action text:=lower(trim(coalesce(p_action,'')));
 v_source text:=lower(trim(coalesce(p_source,'catalog')));
 v_push_active boolean:=false;
 v_ready boolean:=false;
 v_favorites_count integer:=0;
 v_exists boolean:=false;
begin
 if p_visitor_id is null then return jsonb_build_object('enabled',false); end if;
 if v_action not in ('','installed','shared','favorites','notifications') then
   raise exception 'invalid challenge action';
 end if;
 if v_source not in ('catalog','shop') then
   raise exception 'invalid challenge source';
 end if;

 if not artessencia_private.check_public_action_rate_v1(
   'launch-progress-'||v_source,p_visitor_id::text,120,interval '15 minutes'
 ) then
   raise exception 'too many challenge actions';
 end if;

 select user_id into v_owner
 from public.store_owner
 where active=true
 order by created_at
 limit 1;
 if v_owner is null then return jsonb_build_object('enabled',false); end if;

 select * into v_cfg
 from public.artessencia_catalog_launch_config
 where owner_id=v_owner;
 if not found or not v_cfg.enabled
    or (v_cfg.starts_at is not null and now()<v_cfg.starts_at)
    or (v_cfg.ends_at is not null and now()>v_cfg.ends_at)
 then return jsonb_build_object('enabled',false); end if;

 select exists(
   select 1
   from public.artessencia_catalog_launch_challenges
   where owner_id=v_owner and visitor_id=p_visitor_id
 ) into v_exists;

 if not v_exists and v_action='' then
   -- Reading the promotion must not register a new participant.
   return jsonb_build_object(
     'enabled',true,
     'source',v_source,
     'installed',false,
     'shared',false,
     'favorites_count',0,
     'required_favorites',v_cfg.required_favorites,
     'notifications',false,
     'completed',false,
     'claimed',false,
     'promo_code',null,
     'label',v_cfg.label,
     'discount_type',v_cfg.discount_type,
     'discount_value',v_cfg.discount_value,
     'max_discount',v_cfg.max_discount,
     'min_order',v_cfg.min_order,
     'validity_days',v_cfg.validity_days,
     'ends_at',v_cfg.ends_at,
     'content',coalesce(v_cfg.public_content,'{}'::jsonb)
   );
 end if;

 if not v_exists then
   if (
     select count(*)
     from public.artessencia_catalog_launch_challenges
     where owner_id=v_owner and created_at>now()-interval '1 hour'
   ) >= 1000 then
     raise exception 'campaign temporarily busy';
   end if;
 end if;

 insert into public.artessencia_catalog_launch_challenges(owner_id,visitor_id)
 values(v_owner,p_visitor_id)
 on conflict(owner_id,visitor_id) do nothing;

 select * into v_ch
 from public.artessencia_catalog_launch_challenges
 where owner_id=v_owner and visitor_id=p_visitor_id
 for update;

 if v_action='installed' then
   update public.artessencia_catalog_launch_challenges
   set installed=true,updated_at=now()
   where id=v_ch.id
   returning * into v_ch;
 elsif v_action='shared' then
   if v_cfg.require_install and not v_ch.installed then raise exception 'install required'; end if;
   update public.artessencia_catalog_launch_challenges
   set shared=true,updated_at=now()
   where id=v_ch.id
   returning * into v_ch;
 elsif v_action='favorites' then
   if v_cfg.require_share and not v_ch.shared then raise exception 'share required'; end if;
   select count(*)::integer into v_favorites_count
   from public.artessencia_catalog_launch_favorites
   where owner_id=v_owner and visitor_id=p_visitor_id;
   update public.artessencia_catalog_launch_challenges
   set favorites_count=v_favorites_count,updated_at=now()
   where id=v_ch.id
   returning * into v_ch;
 elsif v_action='notifications' then
   if v_ch.favorites_count<v_cfg.required_favorites then raise exception 'favorites required'; end if;
   select exists(
     select 1 from public.artessencia_marketing_push_subscriptions s
     where s.visitor_id=p_visitor_id and s.source=v_source and s.active=true
   ) into v_push_active;
   if not v_push_active then raise exception 'active notification subscription required'; end if;
   update public.artessencia_catalog_launch_challenges
   set notifications=true,updated_at=now()
   where id=v_ch.id
   returning * into v_ch;
 end if;

 v_ready:=(not v_cfg.require_install or v_ch.installed)
   and (not v_cfg.require_share or v_ch.shared)
   and v_ch.favorites_count>=v_cfg.required_favorites
   and (not v_cfg.require_notifications or v_ch.notifications);

 if v_ready and v_ch.completed_at is null then
   update public.artessencia_catalog_launch_challenges
   set completed_at=now(),updated_at=now()
   where id=v_ch.id
   returning * into v_ch;
 end if;

 return jsonb_build_object(
   'enabled',true,
   'source',v_source,
   'installed',v_ch.installed,
   'shared',v_ch.shared,
   'favorites_count',v_ch.favorites_count,
   'required_favorites',v_cfg.required_favorites,
   'notifications',v_ch.notifications,
   'completed',v_ch.completed_at is not null,
   'claimed',v_ch.claimed_at is not null,
   'promo_code',coalesce(v_ch.engine_code,(select p.code from public.artessencia_promo_codes p where p.id=v_ch.promo_id)),
   'label',v_cfg.label,
   'discount_type',v_cfg.discount_type,
   'discount_value',v_cfg.discount_value,
   'max_discount',v_cfg.max_discount,
   'min_order',v_cfg.min_order,
   'validity_days',v_cfg.validity_days,
   'ends_at',v_cfg.ends_at,
   'content',coalesce(v_cfg.public_content,'{}'::jsonb)
 );
end
$function$
;

CREATE OR REPLACE FUNCTION public.artessencia_catalog_launch_stats_admin_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid:=auth.uid();
begin
 if a is null or not public.artessencia_is_owner_v1() then raise exception 'not authorized';end if;
 return ae_promo_private.launch_stats_v1(a);
end $function$
;

CREATE OR REPLACE FUNCTION public.artessencia_catalog_launch_link_campaign_admin_v1(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid:=auth.uid();
begin
 if a is null or not public.artessencia_is_owner_v1() then raise exception 'not authorized';end if;
 if not exists(select 1 from public.ae_promo_campaigns_v1 where id=p_campaign_id and user_id=a) then raise exception 'campaign not found';end if;
 insert into public.artessencia_catalog_launch_config(owner_id,engine_campaign_id) values(a,p_campaign_id)
 on conflict(owner_id) do update set engine_campaign_id=excluded.engine_campaign_id,updated_at=now();
 return jsonb_build_object('ok',true,'campaign_id',p_campaign_id);
end $function$
;
revoke all on function public.artessencia_catalog_launch_link_campaign_admin_v1(uuid) from public,anon,authenticated;
grant execute on function public.artessencia_catalog_launch_link_campaign_admin_v1(uuid) to authenticated,service_role;

create trigger ae_launch_config_guard_v1 before insert or update on public.artessencia_catalog_launch_config for each row execute function ae_promo_private.guard_launch_config_v1();
commit;
