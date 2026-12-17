-- Coordinate with Catálogo 2.7.38. Run as one transaction after the capacity
-- migrations. Replays return before this validation. No historical data changes.
begin;
set local lock_timeout='5s';
do $check$
begin
 if to_regprocedure('ae_promo_private.catalog_capacity_delivery_compat_v1(jsonb,integer,date)') is null
    or position('ae_promo_private.catalog_capacity_delivery_compat_v1(' in
      pg_get_functiondef('ae_promo_private.catalog_submit_order_core_v2(jsonb)'::regprocedure))=0
 then raise exception 'Missing catalogue capacity submission contract'; end if;
end $check$;

-- Separate the customer's preference from the production estimate. The current
-- checkout uses two Lisbon calendar days. Older clients retain their tiers.
create or replace function ae_promo_private.catalog_capacity_delivery_compat_v1(
 p_payload jsonb,p_total integer,p_today date
) returns date language plpgsql immutable security invoker set search_path=pg_catalog
as $$
declare
 raw_day text:=p_payload->>'delivery_date';
 requested date;
 minimum_days integer;
begin
 if p_payload ? 'capacity_mode' and p_payload->>'capacity_mode' is distinct from 'completion_v1'
 then raise exception 'Modo de capacidade inválido';end if;
 minimum_days:=case when p_payload ? 'capacity_mode' or p_total<=4 then 2 when p_total<=10 then 6 else 7 end;
 -- A dedicated SQLSTATE also survives the promo wrapper, which masks P0001.
 if jsonb_typeof(p_payload->'delivery_date')='string' and raw_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
  begin
   requested:=raw_day::date;
  exception when datetime_field_overflow or invalid_datetime_format then requested:=null;
  end;
 end if;
 if requested is null or p_today is null or requested<p_today+minimum_days then
  raise sqlstate 'PT422' using message='Indica uma data pretendida de entrega válida com a antecedência mínima.',detail='CATALOG_DELIVERY_DATE';
 end if;
 return requested;
end $$;

-- The original completion_v1 core writes the validated day to event_date but
-- strips requested_delivery_date from JSON. Restore it from the typed column
-- and also guard the older contact RPC against undated orders. Other contacts,
-- quotes and updates to orders that predate this change must still work.
create function ae_promo_private.catalog_requested_delivery_v1()
returns trigger language plpgsql security invoker set search_path=pg_catalog
as $$
begin
 if new.event_date is null or not isfinite(new.event_date)
    or new.event_date<(now() at time zone 'Europe/Lisbon')::date+2 then
  raise sqlstate 'PT422' using message='Indica uma data pretendida de entrega válida com a antecedência mínima.',detail='CATALOG_DELIVERY_DATE';
 end if;
 new.personalization:=new.personalization||jsonb_build_object('requested_delivery_date',new.event_date);
 return new;
end $$;
revoke all on function ae_promo_private.catalog_requested_delivery_v1() from public,anon,authenticated;
create trigger ae_catalog_requested_delivery_v1 before insert on public.artessencia_shop_event_requests
 for each row when (new.personalization->>'source'='catalog'
                and new.personalization->>'request_kind'='catalog_contact'
                and new.personalization->>'intent'='order')
 execute function ae_promo_private.catalog_requested_delivery_v1();
commit;
