-- REVIEW ONLY. Do not execute automatically or on production without authorisation.
-- Reverses the targeted comparison change, not orders, payments, reservations or stock.
-- Preserve the installed function and all other guards. Back up the current
-- function definition and verify the target project and version before execution.
DO $rollback$
DECLARE
  target regprocedure := 'ae_promo_private.checkout_v2(text,uuid,text,jsonb)'::regprocedure;
  original text := pg_get_functiondef(target);
  old_guard text := 'coalesce((o.data->>''total'')::numeric,base_total-previous_discount) is distinct from base_total-previous_discount';
  new_guard text := 'abs(coalesce((o.data->>''total'')::numeric,base_total-previous_discount)-(base_total-previous_discount)) > 0.00000001';
BEGIN
  IF strpos(original,old_guard)>0 AND strpos(original,new_guard)=0 THEN RETURN; END IF;
  IF strpos(original,old_guard)>0 OR (length(original)-length(replace(original,new_guard,'')))<>length(new_guard) THEN
    RAISE EXCEPTION 'PROMO_DECIMAL_ROLLBACK_GUARD_UNEXPECTED';
  END IF;
  EXECUTE replace(original,new_guard,old_guard);
END
$rollback$;
