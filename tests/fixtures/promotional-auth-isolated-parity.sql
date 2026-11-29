-- ISOLATED TEST FIXTURE ONLY: thqhyetvxledlgjdtmzp.
-- Never apply to the principal project. No user is provisioned here.
-- Only authenticated owners whose server-managed app_metadata.artessencia_promo_test is true can access their own business rows.
do $$begin
 if to_regclass('public.artessencia_v1_clients') is not null or to_regclass('public.artessencia_v1_sales') is not null or has_table_privilege('authenticated','public.artessencia_v1_orders','SELECT') then raise exception 'NOT_EXPECTED_ISOLATED_SCHEMA';end if;
end$$;
create table public.artessencia_v1_clients(id uuid primary key,user_id uuid not null,name text not null default '',phone text,email text,notes text,data jsonb not null default '{}',created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create table public.artessencia_v1_sales(id uuid primary key default gen_random_uuid(),user_id uuid not null,data jsonb not null default '{}',created_at timestamptz not null default now(),updated_at timestamptz not null default now());
alter table public.artessencia_v1_clients enable row level security;
alter table public.artessencia_v1_sales enable row level security;
alter table public.artessencia_v1_products add column name text not null default '',add column category text,add column price numeric(12,2) not null default 0,add column cost numeric(12,2) not null default 0,add column active boolean not null default true,add column created_at timestamptz not null default now();
alter table public.artessencia_v1_quotes add column client_id uuid,add column quote_date date,add column subtotal numeric(12,2) not null default 0,add column total numeric(12,2) not null default 0,add column notes text,add column created_at timestamptz not null default now(),add column updated_at timestamptz not null default now();
do $$
declare t text; condition text := 'user_id = (select auth.uid()) and coalesce((select auth.jwt())->''app_metadata''->>''artessencia_promo_test'',''false'') = ''true''';
begin
 foreach t in array array['artessencia_v1_clients','artessencia_v1_sales','artessencia_v1_orders','artessencia_v1_products','artessencia_v1_quotes','artessencia_v1_state'] loop
  execute format('revoke all on public.%I from anon',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy promo_isolated_test_owner_all on public.%I for all to authenticated using (%s) with check (%s)',t,condition,condition);
 end loop;
end$$;
