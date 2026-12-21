-- Pure capacity calculation. No customer data access, no public API grant.
create or replace function public.artessencia_capacity_active_v1(r jsonb, d date)
returns boolean language sql immutable security invoker set search_path = pg_catalog
as $$ select (r->>'enabled')::boolean and case r->>'scope'
 when 'general' then true when 'monthly' then extract(month from d)=(r->>'month')::integer
 when 'period' then d between (r->>'start')::date and (r->>'end')::date else false end $$;

create or replace function public.artessencia_capacity_values_v1(rs jsonb, k text)
returns jsonb language sql immutable security invoker set search_path = pg_catalog
as $$ with candidates as (
 select r->k as val, case r->>'scope' when 'period' then 3 when 'monthly' then 2 else 1 end as priority
 from jsonb_array_elements(rs) as r where r->k is not null and r->k <> 'null'::jsonb
) select coalesce(jsonb_agg(val),'[]'::jsonb) from candidates where priority=(select max(priority) from candidates) $$;

create or replace function public.artessencia_capacity_estimate_v1(p jsonb)
returns jsonb language plpgsql immutable security invoker set search_path = pg_catalog
as $$
declare
 rules jsonb:=coalesce(p->'rules','[]'::jsonb); items jsonb:=p->'items';
 loads jsonb:=coalesce(p->'loadByDate','{}'::jsonb); request_day date:=(p->>'date')::date;
 horizon integer:=coalesce((p->>'horizon')::integer,366);
 unplanned bigint:=coalesce((p->>'unallocated')::bigint,0);
 r jsonb; k text; v jsonb; rec record; total bigint; days_min integer:=0;
 quote_required boolean:=false; configured boolean:=false; matches jsonb; vals jsonb;
 d date; w date; idx integer; daily bigint; weekly bigint; week_used bigint; free bigint; prior bigint;
 assigned jsonb:='{}'::jsonb; closed boolean; day_no integer;
 base jsonb:=jsonb_build_object('configured',false,'additionalDays',0,'quote',false,'estimatedDate',null);
begin
 if request_day is null or to_char(request_day,'YYYY-MM-DD')<>p->>'date' or horizon not between 1 and 730 or unplanned<0
 or jsonb_typeof(rules)<>'array' or jsonb_typeof(items) is distinct from 'array' or jsonb_typeof(loads)<>'object'
 then raise exception 'Parâmetros de capacidade inválidos'; end if;
 if jsonb_array_length(rules)>1000 or jsonb_array_length(items)>1000 then raise exception 'Pedido demasiado extenso'; end if;
 for r in select value from jsonb_array_elements(rules) loop
  if jsonb_typeof(r->'id') is distinct from 'string' or btrim(r->>'id')='' or jsonb_typeof(r->'enabled') is distinct from 'boolean'
   or coalesce(r->>'scope','') not in ('general','monthly','period') then raise exception 'Regra inválida'; end if;
  if r->>'scope'='monthly' and (jsonb_typeof(r->'month') is distinct from 'number' or (r->>'month')::numeric not between 1 and 12 or trunc((r->>'month')::numeric)<>(r->>'month')::numeric) then raise exception 'Mês inválido'; end if;
  if r->>'scope'='period' and (r->>'start' is null or r->>'end' is null or (r->>'start')::date>(r->>'end')::date or to_char((r->>'start')::date,'YYYY-MM-DD')<>r->>'start' or to_char((r->>'end')::date,'YYYY-MM-DD')<>r->>'end') then raise exception 'Período inválido'; end if;
  if r->>'product' is not null and (jsonb_typeof(r->'product')<>'string' or btrim(r->>'product')='') then raise exception 'Produto inválido'; end if;
  foreach k in array array['minQty','maxQty','daily','weekly','days'] loop
   if r->>k is not null and (jsonb_typeof(r->k)<>'number' or (r->>k)::numeric<case when k='days' then 0 else 1 end or (r->>k)::numeric>case when k='days' then 365 else 9007199254740991 end or trunc((r->>k)::numeric)<>(r->>k)::numeric) then raise exception 'Limite inválido'; end if;
  end loop;
  if (r->>'minQty')::numeric>(r->>'maxQty')::numeric then raise exception 'Escalão inválido'; end if;
  foreach k in array array['quote','closed'] loop
   if r->>k is not null and jsonb_typeof(r->k)<>'boolean' then raise exception 'Opção inválida'; end if;
  end loop;
  if r->>'weekdays' is not null then
   if jsonb_typeof(r->'weekdays')<>'array' then raise exception 'Dias inválidos'; end if;
   for v in select value from jsonb_array_elements(r->'weekdays') loop
    if jsonb_typeof(v)<>'number' or (v#>>'{}')::numeric not between 0 and 6 or trunc((v#>>'{}')::numeric)<>(v#>>'{}')::numeric then raise exception 'Dias inválidos'; end if;
   end loop;
  end if;
  if (r->>'product' is not null or r->>'minQty' is not null or r->>'maxQty' is not null) and (r->>'daily' is not null or r->>'weekly' is not null or r->>'closed' is not null or r->>'weekdays' is not null) then raise exception 'Calendário exige regra global'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(rules) x group by x->>'id' having count(*)>1) then raise exception 'Regra duplicada'; end if;
 for r in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(r->'product') is distinct from 'string' or btrim(r->>'product')='' or jsonb_typeof(r->'qty') is distinct from 'number' or (r->>'qty')::numeric<1 or (r->>'qty')::numeric>9007199254740991 or trunc((r->>'qty')::numeric)<>(r->>'qty')::numeric then raise exception 'Artigo inválido'; end if;
 end loop;
 select coalesce(sum((x->>'qty')::bigint),0) into total from jsonb_array_elements(items) x;
 if total=0 then return base; end if;
 if total>9007199254740991 then raise exception 'Quantidade inválida'; end if;
 for rec in select null::text as product,total as qty union all select x->>'product',sum((x->>'qty')::bigint)::bigint from jsonb_array_elements(items) x group by x->>'product' loop
  select coalesce(jsonb_agg(x),'[]'::jsonb) into matches from jsonb_array_elements(rules) x
  where public.artessencia_capacity_active_v1(x,request_day) and (x->>'product') is not distinct from rec.product and rec.qty>=coalesce((x->>'minQty')::bigint,1) and rec.qty<=coalesce((x->>'maxQty')::bigint,9007199254740991);
  configured:=configured or jsonb_array_length(matches)>0;
  select greatest(days_min,coalesce(max((a#>>'{}')::integer),0)) into days_min from jsonb_array_elements(public.artessencia_capacity_values_v1(matches,'days')) a;
  quote_required:=quote_required or exists(select 1 from jsonb_array_elements(public.artessencia_capacity_values_v1(matches,'quote')) a where a='true'::jsonb);
 end loop;
 if not configured then return base; end if;
 base:=base||jsonb_build_object('configured',true,'additionalDays',days_min);
 if quote_required then return base||jsonb_build_object('quote',true); end if;
 for rec in select * from jsonb_each(loads) loop
  if to_char(rec.key::date,'YYYY-MM-DD')<>rec.key or jsonb_typeof(rec.value)<>'number' or (rec.value#>>'{}')::numeric<0 or trunc((rec.value#>>'{}')::numeric)<>(rec.value#>>'{}')::numeric then raise exception 'Carga inválida'; end if;
 end loop;
 base:=base||jsonb_build_object('pendingUnits',total);
 for idx in 0..horizon loop
  d:=request_day+idx; day_no:=extract(dow from d)::integer;
  select coalesce(jsonb_agg(x),'[]'::jsonb) into matches from jsonb_array_elements(rules) x where public.artessencia_capacity_active_v1(x,d) and x->>'product' is null and x->>'minQty' is null and x->>'maxQty' is null;
  closed:=exists(select 1 from jsonb_array_elements(public.artessencia_capacity_values_v1(matches,'closed')) a where a='true'::jsonb) or exists(select 1 from jsonb_array_elements(public.artessencia_capacity_values_v1(matches,'weekdays')) a where not (a @> jsonb_build_array(day_no)));
  if closed then continue; end if;
  select min((a#>>'{}')::bigint) into daily from jsonb_array_elements(public.artessencia_capacity_values_v1(matches,'daily')) a;
  select min((a#>>'{}')::bigint) into weekly from jsonb_array_elements(public.artessencia_capacity_values_v1(matches,'weekly')) a;
  w:=d-(extract(isodow from d)::integer-1);
  select coalesce(sum(coalesce((loads->>(w+j)::text)::bigint,0)),0)+coalesce((assigned->>w::text)::bigint,0) into week_used from generate_series(0,6) j;
  free:=greatest(0,least(coalesce(daily-coalesce((loads->>d::text)::bigint,0),9007199254740991),coalesce(weekly-week_used,9007199254740991)));
  prior:=least(free,unplanned); unplanned:=unplanned-prior;free:=free-prior;
  assigned:=jsonb_set(assigned,array[w::text],to_jsonb(coalesce((assigned->>w::text)::bigint,0)+prior),true);
  if idx>=days_min and unplanned=0 and free>=total then return base||jsonb_build_object('estimatedDate',to_char(d,'YYYY-MM-DD')); end if;
 end loop;
 return base||jsonb_build_object('quote',true);
end $$;
revoke all on function public.artessencia_capacity_active_v1(jsonb,date), public.artessencia_capacity_values_v1(jsonb,text), public.artessencia_capacity_estimate_v1(jsonb) from public, anon, authenticated;
grant execute on function public.artessencia_capacity_active_v1(jsonb,date), public.artessencia_capacity_values_v1(jsonb,text), public.artessencia_capacity_estimate_v1(jsonb) to service_role;
