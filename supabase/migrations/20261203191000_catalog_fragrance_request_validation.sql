-- Validate the stable reference, current name, compatibility and aggregate quantity.
-- Requests are not reservations: only confirmed, unproduced orders are commitments.
create or replace function ae_promo_private.catalog_fragrance_check_line_v1(
 p_owner uuid,p_product jsonb,p_line jsonb,p_prior jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare reference_id text; fragrance_name text; state jsonb; orders jsonb; dose numeric; usable numeric; needed numeric; n numeric; f jsonb;
begin
 f:=p_product#>'{personalization,fragrance}';
 fragrance_name:=coalesce(p_line->>'fragrance','');
 reference_id:=coalesce(p_line->>'fragrance_id','');
 if fragrance_name='' and reference_id='' then
  if f->'enabled'='true'::jsonb and f->'required'='true'::jsonb then raise exception 'Seleciona uma fragrância disponível.';end if;
  return p_prior;
 end if;
 if jsonb_typeof(p_line->'fragrance_id') is distinct from 'string' or reference_id='' or length(reference_id)>200
   or f->'enabled' is distinct from 'true'::jsonb
   or not exists(select 1 from jsonb_array_elements(coalesce(f->'referencesV1','[]')) x
        where x->>'id'=reference_id and x->>'name'=fragrance_name) then
  raise exception 'Fragrância indisponível. Atualiza as opções e escolhe outra.';
 end if;
 select s.data into state from public.artessencia_v1_state s where s.user_id=p_owner;
 if not found then raise exception 'Fragrância indisponível. Atualiza as opções e escolhe outra.';end if;
 select coalesce(jsonb_agg(o.data||jsonb_build_object('status',o.status)),'[]') into orders
 from public.artessencia_v1_orders o where o.user_id=p_owner;
 n:=(p_line->>'quantity')::numeric;
 if n is null or n<1 or n>9999 or n<>trunc(n) then raise exception 'Quantidade inválida';end if;
 dose:=public.artessencia_catalog_fragrance_dose_v1(state,p_product->>'code');
 usable:=public.artessencia_catalog_fragrance_usable_v1(state,orders,reference_id);
 needed:=coalesce((p_prior->>reference_id)::numeric,0)+dose*n;
 if not public.artessencia_catalog_fragrance_available_v1(state,orders,p_product->>'code',reference_id,n::integer)
 or needed is null or usable is null or usable<needed then
  raise exception 'Fragrância indisponível. Atualiza as opções e escolhe outra.';
 end if;
 return jsonb_set(p_prior,array[reference_id],to_jsonb(needed),true);
end
$fn$;
revoke all on function ae_promo_private.catalog_fragrance_check_line_v1(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;

-- The existing three validators retain their pricing, customer, promotion and replay logic.
do $patch$
declare target regprocedure; definition text;
 decl_anchor text:=$a$v_total integer:=0;$a$;
 decl_replacement text:=$a$v_total integer:=0; v_fragrance_needs jsonb:='{}';$a$;
 line_anchor text:=$a$if v_fragrance<>'' and (coalesce(v_public_product#>>'{personalization,fragrance,enabled}','false')<>'true'
    or not (coalesce(v_public_product#>'{personalization,fragrance,options}','[]'::jsonb) ? v_fragrance)) then raise exception 'Fragrância indisponível'; end if;$a$;
 line_replacement text:=$a$v_fragrance_needs:=ae_promo_private.catalog_fragrance_check_line_v1(v_owner,v_public_product,v_requested,v_fragrance_needs);$a$;
 save_anchor text:=$a$v_requested:=jsonb_build_object('version',1,'quantity',v_quantity,'colors',v_colors,'fragrance',v_fragrance,'price_mode',v_mode,'unit_price',v_price);$a$;
 save_replacement text:=$a$v_requested:=jsonb_build_object('version',1,'quantity',v_quantity,'colors',v_colors,'fragrance',v_fragrance,'price_mode',v_mode,'unit_price',v_price)
   ||case when coalesce(v_source->>'fragrance_id','')<>'' then jsonb_build_object('fragrance_id',v_source->>'fragrance_id') else '{}'::jsonb end;$a$;
begin
 foreach target in array array['public.catalog_submit_contact_request_v1(jsonb)'::regprocedure,'ae_promo_private.catalog_submit_order_core_v2(jsonb)'::regprocedure,'ae_promo_private.catalog_quote_core_v1(jsonb)'::regprocedure] loop
  definition:=pg_get_functiondef(target);
  if strpos(definition,line_replacement)>0 then continue;end if;
  if array_length(string_to_array(definition,decl_anchor),1)<>2 or array_length(string_to_array(definition,line_anchor),1)<>2 or array_length(string_to_array(definition,save_anchor),1)<>2 then raise exception 'Unexpected request validator definition %',target;end if;
  execute replace(replace(replace(definition,decl_anchor,decl_replacement),line_anchor,line_replacement),save_anchor,save_replacement);
 end loop;
end
$patch$;

-- Confirmation must preserve the stable choice of new requests. Legacy requests keep their old contract.
do $patch$
declare definition text:=pg_get_functiondef('public.artessencia_confirm_catalog_order_v1(uuid,jsonb)'::regprocedure);
 anchor text:=$a$or (original->>'price_mode'='fixed' and item->'price' is distinct from original->'unit_price')$a$;
 replacement text:=$a$or (original->>'price_mode'='fixed' and item->'price' is distinct from original->'unit_price')
    or (coalesce(original->>'fragrance_id','')<>'' and (
      jsonb_typeof(item->'fragranceSelectionV1') is distinct from 'array'
      or item#>>'{fragranceSelectionV1,0,id}' is distinct from original->>'fragrance_id'
      or item#>'{fragranceSelectionV1,0,qty}' is distinct from original->'quantity'
      or case when jsonb_typeof(item->'fragranceSelectionV1')='array' then jsonb_array_length(item->'fragranceSelectionV1')<>1 else true end))$a$;
begin
 if strpos(definition,replacement)>0 then return;end if;
 if array_length(string_to_array(definition,anchor),1)<>2 then raise exception 'Unexpected confirmation definition';end if;
 execute replace(definition,anchor,replacement);
end
$patch$;

-- Preserve a meaningful error for promotional requests rather than hiding it as a coupon failure.
do $patch$
declare definition text:=pg_get_functiondef('public.catalog_submit_promo_order_v1(jsonb)'::regprocedure);
 anchor text:=$a$case when sqlerrm='O desconto foi alterado. Valida novamente o código.' then 'PROMO_CHANGED' else 'PROMO_REJECTED' end$a$;
 replacement text:=$a$case when sqlerrm='O desconto foi alterado. Valida novamente o código.' then 'PROMO_CHANGED' when sqlerrm like 'Fragrância indisponível.%' or sqlerrm='Seleciona uma fragrância disponível.' then 'FRAGRANCE_UNAVAILABLE' else 'PROMO_REJECTED' end$a$;
begin
 if strpos(definition,replacement)>0 then return;end if;
 if array_length(string_to_array(definition,anchor),1)<>2 then raise exception 'Unexpected promo submission definition';end if;
 execute replace(definition,anchor,replacement);
end
$patch$;

-- Preserve availability errors during the promotional quote, without exposing campaign internals.
do $patch$
declare definition text:=pg_get_functiondef('ae_promo_private.catalog_quote_core_v1(jsonb)'::regprocedure);
 anchor text:=$a$exception when sqlstate 'P0001' then raise exception 'Código promocional indisponível para esta encomenda';$a$;
 replacement text:=$a$exception when sqlstate 'P0001' then
 if sqlerrm like 'Fragrância indisponível.%' or sqlerrm='Seleciona uma fragrância disponível.' then raise; end if;
 raise exception 'Código promocional indisponível para esta encomenda';$a$;
begin
 if strpos(definition,replacement)>0 then return;end if;
 if array_length(string_to_array(definition,anchor),1)<>2 then raise exception 'Unexpected promo quote core definition';end if;
 execute replace(definition,anchor,replacement);
end
$patch$;

do $patch$
declare definition text:=pg_get_functiondef('public.catalog_quote_promo_v1(jsonb)'::regprocedure);
 anchor text:=$a$exception when sqlstate 'P0001' then return jsonb_build_object('error','PROMO_REJECTED');$a$;
 replacement text:=$a$exception when sqlstate 'P0001' then return jsonb_build_object('error',case when sqlerrm like 'Fragrância indisponível.%' or sqlerrm='Seleciona uma fragrância disponível.' then 'FRAGRANCE_UNAVAILABLE' else 'PROMO_REJECTED' end);$a$;
begin
 if strpos(definition,replacement)>0 then return;end if;
 if array_length(string_to_array(definition,anchor),1)<>2 then raise exception 'Unexpected promo quote RPC definition';end if;
 execute replace(definition,anchor,replacement);
end
$patch$;
