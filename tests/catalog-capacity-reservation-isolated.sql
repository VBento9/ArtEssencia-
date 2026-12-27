do $test$
declare
 u uuid:=gen_random_uuid(); u2 uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
 today date:=(clock_timestamp() at time zone 'Europe/Lisbon')::date;
 payload jsonb:=jsonb_build_object('source','catalog','intent','order','requested_order',jsonb_build_object('version',2,'items',jsonb_build_array(jsonb_build_object('product_ref','FICT-A','quantity',10))));
 cfg jsonb:=jsonb_build_object('settings',jsonb_build_object('catalogCapacityV20261204',jsonb_build_object('rules',jsonb_build_array(jsonb_build_object('id','daily','scope','general','enabled',true,'daily',10),jsonb_build_object('id','lead','scope','general','enabled',true,'minQty',6,'days',7)),'plans','[]'::jsonb)),'productionRuns','[]'::jsonb);
 actual jsonb;
begin
 begin
 insert into public.artessencia_v1_state(user_id,data,revision) values(u,cfg,1),(u2,'{}'::jsonb,1);
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u,a,'new',payload||jsonb_build_object('catalogCapacityV1',jsonb_build_object('estimatedDate','2000-01-01'))) returning personalization->'catalogCapacityV1' into actual;
 if actual->>'estimatedDate' is distinct from (today+7)::text then raise exception 'FAIL first reservation %',actual;end if;
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u,b,'new',payload) returning personalization->'catalogCapacityV1' into actual;
 if actual->>'estimatedDate' is distinct from (today+8)::text then raise exception 'FAIL second reservation %',actual;end if;
 update public.artessencia_shop_event_requests set status='dismissed' where request_id=a;
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u,c,'new',payload) returning personalization->'catalogCapacityV1' into actual;
 if actual->>'estimatedDate' is distinct from (today+7)::text then raise exception 'FAIL released reservation %',actual;end if;
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u,d,'new',jsonb_set(payload,'{requested_order,items,0,quantity}','11')) returning personalization->'catalogCapacityV1' into actual;
 if actual->'quote' is distinct from 'true'::jsonb or actual->'estimatedDate' is distinct from 'null'::jsonb then raise exception 'FAIL consultation %',actual;end if;
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u2,e,'new',payload) returning personalization->'catalogCapacityV1' into actual;
 if actual->'configured' is distinct from 'false'::jsonb then raise exception 'FAIL no rules / owner separation %',actual;end if;
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u,f,'new',jsonb_build_object('source','catalog','intent','information')) returning personalization into actual;
 if actual?'catalogCapacityV1' then raise exception 'FAIL information enquiry';end if;
 raise exception using errcode='ZX001',message='ROLLBACK_TEST_SUCCESS';
 exception when sqlstate 'ZX001' then
 if sqlerrm<>'ROLLBACK_TEST_SUCCESS' then raise;end if;
 end;
 if exists(select 1 from public.artessencia_v1_state where user_id in (u,u2)) or exists(select 1 from public.artessencia_shop_event_requests where user_id in (u,u2)) then raise exception 'FAIL rollback';end if;
end $test$;
