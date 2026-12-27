-- Intentional copy of an accepted email: preserve every send event.
-- No activation, backfill, or outbound requests.
alter table ae_promo_private.catalog_receipt_queue_v1 add column send_no integer not null default 1 check(send_no between 1 and 3);
alter table ae_promo_private.catalog_receipt_queue_v1 drop constraint catalog_receipt_queue_v1_pkey;
alter table ae_promo_private.catalog_receipt_queue_v1 add primary key(request_id,kind,send_no);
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
 on conflict(request_id,kind,send_no) do nothing;
 return null;
end $$;

create or replace function ae_promo_private.catalog_confirmation_enqueue_v1() returns trigger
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
 where request_id=r.request_id and user_id=r.user_id and kind='receipt' and send_no=1;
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
 on conflict(request_id,kind,send_no) do nothing;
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
 -- Revalidate confirmation before every claim, including recovered leases.
 update ae_promo_private.catalog_receipt_queue_v1 c
 set status='review',last_error='confirmation_no_longer_current',lease_token=null,lease_until=null,updated_at=now()
 where c.kind='confirmation'
 and ((c.status in ('pending','retry') and c.next_attempt_at<=now()) or (c.status='processing' and c.lease_until<=now()))
 and not exists(
  select 1 from public.artessencia_shop_event_requests r
  join public.artessencia_v1_orders o on o.user_id=r.user_id and o.id::text=r.personalization->>'linked_order_rid'
  where r.request_id=c.request_id and r.user_id=c.user_id and r.status='converted'
  and r.email=c.recipient and o.data->>'email'=c.recipient
  and o.status in ('Confirmada','Em produção','Pronta','Entregue')
  and o.data->'items' is not distinct from c.snapshot#>'{order,items}'
  and o.data->'total' is not distinct from c.snapshot#>'{order,total}'
  and coalesce(o.data->'discountTotal','0'::jsonb) is not distinct from coalesce(nullif(c.snapshot#>'{order,discountTotal}','null'::jsonb),'0'::jsonb)
  and o.data->'delivery' is not distinct from c.snapshot#>'{order,delivery}'
  and o.data->'payment' is not distinct from c.snapshot#>'{order,payment}'
 );
 select * into q from ae_promo_private.catalog_receipt_queue_v1 candidate
 where (kind='receipt' or exists(select 1 from ae_promo_private.catalog_receipt_queue_v1 prev where prev.request_id=candidate.request_id and prev.kind='receipt' and prev.send_no=1 and prev.status in ('sent','review')))
 and ((status in ('pending','retry') and next_attempt_at<=now()) or (status='processing' and lease_until<=now()))
 and attempts<6 and (first_attempt_at is null or first_attempt_at>now()-interval '23 hours')
 order by next_attempt_at,created_at limit 1 for update skip locked;
 if not found then return null; end if;
 update ae_promo_private.catalog_receipt_queue_v1 set status='processing',attempts=attempts+1,
 first_attempt_at=coalesce(first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '5 minutes',updated_at=now()
 where request_id=q.request_id and kind=q.kind and send_no=q.send_no returning * into q;
 return jsonb_build_object('request_id',q.request_id,'kind',q.kind,'send_no',q.send_no,'user_id',q.user_id,'snapshot',q.snapshot,'lease_token',q.lease_token,'attempts',q.attempts);
end $$;

create or replace function public.artessencia_catalog_receipt_status_v1(p_requests uuid[]) returns table(request_id uuid,status text,attempts integer,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';end if;
 if coalesce(cardinality(p_requests),0)>100 then raise exception 'too_many_requests';end if;
 return query select q.request_id,q.status,q.attempts,q.updated_at from ae_promo_private.catalog_receipt_queue_v1 q
 where q.user_id=auth.uid() and q.request_id=any(p_requests) and q.kind='receipt' and q.send_no=1;
end $$;

create or replace function public.artessencia_catalog_communication_status_v2(p_requests uuid[]) returns table(request_id uuid,kind text,status text,attempts integer,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';end if;
 if coalesce(cardinality(p_requests),0)>100 then raise exception 'too_many_requests';end if;
 return query select q.request_id,q.kind,q.status,q.attempts,q.updated_at from ae_promo_private.catalog_receipt_queue_v1 q
 where q.user_id=auth.uid() and q.request_id=any(p_requests) and q.send_no=(select max(h.send_no) from ae_promo_private.catalog_receipt_queue_v1 h where h.request_id=q.request_id and h.kind=q.kind);
end $$;

create or replace function public.artessencia_retry_catalog_communication_v1(p_request uuid,p_kind text) returns boolean
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';
 end if;
 if p_kind is null or p_kind not in ('receipt','confirmation') then raise exception 'invalid_kind';end if;
 update ae_promo_private.catalog_receipt_queue_v1 q
 set status='retry',next_attempt_at=now(),updated_at=now()
 where q.request_id=p_request and q.kind=p_kind and q.user_id=auth.uid() and q.send_no=(select max(h.send_no) from ae_promo_private.catalog_receipt_queue_v1 h where h.request_id=q.request_id and h.kind=q.kind)
 and (q.status='review' or (q.status='retry' and q.next_attempt_at>now())) and q.provider_id is null and q.attempts<6
 and q.first_attempt_at>now()-interval '23 hours'
 and q.last_error in ('provider_http_429','provider_http_408','provider_http_500','provider_http_502','provider_http_503','provider_http_504','provider_network_or_timeout','provider_concurrent_request','provider_missing_id')
 and (q.lease_until is null or q.lease_until<=now());
 get diagnostics n=row_count;
 return n=1;
end $$;

create function public.artessencia_resend_catalog_communication_v1(p_request uuid,p_kind text,p_expected_send_no integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare q ae_promo_private.catalog_receipt_queue_v1%rowtype;
 r public.artessencia_shop_event_requests%rowtype;
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';end if;
 if p_kind is null or p_kind not in ('receipt','confirmation') or p_expected_send_no is null then raise exception 'invalid_arguments';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('catalog-resend:'||p_request::text||':'||p_kind,0));
 select * into q from ae_promo_private.catalog_receipt_queue_v1
 where request_id=p_request and kind=p_kind and user_id=auth.uid()
 order by send_no desc limit 1 for update;
 if not found or q.send_no<>p_expected_send_no or q.send_no>=3 or q.status<>'sent' or nullif(q.provider_id,'') is null or q.updated_at>now()-interval '2 minutes' then return false;end if;
 select * into r from public.artessencia_shop_event_requests where request_id=p_request and user_id=auth.uid();
 if not found or r.email is distinct from q.recipient or r.status='dismissed' then return false;end if;
 -- For a confirmation, refuse to resend an outdated or cancelled operational order.
 if p_kind='confirmation' and not exists(select 1 from public.artessencia_v1_orders o
 where o.user_id=auth.uid() and o.id::text=r.personalization->>'linked_order_rid'
 and o.status in ('Confirmada','Em produção','Pronta','Entregue')
 and o.data->'items'=q.snapshot#>'{order,items}' and o.data->'total'=q.snapshot#>'{order,total}'
 and o.data->'discountTotal'=q.snapshot#>'{order,discountTotal}' and o.data->'delivery'=q.snapshot#>'{order,delivery}'
 and o.data->'payment'=q.snapshot#>'{order,payment}' and o.data->>'email'=q.recipient) then return false;end if;
 insert into ae_promo_private.catalog_receipt_queue_v1(request_id,kind,send_no,user_id,recipient,snapshot)
 values(q.request_id,q.kind,q.send_no+1,q.user_id,q.recipient,q.snapshot)
 on conflict(request_id,kind,send_no) do nothing;
 return found;
end $$;
revoke all on function public.artessencia_resend_catalog_communication_v1(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.artessencia_resend_catalog_communication_v1(uuid,text,integer) to authenticated;

create function public.artessencia_catalog_communication_history_v3(p_requests uuid[]) returns table(request_id uuid,kind text,send_no integer,status text,attempts integer,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';end if;
 if coalesce(cardinality(p_requests),0)>100 then raise exception 'too_many_requests';end if;
 return query select q.request_id,q.kind,q.send_no,q.status,q.attempts,q.updated_at
 from ae_promo_private.catalog_receipt_queue_v1 q where q.user_id=auth.uid() and q.request_id=any(p_requests)
 order by q.request_id,q.kind,q.send_no;
end $$;
revoke all on function public.artessencia_catalog_communication_history_v3(uuid[]) from public,anon,authenticated;
grant execute on function public.artessencia_catalog_communication_history_v3(uuid[]) to authenticated;

-- Final server-side authorization immediately before contacting the provider.
create or replace function public.artessencia_authorize_catalog_send_v1(p_request uuid,p_lease uuid,p_recipient text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from ae_promo_private.catalog_receipt_queue_v1 c
  join public.artessencia_shop_event_requests r on r.request_id=c.request_id and r.user_id=c.user_id
  where c.request_id=p_request and c.lease_token=p_lease and c.status='processing' and c.lease_until>now()
  and c.recipient=p_recipient and r.email=c.recipient and r.status<>'dismissed'
  and (c.kind='receipt' or (c.kind='confirmation' and r.status='converted' and exists(
   select 1 from public.artessencia_v1_orders o
   where o.user_id=r.user_id and o.id::text=r.personalization->>'linked_order_rid'
   and o.status in ('Confirmada','Em produção','Pronta','Entregue')
   and o.data->>'email'=c.recipient
   and o.data->'items' is not distinct from c.snapshot#>'{order,items}'
   and o.data->'total' is not distinct from c.snapshot#>'{order,total}'
   and coalesce(nullif(o.data->'discountTotal','null'::jsonb),'0'::jsonb) is not distinct from coalesce(nullif(c.snapshot#>'{order,discountTotal}','null'::jsonb),'0'::jsonb)
   and o.data->'delivery' is not distinct from c.snapshot#>'{order,delivery}'
   and o.data->'payment' is not distinct from c.snapshot#>'{order,payment}'
  )))
 );
$$;
revoke all on function public.artessencia_authorize_catalog_send_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.artessencia_authorize_catalog_send_v1(uuid,uuid,text) to service_role;
