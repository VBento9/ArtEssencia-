-- Isolated project only. Single transaction; all fake users/orders/codes are rolled back.
begin;
insert into auth.users(id,email) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','atomic-order-fixture@example.invalid');
select set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
set local role authenticated;
do $$
<<atomicfixture>>
declare campaign jsonb; code text; rid uuid:=gen_random_uuid(); rejected uuid:=gen_random_uuid(); request jsonb; result jsonb; denied boolean;
begin
 campaign:=public.artessencia_promo_manage_v1('create','{"data":{"name":"ATOMIC ORDER TEST","prefix":"TEST","start":"2020-01-01","end":"2099-01-01","state":"active","budgetCents":10000,"minimumCents":0,"quantity":1,"perCustomer":1,"prizes":[{"kind":"percent","label":"10% TEST","value":1000,"quantity":1,"costCents":0}]}}');
 code:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',campaign->>'id','quantity',1))->0->>'code';
 request:=jsonb_build_object('id','AS-ATOMIC-TEST','_rid',rid,'source','manual','status','Pedido','created','2026-11-29','delivery','2026-12-01','client','SYNTHETIC','contact','912345678','items',jsonb_build_array(jsonb_build_object('code','V1','name','TEST','qty',2,'price',10,'cost',3)),'subtotal',20,'total',20,'paid',0,'discountTotal',0,'promoCode','');
 result:=public.artessencia_create_promo_order_v1(code,request);
 if (result#>>'{order,total}')::numeric<>18 or result#>>'{order,campaignPromo,code}'<>code then raise exception 'ATOMIC_ORDER_FAILED';end if;
 result:=public.artessencia_create_promo_order_v1(code,request);if result->>'replayed'<>'true' then raise exception 'REPLAY_FAILED';end if;
 denied:=false;begin perform public.artessencia_create_promo_order_v1(code,request||jsonb_build_object('_rid',rejected,'id','AS-REFUSED-TEST'));exception when others then if sqlerrm='CODE_UNAVAILABLE' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'CODE_REUSED';end if;
 perform set_config('ae_test.rejected_id',rejected::text,true);
 if (select count(*) from public.ae_promo_events_v1 where ae_promo_events_v1.code=atomicfixture.code and action='reserved')<>1 then raise exception 'DUPLICATE_RESERVATION';end if;
end $$;
reset role;
do $$begin if exists(select 1 from public.artessencia_v1_orders where id=current_setting('ae_test.rejected_id')::uuid) then raise exception 'FAILED_ORDER_LEAKED';end if;end $$;
select 'PASS authenticated Cloud: atomic order + reservation, replay, refused second order leaves no row, exactly one reservation' as result;
rollback;
