-- Diagnostic only; no updates, deletes, DDL, credential or customer data.
-- Execute with the explicitly selected project connection. Never use as authorization.
with baseline as (
 select count(*) filter(where expected=actual) matched,count(*) total
 from (values
 ('ae_promo_private.checkout_v2(text, uuid, text, jsonb)','2e6b6bd62f17184abe7d35d57c93e755',md5(pg_get_functiondef(to_regprocedure('ae_promo_private.checkout_v2(text, uuid, text, jsonb)')))),
 ('ae_promo_private.expire_codes()','9d78c616630542e32e978e3c72313e96',md5(pg_get_functiondef(to_regprocedure('ae_promo_private.expire_codes()')))),
 ('ae_promo_private.guard_order()','a20ff2a711d32c6ef54bbc6de3518856',md5(pg_get_functiondef(to_regprocedure('ae_promo_private.guard_order()')))),
 ('ae_promo_private.release_catalog_money_v1(uuid)','5bbc0c7231380a0640a6dc81420f3c34',md5(pg_get_functiondef(to_regprocedure('ae_promo_private.release_catalog_money_v1(uuid)')))),
 ('ae_promo_private.reserve_catalog_money_v1(uuid, uuid, text, text, jsonb)','c7fcc804951ef40acfeb13d137c03aba',md5(pg_get_functiondef(to_regprocedure('ae_promo_private.reserve_catalog_money_v1(uuid, uuid, text, text, jsonb)')))),
 ('public.artessencia_catalog_launch_claim_v1(uuid, text)','76db6920e1952d1ee21f8e6ef8716364',md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_claim_v1(uuid, text)')))),
 ('public.artessencia_catalog_launch_progress_v1(uuid, text, integer, text)','b9b07b5c32409a3a5a133b4c3d558fff',md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_progress_v1(uuid, text, integer, text)')))),
 ('public.artessencia_catalog_launch_stats_admin_v1()','dedde50f3317505d46bd9bfe786a8cee',md5(pg_get_functiondef(to_regprocedure('public.artessencia_catalog_launch_stats_admin_v1()'))))
 ) x(fn,expected,actual)
), schema_state as (
 select exists(select 1 from information_schema.columns where table_schema='public' and table_name='artessencia_catalog_launch_config' and column_name='engine_campaign_id') stage1_config,
 exists(select 1 from information_schema.columns where table_schema='public' and table_name='artessencia_catalog_launch_challenges' and column_name='engine_code') stage1_challenges
), configs as (
 select count(*) filter(where enabled) active_launches,
 count(*) filter(where enabled and to_jsonb(c)->>'engine_campaign_id' is null) unlinked_active,
 count(*) filter(where to_jsonb(c)->>'engine_campaign_id' is not null) linked_configs
 from public.artessencia_catalog_launch_config c
), codes as (
 select count(*) filter(where prize->>'rewardSource'='catalog_launch') issued,
 count(*) filter(where prize->>'rewardSource'='catalog_launch' and state in ('reserved','used')) protected
 from public.ae_promo_codes_v1
), challenges as (
 select count(*) filter(where to_jsonb(c)->>'engine_code' is not null) linked
 from public.artessencia_catalog_launch_challenges c
), events as (
 select count(*) as recorded from public.ae_promo_events_v1 e
 where e.details->>'source'='catalog_launch' or exists(select 1 from public.ae_promo_codes_v1 c where c.code=e.code and c.prize->>'rewardSource'='catalog_launch')
)
select matched,total,stage1_config,stage1_challenges,active_launches,unlinked_active,linked_configs,issued,protected,linked,recorded,
case when stage1_config<>stage1_challenges then 'STOP_PARTIAL_SCHEMA'
 when not stage1_config and matched=total then 'BASELINE_MATCH'
 when not stage1_config then 'STOP_BASELINE_DRIFT'
 when issued>0 or linked>0 or recorded>0 then 'FORWARD_FIX_ONLY_PRESERVE_REWARDS'
 when linked_configs>0 then 'STOP_ASSOCIATION_REVIEW'
 when matched=total then 'PREPARATION_ONLY_REVIEW'
 else 'CUTOVER_OR_DRIFT_REVIEW' end recovery_status
from baseline cross join schema_state cross join configs cross join codes cross join challenges cross join events;
