-- Apply only after promotional-campaigns-v1. Isolated validation first.
alter table public.ae_promo_codes_v1 add column application jsonb;
create function ae_promo_private.checkout(p_code text,p_order uuid,p_action text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; o public.artessencia_v1_orders%rowtype; product jsonb; line jsonb; items jsonb; base jsonb; result jsonb; sub numeric:=0; eligible numeric:=0; discount numeric:=0; amount numeric; units integer; client text; used_count integer; today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 select campaign_id into c.id from public.ae_promo_codes_v1 where code=upper(trim(p_code)) and user_id=a;
 select * into c from public.ae_promo_campaigns_v1 where id=c.id and user_id=a for update;
 if not found then raise exception 'CODE_NOT_FOUND';end if;
 select * into r from public.ae_promo_codes_v1 where code=upper(trim(p_code)) and user_id=a for update;
 select * into o from public.artessencia_v1_orders where id=p_order and user_id=a for update;
 if not found then raise exception 'ORDER_NOT_FOUND';end if;
 if p_action not in ('preview','reserve') or p_action is null then raise exception 'INVALID_ACTION';end if;
 if r.redemption_order_id=p_order::text and r.state in ('reserved','used') then return jsonb_build_object('ok',true,'replayed',true,'application',r.application,'order',o.data);end if;
 if r.state not in ('generated','printed','delivered') then raise exception 'CODE_UNAVAILABLE';end if;
 if c.data->>'state'<>'active' or today<(c.data->>'start')::date or today>r.expires then raise exception 'CAMPAIGN_NOT_VALID';end if;
 if o.status='Cancelado' or coalesce(o.data->>'promoCode','')<>'' or o.data?'campaignPromo' or coalesce((o.data->>'discountTotal')::numeric,0)<>0 then raise exception 'ORDER_PROMOTION_CONFLICT';end if;
 -- Multiple promotions are conservatively rejected even if the campaign permits stacking.
 if jsonb_typeof(o.data->'items') is distinct from 'array' then raise exception 'ORDER_ITEMS_REQUIRED';end if;
 client:=nullif(coalesce(nullif(o.data->>'clientId',''),nullif(o.data->>'contact','')),'');
 if coalesce((c.data->>'perCustomer')::integer,1)>0 then
  if client is null then raise exception 'CUSTOMER_REQUIRED';end if;
  select count(*) into used_count from public.ae_promo_codes_v1 where user_id=a and campaign_id=c.id and customer_id=client and state in ('reserved','used');
  if used_count>=coalesce((c.data->>'perCustomer')::integer,1) then raise exception 'CUSTOMER_LIMIT';end if;
 end if;
 items:=o.data->'items';
 for line in select value from jsonb_array_elements(items) loop
  if coalesce((line->>'qty')::numeric,0)<=0 or coalesce((line->>'price')::numeric,-1)<0 then raise exception 'INVALID_ORDER_LINE';end if;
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
  items:=items||jsonb_build_array(jsonb_build_object('code',product->>'code','name',product->>'name','type','product','qty',units,'price',0,'cost',(r.prize->>'costCents')::numeric/100/units,'variant',r.prize->>'variant','promoGiftCode',r.code,'promoCostEstimate',true));
 when 'shipping','custom' then raise exception 'MANUAL_BENEFIT_NOT_YET_SUPPORTED';
 else raise exception 'INVALID_PRIZE';end case;
 if coalesce((o.data->>'paid')::numeric,0)>sub-discount then raise exception 'PAYMENT_EXCEEDS_DISCOUNTED_TOTAL';end if;
 -- A hard maximum reserves the full economic exposure, including discounts.
 select coalesce(sum(coalesce((application->>'discount')::numeric,0)+coalesce((prize->>'costCents')::numeric/100,0)),0) into amount from public.ae_promo_codes_v1 where campaign_id=c.id and state in ('reserved','used');
 if amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;
 base:=jsonb_build_object('items',o.data->'items','total',sub,'discountTotal',coalesce(o.data->'discountTotal','0'),'subtotal',sub);
 result:=jsonb_build_object('code',r.code,'campaignId',c.id,'prize',r.prize,'items',items,'subtotal',sub,'discount',discount,'total',sub-discount,'base',base);
 if p_action='preview' then return jsonb_build_object('ok',true,'application',result);end if;
 update public.ae_promo_codes_v1 set state='reserved',redemption_order_id=p_order::text,customer_id=client,application=result,updated_at=now() where code=r.code;
 insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,c.id,'reserved',a,jsonb_build_object('orderId',p_order));
 update public.artessencia_v1_orders set total=sub-discount,data=data||jsonb_build_object('items',items,'subtotal',sub,'discountTotal',discount,'total',sub-discount,'promoCode',r.code,'campaignPromo',jsonb_build_object('code',r.code,'campaignId',c.id)) where id=p_order and user_id=a returning data into product;
 return jsonb_build_object('ok',true,'application',result,'order',product);
end $$;
revoke all on function ae_promo_private.checkout(text,uuid,text) from public,anon;
grant execute on function ae_promo_private.checkout(text,uuid,text) to authenticated;
create function public.artessencia_promo_checkout_v1(p_code text,p_order uuid,p_action text) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.checkout(p_code,p_order,p_action);$$;
revoke all on function public.artessencia_promo_checkout_v1(text,uuid,text) from public,anon;
grant execute on function public.artessencia_promo_checkout_v1(text,uuid,text) to authenticated;
create function ae_promo_private.guard_order() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.ae_promo_codes_v1%rowtype; promo_code text; prior jsonb;
begin
 promo_code:=case when TG_OP='DELETE' then OLD.data#>>'{campaignPromo,code}' else coalesce(OLD.data#>>'{campaignPromo,code}',NEW.data#>>'{campaignPromo,code}') end;
 if promo_code is null then if TG_OP='DELETE' then return OLD;else return NEW;end if;end if;
 select * into r from public.ae_promo_codes_v1 where ae_promo_codes_v1.code=promo_code and user_id=OLD.user_id for update;
 if not found or r.redemption_order_id<>OLD.id::text then raise exception 'PROMOTION_LINK_INVALID';end if;
 if TG_OP='DELETE' then raise exception 'PROMOTION_HISTORY_PROTECTED';end if;
 if NEW.status='Cancelado' and r.state='reserved' then
  prior:=r.application->'base';NEW.total:=(prior->>'total')::numeric;NEW.data:=(NEW.data-'campaignPromo'-'promoCode')||prior;
  update public.ae_promo_codes_v1 set state=case when origin_order_id is null then 'generated' else 'delivered' end,redemption_order_id=null,application=null,updated_at=now() where ae_promo_codes_v1.code=r.code;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(r.user_id,r.code,r.campaign_id,'reservation_released',coalesce(auth.uid(),r.user_id),jsonb_build_object('orderId',OLD.id,'reason','order_cancelled'));
  return NEW;
 end if;
 if NEW.data#>>'{campaignPromo,code}' is distinct from r.code or NEW.data->'items' is distinct from r.application->'items' or NEW.total is distinct from (r.application->>'total')::numeric or (NEW.data->>'total')::numeric is distinct from NEW.total or (NEW.data->>'discountTotal')::numeric is distinct from (r.application->>'discount')::numeric then raise exception 'PROMOTION_FINANCIAL_SNAPSHOT_CHANGED';end if;
 if r.state='reserved' and (NEW.status in ('Entregue','Concluído') or coalesce((NEW.data->>'paid')::numeric,0)>=NEW.total) then
  update public.ae_promo_codes_v1 set state='used',updated_at=now() where ae_promo_codes_v1.code=r.code;
  insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(r.user_id,r.code,r.campaign_id,'used',coalesce(auth.uid(),r.user_id),jsonb_build_object('orderId',OLD.id,'total',NEW.total,'discount',r.application->'discount'));
 end if;
 return NEW;
end $$;
revoke all on function ae_promo_private.guard_order() from public,anon,authenticated;
create trigger ae_promo_order_guard before update or delete on public.artessencia_v1_orders for each row execute function ae_promo_private.guard_order();
