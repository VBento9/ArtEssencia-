-- Apenas para revisão e ensaio local. Uma origem por referência de produto
-- acabado, incluindo as unidades de oferta com o mesmo código.
CREATE OR REPLACE FUNCTION public.artessencia_commit_located_sale_v1(
  p_revision bigint, p_order jsonb, p_device text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $located$
DECLARE
  actor uuid := auth.uid();
  receipt jsonb; sale jsonb; locations jsonb; origin jsonb;
  state_data jsonb; shops jsonb; shop_row record; line jsonb; product record;
  refund boolean := p_order->>'status' = 'Cancelado';
  restock boolean; found_origin boolean;
  codes integer := 0; hits bigint; idx integer; item_path text[];
  sold bigint; damaged bigint; adjusted bigint; delta bigint;
  old_signature text; new_signature text;
  prior_available numeric; assigned numeric; here numeric; remaining numeric;
  updated public.artessencia_v1_state%rowtype;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  -- The existing writer locks campaign (if any), state and order in that
  -- order. Do not lock ahead of it. Any rejection below rolls it all back.
  IF refund THEN
    receipt := public.artessencia_commit_ready_sale_v2(p_revision,p_order,p_device);
  ELSIF p_order ? 'saleMaterialNeedsV1' THEN
    receipt := public.artessencia_commit_material_sale_v1(p_revision,p_order,p_device);
  ELSE
    receipt := public.artessencia_commit_fragrance_sale_v1(p_revision,p_order,p_device);
  END IF;
  sale := receipt#>'{orders,0,data}';
  locations := coalesce(sale->'readyLocationV1',sale#>'{promoPOSRequest,readyLocationV1}');
  IF jsonb_typeof(locations) IS DISTINCT FROM 'array'
     OR locations IS DISTINCT FROM p_order->'readyLocationV1' THEN
    RAISE EXCEPTION 'LOCATION_INVALID';
  END IF;
  IF receipt->'replayed' = 'true'::jsonb THEN RETURN receipt; END IF;
  restock := refund AND sale->'readyRestocked' = 'true'::jsonb;
  state_data := receipt#>'{state,data}';
  shops := coalesce(state_data#>'{settings,readyShopsV1}','[]'::jsonb);
  IF jsonb_typeof(shops) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'LOCATION_REVIEW'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(shops) s
    WHERE jsonb_typeof(s->'id') IS DISTINCT FROM 'string' OR s->>'id' IN ('','free','new','all')
      OR jsonb_typeof(s->'name') IS DISTINCT FROM 'string' OR btrim(s->>'name') = ''
      OR jsonb_typeof(s->'items') IS DISTINCT FROM 'array'
  ) OR (SELECT count(DISTINCT s->>'id') FROM jsonb_array_elements(shops) s) <> jsonb_array_length(shops)
    THEN RAISE EXCEPTION 'LOCATION_REVIEW';
  END IF;

  -- Use the committed items, not the cart. The promotion may have added a gift.
  FOR product IN
    SELECT l->>'code' AS sku, sum((l->>'qty')::numeric) AS units
    FROM jsonb_array_elements(sale->'items') l
    WHERE l->'readyStockTracked' = 'true'::jsonb GROUP BY l->>'code'
  LOOP
    codes := codes + 1;
    SELECT count(*), min(n)::integer - 1 INTO hits,idx
    FROM jsonb_array_elements(locations) WITH ORDINALITY AS t(loc,n)
    WHERE loc->'code' = to_jsonb(product.sku);
    origin := locations->idx;
    IF hits <> 1 OR product.units IS NULL OR product.units < 1 OR product.units <> trunc(product.units)
       OR origin->'qty' IS DISTINCT FROM to_jsonb(product.units)
       OR jsonb_typeof(origin->'id') IS DISTINCT FROM 'string' OR btrim(origin->>'id') = ''
       OR jsonb_typeof(origin->'name') IS DISTINCT FROM 'string' OR btrim(origin->>'name') = ''
       OR (origin->>'id' = 'free' AND origin->>'name' <> 'Por distribuir')
      THEN RAISE EXCEPTION 'LOCATION_INVALID';
    END IF;

    -- Same signature as ready-stock.js. The authoritative order is already
    -- visible here. Reverse only this change to check the previous count.
    SELECT coalesce(sum((l->>'qty')::numeric) FILTER (WHERE coalesce(o.data->>'voidedAt','') = ''),0),
           coalesce(sum((l->>'qty')::numeric) FILTER (WHERE coalesce(o.data->>'voidedAt','') <> ''
                     AND o.data->'readyRestocked' IS DISTINCT FROM 'true'::jsonb),0)
      INTO sold,damaged
    FROM public.artessencia_v1_orders o
    CROSS JOIN LATERAL jsonb_array_elements(o.data->'items') l
    WHERE o.user_id = actor AND o.data->>'source' = 'direct_sale'
      AND l->'readyStockTracked' = 'true'::jsonb AND l->>'code' = product.sku;
    SELECT coalesce(sum((p->>'qty')::numeric * CASE WHEN r->>'mode' = 'correct_up' THEN 1 ELSE -1 END),0)
      INTO adjusted
    FROM jsonb_array_elements(state_data->'productionRuns') r
    CROSS JOIN LATERAL jsonb_array_elements(r->'products') p
    WHERE r->>'kind' = 'ready_stock' AND p->>'code' = product.sku
      AND r->>'mode' IN ('correct_up','correct_down','loss','damage');
    delta := CASE WHEN restock THEN product.units WHEN refund THEN 0 ELSE -product.units END;
    prior_available := public.artessencia_ready_balance_v1(state_data,product.sku) - delta;
    old_signature := concat_ws('/',sold + CASE WHEN refund THEN product.units ELSE -product.units END::bigint,
                                 adjusted,damaged - CASE WHEN refund AND NOT restock THEN product.units ELSE 0 END::bigint);
    new_signature := concat_ws('/',sold,adjusted,damaged);
    assigned := 0;
    found_origin := origin->>'id' = 'free';
    FOR shop_row IN
      SELECT s, (n-1)::text AS key FROM jsonb_array_elements(shops) WITH ORDINALITY AS t(s,n)
    LOOP
      SELECT count(*), min(n)::integer - 1 INTO hits,idx
      FROM jsonb_array_elements(shop_row.s->'items') WITH ORDINALITY AS t(i,n)
      WHERE i->>'code' = product.sku;
      line := shop_row.s->'items'->idx;
      IF hits > 1 OR (hits = 1 AND (line->>'signature' IS DISTINCT FROM old_signature
         OR jsonb_typeof(line->'qty') IS DISTINCT FROM 'number'))
        THEN RAISE EXCEPTION 'LOCATION_REVIEW';
      END IF;
      here := coalesce((line->>'qty')::numeric,0);
      IF hits = 1 AND (here < 1 OR here > 9007199254740991 OR here <> trunc(here))
        THEN RAISE EXCEPTION 'LOCATION_REVIEW';
      END IF;
      assigned := assigned + here;
      remaining := here;
      IF shop_row.s->>'id' = origin->>'id' THEN
        found_origin := true;
        IF NOT refund AND shop_row.s->>'name' <> origin->>'name' THEN RAISE EXCEPTION 'LOCATION_INVALID'; END IF;
        remaining := here + delta;
        IF remaining < 0 THEN RAISE EXCEPTION 'LOCATION_INSUFFICIENT'; END IF;
      END IF;
      IF here = 0 AND remaining = 0 THEN CONTINUE; END IF;
      item_path := ARRAY[shop_row.key,'items',coalesce(idx,jsonb_array_length(shop_row.s->'items'))::text];
      IF remaining = 0 THEN
        shops := shops #- item_path;
      ELSE
        shops := jsonb_set(shops,item_path,coalesce(line,'{}'::jsonb) ||
                 jsonb_build_object('code',product.sku,'qty',remaining,'signature',new_signature),true);
      END IF;
    END LOOP;
    IF NOT found_origin THEN
      IF refund THEN RAISE EXCEPTION 'LOCATION_REVIEW'; END IF;
      RAISE EXCEPTION 'LOCATION_INVALID';
    END IF;
    IF prior_available IS NULL OR assigned > prior_available THEN RAISE EXCEPTION 'LOCATION_REVIEW'; END IF;
    IF origin->>'id' = 'free' AND prior_available - assigned + delta < 0
      THEN RAISE EXCEPTION 'LOCATION_INSUFFICIENT';
    END IF;
  END LOOP;
  IF codes = 0 OR codes <> jsonb_array_length(locations) THEN RAISE EXCEPTION 'LOCATION_INVALID'; END IF;
  IF shops IS DISTINCT FROM coalesce(state_data#>'{settings,readyShopsV1}','[]'::jsonb) THEN
    UPDATE public.artessencia_v1_state
      SET data = jsonb_set(state_data,'{settings,readyShopsV1}',shops),
          revision = revision + 1, updated_at = clock_timestamp(), device_id = p_device
      WHERE user_id = actor AND revision = (receipt#>>'{state,revision}')::bigint
      RETURNING * INTO STRICT updated;
    receipt := jsonb_set(receipt,'{state}',to_jsonb(updated));
  END IF;
  RETURN receipt;
END;
$located$;
REVOKE ALL ON FUNCTION public.artessencia_commit_located_sale_v1(bigint,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.artessencia_commit_located_sale_v1(bigint,jsonb,text) TO authenticated;
