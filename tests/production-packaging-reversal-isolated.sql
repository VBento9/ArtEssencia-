-- Rollback-only synthetic integration. No pre-existing owner state is changed.
do $test$
declare
 actor uuid:='00000000-0000-4000-8000-000000000337';
 product_id uuid:='00000000-0000-4000-8000-000000003371';
 order_id uuid:='00000000-0000-4000-8000-000000003372';
 s jsonb:='{"packaging":[{"name":"ENS-Orig","capacity":6},{"name":"ENS-Alt","capacity":6}],"stock":[{"name":"ENS-Orig","qty":0,"unit":"un","unitCost":1},{"name":"ENS-Alt","qty":4,"unit":"un","unitCost":2.55},{"name":"ENS-Wax","qty":100,"unit":"g","unitCost":0.05},{"name":"Fragrância Artficium","qty":100,"unit":"ml","unitCost":0.10}],"productRecipes":{"ENS-PACK-P":[{"item":"ENS-Wax","qty":10},{"item":"Fragrância Artficium","qty":8.5}]},"productionRuns":[],"stockMoves":[],"settings":{"manualFragranceLibraryV1":[{"id":"ENS-FRAG","name":"ENS aroma","capacityUnits":100000,"movements":[{"id":"ENS-OPEN","type":"correction","delta":100000}]}]}}'::jsonb;
 product jsonb:='{"code":"ENS-PACK-P","name":"ENS product","manufactured":true}'::jsonb;
 o jsonb:='{"id":"ENS-PACK-335","status":"Em produção","box":"ENS-Orig","boxes":2,"boxCostSnapshot":1,"items":[{"code":"ENS-PACK-P","qty":2,"price":6,"fragranceSelectionV1":[{"id":"ENS-FRAG","name":"ENS aroma","qty":2,"unit":"ml","quantityPerUnit":8.5}]}],"total":12}'::jsonb;
 run jsonb; os jsonb; ps jsonb; result jsonb; replay jsonb; bad jsonb; before_state jsonb; before_order jsonb;
begin
 if exists(select 1 from public.artessencia_v1_state where user_id=actor) or exists(select 1 from public.artessencia_v1_products where id=product_id) or exists(select 1 from public.artessencia_v1_orders where id=order_id) then raise exception 'FIXTURE_COLLISION';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','app_metadata',jsonb_build_object('artessencia_promo_test',true))::text,true);
 if current_user<>'authenticated' or auth.uid() is distinct from actor then raise exception 'SYNTHETIC_ACTOR_REQUIRED';end if;
 insert into public.artessencia_v1_state(user_id,data,revision,updated_at) values(actor,s,1,clock_timestamp());
 insert into public.artessencia_v1_products(user_id,id,data,name,updated_at) values(actor,product_id,product,'ENS product',clock_timestamp());
 insert into public.artessencia_v1_orders(user_id,id,data,status,total,updated_at) values(actor,order_id,o,'Em produção',12,clock_timestamp());
 select jsonb_build_array(to_jsonb(p)) into ps from public.artessencia_v1_products p where p.id=product_id;
 select jsonb_build_array(to_jsonb(q)) into os from public.artessencia_v1_orders q where q.id=order_id;
 run:=jsonb_build_object('id','ENS-RUN-335','date',(now() at time zone 'Europe/Lisbon')::date,'materials',jsonb_build_object('ENS-Alt',2,'ENS-Wax',20,'Fragrância Artficium',17),'packagingChoicesV1',jsonb_build_array(jsonb_build_object('orderId','ENS-PACK-335','original','ENS-Orig','actual','ENS-Alt','qty',2,'confirmed',true)));
 bad:=jsonb_set(run,'{materials,ENS-Alt}','1');
 begin
  perform public.artessencia_complete_production_packaging_v1(1,bad,os,ps,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'MATERIAL_CONTRACT_MISMATCH' then raise;end if;end;
 select data into before_state from public.artessencia_v1_state where user_id=actor;
 if before_state is distinct from s then raise exception 'REJECTION_MUTATED_STATE';end if;
 result:=public.artessencia_complete_production_packaging_v1(1,run,os,ps,'ENS');
 if result#>>'{state,data,stock,0,qty}'<>'0' or (result#>>'{state,data,stock,1,qty}')::numeric<>2 or (result#>>'{state,data,stock,2,qty}')::numeric<>80 then raise exception 'STOCK_MISMATCH';end if;
 if (result#>>'{state,data,productionRuns,0,materialCostTotal}')::numeric<>7.80 or (result#>>'{state,data,productionRuns,0,packagingAuditV1,0,totalCost}')::numeric<>5.10 then raise exception 'COST_MISMATCH';end if;
 if result#>>'{orders,0,data,box}'<>'ENS-Orig' or (result#>>'{orders,0,total}')::numeric<>12 or (result#>>'{orders,0,data,boxCostSnapshot}')::numeric<>1 or result#>>'{orders,0,status}'<>'Pronta' then raise exception 'AGREEMENT_CHANGED';end if;
 if result#>>'{state,data,productionRuns,0,orderMaterials,ENS-PACK-335,ENS-Alt}'<>'2' then raise exception 'REVERSAL_MATERIALS_MISMATCH';end if;
 replay:=public.artessencia_complete_production_packaging_v1(1,run,os,ps,'ENS');
 if replay->'replayed' is distinct from 'true'::jsonb or replay#>'{state,data}' is distinct from result#>'{state,data}' then raise exception 'REPLAY_MUTATED_STATE';end if;
 bad:=jsonb_set(run,'{packagingChoicesV1,0,confirmed}','false');
 begin
  perform public.artessencia_complete_production_packaging_v1(1,bad,os,ps,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'IDEMPOTENCY_CONFLICT' then raise;end if;end;
 begin
  perform public.artessencia_reverse_production_packaging_v1(2,'ENS-RUN-335','Erro de registo',false,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'REVERSAL_CONFIRMATION_REQUIRED' then raise;end if;end;
 begin
  perform public.artessencia_reverse_production_packaging_v1(1,'ENS-RUN-335','Erro de registo',true,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'cloud_revision_conflict' then raise;end if;end;
 select data into before_state from public.artessencia_v1_state where user_id=actor;
 if before_state is distinct from result#>'{state,data}' then raise exception 'REJECTION_MUTATED_STATE';end if;
 begin
  update public.artessencia_v1_state set revision=revision+1,data=jsonb_set(data,'{stockMoves}',(data->'stockMoves')||jsonb_build_array(jsonb_build_object('date',clock_timestamp(),'item','ENS-Alt','type','adjust','qty',2))) where user_id=actor;
  perform public.artessencia_reverse_production_packaging_v1(3,'ENS-RUN-335','Erro de registo',true,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'STOCK_CHANGED_AFTER_PRODUCTION' then raise;end if;end;
 begin
  update public.artessencia_v1_orders set updated_at=clock_timestamp() where id=order_id;
  perform public.artessencia_reverse_production_packaging_v1(2,'ENS-RUN-335','Erro de registo',true,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'REVERSAL_ORDERS_CHANGED' then raise;end if;end;
 replay:=public.artessencia_reverse_production_packaging_v1(2,'ENS-RUN-335','Erro de registo',true,'ENS');
 if replay#>'{state,data,stock}' is distinct from s->'stock' then raise exception 'RESTORED_STOCK_MISMATCH';end if;
 if replay#>>'{orders,0,status}' is distinct from 'Em produção' or (replay#>>'{orders,0,total}')::numeric is distinct from 12::numeric or replay#>'{orders,0,data,items}' is distinct from o->'items' then raise exception 'RESTORED_ORDER_MISMATCH';end if;
 if jsonb_array_length(replay#>'{state,data,productionRuns}')<>0 or replay#>'{state,data,settings,productionPackagingReversalsV1,0,run}' is distinct from result#>'{state,data,productionRuns,0}' then raise exception 'REVERSAL_ARCHIVE_MISMATCH';end if;
 if (replay#>>'{state,data,settings,manualFragranceLibraryV1,0,movements,2,after}')::numeric is distinct from 100000::numeric or (replay#>>'{state,data,settings,manualFragranceLibraryV1,0,movements,2,delta}')::numeric is distinct from 17000::numeric then raise exception 'FRAGRANCE_RESTORATION_MISMATCH';end if;
 if jsonb_array_length(replay#>'{state,data,stockMoves}')<>6 then raise exception 'MOVEMENT_HISTORY_MISMATCH';end if;
 if (replay#>>'{state,revision}')::numeric<>3 then raise exception 'REVISION_MISMATCH';end if;
 before_state:=replay#>'{state,data}';
 replay:=public.artessencia_reverse_production_packaging_v1(2,'ENS-RUN-335','Erro de registo',true,'ENS');
 if replay->'replayed' is distinct from 'true'::jsonb or replay#>'{state,data}' is distinct from before_state or (replay#>>'{state,revision}')::numeric<>3 then raise exception 'DUPLICATE_REVERSAL';end if;
 begin
  perform public.artessencia_reverse_production_packaging_v1(3,'ENS-RUN-335','Outra justificação',true,'ENS');raise exception 'EXPECTED_REJECTION';
 exception when others then if sqlerrm<>'IDEMPOTENCY_CONFLICT' then raise;end if;end;

end;
$test$;
