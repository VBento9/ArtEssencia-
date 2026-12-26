-- Reverter em transação. Não reativar a via antiga com peças prontas em circulação.
do $restore$
declare f record;
begin
 if exists(select from public.artessencia_v1_orders o
    where jsonb_path_exists(o.data,'$.items[*] ? (@.fulfillment == "ready")'))
    or not exists(select from ae_promo_private.ready_mixed_def_v1
       where signature='public.artessencia_complete_production_fragrance_v1(bigint,jsonb,jsonb,jsonb,text)')
 then raise exception 'REVIEW_MIXED_ACTIVITY_BEFORE_ROLLBACK'; end if;
 for f in select * from ae_promo_private.ready_mixed_def_v1 loop
  if f.installed_hash is distinct from md5(pg_get_functiondef(f.signature::regprocedure))
  then raise exception 'REVIEW_CHANGED_FUNCTION %',f.signature;end if;
  execute f.previous_def;
 end loop;
 drop table ae_promo_private.ready_mixed_def_v1;
end $restore$;
