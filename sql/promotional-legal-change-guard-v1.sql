-- Changing a draft's specification invalidates any earlier external-review attestation.
create function ae_promo_private.invalidate_legal_on_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (NEW.data-'state') is distinct from (OLD.data-'state') then
  update public.ae_promo_legal_reviews_v1 set approved=false,updated_at=clock_timestamp() where user_id=NEW.user_id and campaign_id=NEW.id and approved;
  if found then insert into public.ae_promo_events_v1(user_id,campaign_id,action,operator_id,details) values(NEW.user_id,NEW.id,'external_review_invalidated_by_draft_change',coalesce(auth.uid(),NEW.user_id),jsonb_build_object('requiresNewOwnerConfirmation',true));end if;
 end if;
 return NEW;
end $$;
revoke all on function ae_promo_private.invalidate_legal_on_change() from public,anon,authenticated;
create trigger ae_promo_invalidate_legal before update of data on public.ae_promo_campaigns_v1 for each row execute function ae_promo_private.invalidate_legal_on_change();
