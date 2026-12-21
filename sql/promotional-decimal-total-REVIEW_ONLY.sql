-- Preserve the installed checkout_v2 implementation, including environment-specific guards.
-- Apply only after review; fail closed if the expected comparison is absent or ambiguous.
DO $patch$
DECLARE
  target regprocedure := 'ae_promo_private.checkout_v2(text,uuid,text,jsonb)'::regprocedure;
  original text := pg_get_functiondef(target);
  old_guard text := 'coalesce((o.data->>''total'')::numeric,base_total-previous_discount) is distinct from base_total-previous_discount';
  new_guard text := 'abs(coalesce((o.data->>''total'')::numeric,base_total-previous_discount)-(base_total-previous_discount)) > 0.00000001';
BEGIN
  IF strpos(original,new_guard)>0 AND strpos(original,old_guard)=0 THEN RETURN; END IF;
  IF (length(original)-length(replace(original,old_guard,'')))<>length(old_guard) THEN
    RAISE EXCEPTION 'PROMO_DECIMAL_GUARD_UNEXPECTED';
  END IF;
  -- The relational total remains exact. Only microscopic JSON floating-point noise is tolerated.
  EXECUTE replace(original,old_guard,new_guard);
END
$patch$;
