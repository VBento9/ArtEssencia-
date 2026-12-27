-- REVIEW ONLY: explicit per-campaign financial budget mode.
-- No campaign data is modified by this script.
-- Existing zero budgets remain zero. An unlimited campaign must carry
-- the explicit JSON string budgetMode="unlimited" and a numeric zero budget.
-- Both existing financial guard expressions must be found exactly once.
DO $patch$
DECLARE
  target regprocedure;
  original text;
  old_guard text;
  new_guard text;
  unlimited text := $expr$coalesce(c.data->'budgetMode'='"unlimited"'::jsonb AND c.data->'budgetCents'='0'::jsonb,false)$expr$;
BEGIN
  target := 'ae_promo_private.checkout_v2(text,uuid,text,jsonb)'::regprocedure;
  original := pg_get_functiondef(target);
  old_guard := $old$if amount+discount+(r.prize->>'costCents')::numeric/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'CAMPAIGN_BUDGET_EXCEEDED';end if;$old$;
  new_guard := 'if NOT ('||unlimited||') AND (c.data->>''budgetCents'' is null or amount+discount+(r.prize->>''costCents'')::numeric/100>(c.data->>''budgetCents'')::numeric/100) then raise exception ''CAMPAIGN_BUDGET_EXCEEDED'';end if;';
  IF (length(original)-length(replace(original,old_guard,'')))<>length(old_guard) THEN
    RAISE EXCEPTION 'UNEXPECTED_BACKOFFICE_BUDGET_GUARD';
  END IF;
  EXECUTE replace(original,old_guard,new_guard);

  target := 'ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb)'::regprocedure;
  original := pg_get_functiondef(target);
  old_guard := $old$if c.data->>'budgetCents' is null or exposure+discount+coalesce((v->>'costCents')::numeric,0)/100>(c.data->>'budgetCents')::numeric/100 then raise exception 'PROMO_BUDGET_EXCEEDED';end if;$old$;
  new_guard := 'if NOT ('||unlimited||') AND (c.data->>''budgetCents'' is null or exposure+discount+coalesce((v->>''costCents'')::numeric,0)/100>(c.data->>''budgetCents'')::numeric/100) then raise exception ''PROMO_BUDGET_EXCEEDED'';end if;';
  IF (length(original)-length(replace(original,old_guard,'')))<>length(old_guard) THEN
    RAISE EXCEPTION 'UNEXPECTED_CATALOG_BUDGET_GUARD';
  END IF;
  EXECUTE replace(original,old_guard,new_guard);
END
$patch$;

-- Before any execution: review owner-only management validation and an audited
-- explicit change of the selected campaign's budgetMode; preserve all other
-- campaign conditions and existing codes. Update reports and UI to display
-- unlimited distinctly from a zero cap. Verify both channels and rollback in
-- isolation. Do not execute automatically or on production without approval.
