-- Executar apenas no projeto de ensaio. A operação não conserva dados.
begin;
set local statement_timeout='15s';
do $guard$
begin
 if exists(select from cron.job where active) or exists(select from ae_promo_private.catalog_communication_scheduler_v1 where enabled)
 or exists(select from pg_trigger where tgrelid='public.artessencia_shop_event_requests'::regclass and tgname like '%push%' and tgenabled<>'D')
 or (select count(*) from public.store_owner where active)<>1
 or not exists(select from public.store_owner o join auth.users u on u.id=o.user_id where active and u.raw_app_meta_data->'artessencia_promo_test'='true')
 then raise exception 'ISOLATED_FIXTURE_REQUIRED'; end if;
end $guard$;
-- MIGRATION_HERE
select set_config('request.jwt.claims',jsonb_build_object('sub',o.user_id,'role','authenticated','app_metadata',jsonb_build_object('artessencia_promo_test',true))::text,true) is not null from public.store_owner o where o.active;
set local role authenticated;
do $check$
declare
 rid uuid:=gen_random_uuid(); number text:='ENS-279-'||rid::text; actor uuid:=auth.uid();
 expected jsonb:='{"status":"Confirmada","items":[{"code":"AE-ENS-275","qty":1,"name":"Ensaio de preparação"}],"delivery":"2090-10-25"}';
 req jsonb; saved jsonb; got jsonb; version_before text; run_before bigint; first jsonb; second jsonb;
begin
 if has_function_privilege('anon','public.artessencia_preparation_v1(uuid,jsonb,jsonb)','execute') then raise exception 'ANON'; end if;
 insert into public.artessencia_v1_orders(id,user_id,status,total,subtotal,order_date,due_at,data)
 values(rid,actor,'Confirmada',0,0,current_date,'2090-10-25'::date,expected||jsonb_build_object('id',number,'_rid',rid));
 select xmin::text into version_before from public.artessencia_v1_orders where id=rid;
 select revision into run_before from public.artessencia_v1_state where user_id=actor;
 req:=jsonb_build_array(jsonb_build_object('rid',rid,'id',number,'expected',expected));
 first:=jsonb_build_object('revision',0,'checked',jsonb_build_array(repeat('a',64)));
 second:=jsonb_build_object('revision',0,'checked',jsonb_build_array(repeat('b',64)));
 got:=public.artessencia_preparation_v1(actor,req);
 if got#>>'{0,revision}' is distinct from '0' then raise exception 'EMPTY_FAILED'; end if;
 saved:=public.artessencia_preparation_v1(actor,req,first);
 if saved#>>'{0,revision}' is distinct from '1' or saved#>'{0,checked}' is distinct from first->'checked' then raise exception 'WRITE_FAILED'; end if;
 if public.artessencia_preparation_v1(actor,req) is distinct from saved then raise exception 'RESUME_FAILED'; end if;
 got:=public.artessencia_preparation_v1(actor,req,second);
 if got#>>'{0,state}' is distinct from 'conflict' or got#>'{0,checked}' is distinct from first->'checked' then raise exception 'CONFLICT_FAILED'; end if;
 got:=public.artessencia_preparation_v1(actor,jsonb_set(req,'{0,expected,items,0,qty}','2'::jsonb),second);
 if got#>>'{0,state}' is distinct from 'stale' then raise exception 'STALE_FAILED'; end if;
 if (select revision from public.artessencia_v1_state where user_id=actor) is distinct from run_before
   or (select xmin::text from public.artessencia_v1_orders where id=rid) is distinct from version_before
   or (select data->'items' from public.artessencia_v1_orders where id=rid) is distinct from expected->'items'
 then raise exception 'UNEXPECTED_BUSINESS_WRITE'; end if;
end $check$;
select true as checks_passed;
rollback;
