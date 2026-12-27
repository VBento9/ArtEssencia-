-- TEST ONLY: isolated schema parity, rolled back.
alter table public.artessencia_shop_event_requests alter column request_id set default gen_random_uuid(), add column customer_name text, add column phone text, add column email text, add column event_type text, add column event_date date, add column unidade_qty integer, add column products jsonb, add column personalization jsonb, add column notes text, add column updated_at timestamptz;
create table public.store_owner(user_id uuid,active boolean,created_at timestamptz default now());
create table public.store_settings(key text,value jsonb);
create table public.store_products(code text,name text,active boolean);
create function public.store_public_catalog_v1() returns jsonb language sql set search_path='' as $$select jsonb_set('{"products":[{"code":"CANDLE","name":"Synthetic Candle","price_direct":10,"personalization":{"colors":{"max":0,"palette":[]},"fragrance":{"enabled":false,"options":[]},"pricing":{"mode":"fixed"}}}]}'::jsonb, '{products,0,price_direct}', to_jsonb(coalesce(nullif(current_setting('artessencia_test.price',true),''),'10')::numeric))$$;

-- LOAD CANDIDATE SQL HERE
insert into auth.users(id,email) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321','catalog-promo-fixture@example.invalid');
select set_config('request.jwt.claim.sub','f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
insert into public.store_owner(user_id,active) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
do $$
declare u uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87321'; c jsonb; codes jsonb; k text; k2 text; req uuid; req2 uuid; req3 uuid; payload jsonb; order_data jsonb; result jsonb; rid uuid; denied boolean;
begin
 c:=public.artessencia_promo_manage_v1('create','{"data":{"name":"SYNTHETIC","prefix":"TEST","start":"2020-01-01","end":"2099-01-01","state":"active","budgetCents":10000,"minimumCents":0,"quantity":2,"perCustomer":2,"prizes":[{"kind":"percent","label":"10% DESCONTO","value":1000,"quantity":2,"costCents":0}]}}');
 codes:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',c->>'id','quantity',2));k:=codes->0->>'code';k2:=codes->1->>'code';
 payload:=jsonb_build_object('kind','order','name','Synthetic Customer','phone','910000001','email','test@example.invalid','message','Synthetic order for test','privacy_consent',true,'client_request_id',gen_random_uuid(),'delivery_date',current_date+10,'promo_code',k,'requested_order','{"version":2,"items":[{"version":1,"product_ref":"CANDLE","quantity":2,"price_mode":"fixed","unit_price":10,"colors":[],"fragrance":""}]}'::jsonb);
 req:=public.catalog_submit_order_v2(payload);
 if (select personalization#>>'{catalogPromotion,total}' from public.artessencia_shop_event_requests where request_id=req)::numeric is distinct from 18 then raise exception 'SUBMIT_DISCOUNT_WRONG';end if;
 if public.catalog_submit_order_v2(payload) is distinct from req then raise exception 'SUBMIT_REPLAY_FAILED';end if;
 perform set_config('artessencia_test.price','12',true);
 if public.catalog_submit_order_v2(payload) is distinct from req then raise exception 'PRICE_CHANGE_REPLAY_FAILED';end if;
 denied:=false;
 begin
  perform public.catalog_submit_order_v2((payload-'promo_code')||jsonb_build_object('phone','910000004','client_request_id',gen_random_uuid()));
 exception when raise_exception then
  if sqlerrm<>'O preço do catálogo mudou. Atualiza o artigo e revê a encomenda.' then raise;end if;
  denied:=true;
 end;
 if not denied then raise exception 'NEW_REQUEST_STALE_PRICE_ACCEPTED';end if;
 perform set_config('artessencia_test.price','10',true);
 insert into public.store_settings(key,value) values ('catalog_status','{"mode":"closed"}');
 if public.catalog_submit_order_v2(payload) is distinct from req then raise exception 'CLOSED_CATALOG_REPLAY_FAILED';end if;
 denied:=false;
 begin
  perform public.catalog_submit_order_v2((payload-'promo_code')||jsonb_build_object('phone','910000004','client_request_id',gen_random_uuid()));
 exception when raise_exception then
  if sqlerrm<>'Catálogo temporariamente fechado a novas encomendas' then raise;end if;
  denied:=true;
 end;
 if not denied then raise exception 'CLOSED_CATALOG_NEW_REQUEST_ACCEPTED';end if;
 delete from public.store_settings where key='catalog_status';
 denied:=false;begin perform public.catalog_submit_order_v2(payload||jsonb_build_object('phone','910000002'));exception when others then if sqlerrm='O pedido já foi enviado com dados diferentes' then denied:=true;else raise;end if;end;if not denied then raise exception 'ALTERED_REPLAY_ACCEPTED';end if;
 denied:=false;begin perform public.catalog_submit_order_v2(payload||jsonb_build_object('phone','910000002','client_request_id',gen_random_uuid()));exception when others then if sqlerrm='Código promocional indisponível para esta encomenda' then denied:=true;else raise;end if;end;if not denied then raise exception 'DUPLICATE_CODE_ACCEPTED';end if;
 if (select count(*) from public.artessencia_shop_event_requests where user_id=u)<>1 then raise exception 'FAILED_SUBMIT_LEFT_REQUEST';end if;
 denied:=false;begin update public.artessencia_shop_event_requests set status='converted' where request_id=req;exception when others then if sqlerrm='PROMO_TRANSFER_REQUIRED' then denied:=true;else raise;end if;end;if not denied then raise exception 'CONVERSION_BYPASS';end if;
 order_data:=jsonb_build_object('id','AS-2026-9001','delivery',current_date+10,'payment','Outro','items','[{"code":"CANDLE","name":"Synthetic Candle","qty":2,"price":10}]'::jsonb);
 result:=public.artessencia_confirm_catalog_order_v1(req,order_data);rid:=(result#>>'{order,_rid}')::uuid;
 if (result#>>'{order,total}')::numeric is distinct from 18 or (select state from public.ae_promo_codes_v1 where code=k) is distinct from 'reserved' then raise exception 'CONFIRM_WRONG';end if;
 result:=public.artessencia_confirm_catalog_order_v1(req,order_data);
 if result->>'reused' is distinct from 'true' or (result#>>'{order,_rid}')::uuid is distinct from rid then raise exception 'CONFIRM_REPLAY';end if;
 update public.artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id=rid;
 if (select state from public.ae_promo_codes_v1 where code=k) is distinct from 'used' then raise exception 'NOT_USED';end if;
 req2:=public.catalog_submit_order_v2(payload||jsonb_build_object('phone','910000002','client_request_id',gen_random_uuid(),'promo_code',k2));
 update public.artessencia_shop_event_requests set status='reviewing' where request_id=req2;
 update public.artessencia_shop_event_requests set status='dismissed' where request_id=req2;
 if (select state from public.ae_promo_codes_v1 where code=k2) is distinct from 'generated' or (select personalization#>>'{catalogPromotion,state}' from public.artessencia_shop_event_requests where request_id=req2) is distinct from 'released' then raise exception 'DISMISS_FAILED';end if;
 req3:=public.catalog_submit_order_v2((payload-'promo_code')||jsonb_build_object('phone','910000003','client_request_id',gen_random_uuid()));
 result:=public.artessencia_confirm_catalog_order_v1(req3,order_data||jsonb_build_object('id','AS-2026-9002'));
 if (result#>>'{order,total}')::numeric is distinct from 20 then raise exception 'NO_CODE_REGRESSION';end if;
end $$;
select 'PASS: public submission, atomic rollback, token replay, confirmation, payment, refusal, no-code compatibility' as result;
