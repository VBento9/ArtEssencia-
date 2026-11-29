-- Insert a manual order and reserve its promotion in a single Cloud transaction.
create function ae_promo_private.create_order(p_code text,p_order jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); rid uuid; cid uuid; existing public.artessencia_v1_orders%rowtype; amount numeric:=0; line jsonb;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 if jsonb_typeof(p_order) is distinct from 'object' or p_order->>'source' in ('direct_sale','online_store') or p_order->>'status' is distinct from 'Pedido' or jsonb_typeof(p_order->'items') is distinct from 'array' or jsonb_array_length(p_order->'items')=0 or coalesce(p_order->>'id','')='' then raise exception 'INVALID_MANUAL_PROMO_ORDER';end if;
 rid:=(p_order->>'_rid')::uuid;if rid is null then raise exception 'INVALID_ID';end if;
 select campaign_id into cid from public.ae_promo_codes_v1 where user_id=a and code=upper(trim(p_code));
 perform 1 from public.ae_promo_campaigns_v1 where user_id=a and id=cid for update;
 if not found then raise exception 'CODE_NOT_FOUND';end if;
 select * into existing from public.artessencia_v1_orders where id=rid and user_id=a for update;
 if found then
  if existing.data->>'id' is distinct from p_order->>'id' then raise exception 'IDEMPOTENCY_CONFLICT';end if;
  return ae_promo_private.checkout_v2(p_code,rid,'reserve',null);
 end if;
 for line in select value from jsonb_array_elements(p_order->'items') loop
  if coalesce((line->>'qty')::numeric,0)<=0 or coalesce((line->>'price')::numeric,-1)<0 or ((line->>'qty')::numeric='NaN'::numeric or (line->>'qty')::numeric>100000) or ((line->>'price')::numeric='NaN'::numeric or (line->>'price')::numeric>1000000) then raise exception 'INVALID_ORDER_LINE';end if;
  amount:=amount+round((line->>'qty')::numeric*(line->>'price')::numeric,2);
 end loop;
 if (p_order->>'total')::numeric is distinct from amount or coalesce((p_order->>'discountTotal')::numeric,0)<>0 or coalesce(p_order->>'promoCode','')<>'' or p_order?'campaignPromo' or coalesce((p_order->>'paid')::numeric,0)<0 or coalesce((p_order->>'paid')::numeric,0)>amount then raise exception 'INVALID_ORDER_TOTAL';end if;
 insert into public.artessencia_v1_orders(id,user_id,client_id,status,order_date,due_at,subtotal,total,notes,data,created_at,updated_at) values(rid,a,null,'Pedido',(p_order->>'created')::date,nullif(p_order->>'delivery','')::date,amount,amount,p_order->>'notes',p_order,clock_timestamp(),clock_timestamp());
 return ae_promo_private.checkout_v2(p_code,rid,'reserve',null);
end $$;
revoke all on function ae_promo_private.create_order(text,jsonb) from public,anon;
grant execute on function ae_promo_private.create_order(text,jsonb) to authenticated;
create function public.artessencia_create_promo_order_v1(p_code text,p_order jsonb) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.create_order(p_code,p_order);$$;
revoke all on function public.artessencia_create_promo_order_v1(text,jsonb) from public,anon;
grant execute on function public.artessencia_create_promo_order_v1(text,jsonb) to authenticated;
