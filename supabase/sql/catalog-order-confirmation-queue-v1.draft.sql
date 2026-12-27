-- Requires catalog-order-receipt-queue-v1 and status-v1. Draft, not for automatic production release.
alter table ae_promo_private.catalog_receipt_queue_v1 add column kind text not null default 'receipt' check(kind in ('receipt','confirmation'));
alter table ae_promo_private.catalog_receipt_queue_v1 drop constraint catalog_receipt_queue_v1_pkey;
alter table ae_promo_private.catalog_receipt_queue_v1 add primary key(request_id,kind);
create unique index catalog_receipt_queue_lease_v1 on ae_promo_private.catalog_receipt_queue_v1(lease_token) where lease_token is not null;

create or replace function ae_promo_private.catalog_receipt_enqueue_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.artessencia_shop_event_requests%rowtype; v_status text:='pending'; v_error text;
begin
 if new.personalization->>'source' is distinct from 'catalog' or new.personalization->>'request_kind' is distinct from 'catalog_contact'
 or new.personalization->>'intent' is distinct from 'order' then return null; end if;
 select * into r from public.artessencia_shop_event_requests where request_id=new.request_id;
 if not found then return null; end if;
 if r.personalization->'privacy_consent' is distinct from 'true'::jsonb then return null; end if;
 -- Serialize across phone numbers for the same recipient. A held notification
 -- does not reject the underlying order or consume provider quota.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('catalog-receipt:'||r.user_id::text||':'||r.email,0));
 if (select count(*) from ae_promo_private.catalog_receipt_queue_v1 q where q.kind='receipt' and q.user_id=r.user_id and q.recipient=r.email and q.created_at>now()-interval '15 minutes')>=3
 or (select count(*) from ae_promo_private.catalog_receipt_queue_v1 q where q.kind='receipt' and q.user_id=r.user_id and q.recipient=r.email and q.created_at>now()-interval '24 hours')>=8 then
  v_status:='review';v_error:='recipient_rate_limit';
 elsif r.personalization#>'{requested_order,version}' is distinct from '2'::jsonb then
  v_status:='review';v_error:='legacy_order_format';
 end if;
 insert into ae_promo_private.catalog_receipt_queue_v1(request_id,user_id,recipient,snapshot,status,last_error)
 values(r.request_id,r.user_id,r.email,jsonb_build_object('request_id',r.request_id,'customer_name',r.customer_name,'email',r.email,
 'products',r.products,'personalization',r.personalization,'event_date',r.event_date,'notes',r.notes),v_status,v_error)
 on conflict(request_id,kind) do nothing;
 return null;
end $$;

create or replace function public.artessencia_claim_catalog_receipt_v1() returns jsonb
language plpgsql security definer set search_path='' as $$
declare q ae_promo_private.catalog_receipt_queue_v1%rowtype;
begin
 update ae_promo_private.catalog_receipt_queue_v1
 set status='review',last_error='retry_window_or_attempts_exhausted',lease_token=null,lease_until=null,updated_at=now()
 where status in ('retry','processing') and (lease_until is null or lease_until<=now())
 and (attempts>=6 or first_attempt_at<=now()-interval '23 hours');
 select * into q from ae_promo_private.catalog_receipt_queue_v1 candidate
 where (kind='receipt' or exists(select 1 from ae_promo_private.catalog_receipt_queue_v1 prev where prev.request_id=candidate.request_id and prev.kind='receipt' and prev.status in ('sent','review')))
 and ((status in ('pending','retry') and next_attempt_at<=now()) or (status='processing' and lease_until<=now()))
 and attempts<6 and (first_attempt_at is null or first_attempt_at>now()-interval '23 hours')
 order by next_attempt_at,created_at limit 1 for update skip locked;
 if not found then return null; end if;
 update ae_promo_private.catalog_receipt_queue_v1 set status='processing',attempts=attempts+1,
 first_attempt_at=coalesce(first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now()
 where request_id=q.request_id and kind=q.kind returning * into q;
 return jsonb_build_object('request_id',q.request_id,'kind',q.kind,'user_id',q.user_id,'snapshot',q.snapshot,'lease_token',q.lease_token,'attempts',q.attempts);
end $$;

-- Capture definitive values after the operational order and its promotion have been committed.
-- Only newly queued catalogue requests are eligible; no historical backfill.
create function ae_promo_private.catalog_confirmation_enqueue_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.artessencia_shop_event_requests%rowtype;
 o public.artessencia_v1_orders%rowtype;
 v_email text; v_status text:='pending'; v_error text;
begin
 if old.status is not distinct from 'converted' or new.status is distinct from 'converted'
 or new.personalization->>'source' is distinct from 'catalog'
 or new.personalization->>'request_kind' is distinct from 'catalog_contact'
 or new.personalization->>'intent' is distinct from 'order' then return null;end if;
 select * into r from public.artessencia_shop_event_requests where request_id=new.request_id;
 if not found or r.status is distinct from 'converted' then return null;end if;
 select recipient into v_email from ae_promo_private.catalog_receipt_queue_v1
 where request_id=r.request_id and user_id=r.user_id and kind='receipt';
 if not found then return null;end if;
 select * into o from public.artessencia_v1_orders
 where user_id=r.user_id and id::text=r.personalization->>'linked_order_rid'
 and data->>'sourceCatalogRequestId'=r.request_id::text and data->>'id'=r.personalization->>'linked_order_id';
 if not found or o.status is distinct from 'Confirmada' then
  v_status:='review';v_error:='linked_order_missing_or_unconfirmed';
 elsif r.email is distinct from v_email or lower(btrim(coalesce(o.data->>'email',''))) is distinct from v_email then
  v_status:='review';v_error:='recipient_mismatch';
 end if;
 insert into ae_promo_private.catalog_receipt_queue_v1(request_id,kind,user_id,recipient,snapshot,status,last_error)
 values(r.request_id,'confirmation',r.user_id,v_email,jsonb_build_object(
 'request',jsonb_build_object('request_id',r.request_id,'customer_name',r.customer_name,'email',r.email,'status',r.status,
 'personalization',jsonb_build_object('source',r.personalization->'source','request_kind',r.personalization->'request_kind','intent',r.personalization->'intent','linked_order_id',r.personalization->'linked_order_id')),
 'order',jsonb_build_object('id',o.data->'id','status',o.data->'status','email',o.data->'email','sourceCatalogRequestId',o.data->'sourceCatalogRequestId',
 'items',o.data->'items','total',o.data->'total','discountTotal',o.data->'discountTotal','delivery',o.data->'delivery','payment',o.data->'payment')),v_status,v_error)
 on conflict(request_id,kind) do nothing;
 return null;
end $$;
revoke all on function ae_promo_private.catalog_confirmation_enqueue_v1() from public,anon,authenticated;
create constraint trigger catalog_confirmation_enqueue_v1 after update of status on public.artessencia_shop_event_requests
 deferrable initially deferred for each row execute function ae_promo_private.catalog_confirmation_enqueue_v1();

-- Preserve the existing single-status API, and add the two-event owner projection.
create or replace function public.artessencia_catalog_receipt_status_v1(p_requests uuid[]) returns table(request_id uuid,status text,attempts integer,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';end if;
 if coalesce(cardinality(p_requests),0)>100 then raise exception 'too_many_requests';end if;
 return query select q.request_id,q.status,q.attempts,q.updated_at from ae_promo_private.catalog_receipt_queue_v1 q
 where q.user_id=auth.uid() and q.request_id=any(p_requests) and q.kind='receipt';
end $$;
create function public.artessencia_catalog_communication_status_v2(p_requests uuid[]) returns table(request_id uuid,kind text,status text,attempts integer,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';end if;
 if coalesce(cardinality(p_requests),0)>100 then raise exception 'too_many_requests';end if;
 return query select q.request_id,q.kind,q.status,q.attempts,q.updated_at from ae_promo_private.catalog_receipt_queue_v1 q
 where q.user_id=auth.uid() and q.request_id=any(p_requests);
end $$;
revoke all on function public.artessencia_catalog_communication_status_v2(uuid[]) from public,anon,authenticated;
grant execute on function public.artessencia_catalog_communication_status_v2(uuid[]) to authenticated;
