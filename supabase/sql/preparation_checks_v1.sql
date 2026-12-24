-- Aplicar numa transação com artessencia_v1_orders já disponível.
-- O esquema ae_preparation deve ficar fora dos esquemas expostos pela API.
-- Para recuar a interface, conservar a tabela e os vistos já confirmados.
set local lock_timeout='5s';

create schema ae_preparation;
revoke all on schema ae_preparation from public, anon, authenticated;
grant usage on schema ae_preparation to authenticated;

create function ae_preparation.valid_tokens(tokens text[]) returns boolean
language sql immutable strict security invoker set search_path='' as $$
 select cardinality(tokens) <= 500
    and coalesce(array_ndims(tokens),1)=1
    and cardinality(tokens)=(select count(distinct t) from unnest(tokens) t
                            where length(t)=64 and t collate "C" ~ '^[0-9a-f]{64}$')
$$;
revoke all on function ae_preparation.valid_tokens(text[]) from public, anon, authenticated;
grant execute on function ae_preparation.valid_tokens(text[]) to authenticated;

create table ae_preparation.order_checks_v1 (
 user_id uuid not null,
 order_id uuid not null references public.artessencia_v1_orders(id) on delete cascade,
 checked text[] not null check (ae_preparation.valid_tokens(checked)),
 revision integer not null check (revision>0),
 updated_at timestamptz not null default clock_timestamp(),
 primary key (user_id,order_id)
);
create index preparation_checks_order_fk_v1 on ae_preparation.order_checks_v1(order_id);
alter table ae_preparation.order_checks_v1 enable row level security;
revoke all on table ae_preparation.order_checks_v1 from public, anon, authenticated;
grant select(user_id,order_id,checked,revision), insert(user_id,order_id,checked,revision),
      update(checked,revision,updated_at) on ae_preparation.order_checks_v1 to authenticated;
-- A mesma condição aplica-se à leitura, à linha anterior e à linha resultante.
create policy own_order_checks_v1 on ae_preparation.order_checks_v1 for all to authenticated
 using (user_id=(select auth.uid()) and exists (
   select 1 from public.artessencia_v1_orders o
    where o.id=order_checks_v1.order_id and o.user_id=order_checks_v1.user_id
 ))
 with check (user_id=(select auth.uid()) and exists (
   select 1 from public.artessencia_v1_orders o
    where o.id=order_checks_v1.order_id and o.user_id=order_checks_v1.user_id
 ));

create function public.artessencia_preparation_v1(p_user uuid,p_orders jsonb,p_change jsonb default null)
 returns jsonb language plpgsql security invoker set search_path='' as $prepare$
declare
 actor uuid:=auth.uid();
 fields constant text[]:=array['items','status','box','boxes','thematicBoxes','catalogExtrasV1',
   'promoCustomBenefit','delivery','deliveryTime','notes','technicalSnapshotV1757'];
 req jsonb; rid uuid; o record; canonical jsonb; supplied jsonb; current_status text; duplicate_numbers text[];
 expected_revision integer; tokens text[]; saved_revision integer; saved_tokens text[];
 answer jsonb:='[]'; outcome text; invalid boolean;
begin
 if actor is null or actor is distinct from p_user then
  raise exception 'AUTH_REQUIRED' using errcode='42501';
 end if;
 if jsonb_typeof(p_orders) is distinct from 'array' then raise exception 'INVALID_ORDERS'; end if;
 if jsonb_array_length(p_orders) not between 1 and 40 then raise exception 'INVALID_ORDERS'; end if;
 for req in select value from jsonb_array_elements(p_orders) loop
  if jsonb_typeof(req) is distinct from 'object' or jsonb_typeof(req->'rid') is distinct from 'string'
   or (req->>'rid') !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$'
   or jsonb_typeof(req->'id') is distinct from 'string' or btrim(req->>'id')=''
   or jsonb_typeof(req->'expected') is distinct from 'object' then raise exception 'INVALID_ORDERS'; end if;
  if req-array['rid','id','expected']<>'{}'::jsonb or (req->'expected')-fields<>'{}'::jsonb
   or exists(select from jsonb_each(req->'expected') e where e.value='null'::jsonb)
   then raise exception 'INVALID_ORDERS'; end if;
 end loop;
 if p_change is not null then
  if jsonb_array_length(p_orders)<>1 or jsonb_typeof(p_change) is distinct from 'object'
   or jsonb_typeof(p_change->'revision') is distinct from 'number'
   or (p_change->>'revision') !~ '^[0-9]{1,10}$'
   or jsonb_typeof(p_change->'checked') is distinct from 'array' then raise exception 'INVALID_CHANGE'; end if;
  if p_change-array['revision','checked']<>'{}'::jsonb or (p_change->>'revision')::bigint>=2147483647
   or jsonb_array_length(p_change->'checked')>500 then raise exception 'INVALID_CHANGE'; end if;
  expected_revision:=(p_change->>'revision')::integer;
  if exists(select from jsonb_array_elements(p_change->'checked') e where jsonb_typeof(e.value)<>'string')
   then raise exception 'INVALID_CHANGE'; end if;
  tokens:=array(select value from jsonb_array_elements_text(p_change->'checked'));
  if not ae_preparation.valid_tokens(tokens) then raise exception 'INVALID_CHANGE'; end if;
 end if;

 -- Referências públicas repetidas são ambíguas mesmo se só for pedido um UUID.
 select array_agg(n) into duplicate_numbers from (
   select src.data->>'id' as n from public.artessencia_v1_orders src
   where src.user_id=actor and src.data->>'id' in (select x->>'id' from jsonb_array_elements(p_orders) x)
   group by 1 having count(*)>1
 ) d;
 for req in select value from jsonb_array_elements(p_orders) loop
  rid:=(req->>'rid')::uuid;
  if p_change is null then
   select src.data,src.status,src.due_at into o from public.artessencia_v1_orders src
    where src.user_id=actor and src.id=rid;
  else
   -- Impede que a encomenda seja editada entre a comparação e a gravação.
   select src.data,src.status,src.due_at into o from public.artessencia_v1_orders src
    where src.user_id=actor and src.id=rid for share;
  end if;
  current_status:=coalesce(nullif(o.data->>'status',''),o.status,'');
  invalid:=o.data->'id' is distinct from req->'id'
    or lower(coalesce(nullif(o.data->>'_rid',''),rid::text))<>rid::text
    or (req->>'id')=any(coalesce(duplicate_numbers,array[]::text[]))
    or (select count(*) from jsonb_array_elements(p_orders) x
        where (x->>'rid')::uuid=rid or x->>'id'=req->>'id')>1
    or current_status not in ('Confirmada','Confirmado','Em produção','Produção','Pronta')
    or coalesce(o.status,'') in ('Entregue','Cancelado','Cancelada')
    or coalesce(o.data->>'source','')='direct_sale'
    or exists(select from unnest(array[o.data->'voidedAt',o.data->'deliveredAt',
              o.data#>'{promoReconciliationPending,newOrder}']) v
              where v not in ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb));
  if not invalid then
   select coalesce(jsonb_object_agg(k,v),'{}'::jsonb) into canonical
    from jsonb_each(o.data) entry(k,v) where k=any(fields);
   canonical:=canonical||jsonb_build_object('status',current_status);
   if o.data->>'source'='online_store' and coalesce(o.data->>'delivery','')='' and o.due_at is not null then
    canonical:=canonical||jsonb_build_object('delivery',to_char(o.due_at at time zone 'UTC','YYYY-MM-DD'));
   end if;
   -- A leitura de encomendas antigas normaliza o estado e pode completar
   -- os custos em memória. Esses campos não descrevem o que se vai embalar.
   supplied:=req->'expected';
   if current_status='Confirmado' and supplied->>'status'='Confirmada' then
    canonical:=canonical||jsonb_build_object('status','Confirmada');
   end if;
   if o.data->>'source'='online_store' and jsonb_typeof(canonical->'items')='array'
      and jsonb_typeof(supplied->'items')='array' then
    select jsonb_set(canonical,'{items}',coalesce(jsonb_agg(
      case when jsonb_typeof(item)='object' then item-array['cost','costSnapshotAt','costSnapshotSource']
           else item end order by ord),'[]'::jsonb)) into canonical
     from jsonb_array_elements(canonical->'items') with ordinality as i(item,ord);
    select jsonb_set(supplied,'{items}',coalesce(jsonb_agg(
      case when jsonb_typeof(item)='object' then item-array['cost','costSnapshotAt','costSnapshotSource']
           else item end order by ord),'[]'::jsonb)) into supplied
     from jsonb_array_elements(supplied->'items') with ordinality as i(item,ord);
   end if;
   invalid:=jsonb_strip_nulls(canonical) is distinct from jsonb_strip_nulls(supplied);
  end if;
  if invalid then
   answer:=answer||jsonb_build_object('rid',req->>'rid','state','stale');
   continue;
  end if;

  outcome:='ok';
  if p_change is not null then
   if expected_revision=0 then
    insert into ae_preparation.order_checks_v1(user_id,order_id,checked,revision)
     values(actor,rid,tokens,1) on conflict (user_id,order_id) do nothing;
   else
    update ae_preparation.order_checks_v1 c
     set revision=c.revision+1,checked=tokens,updated_at=clock_timestamp()
     where c.user_id=actor and c.order_id=rid and c.revision=expected_revision;
   end if;
   if not found then outcome:='conflict'; end if;
  end if;
  select c.revision,c.checked into saved_revision,saved_tokens from ae_preparation.order_checks_v1 c
    where c.user_id=actor and c.order_id=rid;
  answer:=answer||jsonb_build_object('rid',req->>'rid','state',outcome,
    'revision',coalesce(saved_revision,0),'checked',coalesce(saved_tokens,array[]::text[]));
 end loop;
 return answer;
end $prepare$;

revoke all on function public.artessencia_preparation_v1(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.artessencia_preparation_v1(uuid,jsonb,jsonb) to authenticated;
