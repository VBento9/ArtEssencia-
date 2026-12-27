-- ISOLATED TEST FIXTURE ONLY: thqhyetvxledlgjdtmzp.
-- Never install on production. Add missing startup and synchronization dependencies.
do $$begin
 if (select count(*) from pg_policies where policyname='promo_isolated_test_owner_all')<>6
 or to_regclass('public.artessencia_order_counters') is not null
 or to_regprocedure('public.artessencia_get_online_orders_v1()') is not null
 or to_regprocedure('public.artessencia_next_manual_order_id_v1(integer)') is not null then raise exception 'NOT_EXPECTED_ISOLATED_SCHEMA';end if;
end$$;
create table public.artessencia_order_counters(user_id uuid not null,year integer not null,last_number integer not null check(last_number>0),primary key(user_id,year));
alter table public.artessencia_order_counters enable row level security;
revoke all on public.artessencia_order_counters from public,anon,authenticated;
grant select,insert,update on public.artessencia_order_counters to authenticated;
create policy promo_test_counter_owner on public.artessencia_order_counters for all to authenticated
 using (user_id=(select auth.uid()) and coalesce((select auth.jwt())->'app_metadata'->>'artessencia_promo_test','false')='true')
 with check (user_id=(select auth.uid()) and coalesce((select auth.jwt())->'app_metadata'->>'artessencia_promo_test','false')='true');
create function public.artessencia_get_online_orders_v1() returns setof public.artessencia_v1_orders
 language sql stable security invoker set search_path='' as $$
 select * from public.artessencia_v1_orders where user_id=auth.uid() and coalesce(data->>'source','')='online_store' order by created_at desc
 $$;
create function public.artessencia_next_manual_order_id_v1(p_year integer) returns text
 language plpgsql security invoker set search_path='' as $$
 declare uid uuid:=auth.uid(); n integer;
 begin
  if uid is null or coalesce(auth.jwt()->'app_metadata'->>'artessencia_promo_test','false')<>'true' then raise exception 'TEST_ACCOUNT_REQUIRED';end if;
  if p_year is null or p_year not between 2000 and 2100 then raise exception 'INVALID_YEAR';end if;
  insert into public.artessencia_order_counters(user_id,year,last_number) values(uid,p_year,1)
  on conflict(user_id,year) do update set last_number=public.artessencia_order_counters.last_number+1 returning last_number into n;
  return 'AS-'||p_year::text||'-'||lpad(n::text,4,'0');
 end $$;
revoke all on function public.artessencia_get_online_orders_v1() from public,anon;
revoke all on function public.artessencia_next_manual_order_id_v1(integer) from public,anon;
grant execute on function public.artessencia_get_online_orders_v1() to authenticated;
grant execute on function public.artessencia_next_manual_order_id_v1(integer) to authenticated;
alter publication supabase_realtime add table public.artessencia_v1_clients,public.artessencia_v1_orders,public.artessencia_v1_products,public.artessencia_v1_quotes,public.artessencia_v1_state;
