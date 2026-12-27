-- Same rules, now with legal activation gate and delivery reference validation.
create or replace function ae_promo_private.manage(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
<<promo>>
declare a uuid:=auth.uid(); cid uuid; c public.ae_promo_campaigns_v1%rowtype; r public.ae_promo_codes_v1%rowtype; d jsonb; award jsonb; entry jsonb; result jsonb:='[]'; qty integer; total integer:=0; existing integer; requested integer; target text; vcode text;
begin
 if a is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_action='create' then
  d:=p_payload->'data';
  if length(trim(coalesce(d->>'name',''))) not between 1 and 120 or coalesce(d->>'prefix','') !~ '^[A-Z0-9]{2,10}$' or coalesce(d->>'start','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(d->>'end','') !~ '^\d{4}-\d{2}-\d{2}$' or (d->>'end')::date<(d->>'start')::date or coalesce(d->>'state','') not in ('draft','active') then raise exception 'INVALID_CAMPAIGN'; end if;
  if coalesce((d->>'budgetCents')::integer,-1)<0 or coalesce((d->>'minimumCents')::integer,-1)<0 or coalesce((d->>'quantity')::integer,0) not between 1 and 10000 then raise exception 'INVALID_LIMITS'; end if;
  if coalesce(d->>'distribution','manual')<>'manual' then raise exception 'LEGAL_VALIDATION_REQUIRED'; end if;
  if jsonb_typeof(d->'prizes') is distinct from 'array' or jsonb_array_length(d->'prizes')=0 then raise exception 'PRIZES_REQUIRED'; end if;
  for award in select value from jsonb_array_elements(d->'prizes') loop
   if coalesce(award->>'kind','') not in ('percent','fixed','product','products','voucher','shipping','custom') or length(trim(coalesce(award->>'label',''))) not between 1 and 90 or coalesce((award->>'quantity')::integer,0)<1 or coalesce((award->>'costCents')::integer,-1)<0 then raise exception 'INVALID_PRIZE'; end if;
   if award->>'kind' in ('percent','fixed','voucher') and (coalesce((award->>'value')::integer,0)<=0 or (award->>'kind'='percent' and (award->>'value')::integer>10000)) then raise exception 'INVALID_DISCOUNT'; end if;
   if award->>'kind' in ('product','products') and coalesce(award->>'productCode','')='' then raise exception 'PRODUCT_REQUIRED'; end if;
   total:=total+(award->>'quantity')::integer;
  end loop;
  if total<>(d->>'quantity')::integer then raise exception 'PRIZE_QUANTITIES_MISMATCH'; end if;
  if coalesce((d->>'perCustomer')::integer,1)<0 then raise exception 'INVALID_CUSTOMER_LIMIT';end if;
  if d->>'state'='active' and (select count(distinct (x-'quantity'-'costCents')) from jsonb_array_elements(d->'prizes') x)>1 and length(trim(coalesce(d->>'legalReview','')))<5 then raise exception 'LEGAL_REVIEW_REQUIRED_FOR_MIXED_SCRATCH_PRIZES';end if;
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
  if target='active' and (select count(distinct (x-'quantity'-'costCents')) from jsonb_array_elements(c.data->'prizes') x)>1 and length(trim(coalesce(c.data->>'legalReview','')))<5 then raise exception 'LEGAL_REVIEW_REQUIRED_FOR_MIXED_SCRATCH_PRIZES';end if;
  update public.ae_promo_campaigns_v1 set data=jsonb_set(data,'{state}',to_jsonb(target)) where id=cid returning * into c;
  insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id,details) values(a,cid,'campaign_state',a,jsonb_build_object('state',target));return to_jsonb(c);
 elsif p_action='generate' then
  if c.data->>'state' not in ('draft','active') then raise exception 'CAMPAIGN_CLOSED'; end if;
  requested:=(p_payload->>'quantity')::integer;
  if requested is null or requested not between 1 and 500 then raise exception 'INVALID_QUANTITY'; end if;
  select count(*) into existing from public.ae_promo_codes_v1 where campaign_id=cid;
  if existing+requested>(c.data->>'quantity')::integer then raise exception 'CAMPAIGN_CAPACITY'; end if;
  for award in select value from jsonb_array_elements(c.data->'prizes') loop
   select count(*) into qty from public.ae_promo_codes_v1 x where x.campaign_id=cid and x.prize=promo.award;
   qty:=least((award->>'quantity')::integer-qty,requested);
   for i in 1..qty loop
    loop
     -- 12 hexadecimal digits retain 48 random bits; collisions retry under a unique constraint.
     vcode:=(c.data->>'prefix')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
     begin
      insert into public.ae_promo_codes_v1(code,user_id,campaign_id,prize,expires) values(vcode,a,cid,award,(c.data->>'end')::date) returning * into r;exit;
     exception when unique_violation then null;end;
    end loop;
    insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id) values(a,vcode,cid,'generated',a);result:=result||jsonb_build_array(to_jsonb(r));
   end loop;
   requested:=requested-qty;exit when requested=0;
  end loop;if requested<>0 then raise exception 'PRIZE_DISTRIBUTION_MISMATCH';end if;return result;
 elsif p_action='transition' then
  target:=p_payload->>'state';
  if target is null or target not in ('printed','delivered','void') then raise exception 'UNSUPPORTED_TRANSITION'; end if;
  if jsonb_typeof(p_payload->'codes') is distinct from 'array' or jsonb_array_length(p_payload->'codes') not between 1 and 500 then raise exception 'INVALID_SELECTION'; end if;
  for entry in select value from jsonb_array_elements(p_payload->'codes') loop
   select * into r from public.ae_promo_codes_v1 where code=entry#>>'{}' and campaign_id=cid and user_id=a for update;
   if not found then raise exception 'CODE_NOT_FOUND'; end if;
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
