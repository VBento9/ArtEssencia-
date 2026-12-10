-- Candidate based on verified isolated fragrance RPC body md5 87d16a70187b95801f52a8074c7da49a.
-- DO NOT install or enable in production until full validation and authorization.
-- Candidate helper only. Not a complete production RPC; do not install in production.
-- Caller must supply the state and order locked by the production transaction,
-- then enforce aggregate material demand, other commitments and idempotency.
create or replace function public.artessencia_validate_production_packaging_v1(
 p_state jsonb, p_order jsonb, p_choice jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
 original_name text; actual_name text; order_id text; amount numeric;
 original_pack jsonb; actual_pack jsonb; actual_stock jsonb;
 original_capacity numeric; actual_capacity numeric; available numeric; unit_cost numeric;
 hits integer;
begin
 if jsonb_typeof(p_order) is distinct from 'object' or jsonb_typeof(p_choice) is distinct from 'object'
    or jsonb_typeof(p_state->'packaging') is distinct from 'array'
    or jsonb_typeof(p_state->'stock') is distinct from 'array' then
   raise exception 'INVALID_PACKAGING_CONTRACT';
 end if;
 order_id:=p_order->>'id';
 original_name:=btrim(coalesce(p_order->>'box',''));
 actual_name:=btrim(coalesce(p_choice->>'actual',''));
 if coalesce(order_id,'')='' or p_choice->>'orderId' is distinct from order_id
    or p_choice->>'original' is distinct from original_name
    or original_name='' or actual_name='' or actual_name=original_name
    or p_choice->'confirmed' is distinct from 'true'::jsonb then
   raise exception 'INVALID_PACKAGING_CHOICE';
 end if;
 if coalesce(p_order->'thematicBoxes','[]'::jsonb) <> '[]'::jsonb then
   raise exception 'THEMATIC_PACKAGING_REQUIRES_REVIEW';
 end if;
 if jsonb_typeof(p_order->'boxes') is distinct from 'number' then raise exception 'INVALID_PACKAGING_QUANTITY'; end if;
 amount:=(p_order->>'boxes')::numeric;
 if amount<=0 or amount<>trunc(amount) or p_choice->'qty' is distinct from to_jsonb(amount) then
   raise exception 'INVALID_PACKAGING_QUANTITY';
 end if;
 select count(*),jsonb_agg(x)->0 into hits,original_pack
 from jsonb_array_elements(p_state->'packaging') x where x->>'name'=original_name;
 if hits<>1 then raise exception 'ORIGINAL_PACKAGING_UNKNOWN'; end if;
 select count(*),jsonb_agg(x)->0 into hits,actual_pack
 from jsonb_array_elements(p_state->'packaging') x where x->>'name'=actual_name;
 if hits<>1 then raise exception 'ALTERNATIVE_PACKAGING_UNKNOWN'; end if;
 if jsonb_typeof(original_pack->'capacity') is distinct from 'number'
    or jsonb_typeof(actual_pack->'capacity') is distinct from 'number' then raise exception 'INVALID_PACKAGING_CAPACITY'; end if;
 original_capacity:=(original_pack->>'capacity')::numeric;
 actual_capacity:=(actual_pack->>'capacity')::numeric;
 if original_capacity<1 or original_capacity<>trunc(original_capacity)
    or actual_capacity<>trunc(actual_capacity) or actual_capacity<original_capacity then raise exception 'INCOMPATIBLE_PACKAGING_CAPACITY'; end if;
 select count(*) into hits from jsonb_array_elements(p_state->'stock') x where x->>'name'=original_name;
 if hits>1 then raise exception 'AMBIGUOUS_ORIGINAL_PACKAGING'; end if;
 select count(*),jsonb_agg(x)->0 into hits,actual_stock
 from jsonb_array_elements(p_state->'stock') x where x->>'name'=actual_name;
 if hits<>1 or actual_stock->>'unit' is distinct from 'un' then raise exception 'INVALID_ALTERNATIVE_STOCK'; end if;
 if jsonb_typeof(actual_stock->'qty') is distinct from 'number'
    or jsonb_typeof(actual_stock->'unitCost') is distinct from 'number' then raise exception 'INVALID_ALTERNATIVE_STOCK'; end if;
 available:=(actual_stock->>'qty')::numeric;unit_cost:=(actual_stock->>'unitCost')::numeric;
 if available<amount then raise exception 'INSUFFICIENT_ALTERNATIVE_STOCK'; end if;
 if unit_cost<0 then raise exception 'INVALID_PACKAGING_COST'; end if;
 return jsonb_build_object('orderId',order_id,'original',original_name,'actual',actual_name,'qty',amount,
   'originalCapacity',original_capacity,'actualCapacity',actual_capacity,'unitCost',unit_cost,'totalCost',amount*unit_cost,'confirmed',true);
end;
$$;
revoke all on function public.artessencia_validate_production_packaging_v1(jsonb,jsonb,jsonb) from public,anon,authenticated;
-- Internal validation helper: eventual invoker RPC must have a reviewed execution strategy.
-- No grants or changes to existing production functions in this candidate.
-- Pure validation, no table access; required by the security-invoker RPC.
grant execute on function public.artessencia_validate_production_packaging_v1(jsonb,jsonb,jsonb) to authenticated;
CREATE OR REPLACE FUNCTION public.artessencia_complete_production_packaging_v1(p_revision bigint, p_run jsonb, p_orders jsonb, p_products jsonb, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 actor uuid := auth.uid();
 state_row public.artessencia_v1_state%rowtype;
 order_row public.artessencia_v1_orders%rowtype;
 product_row public.artessencia_v1_products%rowtype;
 snapshot jsonb; material record; stock_item jsonb; previous_run jsonb;
 next_stock jsonb; next_moves jsonb; result_orders jsonb := '[]';
 ids jsonb; run jsonb; amount numeric; available numeric; hits integer;
 stamp timestamptz := clock_timestamp();
 line record; ingredient jsonb; frozen jsonb; recipe jsonb; source_product jsonb;
 expected_materials jsonb := '{}'; order_needs jsonb; expected_order_materials jsonb := '{}';
 name text; quantity numeric; per_unit numeric; product_count integer;
 packaging_choices jsonb; packaging_choice jsonb; packaging_audit jsonb:='[]'; packaging_record jsonb; packaging_order_id text;
 actual_costs jsonb:='{}'; actual_material_cost numeric:=0; unit_cost numeric;
 reserved_qty numeric; other_order record; other_line jsonb; other_frozen jsonb; other_recipe jsonb; other_ing jsonb; other_product_count integer; other_code text;
 fragrance_recipe jsonb; fragrance_state jsonb; fragrance_run jsonb; fragrance_selections jsonb; fragrance_audit jsonb:='[]'::jsonb; fragrance_code text; frozen_unit text;
begin
 if actor is null then raise exception 'AUTH_REQUIRED'; end if;
 if jsonb_typeof(p_run) is distinct from 'object' or coalesce(p_run->>'id','')='' or
    jsonb_typeof(p_orders) is distinct from 'array' or jsonb_array_length(p_orders)=0 or
    jsonb_typeof(p_products) is distinct from 'array' or
    jsonb_typeof(p_run->'materials') is distinct from 'object' then
   raise exception 'INVALID_PRODUCTION_REQUEST';
 end if;
 packaging_choices:=p_run->'packagingChoicesV1';
 if jsonb_typeof(packaging_choices) is distinct from 'array' or jsonb_array_length(packaging_choices)<1 or jsonb_array_length(packaging_choices)>jsonb_array_length(p_orders) then raise exception 'INVALID_PACKAGING_CHOICES'; end if;
 if exists(select 1 from jsonb_array_elements(packaging_choices) c where jsonb_typeof(c) is distinct from 'object' or coalesce(c->>'orderId','')='' or not exists(select 1 from jsonb_array_elements(p_orders) o where o->'data'->>'id'=c->>'orderId')) or (select count(distinct c->>'orderId') from jsonb_array_elements(packaging_choices) c)<>jsonb_array_length(packaging_choices) then raise exception 'INVALID_PACKAGING_CHOICES'; end if;
 select jsonb_agg(c order by c->>'orderId') into packaging_choices from jsonb_array_elements(packaging_choices) c;
 select * into state_row from public.artessencia_v1_state where user_id=actor for update;
 if not found then raise exception 'CANONICAL_STATE_REQUIRED'; end if;
 select coalesce(jsonb_agg(x->'data'->'id' order by x->'data'->>'id'),'[]') into ids from jsonb_array_elements(p_orders) x;
 if (select count(distinct x->>'id') from jsonb_array_elements(p_orders) x)<>jsonb_array_length(p_orders) or
    (select count(distinct x->'data'->>'id') from jsonb_array_elements(p_orders) x)<>jsonb_array_length(p_orders) then
   raise exception 'DUPLICATE_ORDER';
 end if;
 select x into previous_run from jsonb_array_elements(coalesce(state_row.data->'productionRuns','[]')) x where x->>'id'=p_run->>'id';
 if previous_run is not null then
   if previous_run->'packagingChoicesV1' is distinct from packaging_choices then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
   if previous_run->'orders' is distinct from ids or exists(select 1 from jsonb_each(previous_run->'materials') m full join jsonb_each(p_run->'materials') n on m.key=n.key where m.key is null or n.key is null or jsonb_typeof(n.value)<>'number' or abs(m.value::text::numeric-n.value::text::numeric)>0.00000001) then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
   select coalesce(jsonb_agg(to_jsonb(o)),'[]') into result_orders from public.artessencia_v1_orders o
     where o.user_id=actor and o.id in (select (x->>'id')::uuid from jsonb_array_elements(p_orders) x);
   return jsonb_build_object('state',to_jsonb(state_row),'orders',result_orders,'replayed',true);
 end if;
 if coalesce(p_run->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or (p_run->>'date')::date > (now() at time zone 'Europe/Lisbon')::date then raise exception 'INVALID_MOVEMENT_DATE'; end if;
 if state_row.revision is distinct from p_revision then raise exception using errcode='40001',message='cloud_revision_conflict'; end if;
 -- Lock every source in stable order; stale recipes/orders cannot commit.
 for snapshot in select x from jsonb_array_elements(p_products) x order by x->>'id' loop
   select * into product_row from public.artessencia_v1_products where user_id=actor and id=(snapshot->>'id')::uuid for update;
   if not found or product_row.data is distinct from snapshot->'data' or product_row.updated_at is distinct from (snapshot->>'updated_at')::timestamptz then raise exception 'PRODUCT_CHANGED'; end if;
 end loop;
 for snapshot in select x from jsonb_array_elements(p_orders) x order by x->>'id' loop
   select * into order_row from public.artessencia_v1_orders where user_id=actor and id=(snapshot->>'id')::uuid for update;
   if not found or order_row.data is distinct from snapshot->'data' or order_row.updated_at is distinct from (snapshot->>'updated_at')::timestamptz then raise exception 'ORDER_CHANGED'; end if;
   if coalesce(order_row.status,'') not in ('Em produção','Produção') or coalesce(order_row.data->>'status','') not in ('Em produção','Produção') then raise exception 'ORDER_NOT_IN_PRODUCTION'; end if;
   if exists(select 1 from jsonb_array_elements(coalesce(state_row.data->'productionRuns','[]')) r where r->'orders' ? (order_row.data->>'id')) then raise exception 'ORDER_ALREADY_PRODUCED'; end if;
   -- Derive consumptions from locked canonical sources. Never trust client totals.
   order_needs := '{}';
   if jsonb_typeof(order_row.data->'items') is distinct from 'array' or jsonb_array_length(order_row.data->'items')=0 then raise exception 'EMPTY_ORDER'; end if;
   for line in select value as data,ordinality-1 as position from jsonb_array_elements(order_row.data->'items') with ordinality loop
     if coalesce(line.data->>'type','') in ('quote_discount','quote_adjustment','quote_extra') then continue; end if;
     quantity := (line.data->>'qty')::numeric;
     if quantity is null or quantity<=0 or quantity='NaN'::numeric then raise exception 'INVALID_ORDER_QUANTITY'; end if;
     select count(*),(jsonb_agg(x->'data')->0) into product_count,source_product from jsonb_array_elements(p_products) x where x->'data'->>'code'=line.data->>'code';
     if product_count=0 then
       select count(*),(jsonb_agg(x->'data')->0) into product_count,source_product from jsonb_array_elements(p_products) x where x->'data'->>'name'=line.data->>'name';
     end if;
     if product_count<>1 then raise exception 'MISSING_OR_AMBIGUOUS_PRODUCT'; end if;
     if source_product->'manufactured'='false'::jsonb then continue; end if;
     select x into frozen from jsonb_array_elements(coalesce(order_row.data#>'{technicalSnapshotV1757,lines}','[]')) x
       where (x->>'index')::integer=line.position or (coalesce(x->>'code','')<>'' and x->>'code'=line.data->>'code')
       order by ((x->>'index')::integer=line.position) desc nulls last limit 1;
     if frozen->'materialsCaptured'='true'::jsonb then recipe:=frozen->'materials';
     else recipe:=state_row.data->'productRecipes'->(source_product->>'code'); end if;
     if jsonb_typeof(recipe) is distinct from 'array' or jsonb_array_length(recipe)=0 then raise exception 'RECIPE_REQUIRED'; end if;
     fragrance_recipe:='[]'::jsonb;
     for ingredient in select value from jsonb_array_elements(recipe) loop
       name:=ingredient->>'item';
       -- Match the Backoffice's frozen historical recipe alias without modifying stored recipes.
       if frozen->'materialsCaptured'='true'::jsonb and name='fragrâncias Artficium' and exists(
         select 1 from jsonb_array_elements(state_row.data->'stock') s
         where s->>'name'='Fragrância Artficium' and s->>'unit' in ('g','ml')
       ) then name:='Fragrância Artficium'; end if;
       per_unit:=case when frozen->'materialsCaptured'='true'::jsonb then (ingredient->>'qtyPerUnit')::numeric else (ingredient->>'qty')::numeric end;
       if coalesce(name,'')='' or per_unit is null or per_unit<=0 or per_unit='NaN'::numeric then raise exception 'INVALID_RECIPE'; end if;
       order_needs:=jsonb_set(order_needs,array[name],to_jsonb(coalesce((order_needs->>name)::numeric,0)+per_unit*quantity));
       if lower(translate(btrim(name),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)' then
         frozen_unit:=ingredient->>'unit';
         if frozen->'materialsCaptured'='true'::jsonb and coalesce(frozen_unit,'')<>'' and lower(frozen_unit)<>'ml' then
           raise exception 'FRAGRANCE_UNIT_REQUIRES_ML';
         end if;
         fragrance_recipe:=fragrance_recipe||jsonb_build_array(jsonb_build_object('item',name,'qty',per_unit));
       end if;
     end loop;
     if jsonb_array_length(fragrance_recipe)>0 then
       fragrance_code:=source_product->>'code';
       fragrance_selections:=coalesce(line.data->'fragranceSelectionV1','[]'::jsonb);
       -- Do not infer a fragrance from a possibly ambiguous catalogue name.
       -- The order must hold a confirmed allocation by library ID.
       fragrance_state:=jsonb_set(state_row.data,'{productRecipes}',jsonb_build_object(fragrance_code,fragrance_recipe));
       fragrance_run:=jsonb_build_object(
         'id',(p_run->>'id')||':'||(order_row.id::text)||':'||line.position::text,
         'mode','consume','date',p_run->>'date',
         'products',jsonb_build_array(jsonb_build_object('code',fragrance_code,'qty',quantity)),
         'fragranceLibraryPolicyV1','consume_on_production',
         'fragranceSelectionV1',fragrance_selections);
       fragrance_state:=public.artessencia_fragrance_ready_ledger_v1(fragrance_state,fragrance_run);
       state_row.data:=jsonb_set(state_row.data,'{settings,manualFragranceLibraryV1}',fragrance_state#>'{settings,manualFragranceLibraryV1}',false);
       fragrance_audit:=fragrance_audit||jsonb_build_array(jsonb_build_object('orderId',order_row.data->>'id','lineIndex',line.position,'productCode',fragrance_code,'fragranceSelectionV1',fragrance_selections));
     elsif coalesce(line.data->'fragranceSelectionV1','[]'::jsonb)<>'[]'::jsonb then
       raise exception 'FRAGRANCE_NOT_IN_RECIPE';
     end if;
   end loop;
   packaging_order_id:=order_row.data->>'id';
   select c into packaging_choice from jsonb_array_elements(packaging_choices) c where c->>'orderId'=packaging_order_id;
   name:=trim(coalesce(order_row.data->>'box',''));quantity:=greatest(0,coalesce((order_row.data->>'boxes')::numeric,0));
   if packaging_choice is not null then
     packaging_record:=public.artessencia_validate_production_packaging_v1(state_row.data,order_row.data,packaging_choice);
     packaging_audit:=packaging_audit||jsonb_build_array(packaging_record);
     name:=packaging_record->>'actual';quantity:=(packaging_record->>'qty')::numeric;
   end if;
   if name<>'' and quantity>0 and exists(select 1 from jsonb_array_elements(state_row.data->'stock') x where x->>'name'=name) then
     order_needs:=jsonb_set(order_needs,array[name],to_jsonb(coalesce((order_needs->>name)::numeric,0)+quantity));
   end if;
   expected_order_materials:=jsonb_set(expected_order_materials,array[order_row.data->>'id'],order_needs);
   for material in select key,value from jsonb_each(order_needs) loop
     expected_materials:=jsonb_set(expected_materials,array[material.key],to_jsonb(coalesce((expected_materials->>material.key)::numeric,0)+material.value::text::numeric));
   end loop;
 end loop;
 if (select count(*) from jsonb_object_keys(expected_materials))<>(select count(*) from jsonb_object_keys(p_run->'materials')) then raise exception 'MATERIAL_CONTRACT_MISMATCH'; end if;
 for material in select key,value from jsonb_each(expected_materials) loop
   if jsonb_typeof(p_run->'materials'->material.key) is distinct from 'number' or abs((p_run->'materials'->>material.key)::numeric-material.value::text::numeric)>0.00000001 then raise exception 'MATERIAL_CONTRACT_MISMATCH'; end if;
 end loop;
 -- Reserve each substituted material for other confirmed/in-production orders.
 -- The policy is deliberately conservative: reserve ALL other active orders,
 -- including later dates, and reject missing/ambiguous recipes rather than guess.
 for name in select distinct a->>'actual' from jsonb_array_elements(packaging_audit) a loop
   reserved_qty:=0;
   for other_order in select o.data from public.artessencia_v1_orders o
    where o.user_id=actor and o.status in ('Confirmada','Confirmado','Em produção','Produção')
      and not (ids ? (o.data->>'id')) and not exists(select 1 from jsonb_array_elements(coalesce(state_row.data->'productionRuns','[]')) rr where rr->'orders' ? (o.data->>'id'))
    order by o.id for update loop
     if trim(coalesce(other_order.data->>'box',''))=name then
       reserved_qty:=reserved_qty+greatest(0,coalesce((other_order.data->>'boxes')::numeric,0));
     end if;
     if jsonb_typeof(other_order.data->'items') is distinct from 'array' then raise exception 'UNRESOLVED_PACKAGING_COMMITMENT'; end if;
     for other_line in select value from jsonb_array_elements(other_order.data->'items') loop
       if coalesce(other_line->>'type','') in ('quote_discount','quote_adjustment','quote_extra') then continue; end if;
       select count(*),min(p.data->>'code') into other_product_count,other_code from public.artessencia_v1_products p
         where p.user_id=actor and p.data->>'code'=other_line->>'code';
       if other_product_count<>1 then raise exception 'UNRESOLVED_PACKAGING_COMMITMENT'; end if;
       if exists(select 1 from public.artessencia_v1_products p where p.user_id=actor and p.data->>'code'=other_code and p.data->'manufactured'='false'::jsonb) then continue; end if;
       select x into other_frozen from jsonb_array_elements(coalesce(other_order.data#>'{technicalSnapshotV1757,lines}','[]')) x where x->>'code'=other_code limit 1;
       if other_frozen->'materialsCaptured'='true'::jsonb then other_recipe:=other_frozen->'materials';else other_recipe:=state_row.data->'productRecipes'->other_code;end if;
       if jsonb_typeof(other_recipe) is distinct from 'array' or jsonb_array_length(other_recipe)=0 then raise exception 'UNRESOLVED_PACKAGING_COMMITMENT';end if;
       for other_ing in select value from jsonb_array_elements(other_recipe) loop
         if other_ing->>'item'=name then
           reserved_qty:=reserved_qty+greatest(0,coalesce((other_line->>'qty')::numeric,0))*greatest(0,coalesce((case when other_frozen->'materialsCaptured'='true'::jsonb then other_ing->>'qtyPerUnit' else other_ing->>'qty' end)::numeric,0));
         end if;
       end loop;
     end loop;
   end loop;
   select count(*),min((x->>'qty')::numeric) into hits,available from jsonb_array_elements(state_row.data->'stock') x where x->>'name'=name;
   if hits<>1 or available is null or available-reserved_qty<coalesce((expected_materials->>name)::numeric,0) then raise exception 'PACKAGING_COMMITTED_STOCK'; end if;
 end loop;
 next_stock := state_row.data->'stock'; next_moves := coalesce(state_row.data->'stockMoves','[]');
 if jsonb_typeof(next_stock) is distinct from 'array' then raise exception 'INVALID_STOCK'; end if;
 for material in select key,value from jsonb_each(expected_materials) loop
   if jsonb_typeof(material.value)<>'number' then raise exception 'INVALID_QUANTITY'; end if;
   amount := material.value::text::numeric;
   if amount<=0 then raise exception 'INVALID_QUANTITY'; end if;
   select count(*),min((x->>'qty')::numeric) into hits,available from jsonb_array_elements(next_stock) x where x->>'name'=material.key;
   if hits<>1 or available is null or available<amount then raise exception 'INSUFFICIENT_OR_AMBIGUOUS_STOCK'; end if;
   select x into stock_item from jsonb_array_elements(next_stock) x where x->>'name'=material.key;
   if jsonb_typeof(stock_item->'unitCost') is distinct from 'number' then raise exception 'MATERIAL_COST_UNAVAILABLE'; end if;
   unit_cost:=(stock_item->>'unitCost')::numeric;
   if unit_cost<0 then raise exception 'MATERIAL_COST_UNAVAILABLE';end if;
   actual_costs:=jsonb_set(actual_costs,array[material.key],to_jsonb(unit_cost));
   actual_material_cost:=actual_material_cost+amount*unit_cost;
   select jsonb_agg(case when x->>'name'=material.key then jsonb_set(x,'{qty}',to_jsonb(available-amount)) else x end order by position)
     into next_stock from jsonb_array_elements(next_stock) with ordinality as t(x,position);
   next_moves := next_moves || jsonb_build_array(jsonb_build_object('date',stamp,'item',material.key,'type','production','qty',amount,'beforeQty',available,'afterQty',available-amount,'productionRunId',p_run->>'id','orderIds',ids,'note','Produção '||(p_run->>'date')));
 end loop;
 run := p_run || jsonb_build_object('orders',ids,'createdAt',stamp,'materials',expected_materials,'orderMaterials',expected_order_materials,'fragranceAuditV1',fragrance_audit,'packagingChoicesV1',packaging_choices,'packagingAuditV1',packaging_audit,'materialUnitCosts',actual_costs,'materialCostTotal',actual_material_cost,'materialCostSnapshotAt',stamp);
 update public.artessencia_v1_state set data=jsonb_set(jsonb_set(jsonb_set(state_row.data,'{stock}',next_stock),'{stockMoves}',next_moves),'{productionRuns}',coalesce(state_row.data->'productionRuns','[]')||jsonb_build_array(run)),revision=state_row.revision+1,updated_at=stamp,device_id=p_device,app_version='1.9.26'
   where user_id=actor returning * into state_row;
 for snapshot in select x from jsonb_array_elements(p_orders) x order by x->>'id' loop
   update public.artessencia_v1_orders set status='Pronta',updated_at=stamp,
     data=data || jsonb_build_object('status','Pronta','readyAt',coalesce(data->>'readyAt',stamp::text),'statusHistory',coalesce(data->'statusHistory','[]')||jsonb_build_array(jsonb_build_object('from',status,'to','Pronta','date',stamp,'source','production')))
     where user_id=actor and id=(snapshot->>'id')::uuid returning * into order_row;
   result_orders:=result_orders||jsonb_build_array(to_jsonb(order_row));
 end loop;
 return jsonb_build_object('state',to_jsonb(state_row),'orders',result_orders,'replayed',false);
end;
$function$;
revoke all on function public.artessencia_complete_production_packaging_v1(bigint,jsonb,jsonb,jsonb,text) from public,anon;
grant execute on function public.artessencia_complete_production_packaging_v1(bigint,jsonb,jsonb,jsonb,text) to authenticated;
