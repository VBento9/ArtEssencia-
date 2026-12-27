-- Product ambiguity, reprint audit without state regression and conservative customer-return reporting.
-- Freeze the campaign product-cost breakdown into its zero-price gift line; never recalculate old redemptions.
create or replace function ae_promo_private.checkout_v2(p_code text,p_order uuid,p_action text,p_draft jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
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
 if o.status='Cancelado' or o.data?'campaignPromo' or ((coalesce(o.data->>'promoCode','')<>'' or previous_discount<>0) and c.data->'stackable' is distinct from 'true'::jsonb) then raise exception 'ORDER_PROMOTION_CONFLICT';end if;
 -- An accumulated discount applies to the remaining value; a second campaign code is not allowed.
 if jsonb_typeof(o.data->'items') is distinct from 'array' then raise exception 'ORDER_ITEMS_REQUIRED';end if;
 client:=regexp_replace(coalesce(o.data->>'contact',''),'[^0-9]','','g');
 if left(client,2)='00' then client:=substr(client,3);end if;
 if length(client)=9 then client:='351'||client;end if;
 if client<>'' then client:='PHONE:'||client;else client:=case when coalesce(o.data->>'clientId','')<>'' then 'ID:'||(o.data->>'clientId') else null end;end if;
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
end $$;
-- Same rules, now with legal activation gate and delivery reference validation.
create or replace function ae_promo_private.manage(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
<<promo>>
declare a uuid:=auth.uid(); cid uuid; c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; d jsonb; award jsonb; entry jsonb; result jsonb:='[]'; qty integer; total integer:=0; existing integer; requested integer; target text; vcode text;
begin
 if a is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_action='create' then
  d:=p_payload->'data';
  if length(trim(coalesce(d->>'name',''))) not between 1 and 120 or coalesce(d->>'prefix','') !~ '^[A-Z0-9]{2,10}$' or coalesce(d->>'start','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(d->>'end','') !~ '^\d{4}-\d{2}-\d{2}$' or (d->>'end')::date<(d->>'start')::date or coalesce(d->>'state','') not in ('draft','active') then raise exception 'INVALID_CAMPAIGN'; end if;
  if coalesce((d->>'budgetCents')::integer,-1)<0 or coalesce((d->>'minimumCents')::integer,-1)<0 or coalesce((d->>'quantity')::integer,0) not between 1 and 10000 then raise exception 'INVALID_LIMITS'; end if;
  if coalesce(d->>'distribution','manual')<>'manual' then raise exception 'LEGAL_VALIDATION_REQUIRED'; end if;
  if jsonb_typeof(d->'prizes') is distinct from 'array' or jsonb_array_length(d->'prizes')=0 then raise exception 'PRIZES_REQUIRED'; end if;
  for award in select value from jsonb_array_elements(d->'prizes') loop
   if coalesce(award->>'kind','') not in ('percent','fixed','product','products','voucher','shipping','custom') or length(trim(coalesce(award->>'label',''))) not between 1 and 90 or coalesce((award->>'quantity')::integer,0)<1 or coalesce((award->>'costCents')::integer,-1)<0 then raise exception 'INVALID_PRIZE'; end if;
   if award->>'kind' in ('percent','fixed','voucher') and (coalesce((award->>'value')::integer,0)<=0 or (award->>'kind'='percent' and (award->>'value')::integer>10000)) then raise exception 'INVALID_DISCOUNT'; end if;
   if award->>'kind' in ('product','products') and coalesce(award->>'productCode','')='' then raise exception 'PRODUCT_REQUIRED'; end if;
   total:=total+(award->>'quantity')::integer;
  end loop;
  if total<>(d->>'quantity')::integer then raise exception 'PRIZE_QUANTITIES_MISMATCH'; end if;
  if coalesce((d->>'perCustomer')::integer,1)<0 then raise exception 'INVALID_CUSTOMER_LIMIT';end if;
  if d->>'state'='active' and (select count(distinct (x-'quantity'-'costCents')) from jsonb_array_elements(d->'prizes') x)>1 and length(trim(coalesce(d->>'legalReview','')))<5 then raise exception 'LEGAL_REVIEW_REQUIRED_FOR_MIXED_SCRATCH_PRIZES';end if;
  insert into public.ae_promo_campaigns_v1(user_id,data) values(a,d) returning * into c;
  insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id) values(a,c.id,'created',a);
  return to_jsonb(c);
 end if;
 cid:=(p_payload->>'campaignId')::uuid;
 select * into c from public.ae_promo_campaigns_v1 where id=cid and user_id=a for update;
 if not found then raise exception 'CAMPAIGN_NOT_FOUND'; end if;
 if p_action='state' then
  target:=p_payload->>'state';
  if target is null or target not in ('draft','active','closed','archived') then raise exception 'INVALID_STATE'; end if;
  if c.data->>'state' in ('closed','archived') and target in ('draft','active') then raise exception 'CAMPAIGN_TERMINAL'; end if;
  if target='active' and (select count(distinct (x-'quantity'-'costCents')) from jsonb_array_elements(c.data->'prizes') x)>1 and length(trim(coalesce(c.data->>'legalReview','')))<5 then raise exception 'LEGAL_REVIEW_REQUIRED_FOR_MIXED_SCRATCH_PRIZES';end if;
  update public.ae_promo_campaigns_v1 set data=jsonb_set(data,'{state}',to_jsonb(target)) where id=cid returning * into c;
  insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id,details) values(a,cid,'campaign_state',a,jsonb_build_object('state',target));return to_jsonb(c);
 elsif p_action='generate' then
  if c.data->>'state' not in ('draft','active') then raise exception 'CAMPAIGN_CLOSED'; end if;
  requested:=(p_payload->>'quantity')::integer;
  if requested is null or requested not between 1 and 500 then raise exception 'INVALID_QUANTITY'; end if;
  select count(*) into existing from public.ae_promo_codes_v1 where campaign_id=cid;
  if existing+requested>(c.data->>'quantity')::integer then raise exception 'CAMPAIGN_CAPACITY'; end if;
  for award in select value from jsonb_array_elements(c.data->'prizes') loop
   select count(*) into qty from public.ae_promo_codes_v1 x where x.campaign_id=cid and x.prize=promo.award;
   qty:=least((award->>'quantity')::integer-qty,requested);
   for i in 1..qty loop
    loop
     -- 12 hexadecimal digits retain 48 random bits; collisions retry under a unique constraint.
     vcode:=(c.data->>'prefix')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
     begin
      insert into public.ae_promo_codes_v1(code,user_id,campaign_id,prize,expires) values(vcode,a,cid,award,(c.data->>'end')::date) returning * into r;exit;
     exception when unique_violation then null;end;
    end loop;
    insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id) values(a,vcode,cid,'generated',a);result:=result||jsonb_build_array(to_jsonb(r));
   end loop;
   requested:=requested-qty;exit when requested=0;
  end loop;if requested<>0 then raise exception 'PRIZE_DISTRIBUTION_MISMATCH';end if;return result;
 elsif p_action='transition' then
  target:=p_payload->>'state';
  if target is null or target not in ('printed','delivered','void') then raise exception 'UNSUPPORTED_TRANSITION'; end if;
  if jsonb_typeof(p_payload->'codes') is distinct from 'array' or jsonb_array_length(p_payload->'codes') not between 1 and 500 then raise exception 'INVALID_SELECTION'; end if;
  for entry in select value from jsonb_array_elements(p_payload->'codes') loop
   select * into r from public.ae_promo_codes_v1 where code=entry#>>'{}' and campaign_id=cid and user_id=a for update;
   if not found then raise exception 'CODE_NOT_FOUND'; end if;
   if target='printed' and r.state in ('printed','delivered','reserved','used') then
    insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,cid,'reprinted',a,jsonb_build_object('preservedState',r.state));continue;
   end if;
   if r.state in ('reserved','used','void','expired') then raise exception 'CODE_LOCKED'; end if;
   if target='printed' and r.state='delivered' then raise exception 'INVALID_TRANSITION'; end if;
   if target='delivered' then
    if c.data->>'state'<>'active' or r.expires<(now() at time zone 'Europe/Lisbon')::date then raise exception 'CAMPAIGN_NOT_VALID';end if;
    if not exists(select 1 from public.artessencia_v1_orders o where o.user_id=a and o.data->>'id'=p_payload->>'originOrderId') then raise exception 'ORIGIN_ORDER_NOT_FOUND';end if;
   end if;
   if target='void' and length(trim(coalesce(p_payload->>'reason','')))=0 then raise exception 'REASON_REQUIRED'; end if;
   update public.ae_promo_codes_v1 set state=target,updated_at=now(),origin_order_id=case when target='delivered' then p_payload->>'originOrderId' else origin_order_id end,customer_id=case when target='delivered' then p_payload->>'customerId' else customer_id end where code=r.code;
   insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,cid,target,a,p_payload-'codes');
  end loop;return jsonb_build_object('ok',true);
 end if;
 raise exception 'ACTION_NOT_SUPPORTED';
end $$;

create or replace function ae_promo_private.customer_return(p_campaign uuid,p_start date,p_end date) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); identified integer; returned integer;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 if not exists(select 1 from public.ae_promo_campaigns_v1 where id=p_campaign and user_id=a) then raise exception 'CAMPAIGN_NOT_FOUND';end if;
 if p_end<p_start then raise exception 'INVALID_PERIOD';end if;
 select count(distinct origin_customer_key) into identified from public.ae_promo_codes_v1 where user_id=a and campaign_id=p_campaign and origin_customer_key is not null and (delivered_at at time zone 'Europe/Lisbon')::date between p_start and p_end;
 select count(distinct x.origin_customer_key) into returned from public.ae_promo_codes_v1 x where x.user_id=a and x.campaign_id=p_campaign and x.state='used' and x.origin_customer_key=x.customer_id and exists(select 1 from public.artessencia_v1_orders o where o.user_id=a and o.id::text=x.redemption_order_id and o.data->>'id' is distinct from x.origin_order_id and o.status<>'Cancelado') and (x.delivered_at at time zone 'Europe/Lisbon')::date between p_start and p_end and exists(select 1 from public.ae_promo_events_v1 e where e.user_id=a and e.code=x.code and e.action='used' and (e.created_at at time zone 'Europe/Lisbon')::date between p_start and p_end);
 return jsonb_build_object('identifiedDeliveredCustomers',identified,'returningCustomers',returned,'returnRate',case when identified>0 then returned::numeric/identified else null end,'definition','Clientes identificados que receberam código no período e o utilizaram no mesmo período; não prova causalidade.');
end $$;
create index if not exists ae_promo_events_code_action on public.ae_promo_events_v1(code,action,created_at);
create index if not exists ae_promo_codes_customer_limit on public.ae_promo_codes_v1(user_id,campaign_id,customer_id) where state in ('reserved','used');
create index if not exists ae_promo_codes_origin on public.ae_promo_codes_v1(user_id,origin_order_id) where origin_order_id is not null;
