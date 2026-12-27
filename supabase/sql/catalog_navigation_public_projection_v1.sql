-- Additive public feed projection, reviewed against the isolated baseline only.
-- Production requires separate review and explicit authorization. Do not copy the isolated owner predicate.
-- Preserve publication eligibility, editions, prices, fragrance projection and permissions.
do $migration$
declare
  old_def text := pg_get_functiondef('public.store_public_catalog_v1()'::regprocedure);
  anchor constant text := $anchor$    'catalog_group',nullif(p.backoffice_data->>'catalogGroupV191',''),$anchor$;
  addition constant text := $addition$    'catalog_navigation',case
      when p.backoffice_data->'catalogNavigationV1' is null or p.backoffice_data->'catalogNavigationV1'='null'::jsonb then null
      else jsonb_build_object(
        'category_id',case when jsonb_typeof(p.backoffice_data->'catalogNavigationV1'->'category_id')='string' and (p.backoffice_data->'catalogNavigationV1'->>'category_id') ~ '^[a-z0-9][a-z0-9_-]{0,39}$' then p.backoffice_data->'catalogNavigationV1'->>'category_id' end,
        'subcategory_id',case when jsonb_typeof(p.backoffice_data->'catalogNavigationV1'->'subcategory_id')='string' and (p.backoffice_data->'catalogNavigationV1'->>'subcategory_id') ~ '^[a-z0-9][a-z0-9_-]{0,39}$' then p.backoffice_data->'catalogNavigationV1'->>'subcategory_id' end
      )
    end,
$addition$;
  before_feed jsonb;
  after_feed jsonb;
  stripped jsonb;
begin
  if md5(old_def) <> '0fae724c801ac37196eca8bc00c49ca0' then
    raise exception 'Unexpected public feed baseline; review the target before applying';
  end if;
  if length(old_def)-length(replace(old_def,anchor,'')) <> length(anchor) then
    raise exception 'Public feed projection anchor is missing or ambiguous';
  end if;
  before_feed := public.store_public_catalog_v1();
  execute replace(old_def,anchor,addition||anchor);
  after_feed := public.store_public_catalog_v1();
  stripped := jsonb_set(after_feed,'{products}',coalesce((select jsonb_agg(item - 'catalog_navigation' order by ord) from jsonb_array_elements(after_feed->'products') with ordinality as p(item,ord)),'[]'::jsonb));
  if before_feed is distinct from stripped then
    raise exception 'Public feed changed beyond navigation projection';
  end if;
end
$migration$;
