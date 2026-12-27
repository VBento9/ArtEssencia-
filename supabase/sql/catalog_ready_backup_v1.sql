-- Primeiro passo da transação do ensaio. Guarda apenas definições de funções.
create table ae_promo_private.ready_rollback_v1(
 signature text primary key, previous_def text not null, installed_hash text
);
revoke all on ae_promo_private.ready_rollback_v1 from public,anon,authenticated;
insert into ae_promo_private.ready_rollback_v1(signature,previous_def)
 select s,pg_get_functiondef(s::regprocedure)
 from unnest(array['public.store_public_catalog_v1()',
  'ae_promo_private.catalog_submit_order_core_v2(jsonb)',
  'ae_promo_private.catalog_quote_core_v1(jsonb)',
  'public.catalog_quote_promo_v1(jsonb)',
  'public.catalog_submit_promo_order_v1(jsonb)',
  'public.artessencia_confirm_catalog_order_v1(uuid,jsonb)']) s;
