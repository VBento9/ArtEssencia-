-- Synthetic integration fixture. Only the disposable PostgreSQL container runs this file.
begin;
do $$ begin
  if current_database() <> 'demo_local' or to_regnamespace('auth') is not null then
    raise exception 'Expected the empty local CI database';
  end if;
end $$;
create role demo_api login noinherit password :'api_password';
create role anon nologin;
create role authenticated nologin;
grant anon, authenticated to demo_api;
create schema demo;
grant usage on schema demo to authenticated;
create function demo.actor() returns uuid language sql stable as $$
 select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid
$$;
create table public.artessencia_boxes_public_v1 (
 id text primary key, title text not null, description text, image_url text,
 price numeric check (price >= 0), price_mode text, capacity integer check (capacity between 1 and 1000),
 items jsonb check (jsonb_typeof(items)='array'), active boolean not null default true,
 visible_catalog boolean not null default false, visible_shop boolean not null default false,
 updated_at timestamptz not null default now()
);
create table public.artessencia_v1_orders (
 id uuid primary key, user_id uuid not null, client_id uuid, status text, order_date date,
 due_at timestamptz, subtotal numeric, total numeric, notes text, data jsonb not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.artessencia_boxes_public_v1 enable row level security;
alter table public.artessencia_v1_orders enable row level security;
grant select on public.artessencia_boxes_public_v1 to anon;
grant select,insert,update,delete on public.artessencia_boxes_public_v1,public.artessencia_v1_orders to authenticated;
create policy demo_admin on public.artessencia_boxes_public_v1 to authenticated
 using (demo.actor()='00000000-0000-4000-8000-000000000001')
 with check (demo.actor()='00000000-0000-4000-8000-000000000001');
create policy demo_visible on public.artessencia_boxes_public_v1 for select to anon
 using (active and (visible_catalog or visible_shop));
create policy demo_orders on public.artessencia_v1_orders to authenticated
 using (user_id=demo.actor()) with check (user_id=demo.actor());
create function public.artessencia_get_online_orders_v1() returns setof public.artessencia_v1_orders
 language sql stable security invoker as $$
 select * from public.artessencia_v1_orders where user_id=demo.actor() and data->>'source'='online_store' order by created_at desc
$$;
revoke all on function public.artessencia_get_online_orders_v1() from public;
grant execute on function public.artessencia_get_online_orders_v1() to authenticated;
insert into public.artessencia_boxes_public_v1(id,title,visible_shop) values ('DEMO-OLD','Fixture',true);
insert into public.artessencia_v1_orders(id,user_id,data) values
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','{"id":"WEB-A","source":"online_store","paid":7,"total":12,"items":[]}'),
 ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','{"id":"WEB-B","source":"online_store","paid":4,"total":12,"items":[]}'),
 ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','{"id":"DEMO-M","source":"manual"}');
commit;
