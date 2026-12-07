-- Server-side first activation guard. No real product/edition mutation.
-- Matches the existing JavaScript publicAssignment category resolution.
create function ae_catalog_navigation_private.has_public_category_v1(p_navigation jsonb,p_product jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $fn$
declare selected jsonb; g text; s text; matches jsonb;
begin
 if jsonb_typeof(p_navigation->'taxonomy'->'categories') is distinct from 'array' then return false;end if;
 if p_product->'catalog_navigation' is not null and p_product->'catalog_navigation'<>'null'::jsonb then
  selected:=p_product->'catalog_navigation';
 else
  g:=coalesce(p_product->>'catalog_group','');s:=coalesce(p_product->>'catalog_subgroup','');
  if g='' or jsonb_typeof(p_navigation->'legacy_rules') is distinct from 'array' then return false;end if;
  select coalesce(jsonb_agg(r),'[]'::jsonb) into matches from jsonb_array_elements(p_navigation->'legacy_rules') r
   where r->>'group'=g and r->>'subgroup'=s;
  if jsonb_array_length(matches)=0 then
   select coalesce(jsonb_agg(r),'[]'::jsonb) into matches from jsonb_array_elements(p_navigation->'legacy_rules') r
    where r->>'group'=g and r->'subgroup'='null'::jsonb;
  end if;
  if jsonb_array_length(matches)<>1 then return false;end if;
  selected:=matches->0;
 end if;
 return exists(select 1 from jsonb_array_elements(p_navigation->'taxonomy'->'categories') c
  where c->'enabled'='true'::jsonb and jsonb_typeof(selected->'category_id')='string'
  and c->>'id'=selected->>'category_id');
end
$fn$;
revoke all on function ae_catalog_navigation_private.has_public_category_v1(jsonb,jsonb) from public,anon,authenticated;
create or replace function ae_catalog_navigation_private.save_v1(p_navigation jsonb,p_expected jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_value jsonb; result jsonb; feed jsonb; missing_count integer;
begin
 if not public.artessencia_catalog_navigation_is_owner_v1() then raise exception 'not authorized' using errcode='42501';end if;
 if not public.artessencia_catalog_navigation_valid_v1(p_navigation) then raise exception 'invalid navigation' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(281207,1);
 select navigation into current_value from public.artessencia_catalog_navigation_v1 where singleton for update;
 if current_value is distinct from p_expected then raise exception 'Estrutura alterada noutra sessão. Atualiza antes de guardar.' using errcode='40001';end if;
 -- Initial activation must be checked in the same transaction, not only in the browser.
 if current_value is null then
  -- Freeze the relations that determine the published membership while checking coverage.
  -- NOWAIT rejects a busy transition rather than delaying an operational write.
  lock table public.store_owner, public.artessencia_v1_products,
    public.store_products, public.artessencia_shop_special_editions in share mode nowait;
  feed:=public.store_public_catalog_v1();
  if jsonb_typeof(feed->'products') is distinct from 'array' then
   raise exception 'Não foi possível verificar a cobertura pública.' using errcode='23514';
  end if;
  select count(*) into missing_count from jsonb_array_elements(feed->'products') p
   where not ae_catalog_navigation_private.has_public_category_v1(p_navigation,p);
  if missing_count>0 then
   raise exception 'Estrutura não publicada: % produto(s) públicos sem categoria válida.',missing_count using errcode='23514';
  end if;
 end if;
 -- Existing nodes cannot be deleted or moved to another parent; disable them instead.
 if current_value is not null and exists(
  select 1 from jsonb_array_elements(current_value->'taxonomy'->'categories') a
  where not exists(select 1 from jsonb_array_elements(p_navigation->'taxonomy'->'categories') b where b->>'id'=a->>'id')
  or exists(select 1 from jsonb_array_elements(a->'subcategories') s where not exists(
   select 1 from jsonb_array_elements(p_navigation->'taxonomy'->'categories') b cross join lateral jsonb_array_elements(b->'subcategories') t where b->>'id'=a->>'id' and t->>'id'=s->>'id'))
 ) then raise exception 'Identificadores existentes devem ser preservados.' using errcode='22023';end if;
 insert into public.artessencia_catalog_navigation_v1(singleton,navigation) values(true,p_navigation)
 on conflict(singleton) do update set navigation=excluded.navigation,updated_at=now() returning navigation into result;
 return result;
end $$;
