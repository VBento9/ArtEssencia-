-- Anexar à função privada na mesma transação. Não concede acesso a tabelas.
-- A função pública existente já lê o estado e as encomendas do dono da loja.
-- Conserva as restrições de exposição das edições e a projeção de produção.
do $install$
declare
  target regprocedure := 'public.store_public_catalog_v1()'::regprocedure;
  before_sql text := pg_get_functiondef(target);
  after_sql text;
begin
  if not exists (
    select from pg_proc where oid=target and md5(prosrc)='b9b4c84612d7111b5b52549a918b1025'
       and prosecdef and provolatile='s' and prorettype='jsonb'::regtype
  ) then raise exception 'REVIEW_CURRENT_CATALOG_BEFORE_READY_FRAGRANCES'; end if;
  after_sql:=replace(before_sql,'all_editions as (',$edit$ready_snapshot as materialized (
  select ae_promo_private.catalog_ready_fragrances_v1(state,orders) as ready
  from availability_snapshot
),
all_editions as ($edit$);
  if after_sql=before_sql then raise exception 'REVIEW_AVAILABILITY_SNAPSHOT';end if;
  before_sql:=after_sql;
  after_sql:=replace(before_sql,$marker$    'characteristics',coalesce(p.backoffice_data$marker$,
$edit$    'readyFragrancesV1',case
      when p.customizable is true and p.backoffice_data->>'code'=p.code
        and p.personalization#>'{fragrance,enabled}'='true'::jsonb
        and p.backoffice_data#>'{personalizationV1773,fragrance,enabled}'='true'::jsonb
        and p.backoffice_data#>>'{publicCharacteristics,publicStatus}' in ('available','last_units','made_to_order')
        and coalesce(p.personalization#>>'{pricing,mode}','')<>'quote'
        and jsonb_typeof(p.backoffice_data#>'{personalizationV1773,fragrance,referenceIdsV1}')='array'
        and p.backoffice_data#>'{personalizationV1773,fragrance,referenceIdsV1}' <> '[]'::jsonb
        and p.personalization#>'{fragrance,referenceIdsV1}'=p.backoffice_data#>'{personalizationV1773,fragrance,referenceIdsV1}'
      then coalesce((
        select jsonb_agg(jsonb_build_object('id',r->>'id','name',r->>'name') order by r->>'name',r->>'id')
        from jsonb_array_elements((select ready from ready_snapshot)->p.code) r
        where (p.personalization#>'{fragrance,referenceIdsV1}') ? (r->>'id')
      ),'[]'::jsonb)
    end,
    'characteristics',coalesce(p.backoffice_data$edit$);
  if after_sql=before_sql then raise exception 'REVIEW_PUBLIC_CHARACTERISTICS';end if;
  execute after_sql;
end $install$;
