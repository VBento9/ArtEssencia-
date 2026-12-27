-- REVIEW ONLY: explicit per-campaign financial policy. No campaign or code records are changed.
-- Existing campaigns retain their budget caps (including zero). Preserve all other function logic and ACLs.
DO $patch$
DECLARE
  target regprocedure;
  original text;
  old_guard text;
  new_guard text;
  row_spec record;
BEGIN
  FOR row_spec IN SELECT * FROM (VALUES
    ($sig$ae_promo_private.checkout_v2(text,uuid,text,jsonb)$sig$, $old$if amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;$old$, $new$if c.data->'budgetMode' is distinct from '"unlimited"'::jsonb and (c.data->>'budgetCents' is null or amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100) then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;$new$),
    ($sig$ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb)$sig$, $old$if c.data->>'budgetCents' is null or exposure+discount+coalesce((v->>'costCents')::numeric,0)/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'PROMO_BUDGET_EXCEEDED';end if;$old$, $new$if c.data->'budgetMode' is distinct from '"unlimited"'::jsonb and (c.data->>'budgetCents' is null or exposure+discount+coalesce((v->>'costCents')::numeric,0)/100>(c.data->>'budgetCents')::numeric/100) then raise exception 'PROMO_BUDGET_EXCEEDED';end if;$new$),
    ($sig$ae_promo_private.report(uuid,date,date)$sig$, $old$'budget',((c.data->>'budgetCents')::numeric/100),'budgetUsed'$old$, $new$'budget',((c.data->>'budgetCents')::numeric/100),'budgetMode',case when c.data->'budgetMode'='"unlimited"'::jsonb then 'unlimited' else 'limited' end,'budgetUsed'$new$),
    ($sig$ae_promo_private.manage(text,jsonb)$sig$, $old$if coalesce((d->>'budgetCents')::integer,-1)<0 or coalesce((d->>'minimumCents')::integer,-1)<0 or coalesce((d->>'quantity')::integer,0) not between 1 and 10000 then raise exception 'INVALID_LIMITS'; end if;$old$, $new$if (d ? 'budgetMode' and (d->'budgetMode' is distinct from '"limited"'::jsonb and d->'budgetMode' is distinct from '"unlimited"'::jsonb)) or (d->'budgetMode'='"unlimited"'::jsonb and coalesce((d->>'budgetCents')::integer,-1)<>0) or coalesce((d->>'budgetCents')::integer,-1)<0 or coalesce((d->>'minimumCents')::integer,-1)<0 or coalesce((d->>'quantity')::integer,0) not between 1 and 10000 then raise exception 'INVALID_LIMITS'; end if;$new$)
  ) AS changes(signature, before_text, after_text)
  LOOP
    target := row_spec.signature::regprocedure;
    original := pg_get_functiondef(target);
    old_guard := row_spec.before_text;
    new_guard := row_spec.after_text;
    IF strpos(original,new_guard)>0 AND strpos(original,old_guard)=0 THEN CONTINUE; END IF;
    IF (length(original)-length(replace(original,old_guard,'')))<>length(old_guard) THEN
      RAISE EXCEPTION 'PROMO_BUDGET_GUARD_UNEXPECTED: %', row_spec.signature;
    END IF;
    EXECUTE replace(original,old_guard,new_guard);
  END LOOP;
END
$patch$;
