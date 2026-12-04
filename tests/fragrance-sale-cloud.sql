-- thqhyetvxledlgjdtmzp ONLY. Synthetic fixtures; transaction always rolled back.
begin;
insert into auth.users(id,email) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','promo-pos-fixture@example.invalid');
select set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
select set_config('artessencia.ready_writer','stock',true);
insert into public.artessencia_v1_state(user_id,data,revision) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','{"productionRuns":[{"id":"stock-test","kind":"ready_stock","mode":"already","products":[{"code":"GIFT","qty":3}]}],"productRecipes":{"CANDLE":[{"item":"Fragrância","qty":15}],"GIFT":[{"item":"Fragrância","qty":10}]},"settings":{"manualFragranceLibraryV1":[{"id":"F","name":"Baunilha","movements":[{"type":"refill","delta":100000}]}]},"cash":[],"stock":[{"name":"Fragrância","qty":200,"unit":"ml"}]}',1);
select set_config('artessencia.ready_writer','',true);
insert into public.artessencia_v1_products(id,user_id,data,updated_at) values(gen_random_uuid(),'05c76413-1afc-4bc8-82ec-16afdb1eb6f1','{"code":"CANDLE","name":"CANDLE","active":true,"price":10}',now()),(gen_random_uuid(),'05c76413-1afc-4bc8-82ec-16afdb1eb6f1','{"code":"GIFT","name":"GIFT","active":true,"price":10}',now());
select set_config('request.jwt.claims',jsonb_build_object('sub',auth.uid(),'role','authenticated','app_metadata',jsonb_build_object('artessencia_promo_test',true))::text,true);
set local role authenticated;
do $$
<<posfixture>>
declare rid uuid; oid text; campaign jsonb; code text; request jsonb; quote jsonb; result jsonb; replay jsonb; revision bigint:=1; n integer; denied boolean;
begin
 for n in 1..2 loop
  campaign:=public.artessencia_promo_manage_v1('create',jsonb_build_object('data',jsonb_build_object('name','POS SYNTHETIC','prefix','TEST','start','2020-01-01','end','2099-01-01','state','active','budgetCents',10000,'minimumCents',0,'quantity',1,'perCustomer',0,'prizes',jsonb_build_array(jsonb_build_object('kind',case when n=1 then 'percent' else 'product' end,'label','POS PRIZE','value',1000,'quantity',1,'costCents',case when n=1 then 0 else 600 end,'productCode','GIFT','units',2)))));
  code:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',campaign->>'id','quantity',1))->0->>'code';
  rid:=gen_random_uuid();oid:='VD-TEST-'||rid;
  request:=jsonb_build_object('id',oid,'_rid',rid,'source','direct_sale','status','Entregue','created','2026-11-29','client','','clientId',null,'contact','','delivery','','payment','Dinheiro','paid',20,'total',20,'subtotal',20,'discountTotal',0,'items',jsonb_build_array(jsonb_build_object('code','CANDLE','name','CANDLE','qty',2,'price',10,'cost',null,'readyCostStatusV20261202','unknown','fragranceLibraryPolicyV1','consume_on_sale','fragranceSelectionV1','[{"id":"F","name":"Baunilha","qty":2,"quantityPerUnit":15,"unit":"ml"}]'::jsonb,'readyStockTracked',false)),'paymentHistory',jsonb_build_array(jsonb_build_object('id','PAY-'||rid||'-SALE','date','2026-11-29T12:00:00Z','localDate','2026-11-29','amount',20,'method','Dinheiro','type','payment','source','direct_sale')),'fragranceContractV1',true,'promoCode',code);
  quote:=public.artessencia_promo_pos_quote_v1(code,request);request:=request||jsonb_build_object('promoExpectedTotal',quote#>'{application,total}');
  if n=2 then request:=request||jsonb_build_object('fragranceGiftV1',jsonb_build_object('code','GIFT','qty',2,'fragranceLibraryPolicyV1','already_accounted','fragranceSelectionV1','[{"id":"F","name":"Baunilha","qty":2,"quantityPerUnit":10,"unit":"ml"}]'::jsonb));end if;
  result:=public.artessencia_commit_fragrance_sale_v1(revision,request,'synthetic');
  if n=2 and (result#>'{orders,0,data,items,1,fragranceSelectionV1}') is distinct from '[{"id":"F","name":"Baunilha","qty":2,"quantityPerUnit":10,"unit":"ml"}]'::jsonb then raise exception 'GIFT_FRAGRANCE_NOT_PERSISTED';end if;
  if (result#>>'{state,data,settings,manualFragranceLibraryV1,0,movements,-1,after}')::numeric is distinct from 100000-n*30000 then raise exception 'FRAGRANCE_BALANCE_MISMATCH'; end if;
  if (result#>>'{orders,0,data,paid}')::numeric<>(case when n=1 then 18 else 20 end) then raise exception 'WRONG_NET_PAYMENT';end if;
  if (result#>>'{state,data,cash,0,value}')::numeric<>18 then raise exception 'WRONG_CASH';end if;
  replay:=public.artessencia_commit_fragrance_sale_v1(revision,request,'synthetic');if replay->>'replayed'<>'true' then raise exception 'REPLAY_FAILED';end if;
  if (select state from public.ae_promo_codes_v1 where ae_promo_codes_v1.code=posfixture.code)<>'used' then raise exception 'NOT_CONSUMED';end if;
  revision:=(result#>>'{state,revision}')::bigint;
  if n=2 then
   if result#>>'{orders,0,data,items,1,readyStockTracked}'<>'true' or (result#>>'{orders,0,data,items,1,qty}')::integer<>2 then raise exception 'GIFT_NOT_TRACKED';end if;
   perform set_config('ae_test.refund_data',((result#>'{orders,0,data}')||jsonb_build_object('status','Cancelado','paid',0,'voidedAt','2026-11-29T13:00:00Z','voidedFrom','Entregue','voidedPaid',20,'readyRestocked',true,'paymentHistory',(result#>'{orders,0,data,paymentHistory}')||jsonb_build_array(jsonb_build_object('id','PAY-'||rid||'-REFUND','date','2026-11-29T13:00:00Z','localDate','2026-11-29','amount',-20,'method','Dinheiro','type','correction','source','direct_sale'))))::text,true);
   perform set_config('ae_test.refund_revision',revision::text,true);
   perform set_config('ae_test.gift_code',code,true);
  end if;
 end loop;
end $$;
reset role;
do $$
declare result jsonb; balance numeric;
begin
 select public.artessencia_ready_balance_v1(data,'GIFT') into balance from public.artessencia_v1_state where user_id=auth.uid();if balance<>1 then raise exception 'GIFT_STOCK_NOT_DEDUCTED';end if;
 result:=public.artessencia_commit_ready_sale_v2(current_setting('ae_test.refund_revision')::bigint,current_setting('ae_test.refund_data')::jsonb,'synthetic');
 if (result#>>'{state,data,cash,2,value}')::numeric<>20 or result#>>'{state,data,cash,2,type}'<>'Saída' then raise exception 'REFUND_CASH_FAILED';end if;
 select public.artessencia_ready_balance_v1(data,'GIFT') into balance from public.artessencia_v1_state where user_id=auth.uid();if balance<>3 then raise exception 'GIFT_RESTOCK_FAILED';end if;
 if (select state from public.ae_promo_codes_v1 where code=current_setting('ae_test.gift_code'))<>'used' then raise exception 'CODE_REACTIVATED';end if;
 if (result#>>'{state,data,settings,manualFragranceLibraryV1,0,movements,-1,after}')::numeric is distinct from 40000 then raise exception 'REFUND_CHANGED_FRAGRANCE'; end if;
end $$;
set local role authenticated;
do $test$
declare
  sale jsonb; receipt jsonb; replay jsonb; invalid_sale jsonb;
  rid uuid:=gen_random_uuid(); rev bigint; original jsonb; rejection text;
begin
  select data,revision into strict original,rev from public.artessencia_v1_state where user_id=auth.uid();
  select data->'promoPOSRequest' into strict sale from public.artessencia_v1_orders
    where user_id=auth.uid() and data->'promoPOSRequest' is not null order by created_at limit 1;
  sale:=(sale-'promoCode'-'promoExpectedTotal'-'fragranceGiftV1')||
    jsonb_build_object('id','VD-TEST-'||rid,'_rid',rid);
  sale:=jsonb_set(sale,'{paymentHistory,0,id}',to_jsonb('PAY-'||rid||'-SALE'));
  -- A stale device cannot overwrite a newer operational snapshot.
  begin
    perform public.artessencia_commit_fragrance_sale_v1(rev-1,sale,'synthetic');
    raise exception 'STALE_REVISION_ACCEPTED';
  exception when serialization_failure then
    if sqlerrm<>'cloud_revision_conflict' then raise; end if;
  end;
  -- The base sale and payment are staged before the ledger checks this reference.
  invalid_sale:=jsonb_set(sale,'{items,0,fragranceSelectionV1,0,id}','"missing-fixture"');
  begin
    perform public.artessencia_commit_fragrance_sale_v1(rev,invalid_sale,'synthetic');
  exception when raise_exception then rejection:=sqlerrm; end;
  if rejection is null or exists(select 1 from public.artessencia_v1_orders where id=rid)
     or not exists(select 1 from public.artessencia_v1_state where user_id=auth.uid() and revision=rev and data=original)
    then raise exception 'PARTIAL_SALE_AFTER_LEDGER_FAILURE'; end if;
  receipt:=public.artessencia_commit_fragrance_sale_v1(rev,sale,'synthetic');
  replay:=public.artessencia_commit_fragrance_sale_v1(rev,sale,'synthetic');
  if replay->'replayed' is distinct from 'true'::jsonb or receipt->'state' is distinct from replay->'state'
     or (receipt#>>'{state,data,settings,manualFragranceLibraryV1,0,movements,-1,after}')::numeric is distinct from 10000
     or jsonb_array_length(receipt#>'{state,data,cash}')<>jsonb_array_length(original->'cash')+1
     or (select count(*) from public.artessencia_v1_orders where id=rid)<>1 then
    raise exception 'NON_PROMO_RECOVERY_OR_REPLAY_FAILED';
  end if;
end $test$;
reset role;
select 'PASS isolated Cloud: authenticated POS quote/commit/replay, net payment and Caixa, gift stock, refund and restock, code stays consumed' as result;
rollback;
