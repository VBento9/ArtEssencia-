-- Isolated database only. Synthetic user/orders and campaign are rolled back.
begin;
insert into auth.users(id,email) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','promo-fixture@example.invalid');
select set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
insert into public.artessencia_v1_orders(user_id,id,status,total,data) select '05c76413-1afc-4bc8-82ec-16afdb1eb6f1',id::uuid,'Pedido',20,'{"id":"SYNTHETIC","items":[{"code":"CANDLE","qty":2,"price":10,"cost":3}],"total":20,"paid":0,"clientId":"SYNTHETIC","discountTotal":0}'::jsonb from unnest(array['05c76413-1afc-4bc8-82ec-16afdb1eb601','05c76413-1afc-4bc8-82ec-16afdb1eb602']) id;
do $$
declare c jsonb; codes jsonb; result jsonb; denied boolean; code1 text; code2 text; n numeric;
begin
 c:=public.artessencia_promo_manage_v1('create','{"data":{"name":"SYNTHETIC","prefix":"TEST","start":"2020-01-01","end":"2099-01-01","state":"active","budgetCents":10000,"minimumCents":0,"quantity":2,"perCustomer":2,"prizes":[{"kind":"percent","label":"10% DESCONTO","value":1000,"quantity":2,"costCents":0}]}}');
 codes:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',c->>'id','quantity',2));code1:=codes->0->>'code';code2:=codes->1->>'code';
 result:=public.artessencia_promo_checkout_v1(code1,'05c76413-1afc-4bc8-82ec-16afdb1eb601','reserve');
 if (result#>>'{application,total}')::numeric<>18 then raise exception 'WRONG_DISCOUNT';end if;
 result:=public.artessencia_promo_checkout_v1(code1,'05c76413-1afc-4bc8-82ec-16afdb1eb601','reserve');if result->>'replayed'<>'true' then raise exception 'IDEMPOTENCY_FAILED';end if;
 denied:=false;begin perform public.artessencia_promo_checkout_v1(code1,'05c76413-1afc-4bc8-82ec-16afdb1eb602','reserve');exception when others then if sqlerrm='CODE_UNAVAILABLE' then denied:=true;else raise;end if;end;if not denied then raise exception 'DOUBLE_USE_ALLOWED';end if;
 update public.artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id='05c76413-1afc-4bc8-82ec-16afdb1eb601';
 if (select state from public.ae_promo_codes_v1 where code=code1)<>'used' then raise exception 'NOT_CONSUMED';end if;
 perform public.artessencia_promo_checkout_v1(code2,'05c76413-1afc-4bc8-82ec-16afdb1eb602','reserve');
 update public.artessencia_v1_orders set status='Cancelado' where id='05c76413-1afc-4bc8-82ec-16afdb1eb602';
 if (select state from public.ae_promo_codes_v1 where code=code2)<>'generated' then raise exception 'NOT_RELEASED';end if;
 select total into n from public.artessencia_v1_orders where id='05c76413-1afc-4bc8-82ec-16afdb1eb602';if n<>20 then raise exception 'TOTAL_NOT_RESTORED';end if;
end $$;
select 'PASS: reservation, discount, replay, reuse prevention, payment consumption, cancellation' as result;
rollback;
