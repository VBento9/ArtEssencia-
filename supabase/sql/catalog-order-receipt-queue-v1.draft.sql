-- Draft SQL, not yet applied. Activate only with the email worker and reviewed migration.
-- Existing requests are never backfilled; the insert trigger only handles new orders.
create table ae_promo_private.catalog_receipt_queue_v1 (
 request_id uuid primary key references public.artessencia_shop_event_requests(request_id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 recipient text not null,
 snapshot jsonb not null,
 status text not null default 'pending' check(status in ('pending','processing','retry','sent','review')),
 attempts integer not null default 0,
 first_attempt_at timestamptz,
 next_attempt_at timestamptz not null default now(),
 lease_until timestamptz,
 lease_token uuid,
 provider_id text,
 last_error text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table ae_promo_private.catalog_receipt_queue_v1 enable row level security;
revoke all on ae_promo_private.catalog_receipt_queue_v1 from public, anon, authenticated;
create index catalog_receipt_queue_due_v1 on ae_promo_private.catalog_receipt_queue_v1(next_attempt_at) where status in ('pending','retry','processing');
create index catalog_receipt_queue_recipient_v1 on ae_promo_private.catalog_receipt_queue_v1(user_id,recipient,created_at);

create function ae_promo_private.catalog_receipt_require_email_v1() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.personalization->>'source'='catalog' and new.personalization->>'request_kind'='catalog_contact'
 and new.personalization->>'intent'='order' then
  new.email:=lower(btrim(coalesce(new.email,'')));
  if length(new.email)>180 or new.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
   raise exception 'Indica um email válido para receber o resumo da encomenda.';
  end if;
 end if;
 return new;
end $$;
revoke all on function ae_promo_private.catalog_receipt_require_email_v1() from public,anon,authenticated;
create trigger catalog_receipt_require_email_v1 before insert on public.artessencia_shop_event_requests
 for each row execute function ae_promo_private.catalog_receipt_require_email_v1();

-- A deferred trigger reads the final committed order, including a promotion
-- reserved later in the same submission transaction.
create function ae_promo_private.catalog_receipt_enqueue_v1() returns trigger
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
 if (select count(*) from ae_promo_private.catalog_receipt_queue_v1 q where q.user_id=r.user_id and q.recipient=r.email and q.created_at>now()-interval '15 minutes')>=3
 or (select count(*) from ae_promo_private.catalog_receipt_queue_v1 q where q.user_id=r.user_id and q.recipient=r.email and q.created_at>now()-interval '24 hours')>=8 then
  v_status:='review';v_error:='recipient_rate_limit';
 elsif r.personalization#>'{requested_order,version}' is distinct from '2'::jsonb then
  v_status:='review';v_error:='legacy_order_format';
 end if;
 insert into ae_promo_private.catalog_receipt_queue_v1(request_id,user_id,recipient,snapshot,status,last_error)
 values(r.request_id,r.user_id,r.email,jsonb_build_object('request_id',r.request_id,'customer_name',r.customer_name,'email',r.email,
 'products',r.products,'personalization',r.personalization,'event_date',r.event_date,'notes',r.notes),v_status,v_error)
 on conflict(request_id) do nothing;
 return null;
end $$;
revoke all on function ae_promo_private.catalog_receipt_enqueue_v1() from public,anon,authenticated;
create constraint trigger catalog_receipt_enqueue_v1 after insert on public.artessencia_shop_event_requests
 deferrable initially deferred for each row execute function ae_promo_private.catalog_receipt_enqueue_v1();

-- Only the service-role worker may claim/settle work. No anonymous send RPC.
create function public.artessencia_claim_catalog_receipt_v1() returns jsonb
language plpgsql security definer set search_path='' as $$
declare q ae_promo_private.catalog_receipt_queue_v1%rowtype;
begin
 update ae_promo_private.catalog_receipt_queue_v1
 set status='review',last_error='retry_window_or_attempts_exhausted',lease_token=null,lease_until=null,updated_at=now()
 where status in ('retry','processing') and (lease_until is null or lease_until<=now())
 and (attempts>=6 or first_attempt_at<=now()-interval '23 hours');
 select * into q from ae_promo_private.catalog_receipt_queue_v1
 where ((status in ('pending','retry') and next_attempt_at<=now()) or (status='processing' and lease_until<=now()))
 and attempts<6 and (first_attempt_at is null or first_attempt_at>now()-interval '23 hours')
 order by next_attempt_at,created_at limit 1 for update skip locked;
 if not found then return null; end if;
 update ae_promo_private.catalog_receipt_queue_v1 set status='processing',attempts=attempts+1,
 first_attempt_at=coalesce(first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now()
 where request_id=q.request_id returning * into q;
 return jsonb_build_object('request_id',q.request_id,'user_id',q.user_id,'snapshot',q.snapshot,'lease_token',q.lease_token,'attempts',q.attempts);
end $$;
revoke all on function public.artessencia_claim_catalog_receipt_v1() from public,anon,authenticated;
grant execute on function public.artessencia_claim_catalog_receipt_v1() to service_role;

create function public.artessencia_settle_catalog_receipt_v1(p_request_id uuid,p_lease_token uuid,p_outcome text,p_provider_id text default null,p_error text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_outcome not in ('sent','retry','review') or p_outcome is null then raise exception 'invalid_outcome'; end if;
 if p_outcome='sent' and nullif(btrim(coalesce(p_provider_id,'')),'') is null then raise exception 'missing_provider_id';end if;
 update ae_promo_private.catalog_receipt_queue_v1 set
 status=case when p_outcome='retry' and (attempts>=6 or first_attempt_at<=now()-interval '23 hours') then 'review' else p_outcome end,
 provider_id=case when p_outcome='sent' then left(p_provider_id,500) else null end,
 last_error=case when p_outcome='sent' then null else left(coalesce(p_error,'unknown'),300) end,
 next_attempt_at=now()+make_interval(mins=>least(60,2^attempts::integer)::integer),
 lease_token=null,lease_until=null,updated_at=now()
 where request_id=p_request_id and lease_token=p_lease_token and status='processing';
 get diagnostics n=row_count;
 return n=1;
end $$;
revoke all on function public.artessencia_settle_catalog_receipt_v1(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.artessencia_settle_catalog_receipt_v1(uuid,uuid,text,text,text) to service_role;
