-- Só retirar numa transação sem reservas ou histórico dependente.
do $restore$
begin
 if exists(select from public.artessencia_v1_orders
     where jsonb_path_exists(data,'$.items[*] ? (@.fulfillment == "ready")'))
    or exists(select from public.artessencia_v1_state
     where jsonb_path_exists(data,'$.productionRuns[*].readyIssueV1'))
 then raise exception 'REVIEW_RESERVATIONS_BEFORE_ROLLBACK';end if;
 drop trigger ready_reservations_guard on public.artessencia_v1_orders;
 drop trigger ready_reservations_stock on public.artessencia_v1_state;
 drop index public.ready_reservation_token_idx;
 drop function public.artessencia_reserve_ready_v1(uuid,jsonb);
 drop function public.artessencia_ready_action_v1(uuid,uuid,text,numeric,text,numeric,text);
 drop function public.artessencia_ready_order_result_v1(uuid);
 drop function public.artessencia_ready_options_v1();
 drop function ae_promo_private.ready_guard_v1();
 drop function ae_promo_private.ready_options_v1(uuid,jsonb,boolean);
end $restore$;
