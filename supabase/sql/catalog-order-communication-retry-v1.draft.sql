-- Owner-authorized retry of a known failed communication only.
-- Expedite a scheduled retry or retry an eligible reviewed failure.
-- Never resend an accepted message or reset provider idempotency lifetime.
create function public.artessencia_retry_catalog_communication_v1(p_request uuid,p_kind text) returns boolean
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';
 end if;
 if p_kind is null or p_kind not in ('receipt','confirmation') then raise exception 'invalid_kind';end if;
 update ae_promo_private.catalog_receipt_queue_v1 q
 set status='retry',next_attempt_at=now(),updated_at=now()
 where q.request_id=p_request and q.kind=p_kind and q.user_id=auth.uid()
 and (q.status='review' or (q.status='retry' and q.next_attempt_at>now())) and q.provider_id is null and q.attempts<6
 and q.first_attempt_at>now()-interval '23 hours'
 and q.last_error in ('provider_http_429','provider_http_408','provider_http_500','provider_http_502','provider_http_503','provider_http_504','provider_network_or_timeout','provider_concurrent_request','provider_missing_id')
 and (q.lease_until is null or q.lease_until<=now());
 get diagnostics n=row_count;
 return n=1;
end $$;
revoke all on function public.artessencia_retry_catalog_communication_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.artessencia_retry_catalog_communication_v1(uuid,text) to authenticated;
