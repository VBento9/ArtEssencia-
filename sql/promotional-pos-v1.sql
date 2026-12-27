-- Atomic POS promotion: the existing sale/stock/receipt transaction remains authoritative.
create function ae_promo_private.checkout_v2(p_code text,p_order uuid,p_action text,p_draft jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; o public.artessencia_v1_orders%rowtype; product jsonb; line jsonb; items jsonb; base jsonb; result jsonb; sub numeric:=0; eligible numeric:=0; discount numeric:=0; amount numeric; units integer; available numeric; state_data jsonb; own_units numeric; client text; used_count integer; today date:=(now() at time zone 'Europe/Lisbon')::date;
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
  if coalesce((line->>'qty')::numeric,0)<=0 or coalesce((line->>'price')::numeric,-1)<0 then raise exception 'INVALID_ORDER_LINE';end if;
  if p_action='quote' then
   select data into product from public.artessencia_v1_products where user_id=a and data->>'code'=line->>'code';
   if product is null or product->'active'='false'::jsonb or product->'archivedV1803'='true'::jsonb or round((product->>'price')::numeric,2) is distinct from (line->>'price')::numeric or (line->>'qty')::numeric<>trunc((line->>'qty')::numeric) then raise exception 'PRODUCT_CHANGED';end if;
  end if;
  amount:=round((line->>'qty')::numeric*(line->>'price')::numeric,2);sub:=sub+amount;
  if coalesce(jsonb_array_length(c.data->'eligibleProducts'),0)=0 or c.data->'eligibleProducts' ? (line->>'code') then eligible:=eligible+amount;end if;
 end loop;
 if sub<((c.data->>'minimumCents')::numeric/100) or eligible<=0 then raise exception 'ORDER_NOT_ELIGIBLE';end if;
 if o.total is distinct from sub or coalesce((o.data->>'total')::numeric,sub) is distinct from sub then raise exception 'ORDER_TOTAL_CONFLICT';end if;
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
 when 'shipping','custom' then raise exception 'MANUAL_BENEFIT_NOT_YET_SUPPORTED';
 else raise exception 'INVALID_PRIZE';end case;
 if coalesce((o.data->>'paid')::numeric,0)>sub-discount then raise exception 'PAYMENT_EXCEEDS_DISCOUNTED_TOTAL';end if;
 -- A hard maximum reserves the full economic exposure, including discounts.
 select coalesce(sum(coalesce((application->>'discount')::numeric,0)+coalesce((prize->>'costCents')::numeric/100,0)),0) into amount from public.ae_promo_codes_v1 where campaign_id=c.id and state in ('reserved','used');
 if amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;
 base:=jsonb_build_object('items',o.data->'items','total',sub,'discountTotal',coalesce(o.data->'discountTotal','0'),'subtotal',sub);
 result:=jsonb_build_object('code',r.code,'campaignId',c.id,'prize',r.prize,'items',items,'subtotal',sub,'discount',discount,'total',sub-discount,'base',base);
 if p_action in ('preview','quote') then return jsonb_build_object('ok',true,'application',result);end if;
 update public.ae_promo_codes_v1 set state='reserved',redemption_order_id=p_order::text,customer_id=client,application=result,updated_at=now() where code=r.code;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,c.id,'reserved',a,jsonb_build_object('orderId',p_order));
 update public.artessencia_v1_orders set total=sub-discount,data=data||jsonb_build_object('items',items,'subtotal',sub,'discountTotal',discount,'total',sub-discount,'promoCode',r.code,'campaignPromo',jsonb_build_object('code',r.code,'campaignId',c.id)) where id=p_order and user_id=a returning data into product;
 return jsonb_build_object('ok',true,'application',result,'order',product);
end $$;
revoke all on function ae_promo_private.checkout_v2(text,uuid,text,jsonb) from public,anon;
grant execute on function ae_promo_private.checkout_v2(text,uuid,text,jsonb) to authenticated;
create or replace function ae_promo_private.checkout(p_code text,p_order uuid,p_action text) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.checkout_v2(p_code,p_order,p_action,null);$$;
create function public.artessencia_promo_pos_quote_v1(p_code text,p_draft jsonb) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.checkout_v2(p_code,null,'quote',p_draft);$$;
revoke all on function public.artessencia_promo_pos_quote_v1(text,jsonb) from public,anon;
grant execute on function public.artessencia_promo_pos_quote_v1(text,jsonb) to authenticated;
create function ae_promo_private.commit_pos(p_revision bigint,p_order jsonb,p_device text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; o public.artessencia_v1_orders%rowtype; s public.artessencia_v1_state%rowtype; quote jsonb; applied jsonb; core jsonb; sale jsonb; cash jsonb; pay jsonb; net numeric; rid uuid; campaign uuid; old_writer text:=coalesce(current_setting('artessencia.ready_writer',true),'');
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 if p_order->>'source' is distinct from 'direct_sale' or p_order->>'status' is distinct from 'Entregue' then raise exception 'INVALID_PROMO_POS';end if;
 rid:=(p_order->>'_rid')::uuid;
 select campaign_id into campaign from public.ae_promo_codes_v1 where user_id=a and code=upper(trim(p_order->>'promoCode'));
 select * into c from public.ae_promo_campaigns_v1 where id=campaign and user_id=a for update;
 if not found then raise exception 'CODE_NOT_FOUND';end if;
 -- Same order as the existing writer: state then order. The campaign lock serializes its budget/code.
 select * into s from public.artessencia_v1_state where user_id=a for update;
 if not found then raise exception 'CANONICAL_STATE_REQUIRED';end if;
 select * into o from public.artessencia_v1_orders where user_id=a and id=rid for update;
 if found then
  if o.data->'promoPOSRequest' is distinct from p_order then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return jsonb_build_object('state',to_jsonb(s),'orders',jsonb_build_array(to_jsonb(o)),'replayed',true);
 end if;
 quote:=ae_promo_private.checkout_v2(p_order->>'promoCode',null,'quote',p_order-'promoCode'-'promoExpectedTotal');
 net:=(quote#>>'{application,total}')::numeric;
 if net is distinct from (p_order->>'promoExpectedTotal')::numeric then raise exception 'PROMOTION_QUOTE_CHANGED';end if;
 -- All interim gross receipt changes are invisible outside this transaction and are replaced below.
 core:=public.artessencia_commit_ready_sale_v1(p_revision,p_order-'promoCode'-'promoExpectedTotal',p_device);
 perform set_config('artessencia.ready_writer','sale',true);
 update public.artessencia_v1_orders set status='Pedido',data=data||jsonb_build_object('status','Pedido','paid',0) where user_id=a and id=rid;
 applied:=ae_promo_private.checkout_v2(p_order->>'promoCode',rid,'reserve',null);
 if (applied#>>'{application,total}')::numeric is distinct from net then raise exception 'PROMOTION_QUOTE_CHANGED';end if;
 pay:=(p_order#>'{paymentHistory,0}')||jsonb_build_object('amount',net);
 sale:=(applied->'order')||jsonb_build_object('status','Entregue','paid',net,'paymentHistory',jsonb_build_array(pay),'promoPOSRequest',p_order);
 update public.artessencia_v1_orders set status='Entregue',total=net,data=sale,updated_at=clock_timestamp() where user_id=a and id=rid returning * into o;
 select * into s from public.artessencia_v1_state where user_id=a for update;
 select jsonb_agg(case when x->>'paymentId'=pay->>'id' then x||jsonb_build_object('value',net) else x end order by n) into cash from jsonb_array_elements(s.data->'cash') with ordinality t(x,n);
 update public.artessencia_v1_state set data=jsonb_set(data,'{cash}',cash),revision=revision+1,updated_at=clock_timestamp(),device_id=p_device where user_id=a returning * into s;
 perform set_config('artessencia.ready_writer',old_writer,true);
 return jsonb_build_object('state',to_jsonb(s),'orders',jsonb_build_array(to_jsonb(o)),'replayed',false);
end $$;
revoke all on function ae_promo_private.commit_pos(bigint,jsonb,text) from public,anon;
grant execute on function ae_promo_private.commit_pos(bigint,jsonb,text) to authenticated;
create function public.artessencia_commit_promo_ready_sale_v1(p_revision bigint,p_order jsonb,p_device text) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.commit_pos(p_revision,p_order,p_device);$$;
revoke all on function public.artessencia_commit_promo_ready_sale_v1(bigint,jsonb,text) from public,anon;
grant execute on function public.artessencia_commit_promo_ready_sale_v1(bigint,jsonb,text) to authenticated;
