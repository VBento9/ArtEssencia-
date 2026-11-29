-- Isolated project only. No real data; every fixture is rolled back.
begin;
insert into auth.users(id,email) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','benefits-fixture@example.invalid');
select set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
insert into public.artessencia_v1_orders(user_id,id,status,total,data) values
('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','05c76413-1afc-4bc8-82ec-000000000001','Pedido',20,'{"id":"ORIGIN-TEST","contact":"912345678","items":[{"code":"V1","qty":2,"price":10}],"subtotal":20,"total":20,"paid":0,"discountTotal":0}'),
('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','05c76413-1afc-4bc8-82ec-000000000002','Pedido',23,'{"id":"ONLINE-TEST","source":"online_store","contact":"912345678","items":[{"code":"V1","qty":2,"price":10}],"fulfillmentFee":3,"subtotal":20,"total":23,"paid":0,"discountTotal":0}'),
('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','05c76413-1afc-4bc8-82ec-000000000003','Pedido',20,'{"id":"CUSTOM-TEST","contact":"912345678","items":[{"code":"V1","qty":2,"price":10}],"subtotal":20,"total":20,"paid":0,"discountTotal":0}'),
('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','05c76413-1afc-4bc8-82ec-000000000004','Pedido',20,'{"id":"RETURN-TEST","contact":"+351 912 345 678","items":[{"code":"V1","qty":2,"price":10}],"subtotal":20,"total":20,"paid":0,"discountTotal":0}');
do $$
declare kind text; campaign jsonb; batch jsonb; applied jsonb; oid uuid; denied boolean; returns jsonb; expired jsonb;
begin
 foreach kind in array array['shipping','custom','fixed'] loop
  campaign:=public.artessencia_promo_manage_v1('create',jsonb_build_object('data',jsonb_build_object('name','TEST BENEFIT','prefix','TEST','start','2020-01-01','end','2099-01-01','state','active','budgetCents',10000,'minimumCents',0,'quantity',1,'perCustomer',1,'prizes',jsonb_build_array(jsonb_build_object('kind',kind,'label','TEST BENEFIT','instructions','Preparar saco com nome','value',200,'quantity',1,'costCents',100)))));
  batch:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',campaign->>'id','quantity',1));
  oid:=case kind when 'shipping' then '05c76413-1afc-4bc8-82ec-000000000002'::uuid when 'custom' then '05c76413-1afc-4bc8-82ec-000000000003'::uuid else '05c76413-1afc-4bc8-82ec-000000000004'::uuid end;
  if kind='fixed' then perform public.artessencia_promo_manage_v1('transition',jsonb_build_object('campaignId',campaign->>'id','state','delivered','originOrderId','ORIGIN-TEST','codes',jsonb_build_array(batch->0->>'code')));end if;
  applied:=public.artessencia_promo_checkout_v1(batch->0->>'code',oid,'reserve');
  if kind='shipping' and (applied#>>'{application,total}')::numeric<>20 then raise exception 'SHIPPING_FAILED';end if;
  if kind='custom' then
   denied:=false;begin update public.artessencia_v1_orders set status='Entregue' where id=oid;exception when others then if sqlerrm='CUSTOM_BENEFIT_NOT_PREPARED' then denied:=true;else raise;end if;end;
   if not denied then raise exception 'CUSTOM_GUARD_FAILED';end if;
   perform public.artessencia_promo_prepare_custom_v1(oid);
   update public.artessencia_v1_orders set status='Entregue' where id=oid;
  end if;
  if kind='fixed' then
   update public.artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id=oid;
   returns:=public.artessencia_promo_customer_return_v1((campaign->>'id')::uuid,'2020-01-01','2099-01-01');
   if (returns->>'returningCustomers')::integer<>1 or (returns->>'returnRate')::numeric<>1 then raise exception 'RETURN_IDENTITY_FAILED';end if;
  end if;
 end loop;
 campaign:=public.artessencia_promo_manage_v1('create','{"data":{"name":"EXPIRED TEST","prefix":"TEST","start":"2000-01-01","end":"2001-01-01","state":"draft","budgetCents":100,"minimumCents":0,"quantity":1,"prizes":[{"kind":"fixed","label":"TEST","value":100,"quantity":1,"costCents":0}]}}');
 batch:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',campaign->>'id','quantity',1));
 expired:=public.artessencia_promo_expire_v1();if (expired->>'expired')::integer<>1 then raise exception 'EXPIRY_FAILED';end if;
 expired:=public.artessencia_promo_expire_v1();if (expired->>'expired')::integer<>0 then raise exception 'EXPIRY_NOT_IDEMPOTENT';end if;
end $$;
select 'PASS: free shipping, custom preparation and delivery gate, normalized customer return, expiry persistence/idempotency' as result;
rollback;
