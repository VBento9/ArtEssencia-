do $$
declare u uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87321'; req uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87322'; other uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87323'; ord uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87324'; k text; k2 text; app jsonb; res jsonb; denied boolean; lines jsonb;
begin
 select code,application into strict k,app from public.ae_promo_codes_v1 where user_id=u and application->>'requestId'=req::text;
 select code into strict k2 from public.ae_promo_codes_v1 where user_id=u and code<>k;
 lines:=app->'requestLines';
 denied:=false;begin perform ae_promo_private.transfer_catalog_money_v1(req,ord);exception when others then if sqlerrm='PROMO_ORDER_LINK_INVALID' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'UNLINKED_ORDER_ACCEPTED';end if;
 update public.artessencia_v1_orders set status='Confirmada',data=data||jsonb_build_object('source','catalog_contact','sourceCatalogRequestId',req::text) where id=ord;
 denied:=false;begin update public.artessencia_v1_orders set data=jsonb_set(data,'{items,0,qty}','3') where id=ord;perform ae_promo_private.transfer_catalog_money_v1(req,ord);exception when others then if sqlerrm='PROMO_ORDER_LINES_CHANGED' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'CHANGED_LINES_ACCEPTED';end if;
 res:=ae_promo_private.transfer_catalog_money_v1(req,ord);
 if (res->>'total')::numeric is distinct from 18 or (select total from public.artessencia_v1_orders where id=ord) is distinct from 18 or (select redemption_order_id from public.ae_promo_codes_v1 where code=k) is distinct from ord::text then raise exception 'TRANSFER_WRONG';end if;
 update public.artessencia_shop_event_requests set status='converted' where request_id=req;
 if ae_promo_private.transfer_catalog_money_v1(req,ord) is distinct from res then raise exception 'TRANSFER_REPLAY_FAILED';end if;
 if (select count(*) from public.ae_promo_events_v1 where code=k and action='catalog_transferred')<>1 then raise exception 'DUPLICATE_TRANSFER';end if;
 update public.artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id=ord;
 if (select state from public.ae_promo_codes_v1 where code=k) is distinct from 'used' then raise exception 'PAYMENT_NOT_CONSUMED';end if;
 denied:=false;begin perform ae_promo_private.reserve_catalog_money_v1(u,other,k,'910000002',lines);exception when others then if sqlerrm='PROMO_UNAVAILABLE' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'USED_CODE_REUSED';end if;
 perform ae_promo_private.reserve_catalog_money_v1(u,other,k2,'910000002',lines);
 if not ae_promo_private.release_catalog_money_v1(other) then raise exception 'RELEASE_FAILED';end if;
 if (select state from public.ae_promo_codes_v1 where code=k2) is distinct from 'generated' or (select application from public.ae_promo_codes_v1 where code=k2) is not null then raise exception 'RELEASE_WRONG_STATE';end if;
 if ae_promo_private.release_catalog_money_v1(other) then raise exception 'RELEASE_NOT_IDEMPOTENT';end if;
 perform ae_promo_private.reserve_catalog_money_v1(u,other,k2,'910000002',lines);
 update public.ae_promo_codes_v1 set expires=(now() at time zone 'Europe/Lisbon')::date-1 where code=k2;
 -- Separate volatile call from state observation: SQL expression evaluation order is not guaranteed.
 if not ae_promo_private.release_catalog_money_v1(other) then raise exception 'EXPIRED_RELEASE_FAILED';end if;
 if (select state from public.ae_promo_codes_v1 where code=k2) is distinct from 'expired' then raise exception 'EXPIRED_RELEASE_WRONG';end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) x(role_name) where has_function_privilege(x.role_name,'ae_promo_private.transfer_catalog_money_v1(uuid,uuid)','EXECUTE') or has_function_privilege(x.role_name,'ae_promo_private.release_catalog_money_v1(uuid)','EXECUTE')) then raise exception 'PUBLIC_EXECUTION';end if;
end $$;
select 'PASS: transfer, link/line integrity, replay, payment, reuse block, release, expired release, private grants' as result;