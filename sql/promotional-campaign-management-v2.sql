-- Editable drafts and reusable physical print models, separate from financial operations.
create table public.ae_promo_print_models_v1(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),name text not null,settings jsonb not null,unique(user_id,name));
alter table public.ae_promo_print_models_v1 enable row level security;
create policy owner_all on public.ae_promo_print_models_v1 for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
revoke all on public.ae_promo_print_models_v1 from public,anon;
grant select,insert,update,delete on public.ae_promo_print_models_v1 to authenticated;
create function ae_promo_private.edit_draft(p_campaign uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); c public.ae_promo_campaigns_v1%rowtype; validated jsonb; temporary_id uuid;
begin
 if a is null then raise exception 'AUTH_REQUIRED';end if;
 select * into c from public.ae_promo_campaigns_v1 where id=p_campaign and user_id=a for update;
 if not found then raise exception 'CAMPAIGN_NOT_FOUND';end if;
 if c.data->>'state'<>'draft' or exists(select 1 from public.ae_promo_codes_v1 where campaign_id=p_campaign) then raise exception 'ONLY_UNISSUED_DRAFT_EDITABLE';end if;
 validated:=ae_promo_private.manage('create',jsonb_build_object('data',p_data));temporary_id:=(validated->>'id')::uuid;
 -- Validation uses the same authoritative rules, then discards only its temporary event/row.
 delete from public.ae_promo_events_v1 where campaign_id=temporary_id and user_id=a;
 delete from public.ae_promo_campaigns_v1 where id=temporary_id and user_id=a;
 update public.ae_promo_campaigns_v1 set data=p_data where id=p_campaign returning * into c;
 insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id) values(a,p_campaign,'draft_edited',a);
 return to_jsonb(c);
end $$;
revoke all on function ae_promo_private.edit_draft(uuid,jsonb) from public,anon;
grant execute on function ae_promo_private.edit_draft(uuid,jsonb) to authenticated;
create function public.artessencia_promo_edit_draft_v1(p_campaign uuid,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select ae_promo_private.edit_draft(p_campaign,p_data);$$;
revoke all on function public.artessencia_promo_edit_draft_v1(uuid,jsonb) from public,anon;
grant execute on function public.artessencia_promo_edit_draft_v1(uuid,jsonb) to authenticated;
