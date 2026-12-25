-- Reverter em transação. Nunca apagar encomendas, pagamentos ou pedidos.
-- Se já houver pedidos, conciliar a operação antes de retirar o suporte.
do $restore$
declare f record;
begin
 if exists(select from public.artessencia_shop_event_requests r
      where jsonb_path_exists(r.personalization,'$.requested_order.items[*] ? (@.fulfillment == "ready")'))
    or exists(select from public.artessencia_v1_orders o
      where jsonb_path_exists(o.data,'$.items[*] ? (@.fulfillment == "ready")'))
    or (select count(*) from ae_promo_private.ready_rollback_v1)<>6
    or to_regprocedure('ae_promo_private.ready_guard_v1()') is not null
 then raise exception 'REVIEW_READY_ACTIVITY_BEFORE_ROLLBACK'; end if;
 for f in select * from ae_promo_private.ready_rollback_v1 loop
  if f.installed_hash is distinct from md5(pg_get_functiondef(f.signature::regprocedure))
  then raise exception 'REVIEW_CHANGED_FUNCTION %',f.signature;end if;
  execute f.previous_def;
 end loop;
 drop function ae_promo_private.catalog_check_ready_lines_v1(uuid,jsonb,jsonb);
 drop function ae_promo_private.catalog_ready_fragrances_v1(jsonb,jsonb);
 drop function ae_promo_private.catalog_ready_units_v1(jsonb,jsonb);
 drop table ae_promo_private.ready_rollback_v1;
end $restore$;
