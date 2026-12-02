-- TEST ONLY: minimal synthetic legacy schema; run inside BEGIN/ROLLBACK on isolated project.
create table public.store_owner(user_id uuid,active boolean,created_at timestamptz default now());
create table public.store_customers(id uuid primary key,phone text,email text);
create table public.store_orders(id uuid primary key,customer_id uuid,status text);
create table public.artessencia_promo_codes(id uuid primary key default gen_random_uuid(),owner_id uuid not null,code text not null,active boolean default true,starts_at timestamptz,ends_at timestamptz,min_order numeric default 0,assigned_customer_key text,usage_limit integer,per_customer_limit integer default 1,first_purchase_only boolean default false,discount_type text,discount_value numeric,max_discount numeric,label text,unique(owner_id,code));
create table public.artessencia_promo_redemptions(id uuid primary key default gen_random_uuid(),promo_id uuid references public.artessencia_promo_codes(id),channel text,order_id uuid,backoffice_order_id uuid,customer_key text);

-- LOAD CANDIDATE SQL HERE
insert into auth.users(id,email) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321','legacy-fixture@example.invalid');
insert into public.store_owner(user_id,active) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
insert into public.artessencia_shop_event_requests(user_id,request_id,status,created_at) values
('f55e71c0-6c2a-4f4e-9af0-224f81e87321','f55e71c0-6c2a-4f4e-9af0-224f81e87322','new',now()),
('f55e71c0-6c2a-4f4e-9af0-224f81e87321','f55e71c0-6c2a-4f4e-9af0-224f81e87323','new',now());
insert into public.artessencia_promo_codes(owner_id,code,discount_type,discount_value,usage_limit,assigned_customer_key,label) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321','SYNTH-LEGACY','FIXED',3,1,'p:351910000001','Synthetic');
do $test$
declare u uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87321'; req uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87322'; other uuid:='f55e71c0-6c2a-4f4e-9af0-224f81e87323'; lines jsonb:='[{"product_ref":"CANDLE","quantity":2,"price_mode":"fixed","unit_price":10}]'; snap jsonb; denied boolean;
begin
 snap:=ae_promo_private.reserve_legacy_catalog_v1(u,null,'SYNTH-LEGACY','910000001','',lines);
 if snap->'discount' is distinct from '3'::jsonb or exists(select 1 from ae_promo_private.legacy_catalog_reservations_v1) then raise exception 'QUOTE_MUTATION';end if;
 denied:=false;begin perform ae_promo_private.reserve_legacy_catalog_v1(u,req,'SYNTH-LEGACY','910000002','',lines);exception when others then if sqlerrm='PROMO_UNAVAILABLE' then denied:=true;else raise;end if;end;if not denied then raise exception 'WRONG_CUSTOMER_ACCEPTED';end if;
 snap:=ae_promo_private.reserve_legacy_catalog_v1(u,req,'SYNTH-LEGACY','910000001','',lines);
 if snap->'total' is distinct from '17'::jsonb then raise exception 'WRONG_TOTAL';end if;
 if ae_promo_private.reserve_legacy_catalog_v1(u,req,'SYNTH-LEGACY','+351910000001','',lines) is distinct from snap then raise exception 'REPLAY';end if;
 if public.artessencia_validate_promo_code_internal_v1('SYNTH-LEGACY',20,'910000001','',null)->'ok' is distinct from 'false'::jsonb then raise exception 'DIRECT_BYPASS';end if;
 denied:=false;begin perform ae_promo_private.reserve_legacy_catalog_v1(u,other,'SYNTH-LEGACY','910000001','',lines);exception when others then if sqlerrm='PROMO_UNAVAILABLE' then denied:=true;else raise;end if;end;if not denied then raise exception 'DUPLICATE';end if;
 denied:=false;begin perform ae_promo_private.reserve_legacy_catalog_v1(u,req,'SYNTH-LEGACY','910000001','',jsonb_set(lines,'{0,quantity}','3'));exception when others then if sqlerrm='PROMO_REPLAY_CONFLICT' then denied:=true;else raise;end if;end;if not denied then raise exception 'ALTERED_REPLAY';end if;
 if has_table_privilege('anon','ae_promo_private.legacy_catalog_reservations_v1','select') or has_function_privilege('anon','ae_promo_private.reserve_legacy_catalog_v1(uuid,uuid,text,text,text,jsonb)','execute') or has_function_privilege('authenticated','ae_promo_private.reserve_legacy_catalog_v1(uuid,uuid,text,text,text,jsonb)','execute') then raise exception 'GRANTS';end if;
end $test$;
select 'PASS: legacy quote, assigned customer, discount, replay, direct validator block, duplicate reservation, altered replay, private grants' as result;