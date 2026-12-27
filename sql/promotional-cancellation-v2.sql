-- Cancel before fulfilment releases reservation; prepared/produced gifts cannot create a second entitlement.
create or replace function ae_promo_private.guard_order() returns trigger language plpgsql security definer set search_path='' as $$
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
  update public.ae_promo_codes_v1 set state=case when origin_order_id is null then 'generated' else 'delivered' end,redemption_order_id=null,application=null,updated_at=now() where ae_promo_codes_v1.code=r.code;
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
end $$;