-- Disable only the caller's launch challenge; preserve all other fields and rewards.
create function public.artessencia_catalog_launch_disable_admin_v1()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner uuid := auth.uid();
  v_enabled boolean;
begin
  if v_owner is null or not coalesce(public.artessencia_is_owner_v1(),false) then
    raise exception 'not authorized' using errcode='42501';
  end if;
  select c.enabled into v_enabled
  from public.artessencia_catalog_launch_config c
  where c.owner_id=v_owner
  for update;
  if not found then
    return jsonb_build_object('ok',true,'exists',false,'enabled',false,'changed',false);
  end if;
  if v_enabled is true then
    update public.artessencia_catalog_launch_config
    set enabled=false,updated_at=now()
    where owner_id=v_owner;
    return jsonb_build_object('ok',true,'exists',true,'enabled',false,'changed',true);
  end if;
  return jsonb_build_object('ok',true,'exists',true,'enabled',false,'changed',false);
end;
$function$;
revoke all on function public.artessencia_catalog_launch_disable_admin_v1() from public, anon, authenticated;
grant execute on function public.artessencia_catalog_launch_disable_admin_v1() to authenticated;
