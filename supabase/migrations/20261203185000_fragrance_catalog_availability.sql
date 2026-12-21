-- Pure availability calculation: integer microlitres, no stock or order writes.
-- NULL means unknown and must never be treated as available.
create or replace function public.artessencia_catalog_fragrance_dose_v1(p_state jsonb,p_code text)
returns numeric language plpgsql immutable security invoker set search_path='' as $fn$
declare part jsonb; recipe jsonb; name text; qty numeric; total numeric:=0; unit text; hits integer;
begin
 recipe:=p_state->'productRecipes'->p_code;
 if jsonb_typeof(recipe) is distinct from 'array' then return null;end if;
 for part in select value from jsonb_array_elements(recipe) loop
  name:=lower(translate(btrim(part->>'item'),'áàãâéêíóôõúç','aaaaeeiooouc'));
  if name ~ '^fragrancias?( |$)' then
   if jsonb_typeof(part->'qty') is distinct from 'number' then return null;end if;
   qty:=(part->>'qty')::numeric;
   select count(*),min(lower(x->>'unit')) into hits,unit from jsonb_array_elements(coalesce(p_state->'stock','[]')) x
    where x->>'name'=part->>'item' or (name ~ '^fragrancias? artficium$' and lower(translate(btrim(x->>'name'),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias? artficium$');
   if qty<=0 or qty='NaN'::numeric or hits<>1 or unit is distinct from 'ml' or (part?'unit' and lower(part->>'unit') is distinct from 'ml') then return null;end if;
   total:=total+qty*1000;
  end if;
 end loop;
 if total<=0 or total<>trunc(total) or total>1000000000000 then return null;end if;
 return total;
exception when data_exception then return null;
end
$fn$;

create or replace function public.artessencia_catalog_fragrance_usable_v1(p_state jsonb,p_orders jsonb,p_id text)
returns numeric language plpgsql immutable security invoker set search_path='' as $fn$
declare aroma jsonb; hits integer; movements jsonb; balance numeric; reserved numeric:=0; o jsonb; line jsonb; a jsonb; n numeric; dose numeric; line_qty numeric; seen text[]; allocated numeric; applicable boolean; code text;
begin
 if jsonb_typeof(p_state#>'{settings,manualFragranceLibraryV1}') is distinct from 'array' or jsonb_typeof(p_orders) is distinct from 'array' then return null;end if;
 select count(*),jsonb_agg(x)->0 into hits,aroma from jsonb_array_elements(p_state#>'{settings,manualFragranceLibraryV1}') x where x->>'id'=p_id;
 if hits<>1 or aroma->'archived'='true'::jsonb then return null;end if;
 movements:=aroma->'movements';
 if jsonb_typeof(movements) is distinct from 'array' then return null;end if;
 if not exists(select 1 from jsonb_array_elements(movements) m where m->>'type' in ('refill','correction','consumption')) or exists(select 1 from jsonb_array_elements(movements) m where jsonb_typeof(m->'delta') is distinct from 'number' or (m->>'delta')::numeric<>trunc((m->>'delta')::numeric)) then return null;end if;
 select sum((m->>'delta')::numeric) into balance from jsonb_array_elements(movements) m;
 if balance is null or balance<0 or balance>1000000000000 then return null;end if;
 for o in select value from jsonb_array_elements(p_orders) loop
  if coalesce(o->>'status','') not in ('Confirmada','Em produção','Produção') or o->>'source'='direct_sale' then continue;end if;
  -- Completed production has already reduced the ledger: never reserve twice.
  if exists(select 1 from jsonb_array_elements(coalesce(p_state->'productionRuns','[]')) r where r->'orders' ? (o->>'id')) then continue;end if;
  if jsonb_typeof(o->'items') is distinct from 'array' then return null;end if;
  for line in select value from jsonb_array_elements(o->'items') loop
   if coalesce(line->>'type','') in ('quote_discount','quote_adjustment','quote_extra') then continue;end if;
   if line->>'fragranceLibraryPolicyV1'='already_accounted' then continue;end if;
   code:=line->>'code';
   -- Only established allocations are commitments. A scented order without
   -- an identified allocation is unresolved, not zero demand.
   if jsonb_typeof(line->'fragranceSelectionV1') is distinct from 'array' or jsonb_array_length(line->'fragranceSelectionV1')=0 then
    if exists(select 1 from jsonb_array_elements(coalesce(p_state->'productRecipes'->code,'[]')) r where lower(translate(btrim(r->>'item'),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)') then return null;end if;
    continue;
   end if;
   if jsonb_typeof(line->'qty') is distinct from 'number' then return null;end if;
   line_qty:=(line->>'qty')::numeric;allocated:=0;seen:='{}';
   for a in select value from jsonb_array_elements(line->'fragranceSelectionV1') loop
    if coalesce(a->>'id','')='' or a->>'id'=any(seen) or a->>'unit' is distinct from 'ml' or jsonb_typeof(a->'qty') is distinct from 'number' or jsonb_typeof(a->'quantityPerUnit') is distinct from 'number' then return null;end if;
    n:=(a->>'qty')::numeric;dose:=(a->>'quantityPerUnit')::numeric*1000;
    if n<1 or n<>trunc(n) or dose<=0 or dose*n<>trunc(dose*n) then return null;end if;
    seen:=array_append(seen,a->>'id');allocated:=allocated+n;
    if a->>'id'=p_id then reserved:=reserved+n*dose;end if;
   end loop;
   if allocated<>line_qty then return null;end if;
  end loop;
 end loop;
 return greatest(0,balance-reserved);
exception when data_exception then return null;
end
$fn$;

create or replace function public.artessencia_catalog_fragrance_available_v1(p_state jsonb,p_orders jsonb,p_code text,p_id text,p_quantity integer)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare aroma jsonb; minimum numeric; dose numeric; usable numeric; hits integer;
begin
 if p_quantity is null or p_quantity<1 or p_quantity>9999 then return false;end if;
 select count(*),jsonb_agg(x)->0 into hits,aroma from jsonb_array_elements(coalesce(p_state#>'{settings,manualFragranceLibraryV1}','[]')) x where x->>'id'=p_id;
 if hits<>1 or aroma->'archived'='true'::jsonb or jsonb_typeof(aroma->'catalogMinimumUnitsV1') is distinct from 'number' then return false;end if;
 minimum:=(aroma->>'catalogMinimumUnitsV1')::numeric;
 if minimum<0 or minimum<>trunc(minimum) or minimum>1000000000000 then return false;end if;
 dose:=public.artessencia_catalog_fragrance_dose_v1(p_state,p_code);
 usable:=public.artessencia_catalog_fragrance_usable_v1(p_state,p_orders,p_id);
 return coalesce(dose>0 and usable>=minimum and usable>=dose*p_quantity,false);
exception when data_exception then return false;
end
$fn$;
revoke all on function public.artessencia_catalog_fragrance_dose_v1(jsonb,text), public.artessencia_catalog_fragrance_usable_v1(jsonb,jsonb,text), public.artessencia_catalog_fragrance_available_v1(jsonb,jsonb,text,text,integer) from public,anon,authenticated;
