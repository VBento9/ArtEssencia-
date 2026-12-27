-- ISOLATED TEST ONLY. Data and counters rolled back.
begin;
insert into auth.users(id,email) values('71ad2861-3d5a-4e4a-8218-000000000041','startup-a@example.invalid'),('71ad2861-3d5a-4e4a-8218-000000000042','startup-b@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','71ad2861-3d5a-4e4a-8218-000000000041',true),set_config('request.jwt.claims','{"sub":"71ad2861-3d5a-4e4a-8218-000000000041","role":"authenticated","app_metadata":{"artessencia_promo_test":true}}',true);
do $$begin
 if public.artessencia_next_manual_order_id_v1(2026) is distinct from 'AS-2026-0001' or public.artessencia_next_manual_order_id_v1(2026) is distinct from 'AS-2026-0002' then raise exception 'COUNTER_FAILED';end if;
 if exists(select 1 from public.artessencia_get_online_orders_v1()) then raise exception 'UNEXPECTED_ONLINE_ORDER';end if;
end$$;
select set_config('request.jwt.claim.sub','71ad2861-3d5a-4e4a-8218-000000000042',true),set_config('request.jwt.claims','{"sub":"71ad2861-3d5a-4e4a-8218-000000000042","role":"authenticated","app_metadata":{"artessencia_promo_test":true}}',true);
do $$begin
 if exists(select 1 from public.artessencia_order_counters where user_id<>auth.uid()) then raise exception 'CROSS_OWNER_COUNTER_LEAK';end if;
 if public.artessencia_next_manual_order_id_v1(2026) is distinct from 'AS-2026-0001' then raise exception 'COUNTER_NOT_ISOLATED';end if;
end$$;
select set_config('request.jwt.claims','{"sub":"71ad2861-3d5a-4e4a-8218-000000000042","role":"authenticated","app_metadata":{}}',true);
do $$declare denied boolean:=false;begin
 begin perform public.artessencia_next_manual_order_id_v1(2026);exception when others then if sqlerrm='TEST_ACCOUNT_REQUIRED' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'UNMARKED_COUNTER_ALLOWED';end if;
 if exists(select 1 from public.artessencia_order_counters) then raise exception 'UNMARKED_COUNTER_VISIBLE';end if;
end$$;
reset role;
do $$begin
 if (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename in ('artessencia_v1_clients','artessencia_v1_orders','artessencia_v1_products','artessencia_v1_quotes','artessencia_v1_state'))<>5 then raise exception 'REALTIME_PUBLICATION_MISSING';end if;
 if has_function_privilege('anon','public.artessencia_get_online_orders_v1()','EXECUTE') or has_function_privilege('anon','public.artessencia_next_manual_order_id_v1(integer)','EXECUTE') then raise exception 'ANON_RPC_ALLOWED';end if;
end$$;
select 'PASS startup RPCs, per-owner order counter, unmarked account denied, 5 realtime publication tables, anonymous RPC denied' as result;
rollback;
