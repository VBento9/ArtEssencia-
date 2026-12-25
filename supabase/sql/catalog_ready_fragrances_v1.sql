-- Projeção interna. O chamador fornece o estado e um array de encomendas (data)
-- do mesmo titular, incluindo as vendas diretas, e filtra os produtos publicados.
-- Não infere o aroma a partir do custo FIFO, do texto livre ou dos ml disponíveis.
create function ae_promo_private.catalog_ready_units_v1(p_state jsonb, p_orders jsonb)
returns jsonb language plpgsql stable security invoker set search_path='' as $ready$
declare
  shops jsonb := coalesce(p_state #> '{settings,readyShopsV1}', '[]');
  refs jsonb := p_state #> '{settings,manualFragranceLibraryV1}';
  answer jsonb;
begin
  if jsonb_typeof(p_state->'productionRuns') is distinct from 'array'
     or jsonb_typeof(refs) is distinct from 'array'
     or jsonb_typeof(shops) is distinct from 'array'
     or jsonb_typeof(p_orders) is distinct from 'array'
  then return '{}'; end if;

  -- Uma saída sem linhas não permite saber que referência ficou afetada.
  if exists (select from jsonb_array_elements(p_state->'productionRuns') r
              where jsonb_typeof(r)<>'object' or (r->>'kind'='ready_stock'
                and (jsonb_typeof(r->'products') is distinct from 'array' or r->'products'='[]')))
     or exists (select from jsonb_array_elements(shops) s
                where jsonb_typeof(s->'items') is distinct from 'array')
     or exists (select from jsonb_array_elements(p_orders) o
                where jsonb_typeof(o)<>'object' or ((o->>'source'='direct_sale'
                     or coalesce(o->>'status','') not in ('Cancelado','Cancelada','Entregue'))
                     and jsonb_typeof(o->'items') is distinct from 'array'))
  then return '{}'; end if;

  with library as (
    select f->>'id' id, min(f->>'name') as name
    from jsonb_array_elements(refs) f
    group by 1
    having count(*)=1 and bool_and((
      jsonb_typeof(f->'id')='string' and jsonb_typeof(f->'name')='string'
      and btrim(f->>'id')<>'' and btrim(f->>'name')<>''
      and (f->>'name') !~ '[[:cntrl:]]'
      and coalesce(f->'archived','false')='false' and f->>'archivedAt' is null
    ) is true)
  ), runs as (
    select r, r->>'mode' as kind, count(*) over (partition by r->>'id') as copies
    from jsonb_array_elements(p_state->'productionRuns') r where r->>'kind'='ready_stock'
  ), transactions as (
    -- O aroma pertence ao lote inteiro. Um ajuste de contagem não identifica peças.
    select kind, p as item, null::text as shop, null::text as signature,
      case when kind in ('consume','already') and copies=1
        and jsonb_typeof(r->'id')='string' and btrim(r->>'id')<>''
        and jsonb_array_length(r->'products')=1
        and (not (r?'total') or r->'total'=p->'qty')
        and coalesce(r->'archived','false')='false' and r->>'voidedAt' is null
        and r->>'archivedAt' is null and r->>'deletedAt' is null
        and (not (r?'fragranceLibraryPolicyV1') or r->>'fragranceLibraryPolicyV1' =
             case when kind='already' or (kind='consume' and r->>'partialMaterialsV1'='fragrance') then 'already_accounted' else 'consume_on_production' end)
      then r->'fragranceSelectionV1'
           when kind='correct_down' and copies=1 and r?'readyIssueV1' and jsonb_array_length(r->'products')=1
           then r->'fragranceSelectionV1' end as groups
    from runs cross join lateral jsonb_array_elements(r->'products') p
    union all
    -- Uma devolução só repõe a peça se a venda anulada o disser explicitamente.
    -- Tratar pedidos em aberto como possíveis compromissos, mesmo sem data.
    select case when o->>'source' is distinct from 'direct_sale' then
                  case when line->>'fulfillment'='ready' then 'allocated' else 'held' end
                when coalesce(o->>'voidedAt','')<>'' then 'damaged_return' else 'sold' end,
           line, null, null,
           case when (o->>'source'='direct_sale' or line->>'fulfillment'='ready') and line->'readyStockTracked'='true'
                then line->'fragranceSelectionV1' end
    from jsonb_array_elements(p_orders) o
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o->'items')='array'
                                            then o->'items' else '[]' end) line
    where case when o->>'source'='direct_sale' then
            coalesce(line->'readyStockTracked','false')<>'false'
            and not (coalesce(o->>'voidedAt','')<>''
                     and coalesce(o->'readyRestocked','false')='true')
          else coalesce(o->>'status','') not in ('Cancelado','Cancelada')
               and (o->>'status' is distinct from 'Entregue' or
                   (line->>'fulfillment'='ready' and not (o?'readyIssueV1')))
               and line->>'fulfillment' is distinct from 'make'
               and coalesce(line->>'type','') not in ('quote_discount','quote_adjustment','quote_extra')
          end
    union all
    -- Tanto as lojas como as consignações retiram peças da distribuição livre.
    select 'shop', x, s->>'id', x->>'signature', null
    from jsonb_array_elements(shops) s cross join lateral jsonb_array_elements(s->'items') x
  ), movements as (
    select kind, shop, signature, groups,
      case when jsonb_typeof(item->'code')='string' and btrim(item->>'code')<>''
           and item->>'code'=btrim(item->>'code') then item->>'code' end as code,
      case when jsonb_typeof(item->'qty')='number' and item->>'qty' ~ '^[1-9][0-9]{0,8}$'
           then (item->>'qty')::bigint end as qty
    from transactions
  ), checked as materialized (
    -- Exigir uma divisão completa. Nunca atribuir um novo nome a uma peça antiga.
    -- Uma saída com uma referência desconhecida pode ter abatido qualquer aroma.
    select m.*, a.units
    from movements m
    left join lateral (
      select jsonb_object_agg(parts.id,n) filter (where l.id is not null) as units
      from (
        select f->>'id' id, case when jsonb_typeof(f->'name')='string' then f->>'name' end as name,
          case when jsonb_typeof(f->'id')='string' and btrim(f->>'id')<>''
                and jsonb_typeof(f->'qty')='number' and f->>'qty' ~ '^[1-9][0-9]{0,8}$'
               then (f->>'qty')::bigint end as n
        from jsonb_array_elements(case when jsonb_typeof(m.groups)='array'
                                             then m.groups else '[]' end) f
      ) parts left join library l on l.id=parts.id and l.name=parts.name
      having count(*)=count(distinct parts.id) and count(*)=count(n) and sum(n)=m.qty
        and (m.kind in ('consume','already') or count(*)=count(l.id))
    ) a on true
  ), balances as (
    select code,
      sum(case when kind in ('consume','already','correct_up') then qty else -qty end) as free,
      sum(case when kind in ('loss','damage','held','shop')
                 or (kind in ('sold','damaged_return','allocated','correct_down') and units is null)
               then qty else 0 end) as uncertain,
      min(signature) as signature,
      -- Mesmo critério de conferência de locais de ready-stock.js (shopRows).
      concat(coalesce(sum(qty) filter (where kind='sold'),0), '/',
        sum(case when kind='correct_up' then qty when kind in ('loss','damage','correct_down')
                 then -qty else 0 end), '/',
        coalesce(sum(qty) filter (where kind='damaged_return'),0)) as expected
    from checked
    group by code
    having count(*)=count(qty) and bool_and((kind in ('consume','already','correct_up',
      'correct_down','loss','damage','held','shop','sold','damaged_return','allocated')) is true)
      and count(*) filter (where kind='shop')=count(distinct nullif(btrim(shop),''))
      and count(*) filter (where kind='shop')=count(signature)
      and count(distinct signature)<=1
  ), net as (
    select code, part.key as id,
      sum(case when kind in ('consume','already') then part.value::bigint else -part.value::bigint end) as qty
    from checked cross join lateral jsonb_each_text(units) part group by 1,2
  ), named as (
    select n.code, jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'qty',least(b.free,n.qty-b.uncertain)) order by l.name,l.id) as options
    from net n join library l using(id) join balances b using(code)
    where b.free>0 and (b.signature is null or b.signature=b.expected)
      and n.qty>b.uncertain
      and not exists(select from net other where other.code=n.code and other.qty<0)
      and not exists(select from checked where code is null)
    group by n.code
  )
  select coalesce(jsonb_object_agg(code,options),'{}') into answer from named;
  return answer;
end
$ready$;
revoke all on function ae_promo_private.catalog_ready_units_v1(jsonb,jsonb)
  from public, anon, authenticated;

-- Só os cálculos privados utilizam os saldos. O contrato de leitura mantém-se.
create function ae_promo_private.catalog_ready_fragrances_v1(p_state jsonb,p_orders jsonb)
returns jsonb language sql stable security invoker set search_path='' as $names$
 select coalesce(jsonb_object_agg(code,aromas),'{}'::jsonb) from (
   select code,jsonb_agg(a-'qty' order by pos) as aromas
   from jsonb_each(ae_promo_private.catalog_ready_units_v1(p_state,p_orders)) as m(code,items)
   cross join lateral jsonb_array_elements(items) with ordinality as x(a,pos)
   group by code
 ) lists
$names$;
revoke all on function ae_promo_private.catalog_ready_fragrances_v1(jsonb,jsonb)
 from public,anon,authenticated;
