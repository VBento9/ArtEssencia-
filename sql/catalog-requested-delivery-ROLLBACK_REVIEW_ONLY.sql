-- Restore the previous completion-only contract with the previous catalogue.
-- Existing requests, including their recorded preferences, are untouched.
begin;
set local lock_timeout='5s';
drop trigger ae_catalog_requested_delivery_v1 on public.artessencia_shop_event_requests;
drop function ae_promo_private.catalog_requested_delivery_v1();
create or replace function ae_promo_private.catalog_capacity_delivery_compat_v1(p_payload jsonb,p_total integer,p_today date)
returns date language plpgsql immutable security invoker set search_path=pg_catalog
as $$
declare v_delivery date; v_delivery_text text; v_days integer;
begin
 if p_payload ? 'capacity_mode' then
  if p_payload->>'capacity_mode' is distinct from 'completion_v1' then raise exception 'Modo de capacidade inválido';end if;
  if coalesce(p_payload->>'delivery_date','')<>'' then raise exception 'A data de entrega é acordada pela ArtEssencia';end if;
  return null;
 end if;
 v_delivery_text:=coalesce(p_payload->>'delivery_date','');
 if v_delivery_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Indica a data pretendida de entrega'; end if;
 begin v_delivery:=v_delivery_text::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Data pretendida inválida'; end;
 v_days:=case when p_total<=4 then 2 when p_total<=10 then 6 else 7 end;
 if v_delivery<p_today+v_days then raise exception 'A data pretendida não respeita a antecedência mínima da encomenda (% artigos: % dias)',p_total,v_days;end if;
 return v_delivery;
end $$;
commit;
