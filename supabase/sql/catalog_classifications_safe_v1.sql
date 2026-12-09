-- Safe commercial classification only. Candidate for isolated validation; no schema/data change on main.
-- Existing owner predicate + existing product RLS. No edition, stock or publication writes.
create function public.artessencia_save_catalog_classifications_v1(
 p_expected_navigation jsonb, p_draft_navigation jsonb, p_changes jsonb
) returns jsonb
language plpgsql security invoker set search_path='' as $fn$
declare
 current_navigation jsonb; target_navigation jsonb; item jsonb; prior jsonb; desired jsonb;
 r public.artessencia_v1_products%rowtype; after_row public.artessencia_v1_products%rowtype;
 next_data jsonb; result jsonb:='[]'::jsonb; before_feed jsonb; after_feed jsonb;
 before_stripped jsonb; after_stripped jsonb;
 product_id uuid; seen uuid[]:=array[]::uuid[]; category_node jsonb; assignment jsonb;
begin
 if auth.uid() is null or not public.artessencia_catalog_navigation_is_owner_v1() then
  raise exception 'not authorized' using errcode='42501';
 end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 25 or octet_length(p_changes::text)>100000 then
  raise exception 'Lote inválido (1 a 25 produtos).' using errcode='22023';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(281207,1);
 select navigation into current_navigation from public.artessencia_catalog_navigation_v1 where singleton;
 if current_navigation is distinct from p_expected_navigation then raise exception 'Estrutura desatualizada.' using errcode='40001';end if;
 target_navigation:=coalesce(current_navigation,p_draft_navigation);
 if not public.artessencia_catalog_navigation_valid_v1(target_navigation) or
    (current_navigation is not null and p_draft_navigation is not null and p_draft_navigation is distinct from current_navigation) then
  raise exception 'Estrutura comercial inválida.' using errcode='22023';
 end if;
 before_feed:=public.store_public_catalog_v1();
 -- Stable lock order. Every change must match its expected revision and exact field presence.
 for item in select value from jsonb_array_elements(p_changes) order by value->>'id' loop
  if jsonb_typeof(item) is distinct from 'object' or (item-'id'-'expected_updated_at'-'before'-'after')<>'{}'::jsonb or
    jsonb_typeof(item->'id') is distinct from 'string' or jsonb_typeof(item->'expected_updated_at') is distinct from 'string' then
   raise exception 'Alteração inválida.' using errcode='22023';
  end if;
  product_id:=(item->>'id')::uuid;
  if product_id=any(seen) then raise exception 'Produto repetido.' using errcode='22023';end if;
  seen:=array_append(seen,product_id);
  select * into r from public.artessencia_v1_products where id=product_id and user_id=auth.uid() for update;
  if not found or r.updated_at is distinct from (item->>'expected_updated_at')::timestamptz then
   raise exception 'Produto inexistente ou alterado noutra sessão.' using errcode='40001';
  end if;
  prior:=jsonb_build_object('present',r.data ? 'catalogNavigationV1','value',r.data->'catalogNavigationV1');
  if prior is distinct from item->'before' then raise exception 'Classificação desatualizada.' using errcode='40001';end if;
  desired:=item->'after';
  if jsonb_typeof(desired) is distinct from 'object' or (desired-'present'-'value')<>'{}'::jsonb or
   jsonb_typeof(desired->'present') is distinct from 'boolean' or not (desired ? 'value') then
    raise exception 'Estado de classificação inválido.' using errcode='22023';
  end if;
  assignment:=desired->'value';
  if desired->'present'='false'::jsonb then
   if assignment is distinct from 'null'::jsonb then raise exception 'Campo ausente não pode ter valor.' using errcode='22023';end if;
   next_data:=r.data-'catalogNavigationV1';
  else
   if assignment is distinct from 'null'::jsonb then
    if jsonb_typeof(assignment) is distinct from 'object' or (assignment-'category_id'-'subcategory_id')<>'{}'::jsonb or
       not (assignment ? 'category_id' and assignment ? 'subcategory_id') then raise exception 'Classificação inválida.' using errcode='22023';end if;
    if assignment->'category_id'='null'::jsonb then
     if assignment->'subcategory_id' is distinct from 'null'::jsonb then raise exception 'Subcategoria sem categoria.' using errcode='22023';end if;
    else
     if jsonb_typeof(assignment->'category_id') is distinct from 'string' then raise exception 'Categoria inválida.' using errcode='22023';end if;
     select value into category_node from jsonb_array_elements(target_navigation->'taxonomy'->'categories') where value->>'id'=assignment->>'category_id' and value->'enabled'='true'::jsonb;
     if not found then raise exception 'Categoria indisponível.' using errcode='22023';end if;
     if assignment->'subcategory_id' is distinct from 'null'::jsonb and
      (jsonb_typeof(assignment->'subcategory_id') is distinct from 'string' or not exists(select 1 from jsonb_array_elements(category_node->'subcategories') s where s->>'id'=assignment->>'subcategory_id' and s->'enabled'='true'::jsonb)) then
      raise exception 'Subcategoria inválida ou indisponível.' using errcode='22023';
     end if;
    end if;
   end if;
   next_data:=jsonb_set(r.data,'{catalogNavigationV1}',assignment,true);
  end if;
  if next_data is distinct from r.data then
   update public.artessencia_v1_products set data=next_data,updated_at=clock_timestamp()
    where id=product_id and user_id=auth.uid() returning * into after_row;
   if not found or after_row.data is distinct from next_data or
    (to_jsonb(after_row)-'data'-'updated_at') is distinct from (to_jsonb(r)-'data'-'updated_at') then
    raise exception 'Alteração colateral detetada.' using errcode='23514';
   end if;
  else after_row:=r;
  end if;
  result:=result||jsonb_build_array(jsonb_build_object('id',product_id,'before',prior,'after',desired,'updated_at',after_row.updated_at));
 end loop;
 after_feed:=public.store_public_catalog_v1();
 before_stripped:=jsonb_set(before_feed,'{products}',coalesce((select jsonb_agg(p-'catalog_navigation' order by ord) from jsonb_array_elements(before_feed->'products') with ordinality as x(p,ord)),'[]'::jsonb));
 after_stripped:=jsonb_set(after_feed,'{products}',coalesce((select jsonb_agg(p-'catalog_navigation' order by ord) from jsonb_array_elements(after_feed->'products') with ordinality as x(p,ord)),'[]'::jsonb));
 if before_stripped is distinct from after_stripped then raise exception 'Projeção pública mudou fora da classificação.' using errcode='23514';end if;
 return result;
end
$fn$;
revoke all on function public.artessencia_save_catalog_classifications_v1(jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.artessencia_save_catalog_classifications_v1(jsonb,jsonb,jsonb) to authenticated;
