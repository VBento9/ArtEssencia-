-- The active library is the sole source of eligible fragrance references.
-- Preserve the materialized balance snapshot and existing request validation.
create or replace function ae_promo_private.catalog_fragrance_projection_v2(p_state jsonb,p_balances jsonb,p_code text,p_public jsonb,p_product jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare f jsonb; refs jsonb:='[]'; names jsonb:='[]'; dose numeric;
begin
 p_public:=coalesce(p_public,'{}'::jsonb);
 f:=p_public->'fragrance';
 if jsonb_typeof(f) is distinct from 'object' then return p_public;end if;
 f:=f-'referenceIdsV1'-'options'-'referencesV1';
 if f->'enabled'='true'::jsonb and p_product#>'{personalizationV1773,fragrance,enabled}'='true'::jsonb
 and jsonb_typeof(p_balances)='object' then
  dose:=public.artessencia_catalog_fragrance_dose_v1(p_state,p_code);
  if dose>0 then
   select coalesce(jsonb_agg(jsonb_build_object('id',key,'name',value->>'name') order by value->>'name',key),'[]'::jsonb),
          coalesce(jsonb_agg(value->>'name' order by value->>'name',key),'[]'::jsonb)
   into refs,names from jsonb_each(p_balances)
   where (value->>'usable')::numeric>=dose;
  end if;
 end if;
 return jsonb_set(p_public,'{fragrance}',f||jsonb_build_object('options',names,'referencesV1',refs));
end
$fn$;
revoke all on function ae_promo_private.catalog_fragrance_projection_v2(jsonb,jsonb,text,jsonb,jsonb) from public,anon,authenticated;

