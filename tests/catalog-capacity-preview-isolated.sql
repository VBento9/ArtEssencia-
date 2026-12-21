do $test$
declare u uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); today date:=(statement_timestamp() at time zone 'Europe/Lisbon')::date; items jsonb:='[{"product_ref":"FICT-A","quantity":10}]'; cfg jsonb:='{"settings":{"catalogCapacityV20261204":{"rules":[{"id":"daily","scope":"general","enabled":true,"daily":10},{"id":"lead","scope":"general","enabled":true,"minQty":6,"days":7}],"plans":[]}},"productionRuns":[]}'; result jsonb; actual jsonb; v jsonb; failed boolean;
begin
 begin
 insert into public.artessencia_v1_state(user_id,data,revision) values(u,cfg,1);
 result:=ae_promo_private.catalog_capacity_preview_for_owner_v1(u,items);
 if result is distinct from jsonb_build_object('configured',true,'quote',false,'estimatedDate',(today+7)::text) then raise exception 'FAIL first preview %',result;end if;
 if exists(select 1 from public.artessencia_shop_event_requests where user_id=u) then raise exception 'FAIL preview writes';end if;
 insert into public.artessencia_shop_event_requests(user_id,request_id,status,personalization) values(u,a,'new',jsonb_build_object('source','catalog','intent','order','requested_order',jsonb_build_object('version',2,'items',items))) returning personalization->'catalogCapacityV1' into actual;
 if actual is distinct from result then raise exception 'FAIL reservation mismatch %',actual;end if;
 result:=ae_promo_private.catalog_capacity_preview_for_owner_v1(u,items);
 if result->>'estimatedDate' is distinct from (today+8)::text then raise exception 'FAIL second preview %',result;end if;
 result:=ae_promo_private.catalog_capacity_preview_for_owner_v1(u,'[{"product_ref":"FICT-A","quantity":11}]');
 if result is distinct from '{"configured":true,"quote":true,"estimatedDate":null}'::jsonb then raise exception 'FAIL quote';end if;
 for v in select value from jsonb_array_elements('[[],[{"product_ref":"FICT-A","quantity":0}],[{"product_ref":"FICT-A","quantity":1.5}],[{"quantity":2}]]') loop
 failed:=false;begin perform ae_promo_private.catalog_capacity_preview_for_owner_v1(u,v);exception when sqlstate 'P0001' then failed:=true;end;if not failed then raise exception 'FAIL invalid %',v;end if;
 end loop;
 raise exception using errcode='ZX001',message='ROLLBACK_TEST_SUCCESS';
 exception when sqlstate 'ZX001' then if sqlerrm<>'ROLLBACK_TEST_SUCCESS' then raise;end if;
 end;
 if exists(select 1 from public.artessencia_v1_state where user_id=u) or exists(select 1 from public.artessencia_shop_event_requests where user_id=u) then raise exception 'FAIL rollback';end if;
end $test$;