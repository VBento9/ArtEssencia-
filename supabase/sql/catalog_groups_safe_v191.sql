-- Classificação do Catálogo 2.7.41 enquanto estiver em vigor o modelo V191.
-- Cada estado é o subconjunto exato das duas chaves, incluindo a sua ausência.
create function public.artessencia_save_catalog_groups_v191(p_changes jsonb)
returns jsonb
language plpgsql security invoker set search_path='' as $fn$
declare
  -- Os identificadores têm de coincidir com catalog-commercial-v266.js.
  families constant jsonb := '{
    "velas-decorativas":["religiosas","figuras-humanas","figuras-decorativas","flores","animais-natureza","outras"],
    "velas-recipiente":["latas","copos","potes","outros"],
    "arranjos-florais":["bouquets","centros","caixas","outros"],
    "wax-melts":["tabletes","formas","conjuntos"],
    "sabonetes":["barras","figuras","conjuntos"],
    "resina-organica":["bases","bandejas","saboneteiras","decoracao"],
    "resina-epoxi":["decoracao","porta-chaves","personalizados"],
    "laser":["placas","nomes","lembrancas","decoracao"],
    "acessorios":["queimadores","suportes","outros"],
    "conjuntos":["boxes","kits","presentes"],
    "outros":["artesanais","personalizados","diversos"]
  }'::jsonb;
  owner_id uuid := auth.uid();
  product_id uuid;
  seen uuid[] := array[]::uuid[];
  expected_revision timestamptz;
  r public.artessencia_v1_products%rowtype;
  written public.artessencia_v1_products%rowtype;
  item jsonb; pair jsonb; prior jsonb; next_data jsonb;
  family_id text; sub_id text;
  before_feed jsonb; expected_products jsonb;
  unique_links boolean; matching_before boolean;
  receipts jsonb := '[]'::jsonb;
begin
  if owner_id is null or public.artessencia_catalog_navigation_is_owner_v1() is not true
     or not row_security_active('public.artessencia_v1_products'::regclass) then
    raise exception 'Acesso não autorizado.' using errcode='42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Lote inválido.' using errcode='22023';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 25 or octet_length(p_changes::text)>100000 then
    raise exception 'Lote inválido (1 a 25 produtos).' using errcode='22023';
  end if;

  -- Partilhar a exclusão mútua com a gravação e a reversão da hierarquia V1.
  perform pg_catalog.pg_advisory_xact_lock(281207,1);
  if exists (select 1 from public.artessencia_catalog_navigation_v1 where singleton)
     or public.store_public_navigation_v1() is not null then
    raise exception 'A estrutura do Catálogo mudou. Recarrega a lista.' using errcode='40001';
  end if;
  before_feed := public.store_public_catalog_v1();
  if jsonb_typeof(before_feed->'products') is distinct from 'array' then
    raise exception 'Projeção pública indisponível.' using errcode='23514';
  end if;

  -- A ordem de bloqueio é a mesma para todos os lotes, independentemente da seleção.
  for item in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
    if jsonb_typeof(item) is distinct from 'object' or
       (item-'id'-'expected_updated_at'-'before'-'after') <> '{}'::jsonb or
       jsonb_typeof(item->'id') is distinct from 'string' or
       (item->>'id') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
       jsonb_typeof(item->'expected_updated_at') is distinct from 'string' or
       (item->>'expected_updated_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' then
      raise exception 'Identificação ou revisão inválida.' using errcode='22023';
    end if;
    product_id := (item->>'id')::uuid;
    expected_revision := (item->>'expected_updated_at')::timestamptz;
    if product_id=any(seen) then
      raise exception 'Produto repetido.' using errcode='22023';
    end if;
    seen := array_append(seen,product_id);
    -- Validar também a origem para garantir que a operação inversa será admissível.
    foreach pair in array array[item->'before',item->'after'] loop
      if jsonb_typeof(pair) is distinct from 'object' or
         (pair-'catalogGroupV191'-'catalogSubgroupV191') <> '{}'::jsonb or
         (pair ? 'catalogGroupV191' and jsonb_typeof(pair->'catalogGroupV191') not in ('string','null')) or
         (pair ? 'catalogSubgroupV191' and jsonb_typeof(pair->'catalogSubgroupV191') not in ('string','null')) then
        raise exception 'Estado de classificação inválido.' using errcode='22023';
      end if;
      family_id := nullif(pair->>'catalogGroupV191','');
      sub_id := nullif(pair->>'catalogSubgroupV191','');
      if (family_id is null and sub_id is not null)
         or (family_id is not null and not (families ? family_id))
         or (sub_id is not null and not ((families->family_id) ? sub_id)) then
        raise exception 'Categoria ou subcategoria incompatível.' using errcode='22023';
      end if;
    end loop;

    select p.* into r from public.artessencia_v1_products p
      where p.id=product_id and p.user_id=owner_id for update;
    if not found or r.updated_at is distinct from expected_revision then
      raise exception 'Produto inexistente ou alterado noutra sessão.' using errcode='40001';
    end if;
    if jsonb_typeof(r.data) is distinct from 'object' then
      raise exception 'Conteúdo da ficha inválido.' using errcode='23514';
    end if;
    select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) into prior
      from jsonb_each(r.data) as fields(k,v) where k in ('catalogGroupV191','catalogSubgroupV191');
    if prior is distinct from item->'before' then
      raise exception 'Classificação desatualizada.' using errcode='40001';
    end if;
    -- Remover unicamente as duas chaves e repor o estado exato. Preservar todos os demais campos.
    next_data := (r.data-'catalogGroupV191'-'catalogSubgroupV191') || (item->'after');
    if next_data is distinct from r.data then
      update public.artessencia_v1_products p
        set data=next_data, updated_at=greatest(clock_timestamp(),r.updated_at + interval '1 microsecond')
        where p.id=product_id and p.user_id=owner_id and p.updated_at=expected_revision
        returning p.* into written;
      if not found or written.data is distinct from next_data
         or written.updated_at is null or written.updated_at<=r.updated_at
         or (to_jsonb(written)-'data'-'updated_at') is distinct from (to_jsonb(r)-'data'-'updated_at') then
        raise exception 'Alteração colateral detetada.' using errcode='23514';
      end if;
    else
      written := r;
    end if;
    receipts := receipts || jsonb_build_array(jsonb_build_object(
      'id',product_id,'before',prior,'after',item->'after','updated_at',written.updated_at));
  end loop;

  -- Calcular a projeção permitida por UUID. Uma referência oculta nunca é acrescentada.
  -- Conservar ordem, exclusividades, preços, fotos e todos os campos das restantes referências.
  select coalesce(jsonb_agg(
      case when change is null then p else p || jsonb_build_object(
        'catalog_group',nullif(change#>>'{after,catalogGroupV191}',''),
        'catalog_subgroup',nullif(change#>>'{after,catalogSubgroupV191}','')) end
      order by ord),'[]'::jsonb),
    count(change)=count(distinct change->>'id'),
    coalesce(bool_and(change is null or (p || jsonb_build_object(
      'catalog_group',nullif(change#>>'{before,catalogGroupV191}',''),
      'catalog_subgroup',nullif(change#>>'{before,catalogSubgroupV191}',''))) = p),true)
  into expected_products,unique_links,matching_before
  from jsonb_array_elements(before_feed->'products') with ordinality as products(p,ord)
  left join jsonb_array_elements(p_changes) as edits(change)
    on change->>'id'=p->>'backoffice_product_id';
  if not unique_links or not matching_before
     or public.store_public_catalog_v1() is distinct from jsonb_set(before_feed,'{products}',expected_products,false) then
    raise exception 'Projeção pública incompatível com o lote.' using errcode='23514';
  end if;
  if exists (select 1 from public.artessencia_catalog_navigation_v1 where singleton)
     or public.store_public_navigation_v1() is not null then
    raise exception 'A estrutura do Catálogo mudou. Recarrega a lista.' using errcode='40001';
  end if;
  return receipts;
end
$fn$;
revoke all on function public.artessencia_save_catalog_groups_v191(jsonb) from public,anon,authenticated;
grant execute on function public.artessencia_save_catalog_groups_v191(jsonb) to authenticated;
