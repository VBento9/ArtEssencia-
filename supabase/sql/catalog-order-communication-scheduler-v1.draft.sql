-- Install only after review. A scheduler tick is inert by default.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create table ae_promo_private.catalog_communication_scheduler_v1 (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 project_ref text not null check(project_ref ~ '^[a-z0-9]{20}$'),
 updated_at timestamptz not null default now()
);
alter table ae_promo_private.catalog_communication_scheduler_v1 enable row level security;
revoke all on ae_promo_private.catalog_communication_scheduler_v1 from public,anon,authenticated;

create function ae_promo_private.catalog_communication_tick_v1() returns text
language plpgsql security definer set search_path='' as $$
declare cfg ae_promo_private.catalog_communication_scheduler_v1%rowtype;
 worker_secret text; gateway_jwt text; n bigint;
begin
 select * into cfg from ae_promo_private.catalog_communication_scheduler_v1 where singleton;
 if not found or not cfg.enabled then return 'disabled';end if;
 -- The URL is derived from the explicit project reference, not a configurable remote URL.
 -- An inactive queue does not generate network requests.
 if not exists(select 1 from ae_promo_private.catalog_receipt_queue_v1 q
 where (q.kind='receipt' or exists(select 1 from ae_promo_private.catalog_receipt_queue_v1 prev where prev.request_id=q.request_id and prev.kind='receipt' and prev.status in ('sent','review')))
 and ((q.status in ('pending','retry') and q.next_attempt_at<=now()) or (q.status='processing' and q.lease_until<=now()))) then return 'idle';end if;
 select decrypted_secret into worker_secret from vault.decrypted_secrets where name='artessencia_catalog_communication_worker_v1' limit 1;
 -- The project anon JWT authenticates at the gateway; the worker checks its own credential.
 select decrypted_secret into gateway_jwt from vault.decrypted_secrets where name='artessencia_catalog_gateway_anon_jwt_v1' limit 1;
 if gateway_jwt is null or gateway_jwt = '' then return 'missing_configuration';end if;
 if worker_secret is null or length(worker_secret)<32 then return 'missing_configuration';end if;
 select net.http_post(
 url:='https://'||cfg.project_ref||'.supabase.co/functions/v1/artessencia-catalog-receipt-worker',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||gateway_jwt,'X-ArtEssencia-Worker-Secret',worker_secret),
 body:='{}'::jsonb,timeout_milliseconds:=55000) into n;
 return case when n is null then 'not_queued' else 'queued' end;
end $$;
revoke all on function ae_promo_private.catalog_communication_tick_v1() from public,anon,authenticated;
-- No cron job, project config, secret or network request is created by this migration.
-- Activation is a separate, explicitly authorized operation; use cron.schedule with
-- job name 'artessencia-catalog-communication-v1', schedule '* * * * *',
-- command 'select ae_promo_private.catalog_communication_tick_v1()'.
