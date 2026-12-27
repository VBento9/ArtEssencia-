-- Pure load projection, shared by quote and submission. No customer fields returned.
create or replace function public.artessencia_capacity_load_v1(p_state jsonb,p_orders jsonb,p_requests jsonb,p_today date)
returns jsonb language plpgsql immutable security invoker set search_path=pg_catalog
as $$
declare
 c jsonb:=coalesce(p_state#>'{settings,catalogCapacityV20261204}','{}'::jsonb);
 plans jsonb:=coalesce(c->'plans','[]'::jsonb);
 runs jsonb:=coalesce(p_state->'productionRuns','[]'::jsonb);
 loads jsonb:='{}'::jsonb; unplanned bigint:=0; row jsonb; o jsonb; r jsonb; plan_day text; qty bigint;
 seen text[]:=array[]::text[]; linked text[]:=array[]::text[]; oid text; rid text;
begin
 if jsonb_typeof(p_orders) is distinct from 'array' or jsonb_typeof(p_requests) is distinct from 'array' then raise exception 'Carga inválida';end if;
 -- All existing order links, even completed/cancelled, suppress their source request.
 select coalesce(array_agg(distinct coalesce(x#>>'{data,sourceCatalogRequestId}',x->>'sourceCatalogRequestId')) filter(where coalesce(x#>>'{data,sourceCatalogRequestId}',x->>'sourceCatalogRequestId') is not null),array[]::text[]) into linked from jsonb_array_elements(p_orders) x;
 for row in select value from jsonb_array_elements(p_orders) loop
  o:=coalesce(row->'data',row);
  oid:=coalesce(o->>'id',row->>'id'); if oid is null or oid=any(seen) then continue;end if;
  seen:=array_append(seen,oid);
  if coalesce(o->>'status',row->>'status','') not in ('Confirmada','Em produção','Produção') or nullif(o->>'voidedAt','') is not null then continue;end if;
  if exists(select 1 from jsonb_array_elements(runs) x where coalesce(x->'orders','[]'::jsonb) @> jsonb_build_array(oid)) then continue;end if;
  select coalesce(sum((x->>'qty')::bigint),0) into qty from jsonb_array_elements(coalesce(o->'items','[]'::jsonb)) x;
  if qty<0 then raise exception 'Quantidade inválida';end if;
  select x->>'date' into plan_day from jsonb_array_elements(plans) x where x->>'id'=oid limit 1;
  if plan_day is null then
   select x#>>'{personalization,catalogCapacityV1,estimatedDate}' into plan_day from jsonb_array_elements(p_requests) x where x->>'request_id'=o->>'sourceCatalogRequestId' limit 1;
  end if;
  if plan_day is not null and plan_day::date>=p_today then
   loads:=jsonb_set(loads,array[plan_day],to_jsonb(coalesce((loads->>plan_day)::bigint,0)+qty),true);
  else unplanned:=unplanned+qty;end if;
 end loop;
 seen:=array[]::text[];
 for r in select value from jsonb_array_elements(p_requests) loop
  rid:=r->>'request_id';if rid is null or rid=any(seen) or rid=any(linked) then continue;end if;
  seen:=array_append(seen,rid);
  if r->>'status' not in ('new','reviewing') or r#>>'{personalization,source}' is distinct from 'catalog' or r#>>'{personalization,intent}' is distinct from 'order' then continue;end if;
  select coalesce(sum((x->>'quantity')::bigint),0) into qty from jsonb_array_elements(coalesce(r#>'{personalization,requested_order,items}','[]'::jsonb)) x;
  if qty<0 then raise exception 'Quantidade inválida';end if;
  -- Requests explicitly marked as consultation do not hold a date.
  if r#>'{personalization,catalogCapacityV1,quote}'='true'::jsonb then continue;end if;
  plan_day:=r#>>'{personalization,catalogCapacityV1,estimatedDate}';
  if plan_day is not null and plan_day::date>=p_today then loads:=jsonb_set(loads,array[plan_day],to_jsonb(coalesce((loads->>plan_day)::bigint,0)+qty),true);
  else unplanned:=unplanned+qty;end if;
 end loop;
 return jsonb_build_object('rules',coalesce(c->'rules','[]'::jsonb),'loadByDate',loads,'unallocated',unplanned);
end $$;
revoke all on function public.artessencia_capacity_load_v1(jsonb,jsonb,jsonb,date) from public,anon,authenticated;
grant execute on function public.artessencia_capacity_load_v1(jsonb,jsonb,jsonb,date) to service_role;
