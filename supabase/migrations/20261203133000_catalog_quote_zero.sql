-- Update the existing validators without changing grants or promotional calculations.
do $migration$
declare
  target regprocedure;
  definition text;
  previous text:='if v_price is null or v_price<0 then';
  updated text:='if v_price is null or v_price<=0 then';
begin
  foreach target in array array['public.catalog_submit_contact_request_v1(jsonb)'::regprocedure,
    'ae_promo_private.catalog_submit_order_core_v2(jsonb)'::regprocedure,
    'ae_promo_private.catalog_quote_core_v1(jsonb)'::regprocedure] loop
    definition:=pg_get_functiondef(target);
    if strpos(definition,updated)>0 then continue; end if;
    if array_length(string_to_array(definition,previous),1)<>2 then
      raise exception 'Definição inesperada de %',target;
    end if;
    execute replace(definition,previous,updated);
  end loop;
end
$migration$;
