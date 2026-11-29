-- Owner attestation of an external review is recorded; the software itself makes no legal approval.
create table public.ae_promo_legal_reviews_v1(campaign_id uuid primary key,user_id uuid not null,approved boolean not null,reference text not null,entity text not null,valid_until date not null,operator_id uuid not null,updated_at timestamptz not null default now(),foreign key(user_id,campaign_id) references public.ae_promo_campaigns_v1(user_id,id));
alter table public.ae_promo_legal_reviews_v1 enable row level security;
create policy owner_read on public.ae_promo_legal_reviews_v1 for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.ae_promo_legal_reviews_v1 from public,anon,authenticated;grant select on public.ae_promo_legal_reviews_v1 to authenticated;
create index ae_promo_legal_owner on public.ae_promo_legal_reviews_v1(user_id,campaign_id);
create table public.ae_promo_batches_v1(id uuid not null,user_id uuid not null,campaign_id uuid not null,quantity integer not null check(quantity between 1 and 500),codes jsonb not null,created_at timestamptz not null default now(),primary key(user_id,id),foreign key(user_id,campaign_id) references public.ae_promo_campaigns_v1(user_id,id));
alter table public.ae_promo_batches_v1 enable row level security;
create policy owner_read on public.ae_promo_batches_v1 for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.ae_promo_batches_v1 from public,anon,authenticated;grant select on public.ae_promo_batches_v1 to authenticated;
create index ae_promo_batch_campaign on public.ae_promo_batches_v1(user_id,campaign_id);

create or replace function ae_promo_private.manage(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
<<promo>>
declare a uuid:=auth.uid(); cid uuid; c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; d jsonb; award jsonb; entry jsonb; result jsonb:='[]'; qty integer; total integer:=0; existing integer; requested integer; batch_id uuid; previous_batch public.ae_promo_batches_v1%rowtype; target text; vcode text;
begin
 if a is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_action='create' then
  d:=p_payload->'data';
  if length(trim(coalesce(d->>'name',''))) not between 1 and 120 or coalesce(d->>'prefix','') !~ '^[A-Z0-9]{2,10}$' or coalesce(d->>'start','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(d->>'end','') !~ '^\d{4}-\d{2}-\d{2}$' or (d->>'end')::date<(d->>'start')::date or coalesce(d->>'state','') not in ('draft','active') then raise exception 'INVALID_CAMPAIGN'; end if;
  if coalesce((d->>'budgetCents')::integer,-1)<0 or coalesce((d->>'minimumCents')::integer,-1)<0 or coalesce((d->>'quantity')::integer,0) not between 1 and 10000 then raise exception 'INVALID_LIMITS'; end if;
  if coalesce(d->>'distribution','manual') not in ('manual','random') then raise exception 'INVALID_DISTRIBUTION';end if;
  if jsonb_typeof(d->'prizes') is distinct from 'array' or jsonb_array_length(d->'prizes')=0 then raise exception 'PRIZES_REQUIRED'; end if;
  for award in select value from jsonb_array_elements(d->'prizes') loop
   if coalesce(award->>'kind','') not in ('percent','fixed','product','products','voucher','shipping','custom') or length(trim(coalesce(award->>'label',''))) not between 1 and 90 or coalesce((award->>'quantity')::integer,0)<1 or coalesce((award->>'costCents')::integer,-1)<0 then raise exception 'INVALID_PRIZE'; end if;
   if award->>'kind' in ('percent','fixed','voucher') and (coalesce((award->>'value')::integer,0)<=0 or (award->>'kind'='percent' and (award->>'value')::integer>10000)) then raise exception 'INVALID_DISCOUNT'; end if;
   if award->>'kind' in ('product','products') and coalesce(award->>'productCode','')='' then raise exception 'PRODUCT_REQUIRED'; end if;
   total:=total+(award->>'quantity')::integer;
  end loop;
  if total<>(d->>'quantity')::integer then raise exception 'PRIZE_QUANTITIES_MISMATCH'; end if;
  if coalesce((d->>'perCustomer')::integer,1)<0 then raise exception 'INVALID_CUSTOMER_LIMIT';end if;
  if d->>'state'='active' and (d->>'distribution'='random' or (select count(distinct (x-'quantity'-'costCents'-'costSnapshot')) from jsonb_array_elements(d->'prizes') x)>1) then raise exception 'CREATE_DRAFT_BEFORE_LEGAL_VALIDATION';end if;
  insert into public.ae_promo_campaigns_v1(user_id,data) values(a,d) returning * into c;
  insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id) values(a,c.id,'created',a);
  return to_jsonb(c);
 end if;
 cid:=(p_payload->>'campaignId')::uuid;
 select * into c from public.ae_promo_campaigns_v1 where id=cid and user_id=a for update;
 if not found then raise exception 'CAMPAIGN_NOT_FOUND'; end if;
 if p_action='state' then
  target:=p_payload->>'state';
  if target is null or target not in ('draft','active','closed','archived') then raise exception 'INVALID_STATE'; end if;
  if c.data->>'state' in ('closed','archived') and target in ('draft','active') then raise exception 'CAMPAIGN_TERMINAL'; end if;
  if target='active' and (c.data->>'distribution'='random' or (select count(distinct (x-'quantity'-'costCents'-'costSnapshot')) from jsonb_array_elements(c.data->'prizes') x)>1) and not exists(select 1 from public.ae_promo_legal_reviews_v1 where user_id=a and campaign_id=cid and approved and valid_until>=(c.data->>'end')::date) then raise exception 'LEGAL_VALIDATION_REQUIRED';end if;
  update public.ae_promo_campaigns_v1 set data=jsonb_set(data,'{state}',to_jsonb(target)) where id=cid returning * into c;
  insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id,details) values(a,cid,'campaign_state',a,jsonb_build_object('state',target));return to_jsonb(c);
 elsif p_action='generate' then
  requested:=(p_payload->>'quantity')::integer;
  if requested is null or requested not between 1 and 500 then raise exception 'INVALID_QUANTITY';end if;
  batch_id:=coalesce((p_payload->>'batchId')::uuid,gen_random_uuid());
  select * into previous_batch from public.ae_promo_batches_v1 where user_id=a and id=batch_id;
  if found then
   if previous_batch.campaign_id<>cid or previous_batch.quantity<>requested then raise exception 'BATCH_IDEMPOTENCY_CONFLICT';end if;
   select coalesce(jsonb_agg(to_jsonb(x) order by b.position),'[]') into result from jsonb_array_elements_text(previous_batch.codes) with ordinality b(code,position) join public.ae_promo_codes_v1 x on x.code=b.code where x.user_id=a and x.campaign_id=cid;
   return result;
  end if;
  if c.data->>'state' not in ('draft','active') then raise exception 'CAMPAIGN_CLOSED';end if;
  if c.data->>'distribution'='random' and not exists(select 1 from public.ae_promo_legal_reviews_v1 where user_id=a and campaign_id=cid and approved and valid_until>=(c.data->>'end')::date) then raise exception 'LEGAL_VALIDATION_REQUIRED';end if;
  select count(*) into existing from public.ae_promo_codes_v1 where campaign_id=cid;
  if existing+requested>(c.data->>'quantity')::integer then raise exception 'CAMPAIGN_CAPACITY';end if;
  -- Expand the remaining quota once; CSPRNG UUID sorting gives a permutation without replacement.
  for award in
   select pool.prize from (
    select p.prize,p.position,unit,case when c.data->>'distribution'='random' then gen_random_uuid() else '00000000-0000-0000-0000-000000000000'::uuid end as shuffle
    from jsonb_array_elements(c.data->'prizes') with ordinality p(prize,position)
    cross join lateral generate_series(1,greatest(0,(p.prize->>'quantity')::integer-(select count(*)::integer from public.ae_promo_codes_v1 x where x.campaign_id=cid and x.prize=p.prize))) unit
   ) pool order by pool.shuffle,pool.position,pool.unit limit requested
  loop
   loop
    vcode:=(c.data->>'prefix')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    begin insert into public.ae_promo_codes_v1(code,user_id,campaign_id,prize,expires) values(vcode,a,cid,award,(c.data->>'end')::date) returning * into r;exit;exception when unique_violation then null;end;
   end loop;
   insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,vcode,cid,'generated',a,jsonb_build_object('batchId',batch_id,'distribution',coalesce(c.data->>'distribution','manual')));
   result:=result||jsonb_build_array(to_jsonb(r));
  end loop;
  if jsonb_array_length(result)<>requested then raise exception 'PRIZE_DISTRIBUTION_MISMATCH';end if;
  insert into public.ae_promo_batches_v1(id,user_id,campaign_id,quantity,codes) values(batch_id,a,cid,requested,(select jsonb_agg(x->>'code') from jsonb_array_elements(result) x));
  return result;
 elsif p_action='transition' then
  target:=p_payload->>'state';
  if target is null or target not in ('printed','delivered','void') then raise exception 'UNSUPPORTED_TRANSITION'; end if;
  if jsonb_typeof(p_payload->'codes') is distinct from 'array' or jsonb_array_length(p_payload->'codes') not between 1 and 500 then raise exception 'INVALID_SELECTION'; end if;
  for entry in select value from jsonb_array_elements(p_payload->'codes') loop
   select * into r from public.ae_promo_codes_v1 where code=entry#>>'{}' and campaign_id=cid and user_id=a for update;
   if not found then raise exception 'CODE_NOT_FOUND'; end if;
   if target='printed' and r.state in ('printed','delivered','reserved','used') then
    insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,cid,'reprinted',a,jsonb_build_object('preservedState',r.state));continue;
   end if;
   if r.state in ('reserved','used','void','expired') then raise exception 'CODE_LOCKED'; end if;
   if target='printed' and r.state='delivered' then raise exception 'INVALID_TRANSITION'; end if;
   if target='delivered' then
    if c.data->>'state'<>'active' or r.expires<(now() at time zone 'Europe/Lisbon')::date then raise exception 'CAMPAIGN_NOT_VALID';end if;
    if not exists(select 1 from public.artessencia_v1_orders o where o.user_id=a and o.data->>'id'=p_payload->>'originOrderId') then raise exception 'ORIGIN_ORDER_NOT_FOUND';end if;
   end if;
   if target='void' and length(trim(coalesce(p_payload->>'reason','')))=0 then raise exception 'REASON_REQUIRED'; end if;
   update public.ae_promo_codes_v1 set state=target,updated_at=now(),origin_order_id=case when target='delivered' then p_payload->>'originOrderId' else origin_order_id end,customer_id=case when target='delivered' then p_payload->>'customerId' else customer_id end where code=r.code;
   insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,r.code,cid,target,a,p_payload-'codes');
  end loop;return jsonb_build_object('ok',true);
 end if;
 raise exception 'ACTION_NOT_SUPPORTED';
end $$;

create function ae_promo_private.record_legal(p_campaign uuid,p_reference text,p_entity text,p_valid_until date,p_approved boolean,p_confirmation text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; result public.ae_promo_legal_reviews_v1%rowtype;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 select * into c from public.ae_promo_campaigns_v1 where user_id=a and id=p_campaign for update;
 if not found then raise exception 'CAMPAIGN_NOT_FOUND';end if;
 if p_approved is null or length(trim(coalesce(p_reference,'')))<5 or length(trim(coalesce(p_entity,'')))<3 or p_valid_until is null or (p_approved and p_valid_until<(c.data->>'end')::date) or p_confirmation is distinct from 'CONFIRMO_VALIDACAO_EXTERNA' then raise exception 'EXTERNAL_REVIEW_CONFIRMATION_REQUIRED';end if;
 insert into public.ae_promo_legal_reviews_v1(campaign_id,user_id,approved,reference,entity,valid_until,operator_id) values(p_campaign,a,p_approved,trim(p_reference),trim(p_entity),p_valid_until,a) on conflict(campaign_id) do update set approved=excluded.approved,reference=excluded.reference,entity=excluded.entity,valid_until=excluded.valid_until,operator_id=a,updated_at=clock_timestamp() returning * into result;
 if not p_approved and c.data->>'state'='active' then update public.ae_promo_campaigns_v1 set data=jsonb_set(data,'{state}','"draft"') where id=p_campaign;end if;
 insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id,details) values(a,p_campaign,case when p_approved then 'external_legal_review_recorded' else 'external_legal_review_revoked' end,a,jsonb_build_object('reference',p_reference,'entity',p_entity,'validUntil',p_valid_until,'softwareApproval',false));
 return to_jsonb(result);
end $$;
revoke all on function ae_promo_private.record_legal(uuid,text,text,date,boolean,text) from public,anon;
grant execute on function ae_promo_private.record_legal(uuid,text,text,date,boolean,text) to authenticated;
create function public.artessencia_promo_record_legal_v1(p_campaign uuid,p_reference text,p_entity text,p_valid_until date,p_approved boolean,p_confirmation text) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.record_legal(p_campaign,p_reference,p_entity,p_valid_until,p_approved,p_confirmation);$$;
revoke all on function public.artessencia_promo_record_legal_v1(uuid,text,text,date,boolean,text) from public,anon;
grant execute on function public.artessencia_promo_record_legal_v1(uuid,text,text,date,boolean,text) to authenticated;
