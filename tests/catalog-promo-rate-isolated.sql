-- TEST ONLY: synthetic data; execute after fixture and all six candidate SQL files in rollback transaction.
insert into auth.users(id,email) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321','catalog-promo-fixture@example.invalid');
select set_config('request.jwt.claim.sub','f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
insert into public.store_owner(user_id,active) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
do $$
declare u uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87321'; c jsonb; codes jsonb; k text; p jsonb; q jsonb; res jsonb; req uuid; denied boolean; i integer;
begin
 c:=public.artessencia_promo_manage_v1('create','{"data":{"name":"SYNTHETIC","prefix":"TEST","start":"2020-01-01","end":"2099-01-01","state":"active","budgetCents":10000,"minimumCents":0,"quantity":2,"perCustomer":2,"prizes":[{"kind":"percent","label":"10% DESCONTO","value":1000,"quantity":2,"costCents":0}]}}');
 codes:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',c->>'id','quantity',2));k:=codes->0->>'code';
 p:=jsonb_build_object('kind','order','name','Synthetic Customer','phone','910000001','email','test@example.invalid','message','Synthetic order for test','privacy_consent',true,'client_request_id',gen_random_uuid(),'delivery_date',current_date+10,'promo_code',k,'expected_discount',2,'requested_order','{"version":2,"items":[{"version":1,"product_ref":"CANDLE","quantity":2,"price_mode":"fixed","unit_price":10,"colors":[],"fragrance":""}]}'::jsonb);
 q:=public.catalog_quote_promo_v1(p);
 if q->>'error' is not null or (q->>'discount')::numeric is distinct from 2 or (q->>'total')::numeric is distinct from 18 or q->'reserved' is distinct from 'false'::jsonb then raise exception 'QUOTE_WRONG: %',q;end if;
 if (select state from public.ae_promo_codes_v1 where code=k) is distinct from 'generated' or exists(select 1 from public.artessencia_shop_event_requests where user_id=u) then raise exception 'QUOTE_MUTATED_ORDER';end if;
 res:=public.catalog_submit_promo_order_v1(p||jsonb_build_object('expected_discount',3));
 if res->>'error' is distinct from 'PROMO_CHANGED' then raise exception 'CHANGED_QUOTE_NOT_REJECTED: %',res;end if;
 if (select state from public.ae_promo_codes_v1 where code=k) is distinct from 'generated' or exists(select 1 from public.artessencia_shop_event_requests where user_id=u) then raise exception 'CHANGED_QUOTE_LEFT_RESIDUE';end if;
 denied:=false;begin perform public.catalog_submit_order_v2(p);exception when others then if sqlerrm='Utiliza a validação promocional do Catálogo' then denied:=true;else raise;end if;end;if not denied then raise exception 'OLD_ENDPOINT_BYPASS';end if;
 res:=public.catalog_submit_promo_order_v1(p);req:=(res->>'request_id')::uuid;
 if req is null or (res#>>'{promotion,total}')::numeric is distinct from 18 then raise exception 'SUBMIT_WRONG: %',res;end if;
 if public.catalog_submit_promo_order_v1(p) is distinct from res then raise exception 'REPLAY_WRONG';end if;
 res:=public.catalog_submit_promo_order_v1(p||jsonb_build_object('phone','910000002','client_request_id',gen_random_uuid()));
 if res->>'error' is distinct from 'PROMO_REJECTED' then raise exception 'SECOND_REQUEST_ACCEPTED';end if;
 if (select count(*) from public.artessencia_shop_event_requests where user_id=u)<>1 then raise exception 'DUPLICATE_REQUEST_RESIDUE';end if;
 for i in 1..10 loop
  res:=public.catalog_quote_promo_v1(p||jsonb_build_object('phone',case when i%2=0 then '+351910000003' else '910000003' end,'promo_code','INVALID'));
  if res->>'error' is distinct from 'PROMO_REJECTED' then raise exception 'INVALID_ATTEMPT_NOT_COUNTED: %',res;end if;
 end loop;
 res:=public.catalog_quote_promo_v1(p||jsonb_build_object('phone','00351910000003','promo_code','INVALID'));
 if res->>'error' is distinct from 'PROMO_RATE_LIMIT' then raise exception 'PHONE_LIMIT_FAILED: %',res;end if;
 -- Current global bucket has 16 calls; verify it never admits over 120.
 for i in 1..125 loop perform ae_promo_private.catalog_promo_allow_v1('92'||lpad(i::text,7,'0'));end loop;
 if ae_promo_private.catalog_promo_allow_v1('930000001') then raise exception 'GLOBAL_LIMIT_FAILED';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) x(role_name) where has_function_privilege(x.role_name,'ae_promo_private.catalog_promo_allow_v1(text)','EXECUTE') or has_function_privilege(x.role_name,'ae_promo_private.catalog_submit_order_core_v2(jsonb)','EXECUTE') or has_function_privilege(x.role_name,'ae_promo_private.catalog_quote_core_v1(jsonb)','EXECUTE') or has_table_privilege(x.role_name,'ae_promo_private.catalog_promo_attempts_v1','SELECT')) then raise exception 'PRIVATE_ACCESS';end if;
end $$;
select 'PASS: quote read-only, changed discount rollback, old RPC bypass blocked, reservation, replay, duplicate rejection, invalid attempts, normalized phone limit, global limit, private grants' as result;