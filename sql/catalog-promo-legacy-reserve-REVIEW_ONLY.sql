-- REVIEW ONLY. Not a complete migration; do not install on production.
create table ae_promo_private.legacy_catalog_reservations_v1(
 request_id uuid primary key,promo_id uuid not null references public.artessencia_promo_codes(id) on delete restrict,
 owner_id uuid not null,customer_key text not null,state text not null default 'reserved' check(state in ('reserved','transferred','released')),
 application jsonb not null,created_at timestamptz not null default now()
);
alter table ae_promo_private.legacy_catalog_reservations_v1 enable row level security;
revoke all on ae_promo_private.legacy_catalog_reservations_v1 from public,anon,authenticated,service_role;
create index on ae_promo_private.legacy_catalog_reservations_v1(promo_id,customer_key) where state='reserved';
CREATE OR REPLACE FUNCTION public.artessencia_validate_promo_code_internal_v1(p_code text, p_subtotal numeric, p_phone text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_exclude_backoffice_order_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid; v_promo public.artessencia_promo_codes%rowtype;
  v_phone_key text:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  v_email_key text:=lower(trim(coalesce(p_email,''))); v_customer_key text;
  v_usage bigint; v_customer_usage bigint; v_prior_orders bigint; v_discount numeric:=0;
begin
  select user_id into v_owner from public.store_owner where active=true order by created_at limit 1;
  if v_owner is null then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;
  select * into v_promo from public.artessencia_promo_codes where owner_id=v_owner and code=regexp_replace(upper(trim(coalesce(p_code,''))),'[^A-Z0-9_-]','','g') and active=true limit 1;
  if not found then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;
  if v_promo.starts_at is not null and now()<v_promo.starts_at then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;
  if v_promo.ends_at is not null and now()>v_promo.ends_at then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;
  if coalesce(p_subtotal,0)<v_promo.min_order then return jsonb_build_object('ok',false,'error','minimum order not met','min_order',v_promo.min_order); end if;
  if length(v_phone_key)=9 then v_phone_key:='351'||v_phone_key; end if;
  v_customer_key:=case when length(v_phone_key)>=9 then 'p:'||v_phone_key when v_email_key<>'' then 'e:'||v_email_key else null end;
  if v_promo.assigned_customer_key is not null and v_customer_key is distinct from v_promo.assigned_customer_key then return jsonb_build_object('ok',false,'error','promo assigned to another customer'); end if;

  select count(*) into v_usage from public.artessencia_promo_redemptions r where r.promo_id=v_promo.id and (
    (coalesce(r.channel,'ONLINE')='ONLINE' and exists(select 1 from public.store_orders o where o.id=r.order_id and upper(coalesce(o.status,'')) not in ('CANCELADA','CANCELADO','CANCELLED')))
    or
    (r.channel='DIRECT' and exists(select 1 from public.artessencia_v1_orders o where o.id=r.backoffice_order_id and (p_exclude_backoffice_order_id is null or o.id<>p_exclude_backoffice_order_id) and upper(coalesce(o.status,'')) not in ('CANCELADA','CANCELADO','CANCELLED')))
  );
  select v_usage+count(*) into v_usage from ae_promo_private.legacy_catalog_reservations_v1 where promo_id=v_promo.id and state='reserved';
  if v_promo.usage_limit is not null and v_usage>=v_promo.usage_limit then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;

  if v_customer_key is not null then
    select count(*) into v_customer_usage from public.artessencia_promo_redemptions r where r.promo_id=v_promo.id and r.customer_key=v_customer_key and (
      (coalesce(r.channel,'ONLINE')='ONLINE' and exists(select 1 from public.store_orders o where o.id=r.order_id and upper(coalesce(o.status,'')) not in ('CANCELADA','CANCELADO','CANCELLED')))
      or
      (r.channel='DIRECT' and exists(select 1 from public.artessencia_v1_orders o where o.id=r.backoffice_order_id and (p_exclude_backoffice_order_id is null or o.id<>p_exclude_backoffice_order_id) and upper(coalesce(o.status,'')) not in ('CANCELADA','CANCELADO','CANCELLED')))
    );
    select v_customer_usage+count(*) into v_customer_usage from ae_promo_private.legacy_catalog_reservations_v1 where promo_id=v_promo.id and customer_key=v_customer_key and state='reserved';
    if v_customer_usage>=v_promo.per_customer_limit then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;
  end if;

  if v_promo.first_purchase_only then
    if v_customer_key is null then return jsonb_build_object('ok',false,'error','customer identification required'); end if;
    select
      (select count(*) from public.store_orders o join public.store_customers c on c.id=o.customer_id where upper(coalesce(o.status,'')) not in ('CANCELADA','CANCELADO','CANCELLED')
       and ((length(v_phone_key)>=9 and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') in (v_phone_key,right(v_phone_key,9))) or (v_email_key<>'' and lower(trim(coalesce(c.email,'')))=v_email_key)))
      +
      (select count(*) from public.artessencia_v1_orders o join public.artessencia_v1_clients c on c.id=o.client_id where (p_exclude_backoffice_order_id is null or o.id<>p_exclude_backoffice_order_id)
       and upper(coalesce(o.status,'')) not in ('CANCELADA','CANCELADO','CANCELLED')
       and ((length(v_phone_key)>=9 and regexp_replace(coalesce(c.phone,''),'[^0-9]','','g') in (v_phone_key,right(v_phone_key,9))) or (v_email_key<>'' and lower(trim(coalesce(c.email,'')))=v_email_key)))
    into v_prior_orders;
    if v_prior_orders>0 then return jsonb_build_object('ok',false,'error','promo not eligible'); end if;
  end if;

  if v_promo.discount_type='PERCENT' then v_discount:=round(coalesce(p_subtotal,0)*(v_promo.discount_value/100.0),2); if v_promo.max_discount is not null then v_discount:=least(v_discount,v_promo.max_discount); end if;
  else v_discount:=least(coalesce(p_subtotal,0),v_promo.discount_value); end if;
  return jsonb_build_object('ok',true,'promo_id',v_promo.id,'code',v_promo.code,'label',v_promo.label,'discount_type',v_promo.discount_type,'discount_value',v_promo.discount_value,'discount_total',v_discount,'min_order',v_promo.min_order,'first_purchase_only',v_promo.first_purchase_only);
end $function$;
create or replace function ae_promo_private.reserve_legacy_catalog_v1(p_owner uuid,p_request uuid,p_code text,p_phone text,p_email text,p_lines jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare k text; v_key text; v_phone text; v_email text; promo public.artessencia_promo_codes%rowtype; prior ae_promo_private.legacy_catalog_reservations_v1%rowtype; line jsonb; subtotal numeric:=0; checked jsonb; snap jsonb; discount numeric;
begin
 k:=regexp_replace(upper(trim(coalesce(p_code,''))),'[^A-Z0-9_-]','','g');
 if length(k) not between 1 and 100 or p_owner is distinct from (select user_id from public.store_owner where active order by created_at limit 1) then raise exception 'PROMO_UNAVAILABLE';end if;
 if p_request is not null then
  perform 1 from public.artessencia_shop_event_requests where request_id=p_request and user_id=p_owner and status in ('new','reviewing') for update;
  if not found then raise exception 'PROMO_REQUEST_UNAVAILABLE';end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('artessencia-promo-'||k));
 if exists(select 1 from public.ae_promo_codes_v1 where user_id=p_owner and code=k) then raise exception 'PROMO_UNAVAILABLE';end if;
 select * into promo from public.artessencia_promo_codes where owner_id=p_owner and code=k for update;
 if not found or promo.first_purchase_only then raise exception 'PROMO_UNAVAILABLE';end if;
 v_phone:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');if length(v_phone)=9 then v_phone:='351'||v_phone;end if;
 v_email:=lower(trim(coalesce(p_email,'')));v_key:=case when length(v_phone)>=9 then 'p:'||v_phone when v_email<>'' then 'e:'||v_email else null end;
 if v_key is null then raise exception 'PROMO_CONTACT_REQUIRED';end if;
 if p_request is not null then
  select * into prior from ae_promo_private.legacy_catalog_reservations_v1 where request_id=p_request;
  if found then
   if prior.promo_id is distinct from promo.id or prior.owner_id is distinct from p_owner or prior.customer_key is distinct from v_key or prior.state<>'reserved' or prior.application->'requestLines' is distinct from p_lines then raise exception 'PROMO_REPLAY_CONFLICT';end if;
   return prior.application;
  end if;
 end if;
 if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'PROMO_LINES_INVALID';end if;
 if jsonb_array_length(p_lines) not between 1 and 50 then raise exception 'PROMO_LINES_INVALID';end if;
 for line in select value from jsonb_array_elements(p_lines) loop
  if line->>'price_mode' is distinct from 'fixed' or nullif(line->>'product_ref','') is null or jsonb_typeof(line->'quantity') is distinct from 'number' or jsonb_typeof(line->'unit_price') is distinct from 'number' then raise exception 'PROMO_PRICE_PENDING';end if;
  if (line->>'quantity')::numeric not between 1 and 9999 or trunc((line->>'quantity')::numeric)<>(line->>'quantity')::numeric or (line->>'unit_price')::numeric not between 0 and 100000 then raise exception 'PROMO_LINES_INVALID';end if;
  subtotal:=subtotal+round((line->>'quantity')::numeric*(line->>'unit_price')::numeric,2);
 end loop;
 checked:=public.artessencia_validate_promo_code_internal_v1(k,subtotal,p_phone,p_email,null);
 if checked->'ok' is distinct from 'true'::jsonb or checked->>'promo_id' is distinct from promo.id::text then raise exception 'PROMO_UNAVAILABLE';end if;
 discount:=(checked->>'discount_total')::numeric;
 if discount is null or discount<=0 or discount>subtotal then raise exception 'PROMO_UNAVAILABLE';end if;
 snap:=jsonb_build_object('engine','legacy','code',k,'subtotal',subtotal,'discount',discount,'total',subtotal-discount,'requestLines',p_lines,'requestId',p_request);
 if p_request is not null then insert into ae_promo_private.legacy_catalog_reservations_v1(request_id,promo_id,owner_id,customer_key,application) values(p_request,promo.id,p_owner,v_key,snap);end if;
 return snap;
end $fn$;
revoke all on function ae_promo_private.reserve_legacy_catalog_v1(uuid,uuid,text,text,text,jsonb) from public,anon,authenticated,service_role;
