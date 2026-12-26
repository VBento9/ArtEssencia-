-- Executar após os dois scripts de leitura, na mesma transação.
-- Antes da confirmação há um pedido pendente, sem bloqueio de peças pelo público.
-- Revalidar também quando o titular confirma, com o mesmo lock das vendas diretas.
create function ae_promo_private.catalog_check_ready_lines_v1(owner_id uuid, lines jsonb, catalog jsonb)
returns void language plpgsql security invoker set search_path='' as $ready$
declare
 st jsonb; docs jsonb; units jsonb; part record; product jsonb; item jsonb; n int;
begin
 select data into strict st from public.artessencia_v1_state where user_id=owner_id for update;
 select coalesce(jsonb_agg(o.data||jsonb_build_object('status',o.status)),'[]') into docs
   from public.artessencia_v1_orders o where o.user_id=owner_id;
 units:=ae_promo_private.catalog_ready_units_v1(st,docs);
 for item in select value from jsonb_array_elements(lines) where value ? 'fulfillment' loop
  if item->>'fulfillment' is distinct from 'ready' or item->'colors' is distinct from '[]'::jsonb
    or item->>'price_mode' is distinct from 'fixed'
    or jsonb_typeof(item->'quantity') is distinct from 'number'
    or (item->>'quantity') !~ '^[1-9][0-9]{0,3}$'
    or jsonb_typeof(item->'fragrance_id') is distinct from 'string'
    or jsonb_typeof(item->'fragrance') is distinct from 'string'
    or jsonb_typeof(item->'product_ref') is distinct from 'string'
    then raise exception 'READY_STOCK_UNAVAILABLE';end if;
 end loop;
 for part in
   select x->>'product_ref' as code,x->>'fragrance_id' as aroma,x->>'fragrance' as label,
     sum((x->>'quantity')::int) as qty
    from jsonb_array_elements(lines) x where x->>'fulfillment'='ready' group by 1,2,3
 loop
   select count(*),jsonb_agg(p)->0 into n,product from jsonb_array_elements(catalog) p
    where upper(p->>'code')=upper(part.code);
   if n<>1 or product->>'code' is distinct from part.code
      or not (coalesce(product->'readyFragrancesV1','[]') @>
           jsonb_build_array(jsonb_build_object('id',part.aroma,'name',part.label)))
      or not exists(select from jsonb_array_elements(units->part.code) a
       where a->>'id'=part.aroma and a->>'name'=part.label and (a->>'qty')::numeric>=part.qty)
      then raise exception 'READY_STOCK_UNAVAILABLE';end if;
 end loop;
end
$ready$;
revoke all on function ae_promo_private.catalog_check_ready_lines_v1(uuid,jsonb,jsonb)
 from public,anon,authenticated;

-- Preservar reenvio idempotente, consentimento, prazos, preços, promoções, extras e limites.
-- Recusar versões da base que não tenham sido ensaiadas.
do $install$
declare
 submit_fn regprocedure:='ae_promo_private.catalog_submit_order_core_v2(jsonb)'::regprocedure;
 confirm_fn regprocedure:='public.artessencia_confirm_catalog_order_v1(uuid,jsonb)'::regprocedure;
 quote_fn regprocedure:='ae_promo_private.catalog_quote_core_v1(jsonb)'::regprocedure;
 fn regprocedure;
 stmt text;
begin
 if not exists(select from pg_proc where oid=submit_fn and prosecdef and md5(prosrc)='1a8824f998d0ed07b54cd509212cc9bb')
  or not exists(select from pg_proc where oid=confirm_fn and prosecdef and md5(prosrc)='c5e1d17decf6f5aa88c745853e2b6166')
  or not exists(select from pg_proc where oid=quote_fn and prosecdef and md5(prosrc)='4c210579cf15ff1a823ee0618bcda07a')
  or not exists(select from pg_proc where oid='public.catalog_quote_promo_v1(jsonb)'::regprocedure and md5(prosrc)='010682c56b0bba2ab16e7b47be1a1d10')
  or not exists(select from pg_proc where oid='public.catalog_submit_promo_order_v1(jsonb)'::regprocedure and md5(prosrc)='c9aefba62e6e53cdccb7d122ff856373')
 then raise exception 'REVIEW_CURRENT_CATALOG_CHECKOUT'; end if;
 foreach fn in array array[submit_fn,quote_fn] loop
 stmt:=pg_get_functiondef(fn);
 stmt:=replace(stmt,$old$  for v_source in select value$old$,$new$  if jsonb_path_exists(p_payload,'$.requested_order.items[*].fulfillment') then
   perform ae_promo_private.catalog_check_ready_lines_v1(v_owner,p_payload#>'{requested_order,items}',v_catalog);
  end if;
  for v_source in select value$new$);
 stmt:=replace(stmt,$old$  v_fragrance_needs:=ae_promo_private.catalog_fragrance_check_line_v1(v_owner,v_public_product,v_requested,v_fragrance_needs);$old$,
 $new$  if v_source->>'fulfillment' is distinct from 'ready' then
   v_fragrance_needs:=ae_promo_private.catalog_fragrance_check_line_v1(v_owner,v_public_product,v_requested,v_fragrance_needs);
  end if;$new$);
 stmt:=replace(stmt,$old$   v_lines:=v_lines||jsonb_build_array($old$,
 $new$   if v_source->>'fulfillment'='ready' then
    v_requested:=v_requested||jsonb_build_object('fulfillment','ready');
   end if;
   v_lines:=v_lines||jsonb_build_array($new$);
 if strpos(stmt,'catalog_check_ready_lines_v1')=0 or strpos(stmt,'if v_source->>''fulfillment'' is distinct')=0
  or strpos(stmt,'jsonb_build_object(''fulfillment''')=0 then raise exception 'REVIEW_READY_MARKERS'; end if;
 if fn=quote_fn then
  stmt:=replace(stmt,'if sqlerrm like','if sqlerrm=''READY_STOCK_UNAVAILABLE'' or sqlerrm like');
 end if;
 execute stmt;
 end loop;
 foreach fn in array array['public.catalog_quote_promo_v1(jsonb)'::regprocedure,
                           'public.catalog_submit_promo_order_v1(jsonb)'::regprocedure] loop
  stmt:=replace(pg_get_functiondef(fn),'case when sqlerrm',
   'case when sqlerrm=''READY_STOCK_UNAVAILABLE'' then sqlerrm when sqlerrm');
  if strpos(stmt,'READY_STOCK_UNAVAILABLE')=0 then raise exception 'REVIEW_PROMO_MARKERS'; end if;
  execute stmt;
 end loop;
 stmt:=pg_get_functiondef(confirm_fn);
 stmt:=replace(stmt,' requested:=r.personalization->''requested_order'';',$new$ requested:=r.personalization->'requested_order';
 if jsonb_path_exists(requested,'$.items[*] ? (@.fulfillment == "ready")') then
  perform 1 from public.artessencia_v1_state where user_id=u for update;
  perform ae_promo_private.catalog_check_ready_lines_v1(u,requested->'items',public.store_public_catalog_v1()->'products');
 elsif jsonb_path_exists(p_order,'$.items[*].fulfillment') then
  raise exception 'READY_SELECTION_CHANGED';
 end if;$new$);
 stmt:=replace(stmt,'   item:=p_order->''items''->line_index;',$new$   item:=p_order->'items'->line_index;
   if original->>'fulfillment'='ready' then
    if item->>'fulfillment' is distinct from 'ready' or item->'readyStockTracked' is distinct from 'true'::jsonb
      or item->>'fragranceLibraryPolicyV1' is distinct from 'already_accounted'
      or item->>'code' is distinct from original->>'product_ref'
      or item#>>'{fragranceSelectionV1,0,name}' is distinct from original->>'fragrance'
      or coalesce(item->>'color','')<>'' or item?'type'
    then raise exception 'READY_SELECTION_CHANGED';end if;
   elsif (item->>'fulfillment'='ready' or item->>'fragranceLibraryPolicyV1'='already_accounted'
     or (jsonb_path_exists(requested,'$.items[*] ? (@.fulfillment == "ready")') and item->>'fulfillment' is distinct from 'make')) then
    raise exception 'READY_SELECTION_CHANGED';
   end if;$new$);
 if strpos(stmt,'catalog_check_ready_lines_v1')=0 or strpos(stmt,'if original->>''fulfillment''')=0 then raise exception 'REVIEW_CONFIRM_MARKERS'; end if;
 execute stmt;
end $install$;

update ae_promo_private.ready_rollback_v1
 set installed_hash=md5(pg_get_functiondef(signature::regprocedure))
 where installed_hash is null;
