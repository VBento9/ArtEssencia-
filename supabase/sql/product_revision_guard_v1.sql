-- Candidate only. Do not apply to production without explicit authorization.
-- Required before enabling the revision-index cache. No historical data updates.
-- Preserves explicitly increasing timestamps and existing compare-and-swap filters.
begin;
create function public.artessencia_product_revision_guard_v1()
returns trigger language plpgsql security invoker set search_path = pg_catalog
as $guard$
begin
  if tg_op = 'INSERT' then
    if new.updated_at is null then new.updated_at := clock_timestamp(); end if;
  elsif old.updated_at is null then
    if new.updated_at is null then new.updated_at := clock_timestamp(); end if;
  elsif new.updated_at is null or new.updated_at <= old.updated_at then
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  if not isfinite(new.updated_at) then raise exception 'Product revision must be finite'; end if;
  return new;
end;
$guard$;
revoke all on function public.artessencia_product_revision_guard_v1() from public, anon, authenticated;
create trigger artessencia_product_revision_guard_v1
before insert or update on public.artessencia_v1_products
for each row execute function public.artessencia_product_revision_guard_v1();
commit;
-- Separate authorized rollback: remove this trigger, then this function.
-- Do not revert revisions or data. Disable revision-index cache before rollback.
