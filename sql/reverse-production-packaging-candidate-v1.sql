-- Candidate only: reverse a complete packaging production session, not a physical manufacturing process.
-- Use only when the completion was recorded in error and all recorded materials are physically available.
create or replace function public.artessencia_reverse_production_packaging_v1(
 p_revision bigint,p_run_id text,p_reason text,p_confirmed boolean,p_device text
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); s public.artessencia_v1_state%rowtype; o public.artessencia_v1_orders%rowtype;
 st jsonb; run jsonb; archive jsonb; prior jsonb; ids jsonb; moves jsonb; stock jsonb; lib jsonb; aroma jsonb;
 mat record; a jsonb; choice jsonb; movement jsonb; matches integer; pos integer; oldqty numeric; amount numeric;
 beforeunits numeric; afterunits numeric; motionid text; revmotionid text; stamp timestamptz:=clock_timestamp();
 result_orders jsonb:='[]'; saved_status text; history jsonb; expected_units numeric; restored_units numeric:=0;
begin
 if actor is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_confirmed is distinct from true or length(btrim(coalesce(p_reason,'')))<5 or coalesce(p_run_id,'')='' then raise exception 'REVERSAL_CONFIRMATION_REQUIRED'; end if;
 select * into s from public.artessencia_v1_state where user_id=actor for update;
 if not found then raise exception 'CANONICAL_STATE_REQUIRED'; end if;
 st:=s.data; archive:=coalesce(st#>'{settings,productionPackagingReversalsV1}','[]');
 if jsonb_typeof(archive)<>'array' then raise exception 'INVALID_REVERSAL_HISTORY'; end if;
 select x into prior from jsonb_array_elements(archive) x where x->'run'->>'id'=p_run_id;
 if found then
  if prior->>'reason' is distinct from btrim(p_reason) then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  select coalesce(jsonb_agg(to_jsonb(q)),'[]') into result_orders from public.artessencia_v1_orders q where q.user_id=actor and prior->'run'->'orders' ? (q.data->>'id');
  return jsonb_build_object('state',to_jsonb(s),'orders',result_orders,'replayed',true);
 end if;
 if s.revision is distinct from p_revision then raise exception using errcode='40001',message='cloud_revision_conflict'; end if;
 select count(*),jsonb_agg(x)->0 into matches,run from jsonb_array_elements(coalesce(st->'productionRuns','[]')) x where x->>'id'=p_run_id;
 if matches<>1 or jsonb_typeof(run->'packagingChoicesV1') is distinct from 'array' or jsonb_array_length(run->'packagingChoicesV1')=0 then raise exception 'PACKAGING_RUN_REQUIRED'; end if;
 ids:=run->'orders'; moves:=coalesce(st->'stockMoves','[]');stock:=st->'stock';lib:=coalesce(st#>'{settings,manualFragranceLibraryV1}','[]');
 if jsonb_typeof(ids) is distinct from 'array' or jsonb_array_length(ids)=0 or jsonb_typeof(run->'materials') is distinct from 'object' or jsonb_typeof(run->'fragranceAuditV1') is distinct from 'array' then raise exception 'INVALID_PRODUCTION_AUDIT'; end if;
 select count(*) into matches from public.artessencia_v1_orders q where q.user_id=actor and ids ? (q.data->>'id');
 if matches<>jsonb_array_length(ids) then raise exception 'REVERSAL_ORDERS_CHANGED'; end if;
 for o in select * from public.artessencia_v1_orders q where q.user_id=actor and ids ? (q.data->>'id') order by q.id for update loop
  history:=o.data->'statusHistory';saved_status:=history->-1->>'from';
  if o.status is distinct from 'Pronta' or o.data->>'status' is distinct from 'Pronta' or o.updated_at is distinct from (run->>'createdAt')::timestamptz
     or history->-1->>'to' is distinct from 'Pronta' or history->-1->>'source' is distinct from 'production'
     or saved_status is null or saved_status not in ('Em produção','Produção') then raise exception 'REVERSAL_ORDERS_CHANGED'; end if;
 end loop;
 -- Validate and restore the recorded aggregate quantities; never use current recipes.
 for mat in select key,value from jsonb_each(run->'materials') loop
  if jsonb_typeof(mat.value) is distinct from 'number' then raise exception 'INVALID_PRODUCTION_AUDIT';end if;
  amount:=mat.value::text::numeric;
  if amount<=0 then raise exception 'INVALID_PRODUCTION_AUDIT';end if;
  select count(*),jsonb_agg(m)->0 into matches,movement from jsonb_array_elements(moves) m where m->>'productionRunId'=p_run_id and m->>'item'=mat.key and m->>'type'='production';
  if matches<>1 or (movement->>'qty')::numeric is distinct from amount then raise exception 'MISSING_PRODUCTION_MOVEMENT';end if;
  if exists(select 1 from jsonb_array_elements(moves) m where m->>'item'=mat.key and (m->>'date')::timestamptz>(run->>'createdAt')::timestamptz and m->>'type'<>'cost_adjustment') then raise exception 'STOCK_CHANGED_AFTER_PRODUCTION';end if;
  select count(*),min(i::integer)-1 into matches,pos from jsonb_array_elements(stock) with ordinality t(x,i) where x->>'name'=mat.key;
  if matches<>1 or jsonb_typeof(stock->pos->'qty') is distinct from 'number' then raise exception 'REVERSAL_STOCK_AMBIGUOUS';end if;
  oldqty:=(stock->pos->>'qty')::numeric;
  if oldqty<0 or oldqty is distinct from (movement->>'afterQty')::numeric then raise exception 'STOCK_CHANGED_AFTER_PRODUCTION';end if;
  stock:=jsonb_set(stock,array[pos::text,'qty'],to_jsonb(oldqty+amount));
  moves:=moves||jsonb_build_array(jsonb_build_object('date',stamp,'item',mat.key,'type','adjust','qty',oldqty+amount,'beforeQty',oldqty,'afterQty',oldqty+amount,'delta',amount,'productionRunId',p_run_id,'source','production_packaging_reversal','note','Reversão de produção: '||btrim(p_reason)));
 end loop;
 -- Restore exactly the linked per-line fragrance movements, append corrections, keep originals.
 for a in select value from jsonb_array_elements(run->'fragranceAuditV1') loop
  select count(*) into matches from public.artessencia_v1_orders q where q.user_id=actor and q.data->>'id'=a->>'orderId' and ids ? (q.data->>'id');
  if matches<>1 then raise exception 'INVALID_FRAGRANCE_AUDIT';end if;
  select q.id into o.id from public.artessencia_v1_orders q where q.user_id=actor and q.data->>'id'=a->>'orderId';
  for choice in select value from jsonb_array_elements(a->'fragranceSelectionV1') loop
   motionid:='linked:production:'||p_run_id||':'||o.id::text||':'||(a->>'lineIndex')||':'||(choice->>'id');
   revmotionid:='reversal:'||motionid;
   amount:=(choice->>'qty')::numeric*(choice->>'quantityPerUnit')::numeric*1000;
   if amount is null or amount<=0 or amount<>trunc(amount) or choice->>'unit' is distinct from 'ml' then raise exception 'INVALID_FRAGRANCE_AUDIT';end if;
   select count(*),min(i::integer)-1 into matches,pos from jsonb_array_elements(lib) with ordinality t(x,i) where x->>'id'=choice->>'id';
   if matches<>1 then raise exception 'FRAGRANCE_NOT_FOUND';end if;
   aroma:=lib->pos;
   select count(*),jsonb_agg(m)->0 into matches,movement from jsonb_array_elements(aroma->'movements') m where m->>'id'=motionid;
   if matches<>1 or movement->>'type' is distinct from 'consumption' or (movement->>'delta')::numeric is distinct from -amount then raise exception 'MISSING_FRAGRANCE_MOVEMENT';end if;
   if exists(select 1 from jsonb_array_elements(aroma->'movements') with ordinality t(m,i) where i>(select min(j) from jsonb_array_elements(aroma->'movements') with ordinality u(n,j) where n->>'id'=motionid) and left(m->>'id',length('linked:production:'||p_run_id||':'))<>'linked:production:'||p_run_id||':' and left(m->>'id',length('reversal:linked:production:'||p_run_id||':'))<>'reversal:linked:production:'||p_run_id||':') then raise exception 'FRAGRANCE_CHANGED_AFTER_PRODUCTION';end if;
   if exists(select 1 from jsonb_array_elements(aroma->'movements') m where m->>'id'=revmotionid) then raise exception 'FRAGRANCE_ALREADY_REVERSED';end if;
   select coalesce(sum((m->>'delta')::numeric),0) into beforeunits from jsonb_array_elements(aroma->'movements') m;
   afterunits:=beforeunits+amount;restored_units:=restored_units+amount;
   if beforeunits<0 or afterunits>1000000000000 then raise exception 'INVALID_FRAGRANCE_BALANCE';end if;
   aroma:=jsonb_set(aroma,'{movements}',aroma->'movements'||jsonb_build_array(jsonb_build_object('id',revmotionid,'type','correction','date',(stamp at time zone 'Europe/Lisbon')::date,'note','Reversão de produção: '||btrim(p_reason),'delta',amount,'before',beforeunits,'after',afterunits,'capacityBefore',aroma->'capacityUnits','capacityAfter',aroma->'capacityUnits','request',jsonb_build_object('id',revmotionid,'type','correction','quantity',to_char(afterunits/1000,'FM999999999999990.000'),'date',(stamp at time zone 'Europe/Lisbon')::date,'note','Reversão de produção: '||btrim(p_reason))::text)));
   lib:=jsonb_set(lib,array[pos::text],aroma);
  end loop;
 end loop;
 select coalesce(sum(value::text::numeric*1000),0) into expected_units from jsonb_each(run->'materials') where lower(translate(btrim(key),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)';
 if restored_units is distinct from expected_units then raise exception 'FRAGRANCE_REVERSAL_TOTAL_MISMATCH';end if;
 st:=jsonb_set(jsonb_set(st,'{stock}',stock),'{stockMoves}',moves);
 st:=jsonb_set(st,'{settings}',coalesce(st->'settings','{}')||jsonb_build_object('productionPackagingReversalsV1',archive||jsonb_build_array(jsonb_build_object('run',run,'reason',btrim(p_reason),'reversedAt',stamp,'restoredFragranceUnits',restored_units)),'manualFragranceLibraryV1',lib));
 st:=jsonb_set(st,'{productionRuns}',(select coalesce(jsonb_agg(x order by i),'[]') from jsonb_array_elements(st->'productionRuns') with ordinality t(x,i) where x->>'id'<>p_run_id));
 update public.artessencia_v1_state set data=st,revision=s.revision+1,updated_at=stamp,device_id=p_device where user_id=actor returning * into s;
 for o in select * from public.artessencia_v1_orders q where q.user_id=actor and ids ? (q.data->>'id') order by q.id loop
  history:=o.data->'statusHistory';saved_status:=history->-1->>'from';
  update public.artessencia_v1_orders set status=saved_status,updated_at=stamp,data=(data-'readyAt')||jsonb_build_object('status',saved_status,'statusHistory',history||jsonb_build_array(jsonb_build_object('from','Pronta','to',saved_status,'date',stamp,'source','production_packaging_reversal','reason',btrim(p_reason)))) where user_id=actor and id=o.id returning * into o;
  result_orders:=result_orders||jsonb_build_array(to_jsonb(o));
 end loop;
 return jsonb_build_object('state',to_jsonb(s),'orders',result_orders,'replayed',false);
end;
$fn$;
revoke all on function public.artessencia_reverse_production_packaging_v1(bigint,text,text,boolean,text) from public,anon;
grant execute on function public.artessencia_reverse_production_packaging_v1(bigint,text,text,boolean,text) to authenticated;
