-- Calculate stock availability once per reference, not once per product/reference pair.
-- The snapshot is internal, computed from the same authoritative state on every request.
create or replace function ae_promo_private.catalog_fragrance_balances_v1(p_state jsonb,p_orders jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare ref jsonb; reference_id text; minimum numeric; usable numeric; result jsonb:='{}';
begin
 if jsonb_typeof(p_state#>'{settings,manualFragranceLibraryV1}') is distinct from 'array' then return result;end if;
 for ref in select x from jsonb_array_elements(p_state#>'{settings,manualFragranceLibraryV1}') x loop
  reference_id:=ref->>'id';
  if coalesce(reference_id,'')='' or coalesce(ref->>'name','')='' or ref->'archived'='true'::jsonb or jsonb_typeof(ref->'catalogMinimumUnitsV1') is distinct from 'number' then continue;end if;
  minimum:=(ref->>'catalogMinimumUnitsV1')::numeric;
  if minimum<0 or minimum<>trunc(minimum) or minimum>1000000000000 then continue;end if;
  usable:=public.artessencia_catalog_fragrance_usable_v1(p_state,p_orders,reference_id);
  if usable is not null and usable>=minimum then
   result:=jsonb_set(result,array[reference_id],jsonb_build_object('name',ref->>'name','usable',usable),true);
  end if;
 end loop;
 return result;
exception when data_exception then return '{}'::jsonb;
end
$fn$;
revoke all on function ae_promo_private.catalog_fragrance_balances_v1(jsonb,jsonb) from public,anon,authenticated;

create or replace function ae_promo_private.catalog_fragrance_projection_v2(p_state jsonb,p_balances jsonb,p_code text,p_public jsonb,p_product jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare f jsonb; ids jsonb; refs jsonb:='[]'; names jsonb:='[]'; dose numeric;
begin
 p_public:=coalesce(p_public,'{}'::jsonb);
 f:=p_public->'fragrance';
 if jsonb_typeof(f) is distinct from 'object' then return p_public;end if;
 f:=f-'referenceIdsV1'-'options'-'referencesV1';
 ids:=coalesce(p_product#>'{personalizationV1773,fragrance,referenceIdsV1}','[]'::jsonb);
 if f->'enabled'='true'::jsonb and p_product#>'{personalizationV1773,fragrance,enabled}'='true'::jsonb
 and jsonb_typeof(ids)='array' and jsonb_typeof(p_balances)='object' then
  dose:=public.artessencia_catalog_fragrance_dose_v1(p_state,p_code);
  if dose>0 then
   select coalesce(jsonb_agg(jsonb_build_object('id',key,'name',value->>'name') order by value->>'name',key),'[]'::jsonb),
          coalesce(jsonb_agg(value->>'name' order by value->>'name',key),'[]'::jsonb)
   into refs,names from jsonb_each(p_balances)
   where ids ? key and (value->>'usable')::numeric>=dose;
  end if;
 end if;
 return jsonb_set(p_public,'{fragrance}',f||jsonb_build_object('options',names,'referencesV1',refs));
end
$fn$;
revoke all on function ae_promo_private.catalog_fragrance_projection_v2(jsonb,jsonb,text,jsonb,jsonb) from public,anon,authenticated;

do $patch$
declare definition text:=pg_get_functiondef('public.store_public_catalog_v1()'::regprocedure);
 anchor text:=$a$all_editions as ($a$;
 replacement text:=$a$availability_balances as materialized (
  select ae_promo_private.catalog_fragrance_balances_v1(state,orders) as balances
  from availability_snapshot
),
all_editions as ($a$;
 old_projection text:=$a$ae_promo_private.catalog_fragrance_projection_v1(
      (select state from availability_snapshot),(select orders from availability_snapshot),p.code,
      p.personalization,p.backoffice_data)$a$;
 new_projection text:=$a$ae_promo_private.catalog_fragrance_projection_v2(
      (select state from availability_snapshot),(select balances from availability_balances),p.code,
      p.personalization,p.backoffice_data)$a$;
begin
 if strpos(definition,new_projection)>0 then return;end if;
 if array_length(string_to_array(definition,anchor),1)<>2 or array_length(string_to_array(definition,old_projection),1)<>2 then raise exception 'Unexpected public catalogue definition';end if;
 execute replace(replace(definition,anchor,replacement),old_projection,new_projection);
end
$patch$;
