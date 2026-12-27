-- CANDIDATE ONLY for the isolated project thqhyetvxledlgjdtmzp.
-- Keep the existing test-only app_metadata restriction; never apply to production.
begin;
create or replace function public.artessencia_save_product_public_characteristics_v1(p_code text, p_characteristics jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path to ''
as $function$
declare
  v_count integer := 0;
  v_user uuid := auth.uid();
begin
  if v_user is null or coalesce(auth.jwt()->'app_metadata'->>'artessencia_promo_test','false') <> 'true' then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  -- No UPDATE, new revision or Realtime event when the JSON value is identical.
  update public.artessencia_v1_products
     set data = jsonb_set(coalesce(data,'{}'::jsonb),'{publicCharacteristics}',coalesce(p_characteristics,'{}'::jsonb),true),
         updated_at = now()
   where user_id = v_user
     and upper(coalesce(data->>'code','')) = upper(trim(coalesce(p_code,'')))
     and data is distinct from jsonb_set(coalesce(data,'{}'::jsonb),'{publicCharacteristics}',coalesce(p_characteristics,'{}'::jsonb),true);

  -- Retain the existing API contract: updated=true means a matching record
  -- exists, including successful no-op retries; count includes unchanged rows.
  select count(*)::integer into v_count
    from public.artessencia_v1_products
   where user_id = v_user
     and upper(coalesce(data->>'code','')) = upper(trim(coalesce(p_code,'')));
  return jsonb_build_object('updated',v_count > 0,'count',v_count);
end;
$function$;
commit;
