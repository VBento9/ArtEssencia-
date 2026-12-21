-- ArtEssencia · Ofertas e ocasiões, versão 1. Preparação manual, fora de migrations.
-- A função de conteúdo mantém o OID, o titular e os privilégios existentes.
-- Cada assinatura é verificada antes de modificar a leitura pública.
begin;
set local search_path = '';
set local lock_timeout = '4s';
set local statement_timeout = '30s';
select pg_advisory_xact_lock(281207,1);

-- Não apagar seleções nem desfazer edições posteriores. Se a função antiga
-- expuser conteúdo filtrado, a reversão inteira fica bloqueada.
do $revert$
declare body text; raw_ideas jsonb; public_ideas jsonb;
begin
 select prosrc into strict body from pg_proc where oid='public.store_public_content_v3()'::regprocedure
    and prolang=(select oid from pg_language where lanname='sql')
    and prosecdef and provolatile='s' and not proretset and prorettype='jsonb'::regtype
    and proconfig=array['search_path=""']
    and not proisstrict and not proleakproof and proparallel='u';
 if encode(sha256(convert_to(body,'UTF8')),'hex')<>'7dab95f9475381cae8ae5f83cf936372b80e37c225db05dfaa60d9e510f3e50b'
 then raise exception 'A definição do conteúdo público mudou. Rever antes de continuar.';end if;
 if not exists(select from pg_proc where oid='public.artessencia_offers_editor_v1()'::regprocedure
    and not prosecdef and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='f492c7c50b0b523f6c975d1f5adddab08a25d9b7d827c63f48f313e76c08dead')
 or not exists(select from pg_proc where oid='public.artessencia_save_offers_v1(jsonb,jsonb,jsonb,jsonb)'::regprocedure
    and not prosecdef and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='ed656edc4f2332f7b3f9d91c6ac923980f64f8f2c99a819179c4c96b1e545127')
 then raise exception 'O editor já foi alterado. Rever a reversão.';end if;
 lock table public.artessencia_shop_settings in share mode;
 select data#>'{homepage,catalogGiftIdeasV1}' into raw_ideas from public.artessencia_shop_settings where
   user_id=(select user_id from public.store_owner where active order by created_at limit 1);
 public_ideas:=public.store_public_content_v3()#>'{homepage,catalogGiftIdeasV1}';
 if raw_ideas is distinct from public_ideas
 then raise exception 'A versão anterior exporia informação agora filtrada. Conservar a proteção pública.';end if;
 body:=replace(body,substring(body from strpos(body,'/* ae_offers_01 */') for
    strpos(body,'settings as (')-strpos(body,'/* ae_offers_01 */')),'');
 body:=replace(body,substring(body from strpos(body,'/* ae_offers_03 */') for
    strpos(body,'/* ae_offers_04 */')+length('/* ae_offers_04 */')-strpos(body,'/* ae_offers_03 */')),$old$'homepage',coalesce((select data->'homepage' from settings),'{}'::jsonb)$old$);
 if encode(sha256(convert_to(body,'UTF8')),'hex')<>'1635f02c6cb9c69c8b78d201f613db4fa6f1f43d6267cec360082e80c1db736a'
 then raise exception 'A transformação da leitura pública não coincide com a versão testada.';end if;
 execute format('create or replace function public.store_public_content_v3()
   returns jsonb language sql stable security definer set search_path to %L as %L', 'public',body);
end $revert$;
drop function public.artessencia_save_offers_v1(jsonb,jsonb,jsonb,jsonb);
drop function public.artessencia_offers_editor_v1();
notify pgrst,'reload schema';
commit;
