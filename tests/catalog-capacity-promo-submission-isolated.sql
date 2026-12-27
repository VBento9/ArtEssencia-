-- Run only against the isolated project, with no active catalogue owner or products.
do $test$
declare
 u uuid:=gen_random_uuid(); pid uuid:=gen_random_uuid(); campaign uuid:=gen_random_uuid();
 code1 text:='FICT-'||upper(gen_random_uuid()::text);code2 text:='FICT-'||upper(gen_random_uuid()::text);
 today date:=(clock_timestamp() at time zone 'Europe/Lisbon')::date;
 p jsonb; res jsonb; req uuid; actual jsonb; replay jsonb;
begin
 begin
 if exists(select 1 from public.store_owner where active) or exists(select 1 from public.store_products) then raise exception 'ISOLATED_FIXTURE_SCOPE_NOT_EMPTY';end if;
 insert into auth.users(id) values(u);
 insert into public.store_owner(user_id) values(u);
 insert into public.artessencia_v1_state(user_id,data,revision) values(u,'{"settings":{"catalogCapacityV20261204":{"rules":[{"id":"fict-limit","scope":"general","enabled":true,"daily":10},{"id":"fict-lead","scope":"general","enabled":true,"days":7}],"plans":[]}},"productionRuns":[]}',1);
 insert into public.artessencia_v1_products(user_id,id,data,name,price,active) values(u,pid,jsonb_build_object('id',pid,'code','FICT-A','price',12.5),'Artigo fictício',12.5,true);
 insert into public.store_products(backoffice_product_id,code,name,slug,price_online,active,available,personalization) values(pid::text,'FICT-A','Artigo fictício','fict-a',99,true,true,'{"pricing":{"mode":"fixed"}}');
 insert into public.ae_promo_campaigns_v1(id,user_id,data) values(campaign,u,jsonb_build_object('start',today-1,'end',today+30,'state','active','budgetCents',100000,'perCustomer',1));
 insert into public.ae_promo_codes_v1(code,user_id,campaign_id,prize,expires,state) values(code1,u,campaign,'{"kind":"percent","value":1000}',today+30,'generated'),(code2,u,campaign,'{"kind":"percent","value":1000}',today+30,'generated');
 p:=jsonb_build_object('capacity_mode','completion_v1','email','teste@example.invalid','delivery_date',today+9,'name','Cliente fictício','phone','100000011','message','Pedido de teste fictício','kind','order','privacy_consent',true,'client_request_id',gen_random_uuid(),'promo_code',code1,'expected_discount',12.5,'requested_order',jsonb_build_object('version',2,'items',jsonb_build_array(jsonb_build_object('version',1,'product_ref','FICT-A','quantity',10,'colors','[]'::jsonb,'fragrance','','price_mode','fixed','unit_price',12.5))));
 res:=public.catalog_submit_promo_order_v1(p);
 if res->>'request_id' is null then raise exception 'FAIL promotional submission %',res;end if;
 req:=(res->>'request_id')::uuid;
 if (res#>>'{promotion,subtotal}')::numeric is distinct from 125::numeric or (res#>>'{promotion,discount}')::numeric is distinct from 12.5::numeric or (res#>>'{promotion,total}')::numeric is distinct from 112.5::numeric then raise exception 'FAIL discount %',res;end if;
 select personalization into actual from public.artessencia_shop_event_requests where request_id=req and user_id=u;
 if actual#>>'{catalogCapacityV1,estimatedDate}' is distinct from (today+7)::text then raise exception 'FAIL capacity %',actual;end if;
 if not exists(select 1 from public.artessencia_shop_event_requests where request_id=req and event_date=today+9)
  or actual->>'requested_delivery_date' is distinct from (today+9)::text then raise exception 'FAIL requested delivery date';end if;
 if not exists(select 1 from public.ae_promo_codes_v1 where code=code1 and state='reserved' and application->>'requestId'=req::text) then raise exception 'FAIL promo reservation';end if;
 replay:=public.catalog_submit_promo_order_v1(p);
 if replay is distinct from res then raise exception 'FAIL idempotency %',replay;end if;
 if (select count(*) from public.artessencia_shop_event_requests where user_id=u)<>1 or (select count(*) from public.ae_promo_events_v1 where user_id=u and code=code1 and action='reserved')<>1 then raise exception 'FAIL replay duplicate';end if;
 p:=p||jsonb_build_object('phone','100000012','client_request_id',gen_random_uuid());
 res:=public.catalog_submit_promo_order_v1(p);
 if res->>'error' is distinct from 'PROMO_REJECTED' then raise exception 'FAIL reused code %',res;end if;
 p:=p||jsonb_build_object('promo_code',code2,'expected_discount',1,'client_request_id',gen_random_uuid());
 res:=public.catalog_submit_promo_order_v1(p);
 if res->>'error' is distinct from 'PROMO_CHANGED' then raise exception 'FAIL changed quote %',res;end if;
 if not exists(select 1 from public.ae_promo_codes_v1 where code=code2 and state='generated' and application is null) or (select count(*) from public.ae_promo_events_v1 where user_id=u and code=code2)<>0 then raise exception 'FAIL promo rollback';end if;
 if (select count(*) from public.artessencia_shop_event_requests where user_id=u)<>1 then raise exception 'FAIL request rollback';end if;
 actual:=public.catalog_capacity_preview_v1('[{"product_ref":"FICT-A","quantity":10}]');
 if actual->>'estimatedDate' is distinct from (today+8)::text then raise exception 'FAIL capacity rollback %',actual;end if;
 raise exception using errcode='ZX001',message='ROLLBACK_TEST_SUCCESS';
 exception when sqlstate 'ZX001' then if sqlerrm<>'ROLLBACK_TEST_SUCCESS' then raise;end if;
 end;
 if exists(select 1 from auth.users where id=u) or exists(select 1 from public.artessencia_v1_state where user_id=u) or exists(select 1 from public.artessencia_shop_event_requests where user_id=u) or exists(select 1 from public.store_owner where user_id=u) or exists(select 1 from public.store_products where backoffice_product_id=pid::text) or exists(select 1 from public.ae_promo_codes_v1 where code in (code1,code2)) or exists(select 1 from public.ae_promo_campaigns_v1 where id=campaign) then raise exception 'FAIL fixture rollback';end if;
end $test$;