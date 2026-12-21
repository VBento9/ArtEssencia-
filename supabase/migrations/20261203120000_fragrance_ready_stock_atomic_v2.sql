-- Pure JSON ledger transformation for a ready-stock production.
-- No data writes. Call inside the locked production transaction.
create or replace function public.artessencia_fragrance_ready_ledger_v1(p_state jsonb,p_run jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
  lib jsonb:=coalesce(p_state#>'{settings,manualFragranceLibraryV1}','[]'::jsonb);
  selections jsonb:=coalesce(p_run->'fragranceSelectionV1','[]'::jsonb);
  recipe jsonb; part jsonb; group_row jsonb; aroma jsonb; movements jsonb;
  item_name text; stock_unit text; aroma_id text; motion_id text; note_text text;
  qty numeric; expected numeric:=0; selected_qty numeric:=0; per_unit numeric; units_used numeric;
  before_qty numeric; after_qty numeric; amount_text text; row_index integer; hits integer;
  used_ids text[]:='{}'; has_fragrance boolean:=false; stock_hits integer;
begin
  if p_run->>'mode' not in ('consume','already') then
    if selections<>'[]'::jsonb then raise exception 'FRAGRANCE_NOT_ALLOWED'; end if;
    return p_state;
  end if;
  qty:=(p_run#>>'{products,0,qty}')::numeric;
  if qty is null or qty='NaN'::numeric or qty<1 or qty<>trunc(qty) or qty>100000 then raise exception 'INVALID_FRAGRANCE_QUANTITY'; end if;
  recipe:=coalesce(p_state->'productRecipes'->(p_run#>>'{products,0,code}'),'[]'::jsonb);
  for part in select value from jsonb_array_elements(recipe) loop
    item_name:=part->>'item';
    if lower(translate(btrim(item_name),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)' then
      has_fragrance:=true;
      select count(*),min(x->>'unit') into stock_hits,stock_unit
      from jsonb_array_elements(coalesce(p_state->'stock','[]'::jsonb)) x
      where x->>'name'=item_name or
       (lower(translate(btrim(item_name),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias? artficium$'
        and lower(translate(btrim(x->>'name'),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias? artficium$');
      if stock_hits<>1 or lower(stock_unit) is distinct from 'ml' then raise exception 'FRAGRANCE_UNIT_REQUIRES_ML'; end if;
      per_unit:=(part->>'qty')::numeric;
      if per_unit is null or per_unit='NaN'::numeric or per_unit<=0 then raise exception 'INVALID_FRAGRANCE_RECIPE'; end if;
      expected:=expected+per_unit;
    end if;
  end loop;
  if not has_fragrance then
    if selections<>'[]'::jsonb then raise exception 'FRAGRANCE_NOT_IN_RECIPE'; end if;
    return p_state;
  end if;
  if jsonb_typeof(selections) is distinct from 'array' or jsonb_array_length(selections)=0 then raise exception 'FRAGRANCE_SELECTION_REQUIRED'; end if;
  if p_run->>'fragranceLibraryPolicyV1' is distinct from
     (case when p_run->>'mode'='already' then 'already_accounted' else 'consume_on_production' end)
  then raise exception 'INVALID_FRAGRANCE_POLICY'; end if;
  if jsonb_typeof(lib) is distinct from 'array' then raise exception 'INVALID_FRAGRANCE_LIBRARY'; end if;
  for group_row in select value from jsonb_array_elements(selections) loop
    aroma_id:=group_row->>'id';
    per_unit:=(group_row->>'qty')::numeric;
    if coalesce(aroma_id,'')='' or aroma_id=any(used_ids) or per_unit is null or per_unit='NaN'::numeric
      or per_unit<1 or per_unit<>trunc(per_unit) or per_unit>qty
      or group_row->>'unit' is distinct from 'ml'
      or (group_row->>'quantityPerUnit')::numeric is distinct from expected
    then raise exception 'INVALID_FRAGRANCE_ALLOCATION'; end if;
    used_ids:=array_append(used_ids,aroma_id); selected_qty:=selected_qty+per_unit;
    select count(*),min(pos::integer)-1 into hits,row_index from jsonb_array_elements(lib) with ordinality t(x,pos)
      where x->>'id'=aroma_id;
    if hits<>1 then raise exception 'FRAGRANCE_NOT_FOUND'; end if;
    aroma:=lib->row_index;
    if aroma->'archived'='true'::jsonb or group_row->>'name' is distinct from aroma->>'name' then raise exception 'FRAGRANCE_CHANGED'; end if;
    if p_run->>'mode'='already' then continue; end if;
    movements:=coalesce(aroma->'movements','[]'::jsonb);
    if jsonb_typeof(movements) is distinct from 'array' then raise exception 'INVALID_FRAGRANCE_HISTORY'; end if;
    if not exists(select 1 from jsonb_array_elements(movements) m where m->>'type'<>'capacity') then raise exception 'FRAGRANCE_BALANCE_UNKNOWN'; end if;
    units_used:=per_unit*expected*1000;
    if units_used<>trunc(units_used) or units_used<=0 or units_used>1000000000000 then raise exception 'INVALID_FRAGRANCE_PRECISION'; end if;
    motion_id:='linked:production:'||(p_run->>'id')||':'||aroma_id;
    if exists(select 1 from jsonb_array_elements(movements) m where m->>'id'=motion_id) then raise exception 'FRAGRANCE_DUPLICATE_MOVEMENT'; end if;
    select coalesce(sum((m->>'delta')::numeric),0) into before_qty from jsonb_array_elements(movements) m;
    after_qty:=before_qty-units_used;
    if after_qty<0 then raise exception 'INSUFFICIENT_FRAGRANCE'; end if;
    note_text:='Consumo associado a production '||(p_run->>'id');
    amount_text:=to_char(units_used/1000,'FM999999999999990.000');
    movements:=movements||jsonb_build_array(jsonb_build_object(
      'id',motion_id,'type','consumption','date',p_run->>'date','note',note_text,
      'delta',-units_used,'before',before_qty,'after',after_qty,
      'capacityBefore',aroma->'capacityUnits','capacityAfter',aroma->'capacityUnits',
      'request',json_build_object('id',motion_id,'type','consumption','quantity',amount_text,'date',p_run->>'date','note',note_text)::text));
    lib:=jsonb_set(lib,array[row_index::text,'movements'],movements,false);
  end loop;
  if selected_qty<>qty then raise exception 'FRAGRANCE_QUANTITY_MISMATCH'; end if;
  if p_run->>'mode'='already' then return p_state; end if;
  return jsonb_set(p_state,'{settings,manualFragranceLibraryV1}',lib,false);
end;
$fn$;
revoke all on function public.artessencia_fragrance_ready_ledger_v1(jsonb,jsonb) from public,anon;
grant execute on function public.artessencia_fragrance_ready_ledger_v1(jsonb,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.artessencia_register_ready_stock_v2(p_revision bigint, p_run jsonb, p_product jsonb, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 actor uuid:=auth.uid(); s public.artessencia_v1_state%rowtype; p public.artessencia_v1_products%rowtype;
 previous jsonb; recipe jsonb; ingredient jsonb; item record; stock jsonb; moves jsonb; run jsonb;
 code text; mode text; name text; n numeric; amount numeric; available numeric; hits integer; needs jsonb:='{}';
 stamp timestamptz:=clock_timestamp();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF jsonb_typeof(p_run) IS DISTINCT FROM 'object' OR coalesce(p_run->>'id','')='' OR p_run->>'kind' IS DISTINCT FROM 'ready_stock'
 OR jsonb_typeof(p_run->'products') IS DISTINCT FROM 'array' OR jsonb_array_length(p_run->'products')<>1
 OR jsonb_typeof(p_run->'materials') IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_READY_REQUEST'; END IF;
 mode:=p_run->>'mode'; code:=p_run#>>'{products,0,code}'; n:=(p_run#>>'{products,0,qty}')::numeric;
 IF mode IS NULL OR mode NOT IN ('consume','already','correct_up','correct_down','loss','damage') OR coalesce(code,'')='' OR n IS NULL OR n='NaN'::numeric OR n<1 OR n>100000 OR n<>trunc(n) THEN RAISE EXCEPTION 'INVALID_READY_QUANTITY'; END IF;
 IF coalesce(p_run->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (p_run->>'date')::date > (now() AT TIME ZONE 'Europe/Lisbon')::date THEN RAISE EXCEPTION 'INVALID_MOVEMENT_DATE'; END IF;
 IF mode NOT IN ('consume','already') AND length(trim(coalesce(p_run->>'reason',''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'ADJUSTMENT_REASON_REQUIRED'; END IF;
 SELECT * INTO s FROM public.artessencia_v1_state WHERE user_id=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CANONICAL_STATE_REQUIRED'; END IF;
 SELECT x INTO previous FROM jsonb_array_elements(coalesce(s.data->'productionRuns','[]')) x WHERE x->>'id'=p_run->>'id';
 IF previous IS NOT NULL THEN
   IF previous->>'kind' IS DISTINCT FROM 'ready_stock' OR previous->>'mode' IS DISTINCT FROM mode OR previous->>'date' IS DISTINCT FROM p_run->>'date' OR coalesce(previous->>'reason','') IS DISTINCT FROM coalesce(p_run->>'reason','') OR coalesce(previous->'requestedMaterials',previous->'materials') IS DISTINCT FROM p_run->'materials' OR previous->'fragranceSelectionV1' IS DISTINCT FROM p_run->'fragranceSelectionV1' OR previous->'fragranceLibraryPolicyV1' IS DISTINCT FROM p_run->'fragranceLibraryPolicyV1' OR previous#>>'{products,0,code}' IS DISTINCT FROM code OR (previous#>>'{products,0,qty}')::numeric IS DISTINCT FROM n THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
   RETURN jsonb_build_object('state',to_jsonb(s),'orders','[]'::jsonb,'replayed',true);
 END IF;
 IF s.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION USING errcode='40001',message='cloud_revision_conflict'; END IF;
 SELECT * INTO p FROM public.artessencia_v1_products WHERE user_id=actor AND id=(p_product->>'id')::uuid FOR UPDATE;
 IF NOT FOUND OR p.data IS DISTINCT FROM p_product->'data' OR p.updated_at IS DISTINCT FROM (p_product->>'updated_at')::timestamptz OR p.data->>'code' IS DISTINCT FROM code THEN RAISE EXCEPTION 'PRODUCT_CHANGED'; END IF;
 IF p.data->'active'='false'::jsonb OR p.data->'archivedV1803'='true'::jsonb THEN RAISE EXCEPTION 'PRODUCT_INACTIVE'; END IF;
 IF mode IN ('correct_down','loss','damage') AND coalesce(public.artessencia_ready_balance_v1(s.data,code),0)<n THEN RAISE EXCEPTION 'INSUFFICIENT_READY_STOCK'; END IF;
 IF mode='consume' THEN
   IF p.data->'manufactured'='false'::jsonb THEN RAISE EXCEPTION 'PRODUCT_NOT_MANUFACTURED'; END IF;
   recipe:=s.data->'productRecipes'->code;
   IF jsonb_typeof(recipe) IS DISTINCT FROM 'array' OR jsonb_array_length(recipe)=0 THEN RAISE EXCEPTION 'RECIPE_REQUIRED'; END IF;
   FOR ingredient IN SELECT value FROM jsonb_array_elements(recipe) LOOP
     name:=ingredient->>'item'; amount:=(ingredient->>'qty')::numeric;
     IF coalesce(name,'')='' OR amount IS NULL OR amount='NaN'::numeric OR amount<=0 THEN RAISE EXCEPTION 'INVALID_RECIPE'; END IF;
     needs:=jsonb_set(needs,ARRAY[name],to_jsonb(coalesce((needs->>name)::numeric,0)+amount*n));
   END LOOP;
 END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(needs))<>(SELECT count(*) FROM jsonb_object_keys(p_run->'materials')) OR EXISTS(SELECT 1 FROM jsonb_each(needs) m WHERE jsonb_typeof(p_run->'materials'->m.key) IS DISTINCT FROM 'number' OR abs((p_run->'materials'->>m.key)::numeric-m.value::text::numeric)>0.00000001) THEN RAISE EXCEPTION 'MATERIAL_CONTRACT_MISMATCH'; END IF;
 s.data:=public.artessencia_fragrance_ready_ledger_v1(s.data,p_run);
 stock:=s.data->'stock';moves:=coalesce(s.data->'stockMoves','[]');
 IF jsonb_typeof(stock) IS DISTINCT FROM 'array' OR jsonb_typeof(moves) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_STOCK'; END IF;
 FOR item IN SELECT key,value FROM jsonb_each(needs) LOOP
   amount:=item.value::text::numeric;
   SELECT count(*),min((x->>'qty')::numeric) INTO hits,available FROM jsonb_array_elements(stock) x WHERE x->>'name'=item.key;
   IF hits<>1 OR available IS NULL OR available='NaN'::numeric OR available<amount THEN RAISE EXCEPTION 'INSUFFICIENT_OR_AMBIGUOUS_STOCK'; END IF;
   SELECT jsonb_agg(CASE WHEN x->>'name'=item.key THEN jsonb_set(x,'{qty}',to_jsonb(available-amount)) ELSE x END ORDER BY pos) INTO stock FROM jsonb_array_elements(stock) WITH ORDINALITY t(x,pos);
   moves:=moves||jsonb_build_array(jsonb_build_object('date',stamp,'item',item.key,'type','production','qty',amount,'beforeQty',available,'afterQty',available-amount,'productionRunId',p_run->>'id','orderIds','[]'::jsonb,'note','Produção para stock'));
 END LOOP;
 run:=p_run||jsonb_build_object('createdAt',stamp,'requestedMaterials',p_run->'materials','orders','[]'::jsonb,'orderMaterials','{}'::jsonb,'orderProducts','{}'::jsonb,'materials',needs,'total',n,'products',jsonb_build_array(jsonb_build_object('code',code,'name',p.data->>'name','qty',n)));
 PERFORM set_config('artessencia.ready_writer','stock',true);
 UPDATE public.artessencia_v1_state SET data=jsonb_set(jsonb_set(jsonb_set(s.data,'{stock}',stock),'{stockMoves}',moves),'{productionRuns}',coalesce(s.data->'productionRuns','[]')||jsonb_build_array(run)),revision=s.revision+1,updated_at=stamp,device_id=p_device,app_version='1.9.191' WHERE user_id=actor RETURNING * INTO s;
 PERFORM set_config('artessencia.ready_writer','',true);
 RETURN jsonb_build_object('state',to_jsonb(s),'orders','[]'::jsonb,'replayed',false);
END;
$function$;
revoke all on function public.artessencia_register_ready_stock_v2(bigint,jsonb,jsonb,text) from public,anon;
grant execute on function public.artessencia_register_ready_stock_v2(bigint,jsonb,jsonb,text) to authenticated;
