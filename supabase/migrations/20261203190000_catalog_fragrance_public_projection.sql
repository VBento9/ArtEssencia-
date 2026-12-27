-- Project availability from the authoritative synced state, never expose stock or thresholds.
create or replace function ae_promo_private.catalog_fragrance_projection_v1(
 p_state jsonb,p_orders jsonb,p_code text,p_public jsonb,p_product jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare f jsonb; ids jsonb; ref jsonb; refs jsonb:='[]'; names jsonb:='[]'; reference_id text;
begin
 p_public:=coalesce(p_public,'{}'::jsonb);
 f:=p_public->'fragrance';
 if jsonb_typeof(f) is distinct from 'object' then return p_public;end if;
 -- Never publish the compatibility list or an old manual list; publish eligible references only.
 f:=f-'referenceIdsV1'-'options'-'referencesV1';
 ids:=coalesce(p_product#>'{personalizationV1773,fragrance,referenceIdsV1}','[]'::jsonb);
 if f->'enabled'='true'::jsonb and p_product#>'{personalizationV1773,fragrance,enabled}'='true'::jsonb
 and jsonb_typeof(ids)='array' and jsonb_typeof(p_state#>'{settings,manualFragranceLibraryV1}')='array' then
  for ref in select x from jsonb_array_elements(p_state#>'{settings,manualFragranceLibraryV1}') x order by x->>'name',x->>'id' loop
   reference_id:=ref->>'id';
   if coalesce(reference_id,'')<>'' and coalesce(ref->>'name','')<>'' and ids ? reference_id
     and public.artessencia_catalog_fragrance_available_v1(p_state,p_orders,p_code,reference_id,1) then
    refs:=refs||jsonb_build_array(jsonb_build_object('id',reference_id,'name',ref->>'name'));
    names:=names||jsonb_build_array(ref->>'name');
   end if;
  end loop;
 end if;
 -- options is a derived compatibility field for older displays, not a separately maintained list.
 return jsonb_set(p_public,'{fragrance}',f||jsonb_build_object('options',names,'referencesV1',refs));
end
$fn$;
revoke all on function ae_promo_private.catalog_fragrance_projection_v1(jsonb,jsonb,text,jsonb,jsonb) from public,anon,authenticated;

-- Extend the current public RPC without replacing unrelated pricing, edition or category rules.
do $patch$
declare definition text:=pg_get_functiondef('public.store_public_catalog_v1()'::regprocedure);
 cte_anchor text:=$a$all_editions as ($a$;
 cte_replacement text:=$a$availability_snapshot as materialized (
  select s.data as state,
    coalesce((select jsonb_agg(o.data||jsonb_build_object('status',o.status))
      from public.artessencia_v1_orders o where o.user_id=own.user_id),'[]'::jsonb) as orders
  from owner own join public.artessencia_v1_state s on s.user_id=own.user_id
),
all_editions as ($a$;
 projection_anchor text:=$a$'personalization',coalesce(p.personalization,'{}'::jsonb),$a$;
 projection_replacement text:=$a$'personalization',ae_promo_private.catalog_fragrance_projection_v1(
      (select state from availability_snapshot),(select orders from availability_snapshot),p.code,
      p.personalization,p.backoffice_data),$a$;
 owner_anchor text:=$a$on bp.id::text = sp.backoffice_product_id::text$a$;
 owner_replacement text:=$a$on bp.id::text = sp.backoffice_product_id::text and bp.user_id=(select user_id from owner)$a$;
begin
 if strpos(definition,projection_replacement)>0 then return;end if;
 if array_length(string_to_array(definition,cte_anchor),1)<>2 or
    array_length(string_to_array(definition,projection_anchor),1)<>2 or
    array_length(string_to_array(definition,owner_anchor),1)<>2 then
  raise exception 'Unexpected public catalogue definition';
 end if;
 execute replace(replace(replace(definition,cte_anchor,cte_replacement),projection_anchor,projection_replacement),owner_anchor,owner_replacement);
end
$patch$;
