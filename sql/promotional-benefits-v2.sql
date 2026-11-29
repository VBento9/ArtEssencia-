-- Additional benefit types and structured gift variants.
create or replace function ae_promo_private.checkout_v2(p_code text,p_order uuid,p_action text,p_draft jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; o public.artessencia_v1_orders%rowtype; product jsonb; line jsonb; items jsonb; base jsonb; result jsonb; sub numeric:=0; eligible numeric:=0; discount numeric:=0; shipping numeric:=0; extras numeric:=0; base_total numeric:=0; custom_benefit jsonb; amount numeric; units integer; available numeric; state_data jsonb; own_units numeric; client text; used_count integer; today date:=(now() at time zone 'Europe/Lisbon')::date;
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
 if o.status='Cancelado' or coalesce(o.data->>'promoCode','')<>'' or o.data?'campaignPromo' or coalesce((o.data->>'discountTotal')::numeric,0)<>0 then raise exception 'ORDER_PROMOTION_CONFLICT';end if;
 -- Multiple promotions are conservatively rejected even if the campaign permits stacking.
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
  if coalesce((line->>'qty')::numeric,0)<=0 or (line->>'qty')::numeric='NaN'::numeric or coalesce((line->>'price')::numeric,-1)<0 or (line->>'price')::numeric='NaN'::numeric then raise exception 'INVALID_ORDER_LINE';end if;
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
 if o.total is distinct from base_total or coalesce((o.data->>'total')::numeric,base_total) is distinct from base_total then raise exception 'ORDER_TOTAL_CONFLICT';end if;
 case r.prize->>'kind'
 when 'percent' then discount:=least(eligible,round(eligible*(r.prize->>'value')::numeric/10000,2));
 when 'fixed' then discount:=least(eligible,(r.prize->>'value')::numeric/100);
 when 'voucher' then discount:=least(eligible,(r.prize->>'value')::numeric/100);
 when 'product','products' then
  select data into product from public.artessencia_v1_products where user_id=a and data->>'code'=r.prize->>'productCode';
  if product is null or product->'active'='false'::jsonb then raise exception 'PRIZE_PRODUCT_UNAVAILABLE';end if;
  units:=coalesce((r.prize->>'units')::integer,1);
  if units not between 1 and 100 then raise exception 'INVALID_GIFT_QUANTITY';end if;
  if o.data->>'source'='direct_sale' then
   select data into state_data from public.artessencia_v1_state where user_id=a;
   available:=public.artessencia_ready_balance_v1(state_data,product->>'code');
   select coalesce(sum((x->>'qty')::numeric),0) into own_units from jsonb_array_elements(o.data->'items') x where x->>'code'=product->>'code';
   if available is null or available<units+(case when p_action='quote' then own_units else 0 end) then raise exception 'INSUFFICIENT_READY_GIFT_STOCK';end if;
  end if;
  items:=items||jsonb_build_array(jsonb_build_object('code',product->>'code','name',product->>'name','type','product','qty',units,'price',0,'cost',(r.prize->>'costCents')::numeric/100/units,'variant',r.prize->>'variant','promoGiftCode',r.code,'promoCostEstimate',true,'readyStockTracked',o.data->>'source'='direct_sale','directSaleOptionsV19158',coalesce(r.prize->'options','{}'::jsonb)));
 when 'shipping' then
  if shipping<=0 then raise exception 'NO_SHIPPING_FEE';end if;discount:=shipping;
 when 'custom' then
  custom_benefit:=jsonb_build_object('label',r.prize->>'label','instructions',coalesce(r.prize->>'instructions',r.prize->>'variant',''),'status',case when o.data->>'source'='direct_sale' and o.data->'promoCustomPrepared'='true'::jsonb then 'prepared' else 'pending' end);

 else raise exception 'INVALID_PRIZE';end case;
 if coalesce((o.data->>'paid')::numeric,0)>base_total-discount then raise exception 'PAYMENT_EXCEEDS_DISCOUNTED_TOTAL';end if;
 -- A hard maximum reserves the full economic exposure, including discounts.
 select coalesce(sum(coalesce((application->>'discount')::numeric,0)+coalesce((prize->>'costCents')::numeric/100,0)),0) into amount from public.ae_promo_codes_v1 where campaign_id=c.id and state in ('reserved','used');
 if amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;
 base:=jsonb_build_object('items',o.data->'items','total',base_total,'discountTotal',coalesce(o.data->'discountTotal','0'),'subtotal',sub);
 result:=jsonb_build_object('code',r.code,'campaignId',c.id,'prize',r.prize,'items',items,'subtotal',sub,'discount',discount,'total',base_total-discount,'base',base,'customBenefit',custom_benefit);
 if p_action in ('preview','quote') then return jsonb_build_object('ok',true,'application',result);end if;
 update public.ae_promo_codes_v1 set state='reserved',redemption_order_id=p_order::text,customer_id=client,application=result,updated_at=now() where code=r.code;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,c.id,'reserved',a,jsonb_build_object('orderId',p_order));
 update public.artessencia_v1_orders set total=base_total-discount,data=data||jsonb_build_object('items',items,'subtotal',sub,'discountTotal',discount,'total',base_total-discount,'promoCode',r.code,'campaignPromo',jsonb_build_object('code',r.code,'campaignId',c.id))||case when custom_benefit is not null then jsonb_build_object('promoCustomBenefit',custom_benefit) else '{}'::jsonb end where id=p_order and user_id=a returning data into product;
 return jsonb_build_object('ok',true,'application',result,'order',product);
end $$;
create or replace function ae_promo_private.guard_order() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.ae_promo_codes_v1%rowtype; promo_code text; prior jsonb;
begin
 promo_code:=case when TG_OP='DELETE' then OLD.data#>>'{campaignPromo,code}' else coalesce(OLD.data#>>'{campaignPromo,code}',NEW.data#>>'{campaignPromo,code}') end;
 if promo_code is null then if TG_OP='DELETE' then return OLD;else return NEW;end if;end if;
 select * into r from public.ae_promo_codes_v1 where ae_promo_codes_v1.code=promo_code and user_id=OLD.user_id for update;
 if not found or r.redemption_order_id<>OLD.id::text then raise exception 'PROMOTION_LINK_INVALID';end if;
 if TG_OP='DELETE' then raise exception 'PROMOTION_HISTORY_PROTECTED';end if;
 if NEW.status='Cancelado' and r.state='reserved' then
  prior:=r.application->'base';NEW.total:=(prior->>'total')::numeric;NEW.data:=(NEW.data-'campaignPromo'-'promoCode'-'promoCustomBenefit')||prior;
  update public.ae_promo_codes_v1 set state=case when origin_order_id is null then 'generated' else 'delivered' end,redemption_order_id=null,application=null,updated_at=now() where ae_promo_codes_v1.code=r.code;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(r.user_id,r.code,r.campaign_id,'reservation_released',coalesce(auth.uid(),r.user_id),jsonb_build_object('orderId',OLD.id,'reason','order_cancelled'));
  return NEW;
 end if;
 if NEW.data#>>'{campaignPromo,code}' is distinct from r.code or NEW.data->'items' is distinct from r.application->'items' or NEW.total is distinct from (r.application->>'total')::numeric or (NEW.data->>'total')::numeric is distinct from NEW.total or (NEW.data->>'discountTotal')::numeric is distinct from (r.application->>'discount')::numeric then raise exception 'PROMOTION_FINANCIAL_SNAPSHOT_CHANGED';end if;
 if NEW.status in ('Pronta','Entregue') and NEW.data#>>'{promoCustomBenefit,status}'='pending' then raise exception 'CUSTOM_BENEFIT_NOT_PREPARED';end if;
 if r.state='reserved' and (NEW.status in ('Entregue','Concluído') or coalesce((NEW.data->>'paid')::numeric,0)>=NEW.total) then
  update public.ae_promo_codes_v1 set state='used',updated_at=now() where ae_promo_codes_v1.code=r.code;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(r.user_id,r.code,r.campaign_id,'used',coalesce(auth.uid(),r.user_id),jsonb_build_object('orderId',OLD.id,'total',NEW.total,'discount',r.application->'discount'));
 end if;
 return NEW;
end $$;
create function ae_promo_private.prepare_custom(p_order uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); o public.artessencia_v1_orders%rowtype; r public.ae_promo_codes_v1%rowtype;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 select * into o from public.artessencia_v1_orders where user_id=a and id=p_order for update;
 if not found or o.data#>>'{promoCustomBenefit,status}' is null then raise exception 'CUSTOM_BENEFIT_NOT_FOUND';end if;
 select * into r from public.ae_promo_codes_v1 where user_id=a and code=o.data#>>'{campaignPromo,code}' for update;
 if not found then raise exception 'PROMOTION_LINK_INVALID';end if;
 if o.data#>>'{promoCustomBenefit,status}'='prepared' then return o.data;end if;
 update public.artessencia_v1_orders set data=jsonb_set(data,'{promoCustomBenefit,status}','"prepared"') where user_id=a and id=p_order returning * into o;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,r.campaign_id,'custom_benefit_prepared',a,jsonb_build_object('orderId',p_order));
 return o.data;
end $$;
revoke all on function ae_promo_private.prepare_custom(uuid) from public,anon;
grant execute on function ae_promo_private.prepare_custom(uuid) to authenticated;
create function public.artessencia_promo_prepare_custom_v1(p_order uuid) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.prepare_custom(p_order);$$;
revoke all on function public.artessencia_promo_prepare_custom_v1(uuid) from public,anon;
grant execute on function public.artessencia_promo_prepare_custom_v1(uuid) to authenticated;
