-- REVIEW ONLY. Load after candidate reservation, RPC integration and quote-response SQL.
-- Fixed-window counters shared by quote and submit. Failed attempts commit as JSON errors,
-- while a failed order/reservation is rolled back in an inner exception block.
create table ae_promo_private.catalog_promo_attempts_v1 (
 bucket text not null, window_start timestamptz not null, attempts integer not null check(attempts>0),
 primary key(bucket,window_start)
);
alter table ae_promo_private.catalog_promo_attempts_v1 enable row level security;
revoke all on ae_promo_private.catalog_promo_attempts_v1 from public,anon,authenticated,service_role;

create or replace function ae_promo_private.catalog_promo_allow_v1(p_phone text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare w timestamptz:=date_bin(interval '10 minutes',clock_timestamp(),'2000-01-01 00:00:00+00'::timestamptz); n int; k text; phone text;
begin
 -- Serialize the global bucket first; no dependence on client-supplied IP headers.
 insert into ae_promo_private.catalog_promo_attempts_v1 as a values('global',w,1)
 on conflict(bucket,window_start) do update set attempts=least(a.attempts+1,121) returning attempts into n;
 if n>120 then return false;end if;
 delete from ae_promo_private.catalog_promo_attempts_v1 where window_start<w-interval '24 hours';
 phone:=regexp_replace(coalesce(left(p_phone,64),''),'[^0-9]','','g');
 if left(phone,2)='00' then phone:=substr(phone,3);end if;
 if length(phone)=9 then phone:='351'||phone;end if;
 if length(phone) not between 9 and 15 then return false;end if;
 k:='phone:'||encode(sha256(convert_to(phone,'UTF8')),'hex');
 insert into ae_promo_private.catalog_promo_attempts_v1 as a values(k,w,1)
 on conflict(bucket,window_start) do update set attempts=least(a.attempts+1,11) returning attempts into n;
 return n<=10;
end $$;
revoke all on function ae_promo_private.catalog_promo_allow_v1(text) from public,anon,authenticated,service_role;

-- Move the old entry point into private schema. Old public clients retain UUID response
-- for ordinary orders, but cannot bypass promotional wrappers by adding a code.
alter function public.catalog_submit_order_v2(jsonb) set schema ae_promo_private;
alter function ae_promo_private.catalog_submit_order_v2(jsonb) rename to catalog_submit_order_core_v2;
revoke all on function ae_promo_private.catalog_submit_order_core_v2(jsonb) from public,anon,authenticated,service_role;
create function public.catalog_submit_order_v2(p_payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if coalesce(btrim(p_payload->>'promo_code'),'')<>'' then raise exception 'Utiliza a validação promocional do Catálogo';end if;
 return ae_promo_private.catalog_submit_order_core_v2(p_payload);
end $$;
revoke all on function public.catalog_submit_order_v2(jsonb) from public,authenticated;
grant execute on function public.catalog_submit_order_v2(jsonb) to anon,service_role;

alter function public.catalog_quote_promo_v1(jsonb) set schema ae_promo_private;
alter function ae_promo_private.catalog_quote_promo_v1(jsonb) rename to catalog_quote_core_v1;
revoke all on function ae_promo_private.catalog_quote_core_v1(jsonb) from public,anon,authenticated,service_role;
create or replace function ae_promo_private.submit_promo_core_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_promotion jsonb; v_code text; v_owner uuid;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_payload->'promo_code') is distinct from 'string' then raise exception 'Código promocional indisponível para esta encomenda';end if;
 v_code:=upper(btrim(p_payload->>'promo_code'));
 if length(v_code) not between 1 and 100 then raise exception 'Código promocional indisponível para esta encomenda';end if;
 select user_id into v_owner from public.store_owner where active is true order by created_at limit 1;
 v_id:=ae_promo_private.catalog_submit_order_core_v2(p_payload);
 select personalization->'catalogPromotion' into v_promotion from public.artessencia_shop_event_requests where user_id=v_owner and request_id=v_id and personalization->>'client_request_id'=p_payload->>'client_request_id';
 if v_promotion->>'code' is distinct from v_code then raise exception 'Código promocional indisponível para esta encomenda';end if;
 -- Expected monetary quote must match if supplied; mismatch rolls back submission and reservation.
 if jsonb_typeof(p_payload->'expected_discount') is distinct from 'number' or p_payload->'expected_discount' is distinct from v_promotion->'discount' then raise exception 'O desconto foi alterado. Valida novamente o código.';end if;
 if (p_payload->'expected_benefit') is distinct from (v_promotion->'benefit') then raise exception 'O desconto foi alterado. Valida novamente o código.';end if;
 return jsonb_build_object('request_id',v_id,'promotion',jsonb_build_object('code',v_code,'subtotal',v_promotion->'subtotal','discount',v_promotion->'discount','total',v_promotion->'total')||jsonb_strip_nulls(jsonb_build_object('benefit',v_promotion->'benefit')));
end $$;

revoke all on function ae_promo_private.submit_promo_core_v1(jsonb) from public,anon,authenticated,service_role;
create or replace function public.catalog_quote_promo_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not ae_promo_private.catalog_promo_allow_v1(p_payload->>'phone') then return jsonb_build_object('error','PROMO_RATE_LIMIT');end if;
 begin
  return ae_promo_private.catalog_quote_core_v1(p_payload);
 exception when sqlstate 'P0001' then return jsonb_build_object('error','PROMO_REJECTED');
 end;
end $$;
create or replace function public.catalog_submit_promo_order_v1(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not ae_promo_private.catalog_promo_allow_v1(p_payload->>'phone') then return jsonb_build_object('error','PROMO_RATE_LIMIT');end if;
 begin
  return ae_promo_private.submit_promo_core_v1(p_payload);
 exception when sqlstate 'P0001' then
  return jsonb_build_object('error',case when sqlerrm='O desconto foi alterado. Valida novamente o código.' then 'PROMO_CHANGED' else 'PROMO_REJECTED' end);
 end;
end $$;
-- Keep public promotion entry points closed until tests and release approval.
revoke all on function public.catalog_quote_promo_v1(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.catalog_submit_promo_order_v1(jsonb) from public,anon,authenticated,service_role;
