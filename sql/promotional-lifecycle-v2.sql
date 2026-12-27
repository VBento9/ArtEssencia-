-- Permanent expiry history and immutable delivery origin/identity snapshots.
alter table public.ae_promo_codes_v1 add column origin_customer_key text;
alter table public.ae_promo_codes_v1 add column delivered_at timestamptz;
create function ae_promo_private.capture_origin() returns trigger language plpgsql security definer set search_path='' as $$
declare d jsonb; phone text;
begin
 if NEW.state='delivered' and NEW.origin_order_id is not null then
  if OLD.origin_order_id is not null and OLD.origin_order_id is distinct from NEW.origin_order_id then raise exception 'ORIGIN_ALREADY_LINKED';end if;
  if OLD.delivered_at is not null then NEW.delivered_at:=OLD.delivered_at;NEW.origin_customer_key:=OLD.origin_customer_key;return NEW;end if;
  begin
   select data into strict d from public.artessencia_v1_orders where user_id=NEW.user_id and data->>'id'=NEW.origin_order_id;
  exception when no_data_found then raise exception 'ORIGIN_ORDER_NOT_FOUND';when too_many_rows then raise exception 'ORIGIN_ORDER_AMBIGUOUS';end;
  phone:=regexp_replace(coalesce(d->>'contact',''),'[^0-9]','','g');
  if left(phone,2)='00' then phone:=substr(phone,3);end if;if length(phone)=9 then phone:='351'||phone;end if;
  NEW.origin_customer_key:=case when phone<>'' then 'PHONE:'||phone when coalesce(d->>'clientId','')<>'' then 'ID:'||(d->>'clientId') else null end;
  NEW.delivered_at:=clock_timestamp();
 end if;
 return NEW;
end $$;
revoke all on function ae_promo_private.capture_origin() from public,anon,authenticated;
create trigger ae_promo_capture_origin before update on public.ae_promo_codes_v1 for each row execute function ae_promo_private.capture_origin();
create function ae_promo_private.expire_codes() returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); cid uuid; code_row public.ae_promo_codes_v1%rowtype; n integer:=0;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 for cid in select id from public.ae_promo_campaigns_v1 where user_id=a order by id for update loop
  for code_row in select * from public.ae_promo_codes_v1 where user_id=a and campaign_id=cid and expires<(now() at time zone 'Europe/Lisbon')::date and state in ('generated','printed','delivered') order by code for update loop
   update public.ae_promo_codes_v1 set state='expired',updated_at=clock_timestamp() where code=code_row.code;
   insert into public.ae_promo_events_v1(user_id,code,campaign_id,action,operator_id,details) values(a,code_row.code,cid,'expired',a,jsonb_build_object('previousState',code_row.state,'expiry',code_row.expires));n:=n+1;
  end loop;
 end loop;
 return jsonb_build_object('expired',n);
end $$;
revoke all on function ae_promo_private.expire_codes() from public,anon;
grant execute on function ae_promo_private.expire_codes() to authenticated;
create function public.artessencia_promo_expire_v1() returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.expire_codes();$$;
revoke all on function public.artessencia_promo_expire_v1() from public,anon;
grant execute on function public.artessencia_promo_expire_v1() to authenticated;
create function ae_promo_private.customer_return(p_campaign uuid,p_start date,p_end date) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); identified integer; returned integer;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 if not exists(select 1 from public.ae_promo_campaigns_v1 where id=p_campaign and user_id=a) then raise exception 'CAMPAIGN_NOT_FOUND';end if;
 if p_end<p_start then raise exception 'INVALID_PERIOD';end if;
 select count(distinct origin_customer_key) into identified from public.ae_promo_codes_v1 where user_id=a and campaign_id=p_campaign and origin_customer_key is not null and (delivered_at at time zone 'Europe/Lisbon')::date between p_start and p_end;
 select count(distinct x.origin_customer_key) into returned from public.ae_promo_codes_v1 x where x.user_id=a and x.campaign_id=p_campaign and x.state='used' and x.origin_customer_key=x.customer_id and (x.delivered_at at time zone 'Europe/Lisbon')::date between p_start and p_end and exists(select 1 from public.ae_promo_events_v1 e where e.user_id=a and e.code=x.code and e.action='used' and (e.created_at at time zone 'Europe/Lisbon')::date between p_start and p_end);
 return jsonb_build_object('identifiedDeliveredCustomers',identified,'returningCustomers',returned,'returnRate',case when identified>0 then returned::numeric/identified else null end,'definition','Clientes identificados que receberam código no período e o utilizaram no mesmo período; não prova causalidade.');
end $$;
revoke all on function ae_promo_private.customer_return(uuid,date,date) from public,anon;
grant execute on function ae_promo_private.customer_return(uuid,date,date) to authenticated;
create function public.artessencia_promo_customer_return_v1(p_campaign uuid,p_start date,p_end date) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.customer_return(p_campaign,p_start,p_end);$$;
revoke all on function public.artessencia_promo_customer_return_v1(uuid,date,date) from public,anon;
grant execute on function public.artessencia_promo_customer_return_v1(uuid,date,date) to authenticated;
