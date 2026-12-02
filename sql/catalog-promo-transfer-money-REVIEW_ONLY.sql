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
