-- Run only against an isolated database. Temporary synthetic fixture; no real records.
begin;
create temporary table ae_characteristics_fixture (
  id integer primary key, user_id uuid not null, data jsonb not null, updated_at timestamptz not null
) on commit drop;
create function pg_temp.ae_apply_characteristics(v_user uuid,p_code text,p_characteristics jsonb) returns jsonb language plpgsql security invoker set search_path to pg_catalog,pg_temp as $fixture$
declare v_count integer;
begin
  update pg_temp.ae_characteristics_fixture
     set data=jsonb_set(coalesce(data,'{}'::jsonb),'{publicCharacteristics}',coalesce(p_characteristics,'{}'::jsonb),true),
         updated_at=clock_timestamp()
   where user_id=v_user
     and upper(coalesce(data->>'code',''))=upper(trim(coalesce(p_code,'')))
     and data is distinct from jsonb_set(coalesce(data,'{}'::jsonb),'{publicCharacteristics}',coalesce(p_characteristics,'{}'::jsonb),true);
  select count(*)::integer into v_count from pg_temp.ae_characteristics_fixture
   where user_id=v_user and upper(coalesce(data->>'code',''))=upper(trim(coalesce(p_code,'')));
  return jsonb_build_object('updated',v_count>0,'count',v_count);
end;
$fixture$;
do $test$
declare
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  initial timestamptz := '2026-01-01T00:00:00Z';
  revised timestamptz;
  res jsonb;
  i integer;
begin
  insert into pg_temp.ae_characteristics_fixture values
    (1,a,'{"code":"ENS-TEST","publicCharacteristics":{"size":"small"},"other":"preserve"}',initial),
    (2,b,'{"code":"ENS-TEST","publicCharacteristics":{"size":"other"}}',initial),
    (3,a,'{"code":"ENS-NEW","other":"preserve"}',initial);
  for i in 1..654 loop
    res:=pg_temp.ae_apply_characteristics(a,' ens-test ','{"size":"small"}');
    if res is distinct from '{"updated":true,"count":1}'::jsonb then raise exception 'No-op contract failed'; end if;
  end loop;
  if (select updated_at from pg_temp.ae_characteristics_fixture where id=1)<>initial then raise exception 'No-op changed revision';end if;
  res:=pg_temp.ae_apply_characteristics(a,'ENS-TEST','{"size":"large"}');
  select updated_at into revised from pg_temp.ae_characteristics_fixture where id=1;
  if revised<=initial or res is distinct from '{"updated":true,"count":1}'::jsonb then raise exception 'Real change failed';end if;
  if (select data from pg_temp.ae_characteristics_fixture where id=1) is distinct from '{"code":"ENS-TEST","publicCharacteristics":{"size":"large"},"other":"preserve"}'::jsonb then raise exception 'Other fields overwritten';end if;
  perform pg_temp.ae_apply_characteristics(a,'ENS-TEST','{"size":"large"}');
  if (select updated_at from pg_temp.ae_characteristics_fixture where id=1)<>revised then raise exception 'Retry changed revision';end if;
  if (select data from pg_temp.ae_characteristics_fixture where id=2) is distinct from '{"code":"ENS-TEST","publicCharacteristics":{"size":"other"}}'::jsonb or (select updated_at from pg_temp.ae_characteristics_fixture where id=2)<>initial then raise exception 'Cross-user mutation';end if;
  res:=pg_temp.ae_apply_characteristics(a,'ENS-NEW',null);
  if res is distinct from '{"updated":true,"count":1}'::jsonb or (select data->'publicCharacteristics' from pg_temp.ae_characteristics_fixture where id=3) is distinct from '{}'::jsonb then raise exception 'Missing field initialization failed';end if;
  if pg_temp.ae_apply_characteristics(a,'NOT-FOUND','{}') is distinct from '{"updated":false,"count":0}'::jsonb then raise exception 'Missing row contract failed';end if;
end;
$test$;
select '654 no-op calls: unchanged revision; changed fields, retry, owner isolation, missing field and missing row passed' as result;
rollback;
