-- Owner-scoped status projection. No recipient, message content or provider secrets returned.
create function public.artessencia_catalog_receipt_status_v1(p_requests uuid[]) returns table(request_id uuid,status text,attempts integer,updated_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.store_owner o where o.user_id=auth.uid() and o.active is true) then
  raise exception 'forbidden' using errcode='42501';
 end if;
 if coalesce(cardinality(p_requests),0)>100 then raise exception 'too_many_requests';end if;
 return query select q.request_id,q.status,q.attempts,q.updated_at
 from ae_promo_private.catalog_receipt_queue_v1 q
 where q.user_id=auth.uid() and q.request_id=any(p_requests);
end $$;
revoke all on function public.artessencia_catalog_receipt_status_v1(uuid[]) from public,anon,authenticated;
grant execute on function public.artessencia_catalog_receipt_status_v1(uuid[]) to authenticated;
