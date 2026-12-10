-- Candidate helper only. Not a complete production RPC; do not install in production.
-- Caller must supply the state and order locked by the production transaction,
-- then enforce aggregate material demand, other commitments and idempotency.
create or replace function public.artessencia_validate_production_packaging_v1(
 p_state jsonb, p_order jsonb, p_choice jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
 original_name text; actual_name text; order_id text; amount numeric;
 original_pack jsonb; actual_pack jsonb; actual_stock jsonb;
 original_capacity numeric; actual_capacity numeric; available numeric; unit_cost numeric;
 hits integer;
begin
 if jsonb_typeof(p_order) is distinct from 'object' or jsonb_typeof(p_choice) is distinct from 'object'
    or jsonb_typeof(p_state->'packaging') is distinct from 'array'
    or jsonb_typeof(p_state->'stock') is distinct from 'array' then
   raise exception 'INVALID_PACKAGING_CONTRACT';
 end if;
 order_id:=p_order->>'id';
 original_name:=btrim(coalesce(p_order->>'box',''));
 actual_name:=btrim(coalesce(p_choice->>'actual',''));
 if coalesce(order_id,'')='' or p_choice->>'orderId' is distinct from order_id
    or p_choice->>'original' is distinct from original_name
    or original_name='' or actual_name='' or actual_name=original_name
    or p_choice->'confirmed' is distinct from 'true'::jsonb then
   raise exception 'INVALID_PACKAGING_CHOICE';
 end if;
 if coalesce(p_order->'thematicBoxes','[]'::jsonb) <> '[]'::jsonb then
   raise exception 'THEMATIC_PACKAGING_REQUIRES_REVIEW';
 end if;
 if jsonb_typeof(p_order->'boxes') is distinct from 'number' then raise exception 'INVALID_PACKAGING_QUANTITY'; end if;
 amount:=(p_order->>'boxes')::numeric;
 if amount<=0 or amount<>trunc(amount) or p_choice->'qty' is distinct from to_jsonb(amount) then
   raise exception 'INVALID_PACKAGING_QUANTITY';
 end if;
 select count(*),jsonb_agg(x)->0 into hits,original_pack
 from jsonb_array_elements(p_state->'packaging') x where x->>'name'=original_name;
 if hits<>1 then raise exception 'ORIGINAL_PACKAGING_UNKNOWN'; end if;
 select count(*),jsonb_agg(x)->0 into hits,actual_pack
 from jsonb_array_elements(p_state->'packaging') x where x->>'name'=actual_name;
 if hits<>1 then raise exception 'ALTERNATIVE_PACKAGING_UNKNOWN'; end if;
 if jsonb_typeof(original_pack->'capacity') is distinct from 'number'
    or jsonb_typeof(actual_pack->'capacity') is distinct from 'number' then raise exception 'INVALID_PACKAGING_CAPACITY'; end if;
 original_capacity:=(original_pack->>'capacity')::numeric;
 actual_capacity:=(actual_pack->>'capacity')::numeric;
 if original_capacity<1 or original_capacity<>trunc(original_capacity)
    or actual_capacity<>trunc(actual_capacity) or actual_capacity<original_capacity then raise exception 'INCOMPATIBLE_PACKAGING_CAPACITY'; end if;
 select count(*) into hits from jsonb_array_elements(p_state->'stock') x where x->>'name'=original_name;
 if hits>1 then raise exception 'AMBIGUOUS_ORIGINAL_PACKAGING'; end if;
 select count(*),jsonb_agg(x)->0 into hits,actual_stock
 from jsonb_array_elements(p_state->'stock') x where x->>'name'=actual_name;
 if hits<>1 or actual_stock->>'unit' is distinct from 'un' then raise exception 'INVALID_ALTERNATIVE_STOCK'; end if;
 if jsonb_typeof(actual_stock->'qty') is distinct from 'number'
    or jsonb_typeof(actual_stock->'unitCost') is distinct from 'number' then raise exception 'INVALID_ALTERNATIVE_STOCK'; end if;
 available:=(actual_stock->>'qty')::numeric;unit_cost:=(actual_stock->>'unitCost')::numeric;
 if available<amount then raise exception 'INSUFFICIENT_ALTERNATIVE_STOCK'; end if;
 if unit_cost<0 then raise exception 'INVALID_PACKAGING_COST'; end if;
 return jsonb_build_object('orderId',order_id,'original',original_name,'actual',actual_name,'qty',amount,
   'originalCapacity',original_capacity,'actualCapacity',actual_capacity,'unitCost',unit_cost,'totalCost',amount*unit_cost,'confirmed',true);
end;
$$;
revoke all on function public.artessencia_validate_production_packaging_v1(jsonb,jsonb,jsonb) from public,anon,authenticated;
-- Internal validation helper: eventual invoker RPC must have a reviewed execution strategy.
-- No grants or changes to existing production functions in this candidate.
