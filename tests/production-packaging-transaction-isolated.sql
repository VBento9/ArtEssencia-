-- Rollback-only synthetic integration. No pre-existing owner state is changed.
do $test$
declare
 actor uuid:='00000000-0000-4000-8000-000000000335';
 product_id uuid:='00000000-0000-4000-8000-000000003351';
 order_id uuid:='00000000-0000-4000-8000-000000003352';
 s jsonb:='{"packaging":[{"name":"ENS-Orig","capacity":6},{"name":"ENS-Alt","capacity":6}],"stock":[{"name":"ENS-Orig","qty":0,"unit":"un","unitCost":1},{"name":"ENS-Alt","qty":4,"unit":"un","unitCost":2.55},{"name":"ENS-Wax","qty":100,"unit":"g","unitCost":0.05}],"productRecipes":{"ENS-PACK-P":[{"item":"ENS-Wax","qty":10}]},"productionRuns":[],"stockMoves":[]}'::jsonb;
 product jsonb:='{"code":"ENS-PACK-P","name":"ENS product","manufactured":true}'::jsonb;
 o jsonb:='{"id":"ENS-PACK-335","status":"Em produção","box":"ENS-Orig","boxes":2,"boxCostSnapshot":1,"items":[{"code":"ENS-PACK-P","qty":2,"price":6}],"total":12}'::jsonb;
 run jsonb; os jsonb; ps jsonb; result jsonb; replay jsonb; bad jsonb; before_state jsonb; before_order jsonb;
begin
 if exists(select 1 from public.artessencia_v1_state where user_id=actor) or exists(select 1 from public.artessencia_v1_products where id=product_id) or exists(select 1 from public.artessencia_v1_orders where id=order_id) then raise exception 'FIXTURE_COLLISION';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 if auth.uid() is distinct from actor then raise exception 'SYNTHETIC_ACTOR_REQUIRED';end if;
 insert into public.artessencia_v1_state(user_id,data,revision,updated_at) values(actor,s,1,clock_timestamp());
 insert into public.artessencia_v1_products(user_id,id,data,name,updated_at) values(actor,product_id,product,'ENS product',clock_timestamp());
 insert into public.artessencia_v1_orders(user_id,id,data,status,total,updated_at) values(actor,order_id,o,'Em produção',12,clock_timestamp());
 select jsonb_build_array(to_jsonb(p)) into ps from public.artessencia_v1_products p where p.id=product_id;
 select jsonb_build_array(to_jsonb(q)) into os from public.artessencia_v1_orders q where q.id=order_id;
 run:=jsonb_build_object('id','ENS-RUN-335','date',(now() at time zone 'Europe/Lisbon')::date,'materials',jsonb_build_object('ENS-Alt',2,'ENS-Wax',20),'packagingChoicesV1',jsonb_build_array(jsonb_build_object('orderId','ENS-PACK-335','original','ENS-Orig','actual','ENS-Alt','qty',2,'confirmed',true)));
 bad:=jsonb_set(run,'{materials,ENS-Alt}','1');
 begin
  perform public.artessencia_complete_production_packaging_v1(1,bad,os,ps,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'MATERIAL_CONTRACT_MISMATCH' then raise;end if;end;
 select data into before_state from public.artessencia_v1_state where user_id=actor;
 if before_state is distinct from s then raise exception 'REJECTION_MUTATED_STATE';end if;
 result:=public.artessencia_complete_production_packaging_v1(1,run,os,ps,'ENS');
 if result#>>'{state,data,stock,0,qty}'<>'0' or (result#>>'{state,data,stock,1,qty}')::numeric<>2 or (result#>>'{state,data,stock,2,qty}')::numeric<>80 then raise exception 'STOCK_MISMATCH';end if;
 if (result#>>'{state,data,productionRuns,0,materialCostTotal}')::numeric<>6.10 or (result#>>'{state,data,productionRuns,0,packagingAuditV1,0,totalCost}')::numeric<>5.10 then raise exception 'COST_MISMATCH';end if;
 if result#>>'{orders,0,data,box}'<>'ENS-Orig' or (result#>>'{orders,0,total}')::numeric<>12 or (result#>>'{orders,0,data,boxCostSnapshot}')::numeric<>1 or result#>>'{orders,0,status}'<>'Pronta' then raise exception 'AGREEMENT_CHANGED';end if;
 if result#>>'{state,data,productionRuns,0,orderMaterials,ENS-PACK-335,ENS-Alt}'<>'2' then raise exception 'REVERSAL_MATERIALS_MISMATCH';end if;
 replay:=public.artessencia_complete_production_packaging_v1(1,run,os,ps,'ENS');
 if replay->'replayed' is distinct from 'true'::jsonb or replay#>'{state,data}' is distinct from result#>'{state,data}' then raise exception 'REPLAY_MUTATED_STATE';end if;
 bad:=jsonb_set(run,'{packagingChoicesV1,0,confirmed}','false');
 begin
  perform public.artessencia_complete_production_packaging_v1(1,bad,os,ps,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'IDEMPOTENCY_CONFLICT' then raise;end if;end;
end;
$test$;
