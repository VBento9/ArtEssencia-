-- Additive navigation configuration. No product, publication, financial or legacy setting updates.
-- Production deployment requires separate approval. Owner authorization uses existing predicate.
create table public.artessencia_catalog_navigation_v1 (
  singleton boolean primary key default true check(singleton),
  navigation jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.artessencia_catalog_navigation_v1 enable row level security;
revoke all on public.artessencia_catalog_navigation_v1 from public,anon,authenticated;
grant select on public.artessencia_catalog_navigation_v1 to anon,authenticated;
create policy nav_public_read_v1 on public.artessencia_catalog_navigation_v1 for select to anon,authenticated using (singleton);

-- Private write implementation; public RPC remains a security-invoker wrapper.
create schema if not exists ae_catalog_navigation_private;
revoke all on schema ae_catalog_navigation_private from public,anon,authenticated;
grant usage on schema ae_catalog_navigation_private to authenticated;
create function public.artessencia_catalog_navigation_is_owner_v1() returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce(public.artessencia_is_owner_v1(),false)
$$;
revoke all on function public.artessencia_catalog_navigation_is_owner_v1() from public,anon,authenticated;
grant execute on function public.artessencia_catalog_navigation_is_owner_v1() to authenticated;

create function public.artessencia_catalog_navigation_valid_v1(p jsonb) returns boolean
language plpgsql immutable security invoker set search_path='' as $$
declare c jsonb;s jsonb;n jsonb;r jsonb;ids text[]:=array[]::text[];rulekeys text[]:=array[]::text[]; k text; v text;
begin
 if p is null or jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>150000 then return false; end if;
 if (p - 'taxonomy' - 'legacy_rules') <> '{}'::jsonb then return false; end if;
 if jsonb_typeof(p->'taxonomy') is distinct from 'object' or p->'taxonomy'->'version' is distinct from '1'::jsonb or ((p->'taxonomy') - 'version' - 'categories') <> '{}'::jsonb then return false; end if;
 if jsonb_typeof(p->'taxonomy'->'categories') is distinct from 'array' or jsonb_typeof(p->'legacy_rules') is distinct from 'array' then return false; end if;
 if jsonb_array_length(p->'taxonomy'->'categories') not between 1 and 30 or jsonb_array_length(p->'legacy_rules')>200 then return false; end if;
 for c in select value from jsonb_array_elements(p->'taxonomy'->'categories') loop
  if jsonb_typeof(c) is distinct from 'object' or (c-'id'-'label'-'enabled'-'sort_order'-'subcategories')<>'{}'::jsonb then return false;end if;
  if jsonb_typeof(c->'subcategories') is distinct from 'array' then return false;end if;
  if jsonb_array_length(c->'subcategories')>30 then return false;end if;
  for n in select c union all select value from jsonb_array_elements(c->'subcategories') loop
   if jsonb_typeof(n) is distinct from 'object' or (n-'id'-'label'-'enabled'-'sort_order'-'subcategories')<>'{}'::jsonb then return false;end if;
   if jsonb_typeof(n->'id') is distinct from 'string' or coalesce(n->>'id','') !~ '^[a-z0-9][a-z0-9_-]{0,39}$' or n->>'id'=any(ids) then return false;end if;
   ids:=array_append(ids,n->>'id');
   if jsonb_typeof(n->'label') is distinct from 'string' or length(btrim(n->>'label')) not between 1 and 40 or n->>'label'<>btrim(n->>'label') then return false;end if;
   if jsonb_typeof(n->'enabled') is distinct from 'boolean' or jsonb_typeof(n->'sort_order') is distinct from 'number' or coalesce(n->>'sort_order','') !~ '^[0-9]{1,4}$' then return false;end if;
   if (n->>'sort_order')::int not between 0 and 1000 then return false;end if;
  end loop;
  for s in select value from jsonb_array_elements(c->'subcategories') loop
   if s ? 'subcategories' then return false;end if;
  end loop;
 end loop;
 for r in select value from jsonb_array_elements(p->'legacy_rules') loop
  if jsonb_typeof(r) is distinct from 'object' or (r-'group'-'subgroup'-'category_id'-'subcategory_id')<>'{}'::jsonb then return false;end if;
  if jsonb_typeof(r->'group') is distinct from 'string' or coalesce(r->>'group','') !~ '^[a-z0-9][a-z0-9_-]{0,39}$' then return false;end if;
  if not (r ? 'subgroup') or (r->'subgroup'<>'null'::jsonb and (jsonb_typeof(r->'subgroup') is distinct from 'string' or coalesce(r->>'subgroup','') !~ '^[a-z0-9][a-z0-9_-]{0,39}$')) then return false;end if;
  k:=(r->>'group')||':'||coalesce(r->>'subgroup','*');if k=any(rulekeys) then return false;end if;rulekeys:=array_append(rulekeys,k);
  if jsonb_typeof(r->'category_id') is distinct from 'string' or not (r ? 'subcategory_id') then return false;end if;
  if r->'subcategory_id'<>'null'::jsonb and jsonb_typeof(r->'subcategory_id') is distinct from 'string' then return false;end if;
  if not exists(select 1 from jsonb_array_elements(p->'taxonomy'->'categories') x where x->>'id'=r->>'category_id' and (r->'subcategory_id'='null'::jsonb or exists(select 1 from jsonb_array_elements(x->'subcategories') y where y->>'id'=r->>'subcategory_id'))) then return false;end if;
 end loop;
 return true;
exception when others then return false;
end $$;
revoke all on function public.artessencia_catalog_navigation_valid_v1(jsonb) from public,anon,authenticated;
grant execute on function public.artessencia_catalog_navigation_valid_v1(jsonb) to authenticated;
alter table public.artessencia_catalog_navigation_v1 add constraint nav_valid_v1 check(public.artessencia_catalog_navigation_valid_v1(navigation));

create function public.artessencia_catalog_navigation_admin_v1() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.artessencia_catalog_navigation_is_owner_v1() then raise exception 'not authorized' using errcode='42501';end if;
 return (select navigation from public.artessencia_catalog_navigation_v1 where singleton);
end $$;
create function ae_catalog_navigation_private.save_v1(p_navigation jsonb,p_expected jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_value jsonb; result jsonb;
begin
 if not public.artessencia_catalog_navigation_is_owner_v1() then raise exception 'not authorized' using errcode='42501';end if;
 if not public.artessencia_catalog_navigation_valid_v1(p_navigation) then raise exception 'invalid navigation' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(281207,1);
 select navigation into current_value from public.artessencia_catalog_navigation_v1 where singleton for update;
 if current_value is distinct from p_expected then raise exception 'Estrutura alterada noutra sessão. Atualiza antes de guardar.' using errcode='40001';end if;
 -- Existing nodes cannot be deleted or moved to another parent; disable them instead.
 if current_value is not null and exists(
  select 1 from jsonb_array_elements(current_value->'taxonomy'->'categories') a
  where not exists(select 1 from jsonb_array_elements(p_navigation->'taxonomy'->'categories') b where b->>'id'=a->>'id')
  or exists(select 1 from jsonb_array_elements(a->'subcategories') s where not exists(
   select 1 from jsonb_array_elements(p_navigation->'taxonomy'->'categories') b cross join lateral jsonb_array_elements(b->'subcategories') t where b->>'id'=a->>'id' and t->>'id'=s->>'id'))
 ) then raise exception 'Identificadores existentes devem ser preservados.' using errcode='22023';end if;
 insert into public.artessencia_catalog_navigation_v1(singleton,navigation) values(true,p_navigation)
 on conflict(singleton) do update set navigation=excluded.navigation,updated_at=now() returning navigation into result;
 return result;
end $$;
revoke all on function ae_catalog_navigation_private.save_v1(jsonb,jsonb) from public,anon,authenticated;
grant execute on function ae_catalog_navigation_private.save_v1(jsonb,jsonb) to authenticated;
create function public.artessencia_save_catalog_navigation_admin_v1(p_navigation jsonb,p_expected jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select ae_catalog_navigation_private.save_v1(p_navigation,p_expected)
$$;
create function public.store_public_navigation_v1() returns jsonb
language sql stable security invoker set search_path='' as $$
 select navigation from public.artessencia_catalog_navigation_v1 where singleton
$$;
revoke all on function public.artessencia_catalog_navigation_admin_v1() from public,anon,authenticated;
revoke all on function public.artessencia_save_catalog_navigation_admin_v1(jsonb,jsonb) from public,anon,authenticated;
revoke all on function public.store_public_navigation_v1() from public,anon,authenticated;
grant execute on function public.artessencia_catalog_navigation_admin_v1() to authenticated;
grant execute on function public.artessencia_save_catalog_navigation_admin_v1(jsonb,jsonb) to authenticated;
grant execute on function public.store_public_navigation_v1() to anon,authenticated;
