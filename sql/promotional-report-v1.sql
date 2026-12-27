create function ae_promo_private.report(p_campaign uuid,p_start date,p_end date) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; result jsonb;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 if p_end<p_start then raise exception 'INVALID_PERIOD';end if;
 select * into c from public.ae_promo_campaigns_v1 where id=p_campaign and user_id=a;
 if not found then raise exception 'CAMPAIGN_NOT_FOUND';end if;
 with all_codes as(select * from public.ae_promo_codes_v1 where campaign_id=p_campaign and user_id=a),
 consumed as(select x.*,o.data as order_data,o.status as order_status from all_codes x left join public.artessencia_v1_orders o on o.user_id=a and o.id::text=x.redemption_order_id where x.state='used' and exists(select 1 from public.ae_promo_events_v1 e where e.code=x.code and e.action='used' and (e.created_at at time zone 'Europe/Lisbon')::date between p_start and p_end)),
 costs as(select x.code,coalesce(sum((l->>'qty')::numeric*(l->>'cost')::numeric),0) as cost from consumed x cross join lateral jsonb_array_elements(coalesce(x.order_data->'items','[]')) l group by x.code)
 select jsonb_build_object('generated',(select count(*) from all_codes),'delivered',(select count(*) from all_codes where origin_order_id is not null),'expired',(select count(*) from all_codes where state not in ('used','void') and expires<(now() at time zone 'Europe/Lisbon')::date),'usedInPeriod',(select count(*) from consumed),'discounts',(select coalesce(sum((application->>'discount')::numeric),0) from consumed),'giftCostEstimate',(select coalesce(sum((prize->>'costCents')::numeric/100),0) from consumed),'associatedRevenue',(select coalesce(sum((application->>'total')::numeric),0) from consumed where order_status<>'Cancelado'),'marginEstimate',(select coalesce(sum((application->>'total')::numeric-costs.cost),0) from consumed join costs using(code) where order_status<>'Cancelado'),'budget',((c.data->>'budgetCents')::numeric/100),'budgetUsed',(select coalesce(sum((application->>'discount')::numeric+(prize->>'costCents')::numeric/100),0) from all_codes where state='used'),'budgetReserved',(select coalesce(sum((application->>'discount')::numeric+(prize->>'costCents')::numeric/100),0) from all_codes where state='reserved'),'incrementalProfitProven',null) into result;
 return result;
end $$;
revoke all on function ae_promo_private.report(uuid,date,date) from public,anon;
grant execute on function ae_promo_private.report(uuid,date,date) to authenticated;
create function public.artessencia_promo_report_v1(p_campaign uuid,p_start date,p_end date) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.report(p_campaign,p_start,p_end);$$;
revoke all on function public.artessencia_promo_report_v1(uuid,date,date) from public,anon;
grant execute on function public.artessencia_promo_report_v1(uuid,date,date) to authenticated;
