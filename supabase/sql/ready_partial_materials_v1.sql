-- Ensaio. Reverter apenas o novo ponto de entrada com DROP FUNCTION
-- public.artessencia_register_ready_partial_v1(bigint,jsonb,jsonb,text).
-- Não reverter saldos nem eliminar comprovativos ao retirar a opção.
create function public.artessencia_register_ready_partial_v1(
 p_revision bigint,p_run jsonb,p_product jsonb,p_device text
) returns jsonb language plpgsql security invoker set search_path='' as $partial$
declare
 actor uuid:=auth.uid(); s public.artessencia_v1_state%rowtype; p public.artessencia_v1_products%rowtype;
 stamp timestamptz:=clock_timestamp(); k text; line jsonb; recipe jsonb; part jsonb;
 id_run text:=p_run->>'id'; code text:=p_run#>>'{products,0,code}'; qty numeric;
 adjust boolean:=coalesce(p_run->'regularizeRunV1'='true'::jsonb,false);
 prior jsonb; pos_run integer; hits integer; stored text; request_hash text:=md5(p_run::text);
 full_needs jsonb:='{}'; needs jsonb:='{}'; costs jsonb:='{}'; commitments jsonb:='{}';
 stock jsonb; moves jsonb; runs jsonb; target jsonb; unit_cost numeric; amount numeric; available numeric;
 total_cost numeric:=0; movement_cost numeric:=0; rec record; ord jsonb; snapshot jsonb; receipt jsonb;
begin
 if actor is null then raise exception 'AUTH_REQUIRED'; end if;
 if nullif(btrim(id_run),'') is null or nullif(btrim(code),'') is null
   or p_run->>'kind' is distinct from 'ready_stock' or p_run->>'mode' is distinct from 'consume'
   or p_run->>'partialMaterialsV1' is distinct from 'fragrance'
   or p_run->>'fragranceLibraryPolicyV1' is distinct from 'already_accounted'
   or jsonb_typeof(p_run->'products') is distinct from 'array' or jsonb_array_length(p_run->'products')<>1
   or jsonb_typeof(p_run#>'{products,0,qty}') is distinct from 'number'
   or p_run#>>'{products,0,qty}' !~ '^[1-9][0-9]{0,5}$'
   or p_run->'total' is distinct from p_run#>'{products,0,qty}'
   or jsonb_typeof(p_run->'materials') is distinct from 'object'
   or jsonb_typeof(p_run->'fullMaterialsV1') is distinct from 'object'
   or jsonb_typeof(p_run->'fragranceSelectionV1') is distinct from 'array'
   or jsonb_array_length(p_run->'fragranceSelectionV1')=0
 then raise exception 'INVALID_READY_REQUEST'; end if;
 qty:=(p_run#>>'{products,0,qty}')::numeric;
 if qty>100000 then raise exception 'INVALID_READY_QUANTITY';end if;
 if coalesce(p_run->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or (p_run->>'date')::date>(stamp at time zone 'Europe/Lisbon')::date
 then raise exception 'INVALID_MOVEMENT_DATE';end if;
 select * into s from public.artessencia_v1_state where user_id=actor for update;
 if not found then raise exception 'CANONICAL_STATE_REQUIRED'; end if;
 runs:=coalesce(s.data->'productionRuns','[]');stock:=s.data->'stock';moves:=coalesce(s.data->'stockMoves','[]');
 if jsonb_typeof(stock) is distinct from 'array' or jsonb_typeof(moves)<>'array' or jsonb_typeof(runs)<>'array'
 then raise exception 'INVALID_STOCK'; end if;
 select count(*),min(ord_idx::int)-1 into hits,pos_run from jsonb_array_elements(runs) with ordinality r(x,ord_idx)
 where x->>'id'=id_run;
 if hits>1 then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
 prior:=runs->pos_run;
 stored:=case when adjust then prior#>>'{materialRegularizationV1,requestHash}' else prior->>'partialRequestHashV1' end;
 if stored=request_hash then return jsonb_build_object('state',to_jsonb(s),'orders','[]'::jsonb,'replayed',true);end if;
 if hits<>(case when adjust then 1 else 0 end) or stored is not null or
  exists(select from jsonb_array_elements(moves) m where m->>'productionRunId'=id_run)
 then raise exception 'IDEMPOTENCY_CONFLICT';end if;
 if adjust and (prior->>'kind' is distinct from 'ready_stock' or prior->>'mode' is distinct from 'already'
   or prior->'materials' is distinct from '{}'::jsonb or prior?'materialRegularizationV1'
   or prior->>'fragranceLibraryPolicyV1' is distinct from 'already_accounted'
   or prior->'fragranceSelectionV1' is distinct from p_run->'fragranceSelectionV1'
   or prior->'date' is distinct from p_run->'date' or prior->'products' is distinct from p_run->'products'
   or prior->'total' is distinct from p_run->'total' or coalesce(prior->'archived','false')<>'false'
   or prior->>'archivedAt' is not null or prior->>'deletedAt' is not null or prior->>'voidedAt' is not null)
 then raise exception 'INVALID_READY_REQUEST';end if;
 if s.revision is distinct from p_revision then raise exception using errcode='40001',message='cloud_revision_conflict';end if;
 select * into p from public.artessencia_v1_products where user_id=actor and id=(p_product->>'id')::uuid for update;
 if not found or p.data is distinct from p_product->'data'
    or p.updated_at is distinct from (p_product->>'updated_at')::timestamptz
    or p.data->>'code' is distinct from code or p.data->'active'='false'
    or p.data->'archivedV1803'='true' or p.data->'manufactured'='false'
 then raise exception 'PRODUCT_CHANGED';end if;
 recipe:=s.data->'productRecipes'->code;
 if jsonb_typeof(recipe) is distinct from 'array' or recipe is distinct from p_run->'recipeSnapshotV1'
 then raise exception 'SALE_RECIPE_CHANGED'; end if;
 -- O contrato existente verifica identidades, doses, unidades e repartição sem
 -- exigir saldo nem criar consumos na biblioteca. Nunca escrever o seu resultado.
 perform public.artessencia_fragrance_ready_ledger_v1(s.data,p_run||'{"mode":"already"}'::jsonb);
 for part in select value from jsonb_array_elements(recipe) loop
  k:=part->>'item';amount:=(part->>'qty')::numeric*qty;
  if nullif(btrim(k),'') is null or amount is null or amount<=0 or amount::text in ('NaN','Infinity')
  then raise exception 'INVALID_RECIPE';end if;
  full_needs:=jsonb_set(full_needs,array[k],to_jsonb(coalesce((full_needs->>k)::numeric,0)+amount));
 end loop;
 for rec in select key,value from jsonb_each(full_needs) loop
  k:=rec.key;amount:=rec.value::text::numeric;
  select count(*),jsonb_agg(x)->0 into hits,target from jsonb_array_elements(stock) x where x->>'name'=k;
  if hits<>1 or jsonb_typeof(target->'unitCost') is distinct from 'number' or (target->>'unitCost')::numeric<0
   or jsonb_typeof(p_run->'fullMaterialsV1'->k) is distinct from 'number'
   or abs((p_run->'fullMaterialsV1'->>k)::numeric-amount)>0.00000001
  then raise exception 'SALE_RECIPE_CHANGED';end if;
  unit_cost:=(target->>'unitCost')::numeric;
  costs:=jsonb_set(costs,array[k],to_jsonb(unit_cost)); total_cost:=total_cost+amount*unit_cost;
  if lower(translate(btrim(k),'ÁÀÃÂÉÊÍÓÔÕÚÇáàãâéêíóôõúç','aaaaeeioooucaaaaeeiooouc')) ~ '^fragrancias?([[:space:]]|$)' then continue;end if;
  needs:=jsonb_set(needs,array[k],rec.value);movement_cost:=movement_cost+amount*unit_cost;
  if jsonb_typeof(p_run->'materials'->k) is distinct from 'number'
    or abs((p_run->'materials'->>k)::numeric-amount)>0.00000001 then raise exception 'SALE_RECIPE_CHANGED'; end if;
 end loop;
 if needs='{}' or full_needs=needs or costs is distinct from p_run->'materialUnitCosts'
  or (p_run->'materials')-array(select jsonb_object_keys(needs))<>'{}'::jsonb
  or (p_run->'fullMaterialsV1')-array(select jsonb_object_keys(full_needs))<>'{}'::jsonb
 then raise exception 'SALE_RECIPE_CHANGED';end if;
 snapshot:=p_run->'readyCostSnapshotV20261202';
 if snapshot->'version' is distinct from '1'::jsonb
   or exists(select from unnest(array['materials','waste','labor','energy','fixed','other','unitCost']) field
     where jsonb_typeof(snapshot->field) is distinct from 'number' or (snapshot->>field)::numeric<0)
   or abs((snapshot->>'materials')::numeric-total_cost/qty)>0.00000001
   or abs((snapshot->>'unitCost')::numeric-(select sum((snapshot->>f)::numeric)
    from unnest(array['materials','waste','labor','energy','fixed','other']) f))>0.00000001
 then raise exception 'SALE_RECIPE_CHANGED';end if;
 -- Reservas de encomendas a fabricar, com as doses capturadas na encomenda.
 for ord in select o.data from public.artessencia_v1_orders o where o.user_id=actor and o.status in ('Confirmada','Em produção','Produção')
   and not exists(select from jsonb_array_elements(runs) r where r->'orders' ? (o.data->>'id')) for share nowait loop
  for rec in select value,ordinality from jsonb_array_elements(ord->'items') with ordinality loop
   line:=rec.value;
   if line->>'type' in ('quote_discount','quote_adjustment','quote_extra') or line->>'fulfillment'='ready' then continue;end if;
   select x into target from jsonb_array_elements(ord#>'{technicalSnapshotV1757,lines}') x
     where (x->>'index')::int=rec.ordinality-1 or x->>'code'=line->>'code'
     order by ((x->>'index')::int=rec.ordinality-1) desc nulls last limit 1;
   for part in select value from jsonb_array_elements(case when target->'materialsCaptured'='true' then target->'materials'
     else s.data->'productRecipes'->(line->>'code') end) loop
    k:=part->>'item';
    if needs?k then
     amount:=coalesce(part->>'qtyPerUnit',part->>'qty')::numeric*(line->>'qty')::numeric;
     if amount is null or amount<0 or amount::text='NaN' then raise exception 'SALE_STOCK_UNAVAILABLE';end if;
     commitments:=jsonb_set(commitments,array[k],to_jsonb(coalesce((commitments->>k)::numeric,0)+amount));
    end if;
   end loop;
  end loop;
  k:=btrim(ord->>'box');
  if needs?k then commitments:=jsonb_set(commitments,array[k],to_jsonb(coalesce((commitments->>k)::numeric,0)+greatest(0,(ord->>'boxes')::numeric)));end if;
 end loop;
 for rec in select key,value from jsonb_each(needs) loop
  k:=rec.key;amount:=rec.value::text::numeric;
  select (x->>'qty')::numeric into available from jsonb_array_elements(stock) x where x->>'name'=k;
  if available is null or available='NaN'::numeric or available-coalesce((commitments->>k)::numeric,0)<amount
  then raise exception 'SALE_STOCK_UNAVAILABLE';end if;
  select jsonb_agg(case when x->>'name'=k then jsonb_set(x,'{qty}',to_jsonb(available-amount)) else x end order by i)
  into stock from jsonb_array_elements(stock) with ordinality m(x,i);
  moves:=moves||jsonb_build_array(jsonb_build_object('date',stamp,'item',k,'type','production','qty',amount,
   'beforeQty',available,'afterQty',available-amount,'productionRunId',id_run,'orderIds','[]'::jsonb,
   'note','Produtos acabados · fragrância já descontada'));
 end loop;
 if adjust then
  -- Conservar o custo original, o histórico de vendas e o número de unidades.
  receipt:=jsonb_build_object('date',(stamp at time zone 'Europe/Lisbon')::date,'at',stamp,'requestHash',request_hash,
    'materials',needs,'materialUnitCosts',costs,'movementCost',movement_cost,'recipe',recipe);
  runs:=jsonb_set(runs,array[pos_run::text,'materialRegularizationV1'],receipt);
 else
  runs:=runs||jsonb_build_array(jsonb_build_object('id',id_run,'kind','ready_stock','mode','consume',
    'partialMaterialsV1','fragrance','partialRequestHashV1',request_hash,'createdAt',stamp,'date',p_run->'date',
    'products',jsonb_build_array(jsonb_build_object('code',code,'name',p.data->>'name','qty',qty)),
    'total',qty,'materials',needs,'requestedMaterials',p_run->'materials','materialUnitCosts',costs,
    'fullMaterialsV1',full_needs,'materialCostTotal',total_cost,'movementCostV1',movement_cost,
    'recipeSnapshotV1',recipe,'readyCostSnapshotV20261202',snapshot,'orders','[]'::jsonb,
    'orderMaterials','{}'::jsonb,'orderProducts','{}'::jsonb,'reason','',
    'fragranceSelectionV1',p_run->'fragranceSelectionV1','fragranceLibraryPolicyV1','already_accounted'));
 end if;
 perform set_config('artessencia.ready_writer','stock',true);
 update public.artessencia_v1_state set data=jsonb_set(jsonb_set(jsonb_set(s.data,'{stock}',stock),'{stockMoves}',moves),'{productionRuns}',runs),
 revision=s.revision+1,updated_at=stamp,device_id=p_device where user_id=actor returning * into strict s;
 perform set_config('artessencia.ready_writer','',true);
 return jsonb_build_object('state',to_jsonb(s),'orders','[]'::jsonb,'replayed',false);
end
$partial$;
revoke all on function public.artessencia_register_ready_partial_v1(bigint,jsonb,jsonb,text) from public,anon;
grant execute on function public.artessencia_register_ready_partial_v1(bigint,jsonb,jsonb,text) to authenticated;
