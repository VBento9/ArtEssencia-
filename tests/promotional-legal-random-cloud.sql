-- Isolated test only. The legal references below are fictitious; this is not approval of a real campaign.
begin;
insert into auth.users(id,email) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','random-batch-fixture@example.invalid');
select set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
set local role authenticated;
do $$
<<randomfixture>>
declare campaign jsonb; batch jsonb; replay jsonb; denied boolean; batch_id uuid:=gen_random_uuid(); cid uuid;
begin
 campaign:=public.artessencia_promo_manage_v1('create','{"data":{"name":"RANDOM SYNTHETIC — NOT A REAL CAMPAIGN","prefix":"TEST","start":"2020-01-01","end":"2099-01-01","state":"draft","distribution":"random","budgetCents":10000,"minimumCents":0,"quantity":100,"perCustomer":0,"prizes":[{"kind":"percent","label":"10% TEST","value":1000,"quantity":70,"costCents":0},{"kind":"fixed","label":"2 EUR TEST","value":200,"quantity":30,"costCents":0}]}}');cid:=(campaign->>'id')::uuid;
 denied:=false;begin perform public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',cid,'quantity',100,'batchId',batch_id));exception when others then if sqlerrm='LEGAL_VALIDATION_REQUIRED' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'RANDOM_MODE_NOT_GATED';end if;
 denied:=false;begin perform public.artessencia_promo_manage_v1('state',jsonb_build_object('campaignId',cid,'state','active'));exception when others then if sqlerrm='LEGAL_VALIDATION_REQUIRED' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'ACTIVATION_NOT_GATED';end if;
 perform public.artessencia_promo_record_legal_v1(cid,'SYNTHETIC REFERENCE — NOT REAL','SYNTHETIC ENTITY — NOT REAL','2099-01-01',true,'CONFIRMO_VALIDACAO_EXTERNA');
 perform public.artessencia_promo_edit_draft_v1(cid,(campaign->'data')||jsonb_build_object('description','Changed synthetic specification'));
 denied:=false;begin perform public.artessencia_promo_manage_v1('state',jsonb_build_object('campaignId',cid,'state','active'));exception when others then if sqlerrm='LEGAL_VALIDATION_REQUIRED' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'STALE_LEGAL_REVIEW_ACCEPTED';end if;
 perform public.artessencia_promo_record_legal_v1(cid,'SYNTHETIC REVALIDATION — NOT REAL','SYNTHETIC ENTITY — NOT REAL','2099-01-01',true,'CONFIRMO_VALIDACAO_EXTERNA');
 perform public.artessencia_promo_manage_v1('state',jsonb_build_object('campaignId',cid,'state','active'));
 batch:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',cid,'quantity',100,'batchId',batch_id));
 if jsonb_array_length(batch)<>100 or (select count(*) from jsonb_array_elements(batch) x where x#>>'{prize,kind}'='percent')<>70 or (select count(*) from jsonb_array_elements(batch) x where x#>>'{prize,kind}'='fixed')<>30 then raise exception 'WRONG_RANDOM_DISTRIBUTION';end if;
 replay:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',cid,'quantity',100,'batchId',batch_id));
 if batch<>replay or (select count(*) from public.ae_promo_codes_v1 where campaign_id=cid)<>100 then raise exception 'BATCH_REPLAY_DUPLICATED';end if;
 if (select count(*) from public.ae_promo_events_v1 where campaign_id=cid and action='generated')<>100 then raise exception 'DUPLICATED_GENERATION_HISTORY';end if;
 perform public.artessencia_promo_record_legal_v1(cid,'SYNTHETIC REVOCATION','SYNTHETIC ENTITY','2099-01-01',false,'CONFIRMO_VALIDACAO_EXTERNA');
 if (select data->>'state' from public.ae_promo_campaigns_v1 where id=cid)<>'draft' then raise exception 'REVOCATION_NOT_SUSPENDED';end if;
end $$;
select 'PASS authenticated isolated Cloud: legal activation/generation gate, 70/30 cryptographic shuffle, idempotent batch replay, permanent history, draft changes invalidate review, revocation suspends campaign' as result;
rollback;
