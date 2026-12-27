-- REVIEW ONLY. Integrate with existing owner-authenticated direct status updates.
-- No public RPC or direct table permission added.
create or replace function ae_promo_private.guard_catalog_money_request_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare r public.ae_promo_codes_v1%rowtype;
begin
 select * into r from public.ae_promo_codes_v1
 where user_id=old.user_id and application->>'requestId'=old.request_id::text
 and application->>'reservationKind' in ('catalog_request','catalog_order')
 and state in ('reserved','used');
 if not found then
  if tg_op='DELETE' then return old;end if;
  return new;
 end if;
 if tg_op='DELETE' then raise exception 'PROMO_REQUEST_HISTORY_PROTECTED';end if;
 if new.user_id is distinct from old.user_id or new.request_id is distinct from old.request_id then raise exception 'PROMO_REQUEST_LINK_PROTECTED';end if;
 if new.status is not distinct from old.status then return new;end if;
 if auth.uid() is distinct from old.user_id then raise exception 'AUTH_REQUIRED';end if;
 if old.status in ('new','reviewing') and new.status='dismissed' then
  if r.application->>'reservationKind' is distinct from 'catalog_request' or r.redemption_order_id is not null or r.state is distinct from 'reserved' then raise exception 'PROMO_RESERVATION_INVALID';end if;
  if not ae_promo_private.release_catalog_money_v1(old.request_id) then raise exception 'PROMO_RELEASE_FAILED';end if;
  new.personalization:=coalesce(new.personalization,'{}'::jsonb)||jsonb_build_object('catalogPromotion',coalesce(old.personalization->'catalogPromotion','{}'::jsonb)||jsonb_build_object('state','released'));
  return new;
 end if;
 if old.status in ('new','reviewing') and new.status='converted' then
  if r.application->>'reservationKind' is distinct from 'catalog_order' or r.redemption_order_id is null or new.personalization->>'linked_order_rid' is distinct from r.redemption_order_id then raise exception 'PROMO_TRANSFER_REQUIRED';end if;
  return new;
 end if;
 if old.status in ('new','reviewing') and new.status in ('new','reviewing') and r.application->>'reservationKind'='catalog_request' then return new;end if;
 raise exception 'PROMO_REQUEST_STATUS_PROTECTED';
end $$;
revoke all on function ae_promo_private.guard_catalog_money_request_v1() from public,anon,authenticated,service_role;
drop trigger if exists ae_catalog_money_request_guard_v1 on public.artessencia_shop_event_requests;
create trigger ae_catalog_money_request_guard_v1
before update or delete on public.artessencia_shop_event_requests
for each row execute function ae_promo_private.guard_catalog_money_request_v1();
