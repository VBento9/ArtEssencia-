-- TEST ONLY: isolated project thqhyetvxledlgjdtmzp. Never apply in production.
-- Transactional rehearsal, not a browser login or persistent schema migration.
begin;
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
declare t text; condition text := 'user_id = (select auth.uid()) and user_id in (''71ad2861-3d5a-4e4a-8218-000000000031''::uuid,''71ad2861-3d5a-4e4a-8218-000000000032''::uuid)';
begin
 foreach t in array array['artessencia_v1_clients','artessencia_v1_sales','artessencia_v1_orders','artessencia_v1_products','artessencia_v1_quotes','artessencia_v1_state'] loop
  execute format('revoke all on public.%I from anon',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('create policy promo_fixture_owner_all on public.%I for all to authenticated using (%s) with check (%s)',t,condition,condition);
 end loop;
end$$;
insert into auth.users(id,email) values('71ad2861-3d5a-4e4a-8218-000000000031','parity-a@example.invalid'),('71ad2861-3d5a-4e4a-8218-000000000032','parity-b@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','71ad2861-3d5a-4e4a-8218-000000000031',true);
do $$
declare u uuid:=auth.uid(); rid uuid:='71ad2861-3d5a-4e4a-8218-000000000033'; t text; n bigint; campaign jsonb; v_code text; result jsonb;
begin
 insert into public.artessencia_v1_clients(id,user_id,name,data) values(rid,u,'SYNTHETIC','{"id":"CLIENT-FIX"}');
 insert into public.artessencia_v1_products(id,user_id,name,price,cost,data) values(rid,u,'SYNTHETIC',10,3,'{"code":"TEST-VELA","name":"SYNTHETIC","price":10,"cost":3}');
 insert into public.artessencia_v1_quotes(id,user_id,client_id,status,subtotal,total,data) values(rid,u,rid,'Rascunho',20,20,'{"id":"QUOTE-FIX"}');
 insert into public.artessencia_v1_sales(id,user_id,data) values(rid,u,'{"id":"SALE-FIX"}');
 insert into public.artessencia_v1_state(user_id,data,revision,device_id,app_version) values(u,'{"productionRuns":[]}',1,'FIXTURE-A','1.9.205');
 campaign:=public.artessencia_promo_manage_v1('create','{"data":{"name":"PARITY FIXTURE","prefix":"PARFIX","start":"2020-01-01","end":"2099-01-01","state":"active","budgetCents":10000,"minimumCents":0,"quantity":1,"perCustomer":1,"prizes":[{"kind":"percent","label":"10% TEST","value":1000,"quantity":1,"costCents":0}]}}');
 v_code:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',campaign->>'id','quantity',1))->0->>'code';
 result:=public.artessencia_create_promo_order_v1(v_code,jsonb_build_object('id','PARITY-ORDER','_rid',rid,'source','manual','status','Pedido','created','2026-11-29','delivery','2026-12-01','client','SYNTHETIC','contact','900000001','items',jsonb_build_array(jsonb_build_object('code','TEST-VELA','name','SYNTHETIC','qty',2,'price',10,'cost',3)),'subtotal',20,'total',20,'paid',0,'discountTotal',0,'promoCode',''));
 if (result#>>'{order,total}')::numeric is distinct from 18 then raise exception 'WRONG_TOTAL';end if;
 perform set_config('ae_test.parity_code',v_code,true);
 foreach t in array array['artessencia_v1_clients','artessencia_v1_sales','artessencia_v1_orders','artessencia_v1_products','artessencia_v1_quotes','artessencia_v1_state'] loop
  execute format('select count(*) from public.%I where user_id=$1',t) into n using u;
  if n<>1 then raise exception 'OWNER_READ_FAILED %',t;end if;
 end loop;
 update public.artessencia_v1_state set revision=2,device_id='FIXTURE-A' where user_id=u and revision=1;
 if not found then raise exception 'STATE_UPDATE_FAILED';end if;
 update public.artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id=rid;
 if not found or (select pc.state from public.ae_promo_codes_v1 pc where pc.code=v_code) is distinct from 'used' then raise exception 'PAYMENT_FAILED';end if;
end$$;
select set_config('request.jwt.claim.sub','71ad2861-3d5a-4e4a-8218-000000000032',true);
do $$
declare t text;n bigint;owner_a uuid:='71ad2861-3d5a-4e4a-8218-000000000031';
begin
 foreach t in array array['artessencia_v1_clients','artessencia_v1_sales','artessencia_v1_orders','artessencia_v1_products','artessencia_v1_quotes','artessencia_v1_state'] loop
  execute format('select count(*) from public.%I where user_id=$1',t) into n using owner_a;
  if n<>0 then raise exception 'CROSS_OWNER_READ %',t;end if;
  execute format('update public.%I set data=data where user_id=$1',t) using owner_a;
  get diagnostics n=row_count;
  if n<>0 then raise exception 'CROSS_OWNER_WRITE %',t;end if;
 end loop;
 if exists(select 1 from public.ae_promo_codes_v1 where code=current_setting('ae_test.parity_code')) then raise exception 'CROSS_OWNER_CODE';end if;
end$$;
select set_config('request.jwt.claim.sub','71ad2861-3d5a-4e4a-8218-000000000031',true);
do $$begin
 if (select revision from public.artessencia_v1_state where user_id=auth.uid()) is distinct from 2::bigint then raise exception 'REVISION_NOT_VISIBLE';end if;
 if (select state from public.ae_promo_codes_v1 where code=current_setting('ae_test.parity_code')) is distinct from 'used' then raise exception 'CONSUMPTION_NOT_VISIBLE';end if;
end$$;
reset role;
select 'PASS: minimum relational parity, six owner reads, six cross-owner read/write blocks, revision and payment visible under authenticated role' as result;
rollback;
