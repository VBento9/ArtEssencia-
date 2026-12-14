-- Run ONLY against an isolated database. Temporary table, no copied rows.
begin;
create temporary table ae_revision_fixture (like public.artessencia_v1_products including defaults) on commit drop;
create function pg_temp.ae_product_revision_guard() returns trigger language plpgsql security invoker set search_path = pg_catalog as $guard$
begin
  if tg_op = 'INSERT' then
    if new.updated_at is null then new.updated_at := clock_timestamp(); end if;
  elsif old.updated_at is null then
    if new.updated_at is null then new.updated_at := clock_timestamp(); end if;
  elsif new.updated_at is null or new.updated_at <= old.updated_at then
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  if not isfinite(new.updated_at) then raise exception 'Product revision must be finite'; end if;
  return new;
end;
$guard$;
create trigger ae_revision_guard before insert or update on ae_revision_fixture for each row execute function pg_temp.ae_product_revision_guard();
do $test$
declare r0 timestamptz; r1 timestamptz; r2 timestamptz; r3 timestamptz; r4 timestamptz; n int; payload jsonb;
begin
insert into ae_revision_fixture(id,name,data,updated_at) values ('00000000-0000-4000-8000-000000000329','ENS-REV-329','{"code":"ENS-REV-329","test":true}',null) returning updated_at into r0;
if r0 is null or not isfinite(r0) then raise exception 'insert revision missing'; end if;
update ae_revision_fixture set name='ENS-REV-329-modified' where id='00000000-0000-4000-8000-000000000329' returning updated_at into r1;
if r1<=r0 then raise exception 'implicit update failed'; end if;
update ae_revision_fixture set price=12.50,updated_at=r0 where id='00000000-0000-4000-8000-000000000329' returning updated_at into r2;
if r2<=r1 then raise exception 'stale timestamp not advanced'; end if;
update ae_revision_fixture set data=data||'{"classification":"test"}'::jsonb, updated_at=null where id='00000000-0000-4000-8000-000000000329' returning updated_at into r3;
if r3<=r2 then raise exception 'null update failed'; end if;
update ae_revision_fixture set cost=4,updated_at=r3+interval '1 second' where id='00000000-0000-4000-8000-000000000329' and updated_at=r3 returning updated_at into r4;
if r4<>r3+interval '1 second' then raise exception 'valid explicit revision changed'; end if;
update ae_revision_fixture set price=99 where id='00000000-0000-4000-8000-000000000329' and updated_at=r3;
get diagnostics n=row_count;
if n<>0 then raise exception 'obsolete revision accepted'; end if;
select data into payload from ae_revision_fixture where id='00000000-0000-4000-8000-000000000329' and price=12.50 and cost=4;
if payload is distinct from '{"code":"ENS-REV-329","test":true,"classification":"test"}'::jsonb then raise exception 'unexpected data mutation'; end if;
end $test$;
select '7 checks passed on temporary fixture; no real records touched' as result;
rollback;
