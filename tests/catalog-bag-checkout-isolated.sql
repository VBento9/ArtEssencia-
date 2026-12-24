-- Ensaio SQL para o projeto isolado ArtEssencia. Só usar com o produto de ensaio.
-- O teste exige os envios desligados e termina sempre por reverter a transação.
begin;
-- MIGRATION_HERE
do $guard$
begin
 if has_function_privilege('anon','ae_promo_private.catalog_bag_plans_v1(uuid,jsonb,jsonb,jsonb)','execute')
 or exists(select from cron.job where active) or exists(select from ae_promo_private.catalog_communication_scheduler_v1 where enabled)
 or exists(select from pg_trigger where tgrelid='public.artessencia_shop_event_requests'::regclass and tgname like '%push%' and tgenabled<>'D')
 or (select count(*) from public.store_owner where active)<>1
 or not exists(select from public.store_owner o join auth.users u on u.id=o.user_id where active and u.raw_app_meta_data->'artessencia_promo_test'='true')
 or exists(select from public.artessencia_v1_orders where data->>'id' like 'AS-2098-11227%')
 or not exists(select from public.artessencia_v1_products where data->>'code'='AE-ENS-275' and data->'manufactured'='false')
 then raise exception 'ISOLATED_FIXTURE_REQUIRED'; end if;
end $guard$;
select set_config('app.claims276',jsonb_build_object('sub',o.user_id,'role','authenticated','app_metadata',jsonb_build_object('artessencia_promo_test',true))::text,true) is not null from public.store_owner o where o.active;
select set_config('request.jwt.claims',current_setting('app.claims276'),true) is not null;
set local role authenticated;
do $setup$
declare cfg jsonb:=public.catalog_extras_admin_v1(); new_cfg jsonb;
begin
 update public.artessencia_v1_state set data=jsonb_set(data,'{stock}',coalesce(data->'stock','[]')||'[
  {"name":"Kraft 276","unit":"un","qty":3,"unitCost":0.12},
  {"name":"Kraft médio 276","unit":"un","qty":5,"unitCost":0.65},
  {"name":"Caixa 276","unit":"un","qty":4,"unitCost":1}]'::jsonb),revision=revision+1 where user_id=auth.uid();
 new_cfg:=public.catalog_extras_save_v1((cfg->>'revision')::int,'{
  "standard":{"name":"Padrão","description":"","image":""},
  "bag_boxes":[{"id":"f0000000-0000-4000-8000-000000000001","name":"Caixa 10","refs":["AE-ENS-275"],"w":100,"d":100,"h":100,"g":220}],
  "options":[
    {"id":"a4e0ffab-c977-49e9-947d-819a17093201","name":"Kraft S","bag":{"style":"Kraft","size":"S","boxes":["f0000000-0000-4000-8000-000000000001"],"w":110,"d":110,"h":145,"g":300},"description":"","image":"","price_cents":50,"cost_cents":12,"max_qty":10,"stock_ref":"Kraft 276","active":true,"replaces_box":false},
    {"id":"a4e0ffab-c977-49e9-947d-819a17093202","name":"Kraft M","bag":{"style":"Kraft","size":"M","boxes":["f0000000-0000-4000-8000-000000000001"],"w":220,"d":120,"h":260,"g":600},"description":"","image":"","price_cents":150,"cost_cents":65,"max_qty":5,"stock_ref":"Kraft médio 276","active":true,"replaces_box":false},
    {"id":"a4e0ffab-c977-49e9-947d-819a17093203","name":"Dedicatória","description":"","image":"","price_cents":100,"cost_cents":40,"max_qty":1,"stock_ref":"","active":true,"replaces_box":false}
  ]}'::jsonb);
 if new_cfg is null then raise exception 'CONFIG_FAILED';end if;
 begin
  perform public.catalog_extras_save_v1((new_cfg->>'revision')::int,jsonb_set(new_cfg-'revision','{options,0,stock_ref}','"inexistente276"'));
  raise exception 'BAD_LINK_ALLOWED';
 exception when raise_exception then if sqlerrm<>'EXTRAS_STOCK_REFERENCE' then raise; end if;end;
 begin
  perform public.catalog_extras_save_v1((new_cfg->>'revision')::int,jsonb_set(new_cfg-'revision','{options,0,bag,w}','0'));
  raise exception 'INVALID_SIZE';
 exception when raise_exception then if sqlerrm<>'EXTRAS_INVALID' then raise;end if;end;
 begin
  perform public.catalog_extras_save_v1((new_cfg->>'revision')::int,jsonb_set(new_cfg-'revision','{bag_boxes,0,refs}','["AE-ENS-275","AE-ENS-275"]'));
  raise exception 'DUPLICATE_BOX';
 exception when raise_exception then if sqlerrm<>'EXTRAS_INVALID' then raise;end if;end;
end $setup$;
reset role;
select set_config('request.jwt.claims','{"role":"anon"}',true) is not null;
set local role anon;
do $store$
declare cfg jsonb; plan jsonb; payload jsonb; k int; res jsonb; bad jsonb; joint jsonb; single_bags jsonb;
begin
 cfg:=public.catalog_extras_for_basket_v1('[{"product_ref":"AE-ENS-275","quantity":2}]');
 if cfg::text ~ 'cost_cents|stock_ref|replaces_box|bag_boxes|AE-ENS-275'
    or jsonb_array_length(public.catalog_extras_public_v1()->'options')<>1
    or jsonb_array_length(cfg->'options')<>1 or jsonb_array_length(cfg->'bag_plans')<>2
    then raise exception 'PUBLIC_DATA';end if;
 select value into joint from jsonb_array_elements(cfg->'bag_plans') where value->>'mode'='joint';
 select value into single_bags from jsonb_array_elements(cfg->'bag_plans') where value->>'mode'='individual';
 if joint#>>'{items,0,size}' is distinct from 'M' or joint#>>'{items,0,qty}' is distinct from '1' or
    single_bags#>>'{items,0,size}' is distinct from 'S' or single_bags#>>'{items,0,qty}' is distinct from '2'
 then raise exception 'UNEXPECTED_SIZE'; end if;
 for k in 1..3 loop
  plan:=case when k=3 then joint else single_bags end;
  payload:='{"kind":"order","email":"teste-276@example.invalid","name":"Cliente de ensaio","phone":"00000332211","privacy_consent":true,"message":"Sem envio, teste de embalagens","capacity_mode":"completion_v1","requested_order":{"version":2,"items":[{"version":1,"product_ref":"AE-ENS-275","quantity":2,"price_mode":"fixed","unit_price":12.5,"fragrance":"","colors":[]}]}}'::jsonb
  ||jsonb_build_object('email','teste-276-'||k||'@example.invalid','phone','0000033221'||k,'client_request_id',gen_random_uuid(),'delivery_date',current_date+21+k,'extras',jsonb_build_object('revision',cfg->'revision','items',
  (select jsonb_agg(x-array['size','description','image','name']) from jsonb_array_elements(plan->'items') x),
  'bag_choice',plan-'items'));
  if k=1 then
   for bad in select v from (values
    (payload#-'{extras,bag_choice}'),
    (jsonb_set(payload,'{extras,items,0,qty}','1')),
    (jsonb_set(payload,'{extras,items,0,price_cents}','0')),
    (jsonb_set(payload,'{extras,items}','[]')),
    (jsonb_set(payload,'{extras,bag_choice,mode}','"joint"')),
    (jsonb_set(payload,'{extras,bag_choice}','{"mode":"review"}')),
    (jsonb_set(payload,'{extras,revision}','0')),
    (jsonb_set(payload,'{requested_order,items,0,quantity}','3'))
   ) t(v) loop
    begin
     perform public.catalog_submit_with_extras_v1(bad);
     raise exception 'INVALID_BAG_ACCEPTED';
    exception when raise_exception then if sqlerrm not in ('EXTRAS_CHANGED','EXTRAS_INVALID') then raise;end if;end;
   end loop;
  end if;
  res:=public.catalog_submit_with_extras_v1(payload);
  if public.catalog_submit_with_extras_v1(payload)->'request_id' is distinct from res->'request_id' then raise exception 'DUPLICATED';end if;
  perform set_config('app.req'||k::text,res->>'request_id',true);
 end loop;
 -- Três caixas ultrapassam a carga de todos os sacos conjuntos.
 payload:=jsonb_set(jsonb_set(payload,'{requested_order,items,0,quantity}','3'),'{extras}',jsonb_build_object('revision',cfg->'revision','items','[]'::jsonb,'bag_choice','{"mode":"review"}'::jsonb))
  ||jsonb_build_object('client_request_id',gen_random_uuid(),'phone','00000332214','email','teste-276-4@example.invalid','delivery_date',current_date+25);
 res:=public.catalog_submit_with_extras_v1(payload);
 perform set_config('app.req4',res->>'request_id',true);
end $store$;
reset role;
set constraints all immediate;
set constraints all deferred;
select set_config('request.jwt.claims',current_setting('app.claims276'),true) is not null;
set local role authenticated;
do $confirm$
declare p1 jsonb; p2 jsonb; saved jsonb; uid1 uuid; uid2 uuid; r jsonb; cfg jsonb;
begin
 p1:=jsonb_build_object('id','AS-2098-112271','delivery',current_date+22,'payment','Outro','items','[{"code":"AE-ENS-275","name":"Vela de ensaio","price":12.5,"qty":2}]'::jsonb);
 p2:=p1||jsonb_build_object('id','AS-2098-112272','delivery',current_date+23);
 uid1:=current_setting('app.req1')::uuid;uid2:=current_setting('app.req2')::uuid;
 saved:=public.artessencia_confirm_catalog_extras_v1(uid1,p1);
 if saved#>>'{order,catalogExtrasV1,bag_choice,mode}' is distinct from 'individual'
 or saved#>>'{order,catalogExtrasV1,items,0,bag_size}' is distinct from 'S'
 or (saved#>>'{order,total}')::numeric is distinct from 26 then raise exception 'BAD_SNAPSHOT';end if;
 cfg:=public.catalog_extras_for_basket_v1('[{"product_ref":"AE-ENS-275","quantity":2}]');
 if jsonb_array_length(cfg->'bag_plans')<>1 or cfg#>>'{bag_plans,0,mode}' is distinct from 'joint' then raise exception 'RESERVATION_IGNORED';end if;
 begin
  update public.artessencia_v1_orders set data=jsonb_set(data,'{items,0,qty}','3') where user_id=auth.uid() and id=(saved#>>'{order,_rid}')::uuid;
  raise exception 'CHANGED_QUANTITY';
 exception when raise_exception then if sqlerrm<>'EXTRAS_ORDER_CHANGED' then raise;end if;end;
 r:=public.artessencia_confirm_catalog_extras_v1(current_setting('app.req3')::uuid,p1||jsonb_build_object('id','AS-2098-112273','delivery',current_date+24));
 if r#>>'{order,catalogExtrasV1,bag_choice,mode}' is distinct from 'joint'
 or r#>>'{order,catalogExtrasV1,items,0,bag_size}' is distinct from 'M'
 or (r#>>'{order,total}')::numeric is distinct from 26.5 then raise exception 'WRONG_JOINT';end if;
 r:=public.artessencia_confirm_catalog_extras_v1(current_setting('app.req4')::uuid,jsonb_set(p1,'{items,0,qty}','3')||jsonb_build_object('id','AS-2098-112274','delivery',current_date+25));
 if r#>>'{order,catalogExtrasV1,bag_choice,mode}' is distinct from 'review' or r#>'{order,catalogExtrasV1,items}' is distinct from '[]'::jsonb
 or (r#>>'{order,total}')::numeric is distinct from 37.5 then raise exception 'CHARGED_REVIEW';end if;
 if public.artessencia_confirm_catalog_extras_v1(uid1,p1)->'reused' is distinct from 'true'::jsonb then raise exception 'BAD_RETRY';end if;
 begin
  perform public.artessencia_confirm_catalog_extras_v1(uid2,p2);
  raise exception 'RESERVED_TWICE';
 exception when raise_exception then if sqlerrm<>'EXTRAS_STOCK_INSUFFICIENT' then raise; end if;end;
 begin
  update public.artessencia_v1_state set revision=revision+1,data=jsonb_set(data,'{stock,-3,qty}','1') where user_id=auth.uid();
  raise exception 'STOCK_LOST';
 exception when raise_exception then if sqlerrm<>'EXTRAS_STOCK_INSUFFICIENT' then raise; end if;end;
 update public.artessencia_v1_orders set status='Cancelado',data=data||'{"status":"Cancelado"}' where user_id=auth.uid() and id=(saved#>>'{order,_rid}')::uuid;
 r:=public.artessencia_confirm_catalog_extras_v1(uid2,p2);
 update public.artessencia_v1_orders set status='Em produção',data=data||'{"status":"Em produção"}' where user_id=auth.uid() and id=(r#>>'{order,_rid}')::uuid;
end $confirm$;
reset role;
set constraints all immediate;
set constraints all deferred;
set local role authenticated;
do $make$
declare rev bigint; st jsonb; inputs jsonb; products jsonb; batch jsonb; saved jsonb; again jsonb; undo jsonb; chk jsonb;
begin
 -- Históricos anteriores à atribuição de um identificador por sessão.
 update public.artessencia_v1_state set data=jsonb_set(data,'{productionRuns}',coalesce(data->'productionRuns','[]')||'[{"orders":["LEGADO-276"]}]'::jsonb),
 revision=revision+1 where user_id=auth.uid();
 select revision,data into rev,st from public.artessencia_v1_state where user_id=auth.uid();
 if (st#>>'{stock,-3,qty}')::numeric is distinct from 3 then raise exception 'DEDUCTED_BEFORE_PRODUCTION'; end if;
 select jsonb_agg(to_jsonb(o)) into inputs from public.artessencia_v1_orders o where user_id=auth.uid() and data->>'id'='AS-2098-112272';
 select jsonb_agg(to_jsonb(p)) into products from public.artessencia_v1_products p where user_id=auth.uid() and data->>'code'='AE-ENS-275';
 batch:=jsonb_build_object('id','PROD-276-REV','date',current_date,'materials','{"Kraft 276":2}'::jsonb,'fragranceContractV1',true);
 begin
  perform public.artessencia_complete_production_fragrance_v1(rev,jsonb_set(batch,'{materials}','{"Caixa 276":1}'),inputs,products,'test');
  raise exception 'MISSING_EXTRAS_ACCEPTED';
 exception when raise_exception then if sqlerrm<>'MATERIAL_CONTRACT_MISMATCH' then raise;end if;end;
 saved:=public.artessencia_complete_production_fragrance_v1(rev,batch,inputs,products,'test');
 again:=public.artessencia_complete_production_fragrance_v1(rev,batch,inputs,products,'test');
 chk:=saved#>'{state,data}';
 if again->'replayed' is distinct from 'true'::jsonb or again#>'{state,data}' is distinct from chk or (chk#>>'{stock,-3,qty}')::numeric is distinct from 1
 or (chk#>>'{stock,-2,qty}')::numeric is distinct from 5 or (chk#>>'{stock,-1,qty}')::numeric is distinct from 4
 or chk#>'{productionRuns,-1,orderExtraMaterialsV1,AS-2098-112272}' is distinct from batch->'materials'
 or chk#>'{productionRuns,-1,orderMaterials,AS-2098-112272}' is distinct from batch->'materials'
 or saved#>>'{orders,0,status}' is distinct from 'Pronta' then raise exception 'WRONG_STOCK'; end if;
 begin
  perform public.artessencia_reverse_catalog_production_v1((saved#>>'{state,revision}')::bigint,'PROD-276-REV','Teste de reposição',false,'test');
  raise exception 'NO_CONSENT';
 exception when raise_exception then if sqlerrm<>'REVERSAL_CONFIRMATION_REQUIRED' then raise;end if;end;
 begin
  perform public.artessencia_reverse_catalog_production_v1(rev,'PROD-276-REV','Teste de reposição',true,'test');
  raise exception 'ACCEPTED_OLD_REVISION';
 exception when serialization_failure then if sqlerrm<>'cloud_revision_conflict' then raise;end if;end;
 begin
  update public.artessencia_v1_state set data=jsonb_set(data,'{stock,-3,qty}','6'),revision=revision+1 where user_id=auth.uid();
  perform public.artessencia_reverse_catalog_production_v1((saved#>>'{state,revision}')::bigint+1,'PROD-276-REV','Teste de reposição',true,'test');
  raise exception 'OVERWROTE_LATER_STOCK';
 exception when raise_exception then if sqlerrm<>'STOCK_CHANGED_AFTER_PRODUCTION' then raise;end if;end;
 begin
  update public.artessencia_v1_orders set status='Entregue',data=data||'{"status":"Entregue"}' where user_id=auth.uid() and data->>'id'='AS-2098-112272';
  perform public.artessencia_reverse_catalog_production_v1((saved#>>'{state,revision}')::bigint,'PROD-276-REV','Teste de reposição',true,'test');
  raise exception 'REVERSED_DELIVERED_ORDER';
 exception when raise_exception then if sqlerrm<>'REVERSAL_ORDERS_CHANGED' then raise;end if;end;
 undo:=public.artessencia_reverse_catalog_production_v1((saved#>>'{state,revision}')::bigint,'PROD-276-REV','Teste de reposição',true,'test');
 if undo#>'{state,data,productionRuns}' is distinct from st->'productionRuns' then raise exception 'CHANGED_OTHER_RUNS';end if;
 again:=public.artessencia_reverse_catalog_production_v1((saved#>>'{state,revision}')::bigint,'PROD-276-REV','Teste de reposição',true,'test');
 if again->'replayed' is distinct from 'true'::jsonb or undo#>'{state,data,stock}' is distinct from st->'stock'
 or undo#>>'{orders,0,status}' is distinct from 'Em produção' or again#>'{state,data}' is distinct from undo#>'{state,data}' then raise exception 'REVERSAL_INCORRECT';end if;
 begin
  perform public.artessencia_complete_production_fragrance_v1(rev,batch,inputs,products,'test');
  raise exception 'REVERSED_RUN_REUSED';
 exception when raise_exception then if sqlerrm<>'RUN_ALREADY_REVERSED' then raise;end if;end;
 perform set_config('app.result276',jsonb_build_object('antes',st#>'{stock,-3,qty}','depois',chk#>'{stock,-3,qty}','reposicao',undo#>'{state,data,stock,-3,qty}','caixa',chk#>'{stock,-1,qty}','estado',undo#>>'{orders,0,status}')::text,true);
end $make$;
reset role;
set constraints all immediate;
select current_setting('app.result276')::jsonb as resultado,(select count(*) from ae_promo_private.catalog_receipt_queue_v1 where recipient in ('teste-276-1@example.invalid','teste-276-2@example.invalid')) as simulados;
rollback;
