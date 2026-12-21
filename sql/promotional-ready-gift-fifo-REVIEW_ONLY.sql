-- REVIEW ONLY. Requires ready-stock-fifo-validation-REVIEW_ONLY.sql.
-- Keep campaign estimate separate from the stock valuation and never turn unknown into zero.
create or replace function public.artessencia_fifo_gift_line_v20261202(p_gift jsonb,p_fifo jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $gift$
declare result jsonb;
begin
 if jsonb_typeof(p_gift) is distinct from 'object' or jsonb_typeof(p_fifo) is distinct from 'object' or not (p_fifo?'cost') then raise exception 'INVALID_FIFO_GIFT';end if;
 result:=(p_gift-'costBreakdownSnapshotV1769')||jsonb_build_object(
 'promoCampaignEstimatedUnitCostV20261202',p_gift->'cost',
 'promoCampaignEstimatedBreakdownV20261202',p_gift->'costBreakdownSnapshotV1769',
 'cost',p_fifo->'cost','readyCostLotsV20261202',coalesce(p_fifo->'lots','[]'::jsonb),
 'readyCostStatusV20261202',case when p_fifo->'cost'='null'::jsonb then 'unknown' else 'fifo_estimated' end,
 'promoCostEstimate',true);
 if p_fifo->'cost'<>'null'::jsonb then
  result:=result||jsonb_build_object('costBreakdownSnapshotV1769',jsonb_build_object(
  'version',1,'source','ready_stock_fifo','estimated',true,'materials',p_fifo->'materials',
  'labor',p_fifo->'labor','fixed',p_fifo->'fixed','other',p_fifo->'other','total',p_fifo->'cost'));
 end if;
 if not public.artessencia_validate_fifo_line_v20261202(p_fifo,result) then raise exception 'FIFO_GIFT_COST_MISMATCH';end if;
 return result;
end $gift$;
revoke all on function public.artessencia_fifo_gift_line_v20261202(jsonb,jsonb) from public,anon;
grant execute on function public.artessencia_fifo_gift_line_v20261202(jsonb,jsonb) to authenticated;

create or replace function ae_promo_private.commit_pos_v2(p_revision bigint,p_order jsonb,p_device text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; o public.artessencia_v1_orders%rowtype; s public.artessencia_v1_state%rowtype; quote jsonb; applied jsonb; core jsonb; sale jsonb; cash jsonb; pay jsonb; net numeric; rid uuid; campaign uuid; fifo_history jsonb; fifo_state jsonb; gift jsonb; fifo jsonb; revised_items jsonb; revised_application jsonb; gift_count integer; old_writer text:=coalesce(current_setting('artessencia.ready_writer',true),'');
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
 core:=public.artessencia_commit_ready_sale_v2(p_revision,p_order-'promoCode'-'promoExpectedTotal',p_device);
 perform set_config('artessencia.ready_writer','sale',true);
 update public.artessencia_v1_orders set status='Pedido',data=data||jsonb_build_object('status','Pedido','paid',0) where user_id=a and id=rid;
 -- Capture the canonical paid-item consumption BEFORE reserving the gift.
 -- The owner state row is already locked for the whole transaction.
 select data into fifo_state from public.artessencia_v1_state where user_id=a;
 select coalesce(jsonb_agg(h.data order by h.created_at,h.id),'[]'::jsonb) into fifo_history
 from public.artessencia_v1_orders h where h.user_id=a and h.data->>'source'='direct_sale';
 applied:=ae_promo_private.checkout_v2(p_order->>'promoCode',rid,'reserve',null);
 if (applied#>>'{application,total}')::numeric is distinct from net then raise exception 'PROMOTION_QUOTE_CHANGED';end if;
 -- Only the actual gift line is revalued; the campaign prize/budget remains frozen.
 select count(*) into gift_count from jsonb_array_elements(applied#>'{order,items}') l
 where l->>'promoGiftCode'=upper(trim(p_order->>'promoCode'));
 if gift_count>1 then raise exception 'AMBIGUOUS_FIFO_GIFT';end if;
 if gift_count=1 then
  select l into gift from jsonb_array_elements(applied#>'{order,items}') l
  where l->>'promoGiftCode'=upper(trim(p_order->>'promoCode'));
  if gift->'readyStockTracked' is distinct from 'true'::jsonb or (gift->>'qty')::numeric<=0 then raise exception 'INVALID_FIFO_GIFT';end if;
  fifo:=public.artessencia_fifo_cost_v20261202(fifo_state->'productionRuns',fifo_history,gift->>'code',(gift->>'qty')::numeric);
  if (fifo->>'available')::numeric<(gift->>'qty')::numeric then raise exception 'INSUFFICIENT_READY_GIFT_STOCK';end if;
  gift:=public.artessencia_fifo_gift_line_v20261202(gift,fifo);
  select jsonb_agg(case when l->>'promoGiftCode'=upper(trim(p_order->>'promoCode')) then gift else l end order by n)
   into revised_items from jsonb_array_elements(applied#>'{order,items}') with ordinality t(l,n);
  revised_application:=(applied->'application')||jsonb_build_object('items',revised_items);
  update public.ae_promo_codes_v1 set application=revised_application
   where user_id=a and code=upper(trim(p_order->>'promoCode')) and redemption_order_id=rid::text;
  if not found then raise exception 'FIFO_GIFT_RESERVATION_MISSING';end if;
  applied:=jsonb_set(jsonb_set(applied,'{order,items}',revised_items),'{application}',revised_application);
 end if;
 pay:=(p_order#>'{paymentHistory,0}')||jsonb_build_object('amount',net);
 sale:=(applied->'order')||jsonb_build_object('status','Entregue','paid',net,'paymentHistory',jsonb_build_array(pay),'promoPOSRequest',p_order);
 update public.artessencia_v1_orders set status='Entregue',total=net,data=sale,updated_at=clock_timestamp() where user_id=a and id=rid returning * into o;
 select * into s from public.artessencia_v1_state where user_id=a for update;
 select jsonb_agg(case when x->>'paymentId'=pay->>'id' then x||jsonb_build_object('value',net) else x end order by n) into cash from jsonb_array_elements(s.data->'cash') with ordinality t(x,n);
 update public.artessencia_v1_state set data=jsonb_set(data,'{cash}',cash),revision=revision+1,updated_at=clock_timestamp(),device_id=p_device where user_id=a returning * into s;
 perform set_config('artessencia.ready_writer',old_writer,true);
 return jsonb_build_object('state',to_jsonb(s),'orders',jsonb_build_array(to_jsonb(o)),'replayed',false);
end $$;

-- Keep legacy commit_pos and its public wrapper unchanged.
revoke all on function ae_promo_private.commit_pos_v2(bigint,jsonb,text) from public,anon;
grant execute on function ae_promo_private.commit_pos_v2(bigint,jsonb,text) to authenticated;
create or replace function public.artessencia_commit_promo_ready_sale_v2(p_revision bigint,p_order jsonb,p_device text)
returns jsonb language sql security invoker set search_path='' as $wrapper$
select ae_promo_private.commit_pos_v2(p_revision,p_order,p_device);
$wrapper$;
revoke all on function public.artessencia_commit_promo_ready_sale_v2(bigint,jsonb,text) from public,anon;
grant execute on function public.artessencia_commit_promo_ready_sale_v2(bigint,jsonb,text) to authenticated;
