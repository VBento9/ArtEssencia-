-- Only for the disposable Postgres service created by catalog-contact-inbox-sql-integration.sql.
-- Reuse the real capacity and submission paths. Only unrelated external fixture
-- dependencies (fragrance, quote, voucher balances) are replaced here.
create role service_role nologin;
create schema ae_promo_private;
create table public.artessencia_v1_state(user_id uuid primary key,data jsonb);
insert into public.artessencia_v1_state values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 '{"settings":{"catalogCapacityV20261204":{"rules":[{"id":"test","scope":"general","enabled":true,"days":7}],"plans":[]}}}');
create function public.catalog_quote_promo_v1(jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
create function ae_promo_private.catalog_fragrance_check_line_v1(uuid,jsonb,jsonb,jsonb)
 returns jsonb language sql as $$select $4$$;
create function ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb)
 returns jsonb language sql as $$select '{"subtotal":8,"discount":1,"total":7}'::jsonb$$;
\i sql/catalog-promo-rate-limit-REVIEW_ONLY.sql
\i supabase/migrations/20261204180000_catalog_capacity_pure_estimate_v1.sql
\i supabase/migrations/20261204180100_catalog_capacity_load_projection_v1.sql
\i supabase/migrations/20261204180200_catalog_capacity_reservation_v1.sql
\i supabase/migrations/20261204180400_catalog_capacity_completion_submission_v1.sql

-- Save the same payload and request across a change of contract.
create temp table old_payload as select jsonb_build_object(
 'kind','order','name','Cliente de ensaio','message','Encomenda de ensaio','email','teste@example.invalid',
 'phone','000111222','privacy_consent',true,'client_request_id',gen_random_uuid(),'capacity_mode','completion_v1',
 'requested_order','{"version":2,"items":[{"version":1,"product_ref":"AE-TEST-002","quantity":2,"colors":[],"fragrance":"","price_mode":"fixed","unit_price":4}]}'::jsonb
) as payload;
create temp table old_request as select public.catalog_submit_order_v2(payload) as id from old_payload;

\i sql/catalog-requested-delivery-REVIEW_ONLY.sql
do $test$
declare
 today date:=(now() at time zone 'Europe/Lisbon')::date;
 p jsonb:=(select payload from old_payload);
 original uuid:=(select id from old_request);
 req uuid; result jsonb; bad jsonb; detail text;
begin
 if public.catalog_submit_order_v2(p) is distinct from original then raise exception 'Lost legacy replay';end if;
 update public.artessencia_shop_event_requests set status='reviewing' where request_id=original;
 if exists(select from public.artessencia_shop_event_requests where request_id=original
           and (event_date is not null or personalization?'requested_delivery_date')) then raise exception 'Changed historical date';end if;
 p:=p||jsonb_build_object('client_request_id',gen_random_uuid(),'phone','000111223');
 foreach bad in array array['{}'::jsonb,'{"delivery_date":null}','{"delivery_date":""}','{"delivery_date":"2099-02-30"}',
  '{"delivery_date":"01/01/2099"}',jsonb_build_object('delivery_date',today+1)] loop
  begin
   perform public.catalog_submit_order_v2(p||bad);
   raise exception 'Missing or invalid date accepted %',bad;
  exception when sqlstate 'PT422' then
   get stacked diagnostics detail=pg_exception_detail;
   if detail is distinct from 'CATALOG_DELIVERY_DATE' then raise;end if;
  end;
 end loop;
 begin
  perform public.catalog_submit_contact_request_v1(p);
  raise exception 'Legacy contact path accepted an undated order';
 exception when sqlstate 'PT422' then null;
 end;
 p:=p||jsonb_build_object('delivery_date',today+2);
 req:=public.catalog_submit_order_v2(p);
 if public.catalog_submit_order_v2(p) is distinct from req then raise exception 'Lost retry';end if;
 if not exists(select from public.artessencia_shop_event_requests where request_id=req
   and event_date=today+2 and personalization->>'requested_delivery_date'=(today+2)::text
   and personalization->>'capacity_mode'='completion_v1'
   and personalization#>>'{catalogCapacityV1,estimatedDate}'=(today+7)::text) then raise exception 'Preference vs forecast';end if;
 perform set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
 result:=public.artessencia_confirm_catalog_order_v1(req,jsonb_build_object('id','AS-2026-9002','delivery',today+8,
  'payment','MB Way','items','[{"code":"AE-TEST-002","name":"Base","qty":2,"price":4}]'::jsonb));
 if result#>>'{order,delivery}' is distinct from (today+8)::text or not exists(
  select from public.artessencia_shop_event_requests where request_id=req and status='converted'
  and event_date=today+2 and personalization->>'requested_delivery_date'=(today+2)::text
 ) then raise exception 'Confirmation overwrote original date';end if;
 p:=p||jsonb_build_object('client_request_id',gen_random_uuid(),'phone','100111224','promo_code','TEST','expected_discount',1);
 begin
  perform public.catalog_submit_promo_order_v1(p-'delivery_date');
  raise exception 'Promotion masked a missing date';
 exception when sqlstate 'PT422' then null;
 end;
 result:=public.catalog_submit_promo_order_v1(p);
 if not exists(select from public.artessencia_shop_event_requests where request_id=(result->>'request_id')::uuid
   and event_date=today+2 and personalization->>'requested_delivery_date'=(today+2)::text
   and personalization#>>'{catalogPromotion,code}'='TEST')
   or public.catalog_submit_promo_order_v1(p) is distinct from result then raise exception 'Promotion date or retry';end if;
 if (select count(*) from public.artessencia_shop_event_requests)<>3 then raise exception 'Unexpected request count';end if;
end $test$;
\i sql/catalog-requested-delivery-ROLLBACK_REVIEW_ONLY.sql
do $test$
begin
 if ae_promo_private.catalog_capacity_delivery_compat_v1('{"capacity_mode":"completion_v1"}',2,current_date) is not null
   or (select count(*) from public.artessencia_shop_event_requests where event_date is not null)<>2
 then raise exception 'Rollback contract or persisted dates';end if;
end $test$;
\i sql/catalog-requested-delivery-REVIEW_ONLY.sql
\echo 'PASS: requested, estimated and agreed dates, old and new replays, promo, rollback and reapply'
