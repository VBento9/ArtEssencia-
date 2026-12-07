-- Restore legacy navigation without changing any product assignment, edition or public product record.
-- Only the navigation singleton is removed; its exact previous value is retained privately.
create table ae_catalog_navigation_private.reverted_navigation_v1 (
 singleton boolean primary key default true check(singleton),
 navigation jsonb not null check(public.artessencia_catalog_navigation_valid_v1(navigation)),
 reverted_at timestamptz not null default now()
);
alter table ae_catalog_navigation_private.reverted_navigation_v1 enable row level security;
revoke all on ae_catalog_navigation_private.reverted_navigation_v1 from public,anon,authenticated;

create function ae_catalog_navigation_private.revert_v1(p_expected jsonb) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare current_value jsonb; before_feed jsonb;
begin
 if auth.uid() is null or not public.artessencia_catalog_navigation_is_owner_v1() then
  raise exception 'not authorized' using errcode='42501';
 end if;
 if not public.artessencia_catalog_navigation_valid_v1(p_expected) then
  raise exception 'Estrutura esperada inválida.' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(281207,1);
 select navigation into current_value from public.artessencia_catalog_navigation_v1 where singleton for update;
 if current_value is distinct from p_expected then
  raise exception 'Estrutura alterada noutra sessão. Atualiza antes de reverter.' using errcode='40001';
 end if;
 lock table public.store_owner,public.artessencia_v1_products,
  public.store_products,public.artessencia_shop_special_editions in share mode nowait;
 before_feed:=public.store_public_catalog_v1();
 insert into ae_catalog_navigation_private.reverted_navigation_v1(singleton,navigation,reverted_at)
 values(true,current_value,clock_timestamp()) on conflict(singleton) do update
 set navigation=excluded.navigation,reverted_at=excluded.reverted_at;
 delete from public.artessencia_catalog_navigation_v1 where singleton;
 if not found or public.store_public_navigation_v1() is not null or
    public.store_public_catalog_v1() is distinct from before_feed then
  raise exception 'Reversão não confirmada; operação anulada.' using errcode='23514';
 end if;
 return jsonb_build_object('reverted',true,'draft',current_value);
end
$fn$;
create function ae_catalog_navigation_private.read_reverted_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not public.artessencia_catalog_navigation_is_owner_v1() then
  raise exception 'not authorized' using errcode='42501';
 end if;
 return (select navigation from ae_catalog_navigation_private.reverted_navigation_v1 where singleton);
end
$fn$;
revoke all on function ae_catalog_navigation_private.revert_v1(jsonb) from public,anon,authenticated;
revoke all on function ae_catalog_navigation_private.read_reverted_v1() from public,anon,authenticated;
grant execute on function ae_catalog_navigation_private.revert_v1(jsonb) to authenticated;
grant execute on function ae_catalog_navigation_private.read_reverted_v1() to authenticated;
create function public.artessencia_revert_catalog_navigation_admin_v1(p_expected jsonb) returns jsonb
language sql security invoker set search_path='' as $fn$
 select ae_catalog_navigation_private.revert_v1(p_expected)
$fn$;
create function public.artessencia_read_reverted_catalog_navigation_admin_v1() returns jsonb
language sql stable security invoker set search_path='' as $fn$
 select ae_catalog_navigation_private.read_reverted_v1()
$fn$;
revoke all on function public.artessencia_revert_catalog_navigation_admin_v1(jsonb) from public,anon,authenticated;
revoke all on function public.artessencia_read_reverted_catalog_navigation_admin_v1() from public,anon,authenticated;
grant execute on function public.artessencia_revert_catalog_navigation_admin_v1(jsonb) to authenticated;
grant execute on function public.artessencia_read_reverted_catalog_navigation_admin_v1() to authenticated;
