-- ONLY synthetic fixtures in isolated Supabase, in same transaction as candidate.
insert into auth.users(id,email) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321','catalog-promo-fixture@example.invalid');
select set_config('request.jwt.claim.sub','f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
insert into public.artessencia_shop_event_requests(user_id,request_id,status,created_at) values
('f55e71c0-6c2a-4f4e-9af0-224f81e87321','f55e71c0-6c2a-4f4e-9af0-224f81e87322','new',now()),
('f55e71c0-6c2a-4f4e-9af0-224f81e87321','f55e71c0-6c2a-4f4e-9af0-224f81e87323','new',now());
insert into public.artessencia_v1_orders(user_id,id,status,total,data) values
('f55e71c0-6c2a-4f4e-9af0-224f81e87321','f55e71c0-6c2a-4f4e-9af0-224f81e87324','Pedido',20,'{"id":"SYNTHETIC","items":[{"code":"CANDLE","qty":2,"price":10,"cost":3}],"subtotal":20,"total":20,"paid":0,"contact":"910000001","discountTotal":0}');
do $$
declare u uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87321'; req uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87322'; other uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87323'; ord uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87324'; c jsonb; codes jsonb; code1 text; code2 text; r jsonb; lines jsonb:='[{"version":1,"product_ref":"CANDLE","quantity":2,"price_mode":"fixed","unit_price":10,"colors":[],"fragrance":""}]'; denied boolean;
begin
 c:=public.artessencia_promo_manage_v1('create','{"data":{"name":"SYNTHETIC","prefix":"TEST","start":"2020-01-01","end":"2099-01-01","state":"active","budgetCents":10000,"minimumCents":0,"quantity":2,"perCustomer":2,"prizes":[{"kind":"percent","label":"10% DESCONTO","value":1000,"quantity":2,"costCents":0}]}}');
 codes:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',c->>'id','quantity',2));code1:=codes->0->>'code';code2:=codes->1->>'code';
 r:=ae_promo_private.reserve_catalog_money_v1(u,req,code1,'910000001',lines);
 if (r->>'discount')::numeric is distinct from 2 or (r->>'total')::numeric is distinct from 18 then raise exception 'WRONG_TOTAL';end if;
 if ae_promo_private.reserve_catalog_money_v1(u,req,code1,'+351910000001',lines) is distinct from r then raise exception 'REPLAY_FAILED';end if;
 denied:=false;begin perform ae_promo_private.reserve_catalog_money_v1(u,other,code1,'910000002',lines);exception when others then if sqlerrm='PROMO_UNAVAILABLE' then denied:=true;else raise;end if;end;if not denied then raise exception 'DOUBLE_RESERVATION';end if;
 denied:=false;begin perform ae_promo_private.reserve_catalog_money_v1(u,req,code2,'910000001',lines);exception when others then if sqlerrm='PROMO_REQUEST_ALREADY_RESERVED' then denied:=true;else raise;end if;end;if not denied then raise exception 'TWO_CODES_PER_REQUEST';end if;
 denied:=false;begin perform public.artessencia_promo_checkout_v1(code1,ord,'reserve');exception when others then if sqlerrm='CODE_UNAVAILABLE' then denied:=true;else raise;end if;end;if not denied then raise exception 'BACKOFFICE_BYPASS';end if;
 denied:=false;begin perform ae_promo_private.reserve_catalog_money_v1(u,req,code1,'910000001',jsonb_set(lines,'{0,quantity}','3'));exception when others then if sqlerrm='PROMO_REPLAY_CONFLICT' then denied:=true;else raise;end if;end;if not denied then raise exception 'ALTERED_REPLAY';end if;
 if (select count(*) from public.ae_promo_events_v1 where code=code1 and action='reserved')<>1 then raise exception 'DUPLICATE_EVENT';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) x(role_name) where has_function_privilege(x.role_name,'ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb)','EXECUTE')) then raise exception 'PUBLIC_EXECUTION';end if;
end $$;
select 'PASS: discount, replay, altered replay, distinct customer, one code per request, Backoffice block, one event, private grants' as result;
