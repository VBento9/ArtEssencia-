do $test$
declare u uuid:=gen_random_uuid(); pid uuid:=gen_random_uuid(); req uuid; req2 uuid; replay uuid; p jsonb; actual jsonb; today date:=(clock_timestamp() at time zone 'Europe/Lisbon')::date; rejected boolean;
begin
 begin
 if exists(select 1 from public.store_owner where active) or exists(select 1 from public.store_products) then raise exception 'ISOLATED_FIXTURE_SCOPE_NOT_EMPTY';end if;
 insert into public.store_owner(user_id) values(u);
 insert into public.artessencia_v1_state(user_id,data,revision) values(u,'{"settings":{"catalogCapacityV20261204":{"rules":[{"id":"fict-limit","scope":"general","enabled":true,"daily":10},{"id":"fict-lead","scope":"general","enabled":true,"days":7}],"plans":[]}},"productionRuns":[]}',1);
 insert into public.artessencia_v1_products(user_id,id,data,name,price,active) values(u,pid,jsonb_build_object('id',pid,'code','FICT-A','price',12.5),'Artigo fictício',12.5,true);
 insert into public.store_products(backoffice_product_id,code,name,slug,price_online,active,available,personalization) values(pid::text,'FICT-A','Artigo fictício','fict-a',99,true,true,'{"pricing":{"mode":"fixed"}}');
 actual:=public.store_public_catalog_v1();
 if actual#>>'{products,0,price_direct}' is distinct from '12.5' then raise exception 'FAIL PVP %',actual;end if;
 actual:=public.catalog_capacity_preview_v1('[{"product_ref":"FICT-A","quantity":10}]');
 if actual->>'estimatedDate' is distinct from (today+7)::text then raise exception 'FAIL public preview %',actual;end if;
 p:=jsonb_build_object('capacity_mode','completion_v1','email','teste@example.invalid','delivery_date',today+9,'name','Cliente fictício','phone','000000001','message','Pedido de teste fictício','kind','order','privacy_consent',true,'client_request_id',gen_random_uuid(),'requested_order',jsonb_build_object('version',2,'items',jsonb_build_array(jsonb_build_object('version',1,'product_ref','FICT-A','quantity',10,'colors','[]'::jsonb,'fragrance','','price_mode','fixed','unit_price',12.5))));
 req:=public.catalog_submit_order_v2(p);
 select personalization into actual from public.artessencia_shop_event_requests where request_id=req and user_id=u;
 if actual#>>'{catalogCapacityV1,estimatedDate}' is distinct from (today+7)::text then raise exception 'FAIL reserve %',actual;end if;
 if not exists(select 1 from public.artessencia_shop_event_requests where request_id=req and event_date=today+9)
  or actual->>'requested_delivery_date' is distinct from (today+9)::text then raise exception 'FAIL requested delivery date';end if;
 replay:=public.catalog_submit_order_v2(p);
 if replay is distinct from req then raise exception 'FAIL replay';end if;
 p:=p||jsonb_build_object('phone','000000002','client_request_id',gen_random_uuid());
 req2:=public.catalog_submit_order_v2(p);
 select personalization into actual from public.artessencia_shop_event_requests where request_id=req2;
 if actual#>>'{catalogCapacityV1,estimatedDate}' is distinct from (today+8)::text then raise exception 'FAIL second date %',actual;end if;
 rejected:=false;begin perform public.catalog_capacity_preview_v1('[{"product_ref":"FICT-NOT-FOUND","quantity":10}]');exception when sqlstate 'P0001' then rejected:=true;end;if not rejected then raise exception 'FAIL unknown product';end if;
 rejected:=false;begin perform public.catalog_submit_order_v2(jsonb_set(p,'{requested_order,items,0,unit_price}','99'::jsonb)||jsonb_build_object('phone','000000003','client_request_id',gen_random_uuid()));exception when sqlstate 'P0001' then rejected:=true;end;if not rejected then raise exception 'FAIL old online price';end if;
 if (select count(*) from public.artessencia_shop_event_requests where user_id=u)<>2 then raise exception 'FAIL count';end if;
 raise exception using errcode='ZX001',message='ROLLBACK_TEST_SUCCESS';
 exception when sqlstate 'ZX001' then if sqlerrm<>'ROLLBACK_TEST_SUCCESS' then raise;end if;
 end;
 if exists(select 1 from public.artessencia_v1_state where user_id=u) or exists(select 1 from public.artessencia_shop_event_requests where user_id=u) or exists(select 1 from public.store_owner where user_id=u) or exists(select 1 from public.store_products where backoffice_product_id=pid::text) then raise exception 'FAIL rollback';end if;
end $test$;