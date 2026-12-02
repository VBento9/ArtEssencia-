-- TEST ONLY: synthetic data; execute after fixture and all six candidate SQL files in rollback transaction.
insert into auth.users(id,email) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321','catalog-promo-fixture@example.invalid');
select set_config('request.jwt.claim.sub','f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
insert into public.store_owner(user_id,active) values('f55e71c0-6c2a-4f4e-9af0-224f81e87321',true);
insert into public.artessencia_v1_products(user_id,id,name,data) values(auth.uid(),gen_random_uuid(),'Oferta de teste','{"name":"Oferta de teste","code":"GIFT","active":true}');
-- The candidate grants below are scoped to this rolled-back test transaction.
grant execute on function public.catalog_quote_promo_v1(jsonb),public.catalog_submit_promo_order_v1(jsonb) to anon;
do $$
declare award jsonb; campaign jsonb; codes jsonb; k text; p jsonb; q jsonb; res jsonb; confirmed jsonb; i integer:=0; rid uuid; owner_id uuid:=auth.uid(); state text;
begin
 for award in select value from jsonb_array_elements('[{"kind":"product","label":"Oferta","productCode":"GIFT","units":2},{"kind":"custom","label":"Personalização","instructions":"Instrução interna"},{"kind":"voucher","label":"Vale","value":350},{"kind":"fixed","label":"Desconto","value":250},{"kind":"shipping","label":"Portes"}]') loop
  i:=i+1;
  campaign:=public.artessencia_promo_manage_v1('create',jsonb_build_object('data',jsonb_build_object('name','Benefício sintético','prefix','TEST','start','2020-01-01','end','2099-01-01','state','active','budgetCents',100000,'minimumCents',0,'quantity',1,'prizes',jsonb_build_array(award||'{"quantity":1,"costCents":25}'::jsonb))));
  codes:=public.artessencia_promo_manage_v1('generate',jsonb_build_object('campaignId',campaign->>'id','quantity',1));
  k:=codes->0->>'code';
 p:=jsonb_build_object('kind','order','name','Synthetic Customer','phone','91000000'||i,'email','test@example.invalid','message','Synthetic order for test','privacy_consent',true,'client_request_id',gen_random_uuid(),'delivery_date',current_date+10,'promo_code',k,'expected_discount',2,'requested_order','{"version":2,"items":[{"version":1,"product_ref":"CANDLE","quantity":2,"price_mode":"fixed","unit_price":10,"colors":[],"fragrance":""}]}'::jsonb);
  perform set_config('request.jwt.claim.sub','',true);
  set local role anon;
  q:=public.catalog_quote_promo_v1(p);
  if award->>'kind'='shipping' then
   if q->>'error' is distinct from 'PROMO_REJECTED' then raise exception 'Portes aceites no Catálogo';end if;
   reset role;perform set_config('request.jwt.claim.sub',owner_id::text,true);continue;
  end if;
  if q->>'error' is not null or (q->>'discount')::numeric is distinct from coalesce((award->>'value')::numeric/100,0) then raise exception 'Pré-validação inválida: %',q;end if;
  p:=p||jsonb_build_object('expected_discount',q->'discount');
  if award->>'kind' in ('product','custom') then
   if q#>>'{benefit,kind}' is distinct from award->>'kind' or q->'benefit' ?| array['instructions','costCents','costSnapshot'] then raise exception 'Oferta pública inválida';end if;
   if public.catalog_submit_promo_order_v1(p)->>'error' is distinct from 'PROMO_CHANGED' then raise exception 'Oferta em falta aceite';end if;
   p:=p||jsonb_build_object('expected_benefit',q->'benefit');
  end if;
  res:=public.catalog_submit_promo_order_v1(p);
  if res->>'request_id' is null or res->'promotion' is distinct from q-'reserved' then raise exception 'Receção inválida: %',res;end if;
  if public.catalog_submit_promo_order_v1(p) is distinct from res then raise exception 'Repetição inválida';end if;
  reset role;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  set local role authenticated;
  confirmed:=public.artessencia_confirm_catalog_order_v1((res->>'request_id')::uuid,jsonb_build_object('id','AS-2026-900'||i,'delivery',current_date+10,'payment','Outro','items','[{"code":"CANDLE","name":"Vela","qty":2,"price":10}]'::jsonb))->'order';
  reset role;
  if confirmed->'total' is distinct from q->'total' or confirmed->'discountTotal' is distinct from q->'discount' then raise exception 'Valor da confirmação incorreto';end if;
  if award->>'kind'='product' and (jsonb_array_length(confirmed->'items')<>2 or confirmed#>>'{items,1,promoGiftCode}' is distinct from k or confirmed#>'{items,1,qty}' is distinct from '2'::jsonb or confirmed#>'{items,1,price}' is distinct from '0'::jsonb) then raise exception 'Linha de oferta inválida';end if;
  rid:=(confirmed->>'_rid')::uuid;
  if award->>'kind'='custom' then
   if confirmed#>>'{promoCustomBenefit,status}' is distinct from 'pending' then raise exception 'Estado da oferta inválido';end if;
   perform public.artessencia_promo_prepare_custom_v1(rid);
  end if;
  update public.artessencia_v1_orders set status='Cancelado' where id=rid;
  select z.state into state from public.ae_promo_codes_v1 z where code=k;
  if state is distinct from (case when award->>'kind'='custom' then 'used' else 'generated' end) then raise exception 'Cancelamento inválido: %',state;end if;
 end loop;
end $$;
select 'PASS: ofertas, vales, descontos, portes exclusivos do Backoffice, anon e proprietário autenticado' as result;
