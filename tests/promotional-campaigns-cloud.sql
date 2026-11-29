-- Run only on thqhyetvxledlgjdtmzp. Every synthetic fixture is rolled back.
begin;
insert into auth.users(id,email) values('05c76413-1afc-4bc8-82ec-16afdb1eb6f1','promo-fixture@example.invalid');
select set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
set local role authenticated;
do $$
declare n integer; cid uuid; response jsonb; counts integer; denied boolean;
begin
 foreach n in array array[50,100,500] loop
 response:=public.artessencia_promo_manage_v1('create',jsonb_build_object('data',jsonb_build_object('name','TESTE ISOLADO '||n,'prefix','TEST','start','2026-11-29','end','2027-02-28','state','draft','budgetCents',10000,'minimumCents',0,'quantity',n,'prizes',jsonb_build_array(jsonb_build_object('kind','percent','label','10% DE DESCONTO','value',1000,'quantity',n-1,'costCents',0),jsonb_build_object('kind','fixed','label','2 EUROS','value',200,'quantity',1,'costCents',0)))));
 cid:=(response->>'id')::uuid;
 response:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',cid,'quantity',n));
 if jsonb_array_length(response)<>n then raise exception 'Wrong count'; end if;
 select count(distinct code) into counts from public.ae_promo_codes_v1 where campaign_id=cid;
 if counts<>n then raise exception 'Collision'; end if;
 select count(*) into counts from public.ae_promo_codes_v1 where campaign_id=cid and prize->>'kind'='fixed';
 if counts<>1 then raise exception 'Wrong distribution'; end if;
 denied:=false;
 begin perform public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',cid,'quantity',1));exception when others then if sqlerrm='CAMPAIGN_CAPACITY' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'Exceeded capacity';end if;
 perform public.artessencia_promo_manage_v1('transition',jsonb_build_object('campaignId',cid,'state','printed','codes',jsonb_build_array(response->0->>'code')));
 denied:=false;
 begin update public.ae_promo_codes_v1 set state='used' where campaign_id=cid;exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'Direct writes allowed';end if;
 perform set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f2',true);
 select count(*) into counts from public.ae_promo_codes_v1 where campaign_id=cid;
 if counts<>0 then raise exception 'RLS leak';end if;
 denied:=false;
 begin perform public.artessencia_promo_manage_v1('state',jsonb_build_object('campaignId',cid,'state','closed'));exception when others then if sqlerrm='CAMPAIGN_NOT_FOUND' then denied:=true;else raise;end if;end;
 if not denied then raise exception 'Cross-owner mutation';end if;
 perform set_config('request.jwt.claim.sub','05c76413-1afc-4bc8-82ec-16afdb1eb6f1',true);
 raise notice 'PASS: %, distribution, uniqueness, capacity, transitions, write protection, RLS',n;
 end loop;
end $$;
rollback;
