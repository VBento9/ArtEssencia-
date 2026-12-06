-- Issue #320 / PR #321. Stage 1 of 2: prepare schema and explicit association.
-- No data changes; the existing reward issuance remains unchanged.
-- Do not apply in production without express approval.
begin;
set local search_path = public, pg_catalog;
-- Reject unexpected baseline rather than overwrite newer business logic.
do $preflight$
begin
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.checkout_v2(text, uuid, text, jsonb)'))) is distinct from '2e6b6bd62f17184abe7d35d57c93e755' then raise exception 'launch migration baseline mismatch: checkout_v2';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.expire_codes()'))) is distinct from '9d78c616630542e32e978e3c72313e96' then raise exception 'launch migration baseline mismatch: expire_codes';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.guard_order()'))) is distinct from 'a20ff2a711d32c6ef54bbc6de3518856' then raise exception 'launch migration baseline mismatch: guard_order';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.release_catalog_money_v1(uuid)'))) is distinct from '5bbc0c7231380a0640a6dc81420f3c34' then raise exception 'launch migration baseline mismatch: release_catalog_money_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('ae_promo_private.reserve_catalog_money_v1(uuid, uuid, text, text, jsonb)'))) is distinct from 'c7fcc804951ef40acfeb13d137c03aba' then raise exception 'launch migration baseline mismatch: reserve_catalog_money_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_claim_v1(uuid, text)'))) is distinct from '76db6920e1952d1ee21f8e6ef8716364' then raise exception 'launch migration baseline mismatch: artessencia_catalog_launch_claim_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_progress_v1(uuid, text, integer, text)'))) is distinct from 'b9b07b5c32409a3a5a133b4c3d558fff' then raise exception 'launch migration baseline mismatch: artessencia_catalog_launch_progress_v1';end if;
 if md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_stats_admin_v1()'))) is distinct from 'dedde50f3317505d46bd9bfe786a8cee' then raise exception 'launch migration baseline mismatch: artessencia_catalog_launch_stats_admin_v1';end if;
 if to_regprocedure('artessencia_private.check_public_action_rate_v1(text,text,integer,interval)') is null then raise exception 'missing rate limiter';end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and ((table_name='artessencia_catalog_launch_config' and column_name='engine_campaign_id') or (table_name='artessencia_catalog_launch_challenges' and column_name='engine_code'))) then raise exception 'launch schema already changed; inspect before applying';end if;
end $preflight$;
alter table public.artessencia_catalog_launch_config add column engine_campaign_id uuid references public.ae_promo_campaigns_v1(id) on delete restrict;
alter table public.artessencia_catalog_launch_challenges add column engine_code text unique references public.ae_promo_codes_v1(code) on delete restrict;
alter table public.artessencia_catalog_launch_challenges add constraint launch_reward_single_source check (promo_id is null or engine_code is null);

CREATE OR REPLACE FUNCTION ae_promo_private.validate_launch_config_v1(p_cfg artessencia_catalog_launch_config)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.ae_promo_campaigns_v1%rowtype; d jsonb; p jsonb; k text; v numeric; cap numeric; today date:=(now() at time zone 'Europe/Lisbon')::date;
begin
 if p_cfg.engine_campaign_id is null then raise exception 'launch campaign not configured';end if;
 select * into c from public.ae_promo_campaigns_v1 where id=p_cfg.engine_campaign_id and user_id=p_cfg.owner_id for update;
 if not found then raise exception 'launch campaign ownership conflict';end if;
 d:=c.data;
 if d->>'state' is distinct from 'active' or d->>'distribution' is distinct from 'manual' or d->'stackable' is distinct from 'false'::jsonb or d->'perCustomer' is distinct from '1'::jsonb then raise exception 'launch campaign mode conflict';end if;
 if jsonb_typeof(d->'budgetCents') is distinct from 'number' or jsonb_typeof(d->'quantity') is distinct from 'number' then raise exception 'launch campaign limits invalid';end if;
 if (d->>'budgetCents')::numeric<=0 or (d->>'quantity')::numeric not between 1 and 10000 or trunc((d->>'quantity')::numeric)<>(d->>'quantity')::numeric then raise exception 'launch campaign limits invalid';end if;
 if coalesce(d->>'start','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(d->>'end','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'launch campaign dates invalid';end if;
 if today<(d->>'start')::date or today>(d->>'end')::date then raise exception 'launch campaign dates invalid';end if;
 if p_cfg.validity_days not between 1 and 365 or (d->>'end')::date < ((now()+make_interval(days=>p_cfg.validity_days)) at time zone 'Europe/Lisbon')::date then raise exception 'launch campaign validity conflict';end if;
 if p_cfg.discount_value<=0 or p_cfg.discount_value='NaN'::numeric or p_cfg.min_order<0 or p_cfg.min_order='NaN'::numeric or (p_cfg.max_discount is not null and (p_cfg.max_discount<=0 or p_cfg.max_discount='NaN'::numeric)) then raise exception 'launch campaign discount invalid';end if;
 if p_cfg.discount_type='FIXED' then k:='fixed';cap:=least(round(p_cfg.discount_value*100),coalesce(round(p_cfg.max_discount*100),round(p_cfg.discount_value*100)));
 elsif p_cfg.discount_type='PERCENT' and p_cfg.discount_value<=100 and p_cfg.max_discount>0 then k:='percent';cap:=round(p_cfg.max_discount*100);
 else raise exception 'launch campaign discount cap required';end if;
 v:=round(p_cfg.discount_value*100);
 if cap<=0 or v<=0 then raise exception 'launch campaign discount invalid';end if;
 if jsonb_typeof(d->'prizes') is distinct from 'array' then raise exception 'launch campaign prize conflict';end if;
 if jsonb_array_length(d->'prizes')<>1 then raise exception 'launch campaign prize conflict';end if;
 p:=d->'prizes'->0;
 if p->>'kind' is distinct from k or jsonb_typeof(p->'value') is distinct from 'number' or jsonb_typeof(p->'costCents') is distinct from 'number' or jsonb_typeof(p->'quantity') is distinct from 'number' or jsonb_typeof(d->'minimumCents') is distinct from 'number' then raise exception 'launch campaign prize conflict';end if;
 if (p->>'value')::numeric is distinct from v or (p->>'costCents')::numeric<>0 or (p->>'quantity')::numeric not between 1 and 10000 or trunc((p->>'quantity')::numeric)<>(p->>'quantity')::numeric or (d->>'minimumCents')::numeric is distinct from round(p_cfg.min_order*100) then raise exception 'launch campaign prize conflict';end if;
 if cap>(d->>'budgetCents')::numeric then raise exception 'launch campaign budget insufficient';end if;
 if exists(select 1 from public.ae_promo_codes_v1 where campaign_id=c.id and prize->>'rewardSource' is distinct from 'catalog_launch') then raise exception 'launch campaign must be dedicated';end if;
end $function$
;
revoke all on function ae_promo_private.validate_launch_config_v1(public.artessencia_catalog_launch_config) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION ae_promo_private.guard_launch_config_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' then
  if old.engine_campaign_id is not null and new.engine_campaign_id is distinct from old.engine_campaign_id and exists(select 1 from public.ae_promo_codes_v1 where user_id=old.owner_id and campaign_id=old.engine_campaign_id and prize->>'rewardSource'='catalog_launch') then raise exception 'launch campaign history protected';end if;
  if (new.engine_campaign_id,new.enabled,new.discount_type,new.discount_value,new.max_discount,new.min_order,new.validity_days) is not distinct from (old.engine_campaign_id,old.enabled,old.discount_type,old.discount_value,old.max_discount,old.min_order,old.validity_days) then return new;end if;
  if not new.enabled and new.engine_campaign_id is not distinct from old.engine_campaign_id then return new;end if;
 end if;
 if new.enabled or new.engine_campaign_id is not null then perform ae_promo_private.validate_launch_config_v1(new);end if;
 return new;
end $function$
;
revoke all on function ae_promo_private.guard_launch_config_v1() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.artessencia_catalog_launch_link_campaign_admin_v1(p_campaign_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a uuid:=auth.uid();
begin
 if a is null or not public.artessencia_is_owner_v1() then raise exception 'not authorized';end if;
 if not exists(select 1 from public.ae_promo_campaigns_v1 where id=p_campaign_id and user_id=a) then raise exception 'campaign not found';end if;
 insert into public.artessencia_catalog_launch_config(owner_id,engine_campaign_id) values(a,p_campaign_id)
 on conflict(owner_id) do update set engine_campaign_id=excluded.engine_campaign_id,updated_at=now();
 return jsonb_build_object('ok',true,'campaign_id',p_campaign_id);
end $function$
;
revoke all on function public.artessencia_catalog_launch_link_campaign_admin_v1(uuid) from public,anon,authenticated;
grant execute on function public.artessencia_catalog_launch_link_campaign_admin_v1(uuid) to authenticated,service_role;


create trigger ae_launch_config_guard_v1 before insert or update on public.artessencia_catalog_launch_config for each row execute function ae_promo_private.guard_launch_config_v1();
commit;
