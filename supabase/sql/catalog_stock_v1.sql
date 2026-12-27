-- ArtEssencia 1.9.276. Reutiliza a revisão do estado e as transações de produção.
-- Sem sementes, sem reescrever saldos ou encomendas. Migração em transação única.
set local lock_timeout='5s';
do $pre$
begin
 if md5(pg_get_functiondef('public.artessencia_complete_production_fragrance_v1'::regproc)) <> '7e9168c3dc2e0e8919c21b1274f08d5b'
 or md5(pg_get_functiondef('public.catalog_extras_save_v1'::regproc)) <> 'acce0e80bba4dc2efa600bcb7ff14f2d'
 or md5(pg_get_functiondef('public.catalog_submit_with_extras_v1'::regproc)) <> 'c691b084dd71e5671ff30adfbc3349a1'
 then raise exception 'REVIEW_CURRENT_CATALOG_PRODUCTION'; end if;
 if exists(select 1 from public.artessencia_v1_orders o cross join lateral jsonb_array_elements(o.data#>'{catalogExtrasV1,items}') i
  where o.status in ('Confirmada','Em produção','Produção') and coalesce(i->>'stock_ref','')<>'')
 then raise exception 'REVIEW_PENDING_CATALOG_BAGS'; end if;
end $pre$;

-- A reserva é a soma dos extras congelados em encomendas ativas, incluindo datas futuras.
-- Um cancelamento liberta-a, sem um segundo contador sujeito a divergências.
create index if not exists catalog_stock_active_extras_v1 on public.artessencia_v1_orders(user_id)
 where data?'catalogExtrasV1' and status in ('Confirmada','Em produção','Produção');

create function ae_promo_private.catalog_check_stock_v1(owner_id uuid, st jsonb)
returns void language plpgsql set search_path='' as $$
declare part record; available numeric; matches integer; good boolean;
begin
 for part in
    select item->>'stock_ref' as ref,sum((item->>'qty')::numeric) as reserved
    from public.artessencia_v1_orders q
    cross join lateral jsonb_array_elements(q.data#>'{catalogExtrasV1,items}') item
    where q.user_id=owner_id and q.data?'catalogExtrasV1' and q.status in ('Confirmada','Em produção','Produção')
      and coalesce(item->>'stock_ref','')<>''
      and not exists(select from jsonb_array_elements(coalesce(st->'productionRuns','[]')) r where r->'orders' ? (q.data->>'id'))
    group by 1
 loop
   select count(*),min((x->>'qty')::numeric),
     bool_and(lower(btrim(x->>'unit')) in ('un','uni','unidade','unidades') and jsonb_typeof(x->'qty')='number')
   into matches,available,good from jsonb_array_elements(st->'stock') x where x->>'name'=part.ref;
   if matches<>1 or good is not true or available is null then raise exception 'EXTRAS_STOCK_REFERENCE'; end if;
   if available<part.reserved then raise exception 'EXTRAS_STOCK_INSUFFICIENT'; end if;
 end loop;
end $$;

create function ae_promo_private.catalog_reserve_extras_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare st jsonb;
begin
 if not exists(select from jsonb_array_elements(new.data#>'{catalogExtrasV1,items}') x where coalesce(x->>'stock_ref','')<>'') then return new; end if;
 if new.status is distinct from new.data->>'status' then raise exception 'EXTRAS_ORDER_CHANGED'; end if;
 if new.status not in ('Confirmada','Em produção','Produção','Pronta','Entregue') then return new; end if;
 if tg_op='UPDATE' and old.status=new.status and old.data->'catalogExtrasV1'=new.data->'catalogExtrasV1' and old.data->>'id'=new.data->>'id' then return new; end if;
 -- A conclusão bloqueia primeiro o estado. NOWAIT evita inverter a ordem dos bloqueios.
 select data into st from public.artessencia_v1_state where user_id=new.user_id for update nowait;
 if not found then raise exception 'EXTRAS_STOCK_REFERENCE'; end if;
 if new.status in ('Pronta','Entregue') then
   if not exists(select from jsonb_array_elements(st->'productionRuns') r where r->'orders' ? (new.data->>'id') and r->'catalogStockV1'='true'::jsonb) then raise exception 'EXTRAS_PRODUCTION_REQUIRED';end if;
 else
   perform ae_promo_private.catalog_check_stock_v1(new.user_id,st);
 end if;
 return new;
end $$;
create trigger catalog_reserve_extras_v1 after insert or update of status,data on public.artessencia_v1_orders
for each row when (new.data?'catalogExtrasV1') execute function ae_promo_private.catalog_reserve_extras_v1();

-- Bloquear baixas concorrentes de sacos já reservados, incluindo vendas diretas.
-- Uma versão anterior do Backoffice não pode terminar uma produção ignorando os sacos.
create function ae_promo_private.catalog_protect_stock_v1() returns trigger
language plpgsql security definer set search_path='' as $$
declare r jsonb; q record; extras jsonb; old_archive jsonb; new_archive jsonb;
begin
 old_archive:=coalesce(old.data#>'{settings,productionPackagingReversalsV1}','[]');
 new_archive:=coalesce(new.data#>'{settings,productionPackagingReversalsV1}','[]');
 if old_archive is distinct from new_archive and exists(
   select from jsonb_array_elements(old_archive) with ordinality t(x,i)
   where x#>'{run,catalogStockV1}'='true'::jsonb and new_archive->(i::int-1) is distinct from x
 ) then raise exception 'EXTRAS_REVERSAL_HISTORY';end if;
 if old.data->'productionRuns' is distinct from new.data->'productionRuns' then
   for r in select value from jsonb_array_elements(old.data->'productionRuns') where value->'catalogStockV1'='true'::jsonb loop
     if not exists(select from jsonb_array_elements(new.data->'productionRuns') n where n->>'id'=r->>'id' and n->'orders'=r->'orders' and n->'orderExtraMaterialsV1'=r->'orderExtraMaterialsV1' and n->'materials'=r->'materials' and n->'catalogStockV1'='true'::jsonb)
        and not exists(select from jsonb_array_elements(new_archive) rev where rev->'run'=r)
     then raise exception 'REVERSE_CATALOG_PRODUCTION_FIRST'; end if;
   end loop;
   for r in select value from jsonb_array_elements(new.data->'productionRuns') x
     where not exists(select from jsonb_array_elements(old.data->'productionRuns') prev where prev->>'id'=x->>'id') loop
     for q in select o.data doc from public.artessencia_v1_orders o where o.user_id=new.user_id
         and o.data?'catalogExtrasV1' and o.status in ('Confirmada','Em produção','Produção') and r->'orders' ? (o.data->>'id') loop
        select jsonb_object_agg(ref,qty) into extras from (
          select x->>'stock_ref' ref,sum((x->>'qty')::numeric) qty from jsonb_array_elements(q.doc#>'{catalogExtrasV1,items}') x
          where coalesce(x->>'stock_ref','')<>'' group by 1
        ) e;
        if extras is not null and (r->'catalogStockV1' is distinct from 'true'::jsonb or r->'orderExtraMaterialsV1'->(q.doc->>'id') is distinct from extras
          or exists(select from jsonb_each(extras) m where coalesce((r->'orderMaterials'->(q.doc->>'id')->>m.key)::numeric,0)<m.value::text::numeric))
        then raise exception 'EXTRAS_PRODUCTION_REQUIRED';end if;
     end loop;
   end loop;
 end if;
 if old.data->'stock' is distinct from new.data->'stock' or old.data->'productionRuns' is distinct from new.data->'productionRuns' then
   perform ae_promo_private.catalog_check_stock_v1(new.user_id,new.data);
 end if;
 return new;
end $$;
create trigger catalog_protect_stock_v1 before update of data on public.artessencia_v1_state
for each row execute function ae_promo_private.catalog_protect_stock_v1();
revoke all on function ae_promo_private.catalog_check_stock_v1(uuid,jsonb),ae_promo_private.catalog_reserve_extras_v1(),ae_promo_private.catalog_protect_stock_v1() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.catalog_extras_save_v1(p_expected_revision integer, p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid(); entry jsonb; names text[]:='{}'; ids text[]:='{}'; img text; next_version int;
begin
 if public.catalog_extras_owner_v1() is not true then raise exception 'AUTH_REQUIRED'; end if;
 if jsonb_typeof(p_config) is distinct from 'object' or octet_length(p_config::text)>90000
 or jsonb_typeof(p_config->'standard') is distinct from 'object' or jsonb_typeof(p_config->'options') is distinct from 'array'
 or p_config-array['standard','options']<>'{}'::jsonb then raise exception 'EXTRAS_INVALID'; end if;
 if jsonb_array_length(p_config->'options')>30 or (p_config->'standard')-array['name','description','image']<>'{}'::jsonb then raise exception 'EXTRAS_INVALID'; end if;
 for entry in select value from jsonb_array_elements(jsonb_build_array(p_config->'standard')||(p_config->'options')) loop
  if jsonb_typeof(entry) is distinct from 'object'
    or jsonb_typeof(entry->'name') is distinct from 'string' or length(btrim(entry->>'name')) not between 1 and 80
    or length(entry->>'name')>80 or (entry->>'name')~'[[:cntrl:]]'
    or lower(btrim(entry->>'name'))=any(names)
    or jsonb_typeof(entry->'description') is distinct from 'string' or length(entry->>'description')>220
    or jsonb_typeof(entry->'image') is distinct from 'string' then raise exception 'EXTRAS_INVALID'; end if;
  img:=entry->>'image';
  if img<>'' and (img !~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/catalog-extras/'||u::text||'/[a-f0-9-]{36}\.(webp|jpg)$')
   or not exists(select 1 from storage.objects where bucket_id='catalog-extras' and name=split_part(img,'/catalog-extras/',2))) then raise exception 'EXTRAS_INVALID'; end if;
  if cardinality(names)>0 then
   if entry-array['id','name','description','image','price_cents','cost_cents','stock_ref','max_qty','active','replaces_box']<>'{}'::jsonb
    or coalesce(entry->>'id','')!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or (entry->>'id')=any(ids)
    or (entry?'replaces_box' and jsonb_typeof(entry->'replaces_box') is distinct from 'boolean')
    or jsonb_typeof(entry->'active') is distinct from 'boolean'
    or jsonb_typeof(entry->'stock_ref') is distinct from 'string' or length(entry->>'stock_ref')>200
    or jsonb_typeof(entry->'price_cents') is distinct from 'number' or (entry->>'price_cents')!~'^[0-9]{1,6}$'
    or jsonb_typeof(entry->'cost_cents') is distinct from 'number' or (entry->>'cost_cents')!~'^[0-9]{1,6}$'
    or jsonb_typeof(entry->'max_qty') is distinct from 'number' or (entry->>'max_qty')!~'^[1-9][0-9]?$'
   then raise exception 'EXTRAS_INVALID'; end if;
   if entry->>'stock_ref'<>'' and (entry->'active')='true'::jsonb then
    if not exists(
      select 1 from public.artessencia_v1_state s cross join lateral jsonb_array_elements(s.data->'stock') x
      where s.user_id=u and x->>'name'=entry->>'stock_ref'
      having count(*)=1 and bool_and(lower(btrim(x->>'unit')) in ('un','uni','unidade','unidades') and jsonb_typeof(x->'qty')='number')
    ) then raise exception 'EXTRAS_STOCK_REFERENCE';end if;
   end if;
   ids:=array_append(ids,entry->>'id');
  end if;
  names:=array_append(names,lower(btrim(entry->>'name')));
 end loop;
 if p_expected_revision=0 then
  insert into ae_promo_private.catalog_extras_config_v1(user_id,revision,config) values(u,1,p_config)
  on conflict do nothing returning revision into next_version;
 else
  update ae_promo_private.catalog_extras_config_v1 set config=p_config,revision=revision+1,updated_at=now()
  where user_id=u and revision=p_expected_revision returning revision into next_version;
 end if;
 if next_version is null then raise exception 'EXTRAS_CHANGED'; end if;
 return p_config||jsonb_build_object('revision',next_version);
end $function$;

CREATE OR REPLACE FUNCTION public.artessencia_complete_production_fragrance_v1(p_revision bigint, p_run jsonb, p_orders jsonb, p_products jsonb, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 actor uuid := auth.uid();
 bag jsonb; bags jsonb; bag_orders jsonb:='{}'; replaces_box boolean; has_bags boolean:=false;
 state_row public.artessencia_v1_state%rowtype;
 order_row public.artessencia_v1_orders%rowtype;
 product_row public.artessencia_v1_products%rowtype;
 snapshot jsonb; material record; stock_item jsonb; previous_run jsonb;
 next_stock jsonb; next_moves jsonb; result_orders jsonb := '[]';
 ids jsonb; run jsonb; amount numeric; available numeric; hits integer;
 stamp timestamptz := clock_timestamp();
 line record; ingredient jsonb; frozen jsonb; recipe jsonb; source_product jsonb;
 expected_materials jsonb := '{}'; order_needs jsonb; expected_order_materials jsonb := '{}';
 name text; quantity numeric; per_unit numeric; product_count integer;
 fragrance_recipe jsonb; fragrance_state jsonb; fragrance_run jsonb; fragrance_selections jsonb; fragrance_audit jsonb:='[]'::jsonb; fragrance_code text; frozen_unit text;
begin
 if actor is null then raise exception 'AUTH_REQUIRED'; end if;
 if jsonb_typeof(p_run) is distinct from 'object' or coalesce(p_run->>'id','')='' or
    jsonb_typeof(p_orders) is distinct from 'array' or jsonb_array_length(p_orders)=0 or
    jsonb_typeof(p_products) is distinct from 'array' or
    jsonb_typeof(p_run->'materials') is distinct from 'object' then
   raise exception 'INVALID_PRODUCTION_REQUEST';
 end if;
 select * into state_row from public.artessencia_v1_state where user_id=actor for update;
 if not found then raise exception 'CANONICAL_STATE_REQUIRED'; end if;
 select coalesce(jsonb_agg(x->'data'->'id' order by x->'data'->>'id'),'[]') into ids from jsonb_array_elements(p_orders) x;
 if (select count(distinct x->>'id') from jsonb_array_elements(p_orders) x)<>jsonb_array_length(p_orders) or
    (select count(distinct x->'data'->>'id') from jsonb_array_elements(p_orders) x)<>jsonb_array_length(p_orders) then
   raise exception 'DUPLICATE_ORDER';
 end if;
 select x into previous_run from jsonb_array_elements(coalesce(state_row.data->'productionRuns','[]')) x where x->>'id'=p_run->>'id';
 if exists(select from jsonb_array_elements(state_row.data#>'{settings,productionPackagingReversalsV1}') rev where rev#>>'{run,id}'=p_run->>'id') then
   raise exception 'RUN_ALREADY_REVERSED';
 end if;
 if previous_run is not null then
   if previous_run->'orders' is distinct from ids or exists(select 1 from jsonb_each(previous_run->'materials') m full join jsonb_each(p_run->'materials') n on m.key=n.key where m.key is null or n.key is null or jsonb_typeof(n.value)<>'number' or abs(m.value::text::numeric-n.value::text::numeric)>0.00000001) then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
   select coalesce(jsonb_agg(to_jsonb(o)),'[]') into result_orders from public.artessencia_v1_orders o
     where o.user_id=actor and o.id in (select (x->>'id')::uuid from jsonb_array_elements(p_orders) x);
   return jsonb_build_object('state',to_jsonb(state_row),'orders',result_orders,'replayed',true);
 end if;
 if coalesce(p_run->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or (p_run->>'date')::date > (now() at time zone 'Europe/Lisbon')::date then raise exception 'INVALID_MOVEMENT_DATE'; end if;
 if state_row.revision is distinct from p_revision then raise exception using errcode='40001',message='cloud_revision_conflict'; end if;
 -- Lock every source in stable order; stale recipes/orders cannot commit.
 for snapshot in select x from jsonb_array_elements(p_products) x order by x->>'id' loop
   select * into product_row from public.artessencia_v1_products where user_id=actor and id=(snapshot->>'id')::uuid for update;
   if not found or product_row.data is distinct from snapshot->'data' or product_row.updated_at is distinct from (snapshot->>'updated_at')::timestamptz then raise exception 'PRODUCT_CHANGED'; end if;
 end loop;
 for snapshot in select x from jsonb_array_elements(p_orders) x order by x->>'id' loop
   select * into order_row from public.artessencia_v1_orders where user_id=actor and id=(snapshot->>'id')::uuid for update;
   if not found or order_row.data is distinct from snapshot->'data' or order_row.updated_at is distinct from (snapshot->>'updated_at')::timestamptz then raise exception 'ORDER_CHANGED'; end if;
   if coalesce(order_row.status,'') not in ('Em produção','Produção') or coalesce(order_row.data->>'status','') not in ('Em produção','Produção') then raise exception 'ORDER_NOT_IN_PRODUCTION'; end if;
   if exists(select 1 from jsonb_array_elements(coalesce(state_row.data->'productionRuns','[]')) r where r->'orders' ? (order_row.data->>'id')) then raise exception 'ORDER_ALREADY_PRODUCED'; end if;
   -- Derive consumptions from locked canonical sources. Never trust client totals.
   order_needs := '{}';
   if jsonb_typeof(order_row.data->'items') is distinct from 'array' or jsonb_array_length(order_row.data->'items')=0 then raise exception 'EMPTY_ORDER'; end if;
   for line in select value as data,ordinality-1 as position from jsonb_array_elements(order_row.data->'items') with ordinality loop
     if coalesce(line.data->>'type','') in ('quote_discount','quote_adjustment','quote_extra') then continue; end if;
     quantity := (line.data->>'qty')::numeric;
     if quantity is null or quantity<=0 or quantity='NaN'::numeric then raise exception 'INVALID_ORDER_QUANTITY'; end if;
     select count(*),(jsonb_agg(x->'data')->0) into product_count,source_product from jsonb_array_elements(p_products) x where x->'data'->>'code'=line.data->>'code';
     if product_count=0 then
       select count(*),(jsonb_agg(x->'data')->0) into product_count,source_product from jsonb_array_elements(p_products) x where x->'data'->>'name'=line.data->>'name';
     end if;
     if product_count<>1 then raise exception 'MISSING_OR_AMBIGUOUS_PRODUCT'; end if;
     if source_product->'manufactured'='false'::jsonb then continue; end if;
     select x into frozen from jsonb_array_elements(coalesce(order_row.data#>'{technicalSnapshotV1757,lines}','[]')) x
       where (x->>'index')::integer=line.position or (coalesce(x->>'code','')<>'' and x->>'code'=line.data->>'code')
       order by ((x->>'index')::integer=line.position) desc nulls last limit 1;
     if frozen->'materialsCaptured'='true'::jsonb then recipe:=frozen->'materials';
     else recipe:=state_row.data->'productRecipes'->(source_product->>'code'); end if;
     if jsonb_typeof(recipe) is distinct from 'array' or jsonb_array_length(recipe)=0 then raise exception 'RECIPE_REQUIRED'; end if;
     fragrance_recipe:='[]'::jsonb;
     for ingredient in select value from jsonb_array_elements(recipe) loop
       name:=ingredient->>'item';
       -- Match the Backoffice's frozen historical recipe alias without modifying stored recipes.
       if frozen->'materialsCaptured'='true'::jsonb and name='fragrâncias Artficium' and exists(
         select 1 from jsonb_array_elements(state_row.data->'stock') s
         where s->>'name'='Fragrância Artficium' and s->>'unit' in ('g','ml')
       ) then name:='Fragrância Artficium'; end if;
       per_unit:=case when frozen->'materialsCaptured'='true'::jsonb then (ingredient->>'qtyPerUnit')::numeric else (ingredient->>'qty')::numeric end;
       if coalesce(name,'')='' or per_unit is null or per_unit<=0 or per_unit='NaN'::numeric then raise exception 'INVALID_RECIPE'; end if;
       order_needs:=jsonb_set(order_needs,array[name],to_jsonb(coalesce((order_needs->>name)::numeric,0)+per_unit*quantity));
       if lower(translate(btrim(name),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)' then
         frozen_unit:=ingredient->>'unit';
         if frozen->'materialsCaptured'='true'::jsonb and coalesce(frozen_unit,'')<>'' and lower(frozen_unit)<>'ml' then
           raise exception 'FRAGRANCE_UNIT_REQUIRES_ML';
         end if;
         fragrance_recipe:=fragrance_recipe||jsonb_build_array(jsonb_build_object('item',name,'qty',per_unit));
       end if;
     end loop;
     if jsonb_array_length(fragrance_recipe)>0 then
       fragrance_code:=source_product->>'code';
       fragrance_selections:=coalesce(line.data->'fragranceSelectionV1','[]'::jsonb);
       -- Do not infer a fragrance from a possibly ambiguous catalogue name.
       -- The order must hold a confirmed allocation by library ID.
       fragrance_state:=jsonb_set(state_row.data,'{productRecipes}',jsonb_build_object(fragrance_code,fragrance_recipe));
       fragrance_run:=jsonb_build_object(
         'id',(p_run->>'id')||':'||(order_row.id::text)||':'||line.position::text,
         'mode','consume','date',p_run->>'date',
         'products',jsonb_build_array(jsonb_build_object('code',fragrance_code,'qty',quantity)),
         'fragranceLibraryPolicyV1','consume_on_production',
         'fragranceSelectionV1',fragrance_selections);
       fragrance_state:=public.artessencia_fragrance_ready_ledger_v1(fragrance_state,fragrance_run);
       state_row.data:=jsonb_set(state_row.data,'{settings,manualFragranceLibraryV1}',fragrance_state#>'{settings,manualFragranceLibraryV1}',false);
       fragrance_audit:=fragrance_audit||jsonb_build_array(jsonb_build_object('orderId',order_row.data->>'id','lineIndex',line.position,'productCode',fragrance_code,'fragranceSelectionV1',fragrance_selections));
     elsif coalesce(line.data->'fragranceSelectionV1','[]'::jsonb)<>'[]'::jsonb then
       raise exception 'FRAGRANCE_NOT_IN_RECIPE';
     end if;
   end loop;
   -- Quantidade de sacos por encomenda, independente das unidades dos artigos.
   bags:='{}';replaces_box:=false;
   for bag in select value from jsonb_array_elements(order_row.data#>'{catalogExtrasV1,items}') loop
     name:=coalesce(bag->>'stock_ref','');
     if bag->'replaces_box'='true'::jsonb or (name<>'' and btrim(name)=btrim(order_row.data->>'box')) then replaces_box:=true; end if;
     if name='' then continue; end if;
     if jsonb_typeof(bag->'qty') is distinct from 'number' or (bag->>'qty')!~'^[1-9][0-9]?$' then raise exception 'EXTRAS_STOCK_REFERENCE'; end if;
     select count(*),min((x->>'qty')::numeric) into hits,available from jsonb_array_elements(state_row.data->'stock') x
      where x->>'name'=name and lower(btrim(x->>'unit')) in ('un','uni','unidade','unidades') and jsonb_typeof(x->'qty')='number';
     if hits<>1 then raise exception 'EXTRAS_STOCK_REFERENCE';end if;
     quantity:=(bag->>'qty')::numeric;
     bags:=jsonb_set(bags,array[name],to_jsonb(coalesce((bags->>name)::numeric,0)+quantity));
     order_needs:=jsonb_set(order_needs,array[name],to_jsonb(coalesce((order_needs->>name)::numeric,0)+quantity));
     has_bags:=true;
   end loop;
   if bags<>'{}'::jsonb then bag_orders:=jsonb_set(bag_orders,array[order_row.data->>'id'],bags);end if;
   name:=trim(coalesce(order_row.data->>'box',''));quantity:=greatest(0,coalesce((order_row.data->>'boxes')::numeric,0));
   if not replaces_box and name<>'' and quantity>0 and exists(select 1 from jsonb_array_elements(state_row.data->'stock') x where x->>'name'=name) then
     order_needs:=jsonb_set(order_needs,array[name],to_jsonb(coalesce((order_needs->>name)::numeric,0)+quantity));
   end if;
   expected_order_materials:=jsonb_set(expected_order_materials,array[order_row.data->>'id'],order_needs);
   for material in select key,value from jsonb_each(order_needs) loop
     expected_materials:=jsonb_set(expected_materials,array[material.key],to_jsonb(coalesce((expected_materials->>material.key)::numeric,0)+material.value::text::numeric));
   end loop;
 end loop;
 if (select count(*) from jsonb_object_keys(expected_materials))<>(select count(*) from jsonb_object_keys(p_run->'materials')) then raise exception 'MATERIAL_CONTRACT_MISMATCH'; end if;
 for material in select key,value from jsonb_each(expected_materials) loop
   if jsonb_typeof(p_run->'materials'->material.key) is distinct from 'number' or abs((p_run->'materials'->>material.key)::numeric-material.value::text::numeric)>0.00000001 then raise exception 'MATERIAL_CONTRACT_MISMATCH'; end if;
 end loop;
 next_stock := state_row.data->'stock'; next_moves := coalesce(state_row.data->'stockMoves','[]');
 if jsonb_typeof(next_stock) is distinct from 'array' then raise exception 'INVALID_STOCK'; end if;
 for material in select key,value from jsonb_each(expected_materials) loop
   if jsonb_typeof(material.value)<>'number' then raise exception 'INVALID_QUANTITY'; end if;
   amount := material.value::text::numeric;
   if amount<=0 then raise exception 'INVALID_QUANTITY'; end if;
   select count(*),min((x->>'qty')::numeric) into hits,available from jsonb_array_elements(next_stock) x where x->>'name'=material.key;
   if hits<>1 or available is null or available<amount then raise exception 'INSUFFICIENT_OR_AMBIGUOUS_STOCK'; end if;
   select jsonb_agg(case when x->>'name'=material.key then jsonb_set(x,'{qty}',to_jsonb(available-amount)) else x end order by position)
     into next_stock from jsonb_array_elements(next_stock) with ordinality as t(x,position);
   next_moves := next_moves || jsonb_build_array(jsonb_build_object('date',stamp,'item',material.key,'type','production','qty',amount,'beforeQty',available,'afterQty',available-amount,'productionRunId',p_run->>'id','orderIds',ids,'note','Produção '||(p_run->>'date')));
 end loop;
 run := (p_run-array['catalogStockV1','orderExtraMaterialsV1']) || jsonb_build_object('orders',ids,'createdAt',stamp,'materials',expected_materials,'orderMaterials',expected_order_materials,'fragranceAuditV1',fragrance_audit);
 if has_bags then run:=run||jsonb_build_object('catalogStockV1',true,'orderExtraMaterialsV1',bag_orders); end if;
 update public.artessencia_v1_state set data=jsonb_set(jsonb_set(jsonb_set(state_row.data,'{stock}',next_stock),'{stockMoves}',next_moves),'{productionRuns}',coalesce(state_row.data->'productionRuns','[]')||jsonb_build_array(run)),revision=state_row.revision+1,updated_at=stamp,device_id=p_device,app_version='1.9.26'
   where user_id=actor returning * into state_row;
 for snapshot in select x from jsonb_array_elements(p_orders) x order by x->>'id' loop
   update public.artessencia_v1_orders set status='Pronta',updated_at=stamp,
     data=data || jsonb_build_object('status','Pronta','readyAt',coalesce(data->>'readyAt',stamp::text),'statusHistory',coalesce(data->'statusHistory','[]')||jsonb_build_array(jsonb_build_object('from',status,'to','Pronta','date',stamp,'source','production')))
     where user_id=actor and id=(snapshot->>'id')::uuid returning * into order_row;
   result_orders:=result_orders||jsonb_build_array(to_jsonb(order_row));
 end loop;
 return jsonb_build_object('state',to_jsonb(state_row),'orders',result_orders,'replayed',false);
end;
$function$;

CREATE FUNCTION public.artessencia_reverse_catalog_production_v1(p_revision bigint, p_run_id text, p_reason text, p_confirmed boolean, p_device text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 actor uuid:=auth.uid(); s public.artessencia_v1_state%rowtype; o public.artessencia_v1_orders%rowtype;
 st jsonb; run jsonb; archive jsonb; prior jsonb; ids jsonb; moves jsonb; stock jsonb; lib jsonb; aroma jsonb;
 mat record; a jsonb; choice jsonb; movement jsonb; matches integer; pos integer; oldqty numeric; amount numeric;
 beforeunits numeric; afterunits numeric; motionid text; revmotionid text; stamp timestamptz:=clock_timestamp();
 result_orders jsonb:='[]'; saved_status text; history jsonb; expected_units numeric; restored_units numeric:=0;
begin
 if actor is null then raise exception 'AUTH_REQUIRED'; end if;
 if length(p_reason)>500 then raise exception 'REVERSAL_CONFIRMATION_REQUIRED'; end if;
 if p_confirmed is distinct from true or length(btrim(coalesce(p_reason,'')))<5 or coalesce(p_run_id,'')='' then raise exception 'REVERSAL_CONFIRMATION_REQUIRED'; end if;
 select * into s from public.artessencia_v1_state where user_id=actor for update;
 if not found then raise exception 'CANONICAL_STATE_REQUIRED'; end if;
 st:=s.data; archive:=coalesce(st#>'{settings,productionPackagingReversalsV1}','[]');
 if jsonb_typeof(archive)<>'array' then raise exception 'INVALID_REVERSAL_HISTORY'; end if;
 select x into prior from jsonb_array_elements(archive) x where x->'run'->>'id'=p_run_id;
 if found then
  if prior->>'reason' is distinct from btrim(p_reason) then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  select coalesce(jsonb_agg(to_jsonb(q)),'[]') into result_orders from public.artessencia_v1_orders q where q.user_id=actor and prior->'run'->'orders' ? (q.data->>'id');
  return jsonb_build_object('state',to_jsonb(s),'orders',result_orders,'replayed',true);
 end if;
 if s.revision is distinct from p_revision then raise exception using errcode='40001',message='cloud_revision_conflict'; end if;
 select count(*),jsonb_agg(x)->0 into matches,run from jsonb_array_elements(coalesce(st->'productionRuns','[]')) x where x->>'id'=p_run_id;
 if matches<>1 or run->'catalogStockV1' is distinct from 'true'::jsonb or jsonb_typeof(run->'orderExtraMaterialsV1') is distinct from 'object' or run->'orderExtraMaterialsV1'='{}'::jsonb then raise exception 'PACKAGING_RUN_REQUIRED'; end if;
 ids:=run->'orders'; moves:=coalesce(st->'stockMoves','[]');stock:=st->'stock';lib:=coalesce(st#>'{settings,manualFragranceLibraryV1}','[]');
 if jsonb_typeof(ids) is distinct from 'array' or jsonb_array_length(ids)=0 or jsonb_typeof(run->'materials') is distinct from 'object' or jsonb_typeof(run->'fragranceAuditV1') is distinct from 'array' then raise exception 'INVALID_PRODUCTION_AUDIT'; end if;
 select count(*) into matches from public.artessencia_v1_orders q where q.user_id=actor and ids ? (q.data->>'id');
 if matches<>jsonb_array_length(ids) then raise exception 'REVERSAL_ORDERS_CHANGED'; end if;
 for o in select * from public.artessencia_v1_orders q where q.user_id=actor and ids ? (q.data->>'id') order by q.id for update loop
  history:=o.data->'statusHistory';saved_status:=history->-1->>'from';
  if o.status is distinct from 'Pronta' or o.data->>'status' is distinct from 'Pronta' or o.updated_at is distinct from (run->>'createdAt')::timestamptz
     or history->-1->>'to' is distinct from 'Pronta' or history->-1->>'source' is distinct from 'production'
     or saved_status is null or saved_status not in ('Em produção','Produção') then raise exception 'REVERSAL_ORDERS_CHANGED'; end if;
 end loop;
 -- Validate and restore the recorded aggregate quantities; never use current recipes.
 for mat in select key,value from jsonb_each(run->'materials') loop
  if jsonb_typeof(mat.value) is distinct from 'number' then raise exception 'INVALID_PRODUCTION_AUDIT';end if;
  amount:=mat.value::text::numeric;
  if amount<=0 then raise exception 'INVALID_PRODUCTION_AUDIT';end if;
  select count(*),jsonb_agg(m)->0 into matches,movement from jsonb_array_elements(moves) m where m->>'productionRunId'=p_run_id and m->>'item'=mat.key and m->>'type'='production';
  if matches<>1 or (movement->>'qty')::numeric is distinct from amount then raise exception 'MISSING_PRODUCTION_MOVEMENT';end if;
  if exists(select 1 from jsonb_array_elements(moves) m where m->>'item'=mat.key and (m->>'date')::timestamptz>(run->>'createdAt')::timestamptz and m->>'type'<>'cost_adjustment') then raise exception 'STOCK_CHANGED_AFTER_PRODUCTION';end if;
  select count(*),min(i::integer)-1 into matches,pos from jsonb_array_elements(stock) with ordinality t(x,i) where x->>'name'=mat.key;
  if exists(select from jsonb_each(run->'orderExtraMaterialsV1') ex where ex.value ? mat.key)
  and coalesce(lower(btrim(stock->pos->>'unit')),'') not in ('un','uni','unidade','unidades') then raise exception 'EXTRAS_STOCK_REFERENCE';end if;
  if matches<>1 or jsonb_typeof(stock->pos->'qty') is distinct from 'number' then raise exception 'REVERSAL_STOCK_AMBIGUOUS';end if;
  oldqty:=(stock->pos->>'qty')::numeric;
  if oldqty<0 or oldqty is distinct from (movement->>'afterQty')::numeric then raise exception 'STOCK_CHANGED_AFTER_PRODUCTION';end if;
  stock:=jsonb_set(stock,array[pos::text,'qty'],to_jsonb(oldqty+amount));
  moves:=moves||jsonb_build_array(jsonb_build_object('date',stamp,'item',mat.key,'type','adjust','qty',oldqty+amount,'beforeQty',oldqty,'afterQty',oldqty+amount,'delta',amount,'productionRunId',p_run_id,'source','production_packaging_reversal','note','Reversão de produção: '||btrim(p_reason)));
 end loop;
 -- Restore exactly the linked per-line fragrance movements, append corrections, keep originals.
 for a in select value from jsonb_array_elements(run->'fragranceAuditV1') loop
  select count(*) into matches from public.artessencia_v1_orders q where q.user_id=actor and q.data->>'id'=a->>'orderId' and ids ? (q.data->>'id');
  if matches<>1 then raise exception 'INVALID_FRAGRANCE_AUDIT';end if;
  select q.id into o.id from public.artessencia_v1_orders q where q.user_id=actor and q.data->>'id'=a->>'orderId';
  for choice in select value from jsonb_array_elements(a->'fragranceSelectionV1') loop
   motionid:='linked:production:'||p_run_id||':'||o.id::text||':'||(a->>'lineIndex')||':'||(choice->>'id');
   revmotionid:='reversal:'||motionid;
   amount:=(choice->>'qty')::numeric*(choice->>'quantityPerUnit')::numeric*1000;
   if amount is null or amount<=0 or amount<>trunc(amount) or choice->>'unit' is distinct from 'ml' then raise exception 'INVALID_FRAGRANCE_AUDIT';end if;
   select count(*),min(i::integer)-1 into matches,pos from jsonb_array_elements(lib) with ordinality t(x,i) where x->>'id'=choice->>'id';
   if matches<>1 then raise exception 'FRAGRANCE_NOT_FOUND';end if;
   aroma:=lib->pos;
   select count(*),jsonb_agg(m)->0 into matches,movement from jsonb_array_elements(aroma->'movements') m where m->>'id'=motionid;
   if matches<>1 or movement->>'type' is distinct from 'consumption' or (movement->>'delta')::numeric is distinct from -amount then raise exception 'MISSING_FRAGRANCE_MOVEMENT';end if;
   if exists(select 1 from jsonb_array_elements(aroma->'movements') with ordinality t(m,i) where i>(select min(j) from jsonb_array_elements(aroma->'movements') with ordinality u(n,j) where n->>'id'=motionid) and left(m->>'id',length('linked:production:'||p_run_id||':'))<>'linked:production:'||p_run_id||':' and left(m->>'id',length('reversal:linked:production:'||p_run_id||':'))<>'reversal:linked:production:'||p_run_id||':') then raise exception 'FRAGRANCE_CHANGED_AFTER_PRODUCTION';end if;
   if exists(select 1 from jsonb_array_elements(aroma->'movements') m where m->>'id'=revmotionid) then raise exception 'FRAGRANCE_ALREADY_REVERSED';end if;
   select coalesce(sum((m->>'delta')::numeric),0) into beforeunits from jsonb_array_elements(aroma->'movements') m;
   afterunits:=beforeunits+amount;restored_units:=restored_units+amount;
   if beforeunits<0 or afterunits>1000000000000 then raise exception 'INVALID_FRAGRANCE_BALANCE';end if;
   aroma:=jsonb_set(aroma,'{movements}',aroma->'movements'||jsonb_build_array(jsonb_build_object('id',revmotionid,'type','correction','date',(stamp at time zone 'Europe/Lisbon')::date,'note','Reversão de produção: '||btrim(p_reason),'delta',amount,'before',beforeunits,'after',afterunits,'capacityBefore',aroma->'capacityUnits','capacityAfter',aroma->'capacityUnits','request',jsonb_build_object('id',revmotionid,'type','correction','quantity',to_char(afterunits/1000,'FM999999999999990.000'),'date',(stamp at time zone 'Europe/Lisbon')::date,'note','Reversão de produção: '||btrim(p_reason))::text)));
   lib:=jsonb_set(lib,array[pos::text],aroma);
  end loop;
 end loop;
 select coalesce(sum(m.value::text::numeric*1000),0) into expected_units from jsonb_each(run->'materials') m
 where lower(translate(btrim(m.key),'áàãâéêíóôõúç','aaaaeeiooouc')) ~ '^fragrancias?( |$)'
 and exists(select from jsonb_array_elements(stock) x where x->>'name'=m.key and lower(x->>'unit')='ml');
 if restored_units is distinct from expected_units then raise exception 'FRAGRANCE_REVERSAL_TOTAL_MISMATCH';end if;
 st:=jsonb_set(jsonb_set(st,'{stock}',stock),'{stockMoves}',moves);
 st:=jsonb_set(st,'{settings}',coalesce(st->'settings','{}')||jsonb_build_object('productionPackagingReversalsV1',archive||jsonb_build_array(jsonb_build_object('run',run,'reason',btrim(p_reason),'reversedAt',stamp,'restoredFragranceUnits',restored_units)),'manualFragranceLibraryV1',lib));
 st:=jsonb_set(st,'{productionRuns}',(select coalesce(jsonb_agg(x order by i),'[]') from jsonb_array_elements(st->'productionRuns') with ordinality t(x,i) where x->>'id' is distinct from p_run_id));
 update public.artessencia_v1_state set data=st,revision=s.revision+1,updated_at=stamp,device_id=p_device where user_id=actor returning * into s;
 for o in select * from public.artessencia_v1_orders q where q.user_id=actor and ids ? (q.data->>'id') order by q.id loop
  history:=o.data->'statusHistory';saved_status:=history->-1->>'from';
  update public.artessencia_v1_orders set status=saved_status,updated_at=stamp,data=(data-'readyAt')||jsonb_build_object('status',saved_status,'statusHistory',history||jsonb_build_array(jsonb_build_object('from','Pronta','to',saved_status,'date',stamp,'source','production_packaging_reversal','reason',btrim(p_reason)))) where user_id=actor and id=o.id returning * into o;
  result_orders:=result_orders||jsonb_build_array(to_jsonb(o));
 end loop;
 return jsonb_build_object('state',to_jsonb(s),'orders',result_orders,'replayed',false);
end;
$function$;

revoke all on function public.artessencia_reverse_catalog_production_v1(bigint,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.artessencia_reverse_catalog_production_v1(bigint,text,text,boolean,text) to authenticated;
notify pgrst,'reload schema';
