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
    -- Duas bases conhecidas. A segunda já exclui ligações inválidas (X001).
    -- Editar sempre a definição instalada, preservando o filtro existente.
    select from pg_proc where oid=target and md5(prosrc) in (
      'b9b4c84612d7111b5b52549a918b1025',
      '8811d5230b7c629f91de19df3a63b0fb'
    )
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
        and coalesce(p.name,'') !~* '(^|[[:space:]])teste([[:space:]]|$)'
        and (p.category_id is null or exists(select from categories c where c.id=p.category_id))
        and concat_ws(' ',p.name,p.slug,p.description,p.category_id,
          (select c.name from categories c where c.id=p.category_id),
          p.backoffice_data->>'catalogGroupV191',p.backoffice_data->>'catalogSubgroupV191',
          p.backoffice_data->>'catalogNavigationV1',p.backoffice_data->>'publicCharacteristics',
          p.personalization#>>'{public_info,characteristics}')
          !~* '(^|[^[:alnum:]])(gessos?|gypsum|plaster|estuque)([^[:alnum:]]|$)'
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
  if strpos(before_sql,'and (sp.backoffice_product_id is null or bp.id is not null)')>0
     and strpos(after_sql,'and (sp.backoffice_product_id is null or bp.id is not null)')=0
  then raise exception 'REVIEW_CURRENT_CATALOG_LINKS';end if;
  execute after_sql;
end $install$;
