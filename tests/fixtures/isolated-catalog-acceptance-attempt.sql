-- Isolated acceptance test only. Keep outside the production migration sequence.
-- A committed reservation consumes the attempt even if the caller loses its response.
create table ae_promo_private.catalog_receipt_acceptance_attempt_v1 (
  request_id uuid primary key check (request_id = 'ae051226-0001-4aa0-8e00-000000000001'),
  reserved_at timestamptz not null default clock_timestamp(),
  provider_id uuid,
  accepted_at timestamptz,
  check ((accepted_at is null) = (provider_id is null))
);
alter table ae_promo_private.catalog_receipt_acceptance_attempt_v1 enable row level security;
revoke all on ae_promo_private.catalog_receipt_acceptance_attempt_v1 from public, anon, authenticated, service_role;

create function public.artessencia_reserve_receipt_acceptance_v1() returns boolean
language sql security definer set search_path = '' as $$
  with reservation as (
    insert into ae_promo_private.catalog_receipt_acceptance_attempt_v1 (request_id)
    values ('ae051226-0001-4aa0-8e00-000000000001')
    on conflict (request_id) do nothing returning request_id
  )
  select exists (select 1 from reservation);
$$;

-- Reconciliation may repeat the same acknowledgement but cannot replace its ID.
create function public.artessencia_ack_receipt_acceptance_v1(p_provider_id uuid) returns boolean
language sql security definer set search_path = '' as $$
  with acknowledgement as (
    update ae_promo_private.catalog_receipt_acceptance_attempt_v1
    set provider_id = p_provider_id, accepted_at = coalesce(accepted_at, clock_timestamp())
    where request_id = 'ae051226-0001-4aa0-8e00-000000000001'
      and p_provider_id is not null and (provider_id is null or provider_id = p_provider_id)
    returning request_id
  )
  select exists (select 1 from acknowledgement);
$$;

revoke all on function public.artessencia_reserve_receipt_acceptance_v1() from public, anon, authenticated;
revoke all on function public.artessencia_ack_receipt_acceptance_v1(uuid) from public, anon, authenticated;
grant execute on function public.artessencia_reserve_receipt_acceptance_v1() to service_role;
grant execute on function public.artessencia_ack_receipt_acceptance_v1(uuid) to service_role;
