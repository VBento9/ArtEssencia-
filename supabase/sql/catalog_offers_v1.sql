-- ArtEssencia · Ofertas e ocasiões, versão 1. Preparação manual, fora de migrations.
-- A função de conteúdo mantém o OID, o titular e os privilégios existentes.
-- Cada assinatura é verificada antes de modificar a leitura pública.
begin;
set local search_path = '';
set local lock_timeout = '4s';
set local statement_timeout = '30s';
select pg_advisory_xact_lock(281207,1);

do $install$
declare body text; dependency record;
begin
 if exists(select from pg_proc where pronamespace='public'::regnamespace
           and proname in ('artessencia_offers_editor_v1','artessencia_save_offers_v1'))
 then raise exception 'Já há funções de ofertas. Não substituir nem criar sobrecargas.';end if;
 if not exists(select from pg_proc where oid='public.artessencia_catalog_navigation_is_owner_v1()'::regprocedure
               and prorettype='boolean'::regtype and not proretset)
    or not exists(select from pg_proc where oid='auth.uid()'::regprocedure
               and prorettype='uuid'::regtype and not proretset)
 then raise exception 'É necessário verificar a autenticação e o titular.';end if;
 for dependency in select * from (values
   -- O Catálogo exige uma ficha válida para cada referência de Backoffice.
   ('public.store_public_catalog_v1()','8770f82544a54f43e04f42223969a836a44095518af295d6146b114caa4ea194'),
   ('public.store_public_navigation_v1()','c2df4d7cc8cb213f4f5ced78ac9714a7a3240e3336849769196ff991b7d20f35'),
   ('public.artessencia_catalog_navigation_valid_v1(jsonb)','a205704ab2af635b3f6d50949e1e8e6f0e4dd54673979098fe4ac7c39a1e4994'),
   ('public.artessencia_product_revision_guard_v1()','89698760e3ec7597a93e0d7a4d048f1c88bf1aa6d8ddbcb623ebcb9ae02420f9')
 ) d(signature, fingerprint) loop
   if not exists(select from pg_proc where oid=dependency.signature::regprocedure
           and encode(sha256(convert_to(prosrc,'UTF8')),'hex')=dependency.fingerprint)
   then raise exception 'Contrato diferente da versão testada em %.',dependency.signature;end if;
 end loop;
 if not exists(select from pg_trigger where tgrelid='public.artessencia_v1_products'::regclass
   and tgfoid='public.artessencia_product_revision_guard_v1()'::regprocedure and tgenabled in ('O','A')
   and tgtype & 19=19)
 then raise exception 'Proteção de revisão da ficha ausente.';end if;
 if (select count(*) from pg_class where oid in ('public.artessencia_shop_settings'::regclass,
        'public.artessencia_v1_products'::regclass) and relrowsecurity)<>2
   or not has_table_privilege('authenticated','public.artessencia_shop_settings','SELECT')
   or not has_table_privilege('authenticated','public.artessencia_shop_settings','UPDATE')
   or not has_table_privilege('authenticated','public.artessencia_shop_settings','INSERT')
   or not has_table_privilege('authenticated','public.artessencia_v1_products','SELECT')
   or not has_table_privilege('authenticated','public.artessencia_v1_products','UPDATE')
   or not has_table_privilege('authenticated','public.artessencia_shop_special_editions','SELECT')
   or not has_table_privilege('authenticated','public.store_products','SELECT')
   or not has_function_privilege('authenticated','public.artessencia_catalog_navigation_is_owner_v1()','EXECUTE')
   or not has_function_privilege('authenticated','public.store_public_navigation_v1()','EXECUTE')
   or not has_function_privilege('anon','public.store_public_catalog_v1()','EXECUTE')
   or not has_function_privilege('anon','public.store_public_navigation_v1()','EXECUTE')
   or not has_function_privilege('anon','public.store_public_content_v3()','EXECUTE')
 then raise exception 'Falta um pré-requisito de acesso. Não alterar permissões automaticamente.';end if;
 select prosrc into strict body from pg_proc where oid='public.store_public_content_v3()'::regprocedure
    and prolang=(select oid from pg_language where lanname='sql')
    and prosecdef and provolatile='s' and not proretset and prorettype='jsonb'::regtype
    and proconfig=array['search_path=public']
    and not proisstrict and not proleakproof and proparallel='u';
 if encode(sha256(convert_to(body,'UTF8')),'hex')<>'1635f02c6cb9c69c8b78d201f613db4fa6f1f43d6267cec360082e80c1db736a'
 then raise exception 'A definição do conteúdo público mudou. Rever antes de continuar.';end if;
 -- Não alterar contacto, entregas, edições nem outros campos da página inicial.
 body:=replace(body,'settings as (',$extra$/* ae_offers_01 */
-- O mesmo critério alimenta as sugestões públicas e o editor privado.
-- Evita uma segunda execução da projeção de stock e fragrâncias.
ae_fichas as materialized (
 select p.id, p.data, p.updated_at, p.data->>'code' as code,
        count(*) over (partition by lower(trim(p.data->>'code'))) as n
 from public.artessencia_v1_products p
 where p.user_id=(select user_id from owner)
),
ae_online as materialized (
 select sp.code, sp.slug, sp.id, sp.backoffice_product_id,
        sp.image_url,sp.name, count(*) over (partition by lower(trim(sp.code))) as n
 from public.store_products sp where sp.active and sp.available
),
ae_exclusivos as (
 select x->>'id' as id,x->>'code' as code,x->>'backoffice_product_id' as bid,
        case when e.active and (e.starts_at is null or e.starts_at<=now())
                           and (e.ends_at is null or e.ends_at>=now()) then 3
             when e.active and e.starts_at>now() then 2
             when e.ends_at<now() then 1 else 0 end as phase
 from public.artessencia_shop_special_editions e
 cross join lateral jsonb_array_elements(case when jsonb_typeof(e.data->'products')='array'
   then e.data->'products' else '[]'::jsonb end) x
 where e.user_id=(select user_id from owner) and lower(trim(x->>'exclusive')) in ('true','t','yes','y','on','1')
),
ae_elegiveis as materialized (
 select f.code, f.id, o.image_url from ae_fichas f
 join ae_online o on o.backoffice_product_id::text=f.id::text and o.code=f.code
 where f.n=1 and o.n=1 and jsonb_typeof(f.data->'code')='string' and f.data->'shopVisible'='true'::jsonb
 and coalesce(f.data->>'publicReleasePendingV1803','false')='false'
 and coalesce(f.data->>'archivedV1803','false')='false'
 and nullif(trim(o.slug),'') is not null and nullif(trim(f.code),'') is not null
 and (coalesce(f.data->>'name','')||' '||coalesce(o.name,'')) !~* '(^|[^[:alnum:]])teste([^[:alnum:]]|$)'
 and not exists(select from ae_online q where q.id<>o.id and o.slug in (q.slug,q.id::text,q.code,q.backoffice_product_id::text))
 and not exists(select from ae_exclusivos e where
        e.id in (f.id::text,o.id::text,o.code) or e.bid=f.id::text or e.code=o.code)
),
/* ae_offers_02 */
settings as ($extra$);
 body:=replace(body,$old$'homepage',coalesce((select data->'homepage' from settings),'{}'::jsonb)$old$,$filtered$/* ae_offers_03 */
'homepage',case when not coalesce((select data->'homepage' from settings),'{}'::jsonb) ? 'catalogGiftIdeasV1'
then coalesce((select data->'homepage' from settings),'{}'::jsonb)
else jsonb_set((select data->'homepage' from settings),'{catalogGiftIdeasV1}',
 coalesce((select jsonb_agg(jsonb_build_object('label',a->>'label','code',e.code,'enabled',true) order by pos)
  from settings s cross join lateral jsonb_array_elements(
   case when jsonb_typeof(s.data#>'{homepage,catalogGiftIdeasV1}')='array'
    then s.data#>'{homepage,catalogGiftIdeasV1}' else '[]'::jsonb end
  ) with ordinality as z(a,pos)
  join ae_elegiveis e on e.code=a->>'code'
  where a->'enabled'='true'::jsonb and jsonb_typeof(a->'label')='string'
    and jsonb_typeof(a->'code')='string' and nullif(trim(a->>'label'),'') is not null
 ),'[]'::jsonb)) end
/* ae_offers_04 */$filtered$);
 if encode(sha256(convert_to(body,'UTF8')),'hex')<>'5c753a69b39c851167eb074dc7873eb5dbf5e86758656afe7bbaef9045384c14'
 then raise exception 'A transformação da leitura pública não coincide com a versão testada.';end if;
 execute format('create or replace function public.store_public_content_v3()
   returns jsonb language sql stable security definer set search_path to %L as %L', '',body);
end $install$;

create function public.artessencia_offers_editor_v1() returns jsonb
language plpgsql stable security invoker set search_path='' as $editor$
declare result jsonb; navigation jsonb;
begin
 if auth.uid() is null or not coalesce(public.artessencia_catalog_navigation_is_owner_v1(),false)
    or not row_security_active('public.artessencia_shop_settings'::regclass)
    or not row_security_active('public.artessencia_v1_products'::regclass)
 then raise exception 'Sessão não autorizada.' using errcode='42501'; end if;
 navigation:=public.store_public_navigation_v1();
 with owner as (select auth.uid() as user_id),
 -- O mesmo critério alimenta as sugestões públicas e o editor privado.
-- Evita uma segunda execução da projeção de stock e fragrâncias.
ae_fichas as materialized (
 select p.id, p.data, p.updated_at, p.data->>'code' as code,
        count(*) over (partition by lower(trim(p.data->>'code'))) as n
 from public.artessencia_v1_products p
 where p.user_id=(select user_id from owner)
),
ae_online as materialized (
 select sp.code, sp.slug, sp.id, sp.backoffice_product_id,
        sp.image_url,sp.name, count(*) over (partition by lower(trim(sp.code))) as n
 from public.store_products sp where sp.active and sp.available
),
ae_exclusivos as (
 select x->>'id' as id,x->>'code' as code,x->>'backoffice_product_id' as bid,
        case when e.active and (e.starts_at is null or e.starts_at<=now())
                           and (e.ends_at is null or e.ends_at>=now()) then 3
             when e.active and e.starts_at>now() then 2
             when e.ends_at<now() then 1 else 0 end as phase
 from public.artessencia_shop_special_editions e
 cross join lateral jsonb_array_elements(case when jsonb_typeof(e.data->'products')='array'
   then e.data->'products' else '[]'::jsonb end) x
 where e.user_id=(select user_id from owner) and lower(trim(x->>'exclusive')) in ('true','t','yes','y','on','1')
),
ae_elegiveis as materialized (
 select f.code, f.id, o.image_url from ae_fichas f
 join ae_online o on o.backoffice_product_id::text=f.id::text and o.code=f.code
 where f.n=1 and o.n=1 and jsonb_typeof(f.data->'code')='string' and f.data->'shopVisible'='true'::jsonb
 and coalesce(f.data->>'publicReleasePendingV1803','false')='false'
 and coalesce(f.data->>'archivedV1803','false')='false'
 and nullif(trim(o.slug),'') is not null and nullif(trim(f.code),'') is not null
 and (coalesce(f.data->>'name','')||' '||coalesce(o.name,'')) !~* '(^|[^[:alnum:]])teste([^[:alnum:]]|$)'
 and not exists(select from ae_online q where q.id<>o.id and o.slug in (q.slug,q.id::text,q.code,q.backoffice_product_id::text))
 and not exists(select from ae_exclusivos e where
        e.id in (f.id::text,o.id::text,o.code) or e.bid=f.id::text or e.code=o.code)
)
 ,conf as (select updated_at,data#>'{homepage,catalogGiftIdeasV1}' as ideas
  from public.artessencia_shop_settings where user_id=auth.uid())
 select jsonb_build_object(
 'owner',auth.uid(),
 'revision',jsonb_build_object('exists',exists(select from conf),'stamp',(select updated_at from conf),
   'ideas',coalesce((select ideas from conf),'[]'::jsonb)),
 'navigation',navigation,
 -- Esta capacidade depende da configuração e da função de classificação.
 -- A ausência de qualquer uma delas não impede a edição das ocasiões.
 'canClassifyPlaster',coalesce(navigation#>'{taxonomy,categories}' @> '[{"id":"gesso","enabled":true}]'::jsonb,false)
    and exists(select from pg_proc p
      where p.oid=to_regprocedure('public.artessencia_save_catalog_classifications_v1(jsonb,jsonb,jsonb)')
        and not p.prosecdef and not p.proretset and p.prorettype='jsonb'::regtype
        and p.proconfig=array['search_path=""']
        and has_function_privilege(current_user,p.oid,'EXECUTE')
        and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='bead5050d2dd071cc70d34e4f7ef0e269950362bed648f0ab3677e7253e39c94'),
 'products',coalesce((select jsonb_agg(jsonb_build_object(
   'id',f.id,'code',f.code,'name',f.data->>'name','stamp',f.updated_at,
   'category',f.data#>>'{catalogNavigationV1,category_id}',
   'material',f.data#>'{publicCharacteristics,materialType}',
   'materialAlt',f.data#>'{publicCharacteristics,material_type}',
   'image',e.image_url,'unique',f.n=1,
   'reason',case when f.n<>1 then 'Referência ambígua.'
    when f.data->>'shopVisible'='false' then 'Oculta no Catálogo Digital.'
    when stage.phase=3 then 'Exclusiva de uma edição em curso.'
    when stage.phase=2 then 'Exclusiva de uma edição futura.'
    when stage.phase=1 then 'Fora de época. A edição exclusiva terminou.'
    when stage.phase=0 then 'Reservada a uma edição inativa.'
    when e.id is null then 'Indisponível no Catálogo.'
    else '' end
   ) order by f.code,f.id)
   from ae_fichas f left join ae_elegiveis e on e.id=f.id
   left join lateral (
     select max(x.phase) as phase from ae_exclusivos x
     where f.id::text in (x.id,x.bid) or f.code in (x.id,x.code)
       or exists(select from ae_online s where s.backoffice_product_id::text=f.id::text and x.id=s.id::text)
   ) stage on true
   where nullif(trim(f.code),'') is not null),'[]'::jsonb)) into result;
 return result;
end $editor$;

create function public.artessencia_save_offers_v1(p_revision jsonb,p_groups jsonb,p_plaster jsonb,p_navigation jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $save$
declare
 holder uuid:=auth.uid(); before_state jsonb; config jsonb; ideas jsonb;
 label text; normalized text; requested jsonb; entry jsonb; item jsonb; code text;
 carried jsonb; next_list jsonb; old jsonb; inserted boolean; group_label text;
 row_before public.artessencia_v1_products%rowtype; actual jsonb; gesso jsonb;
 after_config jsonb; updates jsonb:='[]'; stamp timestamptz; allowed text[];
begin
 if holder is null or not coalesce(public.artessencia_catalog_navigation_is_owner_v1(),false)
    or not row_security_active('public.artessencia_shop_settings'::regclass)
    or not row_security_active('public.artessencia_v1_products'::regclass)
 then raise exception 'Sessão não autorizada.' using errcode='42501'; end if;
 if jsonb_typeof(p_groups) is distinct from 'object' or jsonb_typeof(p_plaster) is distinct from 'array'
 then raise exception 'Formato de edição inválido.' using errcode='22023';end if;
 if octet_length(p_groups::text)>100000 or jsonb_array_length(p_plaster)>25 or octet_length(p_plaster::text)>20000
 then raise exception 'Pedido de edição inválido.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(281207,1);
 select data,updated_at into config,stamp from public.artessencia_shop_settings where user_id=holder for update;
 before_state:=public.artessencia_offers_editor_v1();
 if p_revision is distinct from before_state->'revision' or (jsonb_array_length(p_plaster)>0 and p_navigation is distinct from before_state->'navigation')
 then raise exception 'A seleção ou a categoria mudou.' using errcode='40001'; end if;
 -- Recusar todo o pedido, antes de qualquer escrita, se incluir uma
 -- classificação sem a categoria ativa e a função verificada.
 if jsonb_array_length(p_plaster)>0 and before_state->'canClassifyPlaster' is distinct from 'true'::jsonb
 then raise exception 'A classificação de peças em gesso não está disponível.' using errcode='22023';end if;
 ideas:=p_revision->'ideas';
 if (p_revision->'exists'='true'::jsonb and jsonb_typeof(config) is distinct from 'object') or jsonb_typeof(ideas) is distinct from 'array' or (config ? 'homepage' and jsonb_typeof(config->'homepage') is distinct from 'object') then
  raise exception 'Confirma o formato das definições.' using errcode='22023'; end if;
 allowed:=array['Para agradecer','Aniversário','Casa nova','Lembrancinhas · Casamento','Lembrancinhas · Batizado',
                'Lembrancinhas · Comunhão e profissão de fé','Lembrancinhas · Aniversário','Lembrancinhas · Empresas'];
 for label,requested in select key,value from jsonb_each(p_groups) loop
  if not (label=any(allowed)) or jsonb_typeof(requested)<>'array'
    then raise exception 'Ocasião inválida.' using errcode='22023'; end if;
  normalized:=lower(normalize(label,NFC));
  select coalesce(jsonb_agg(t order by idx),'[]'::jsonb) into old
   from jsonb_array_elements(ideas) with ordinality a(t,idx) where t->'enabled'='true'::jsonb
    and lower(normalize(regexp_replace(trim(t->>'label'),'[[:space:]]+',' ','g'),NFC))=normalized;
  if (select count(distinct t->>'code') from jsonb_array_elements(old) t)<>jsonb_array_length(old)
    or (select count(distinct t) from jsonb_array_elements(requested) t)<>jsonb_array_length(requested)
    then raise exception 'Referência repetida.' using errcode='22023'; end if;
  carried:='[]';
  for entry in select value from jsonb_array_elements(requested) loop
   code:=entry#>>'{}';
   if jsonb_typeof(entry)<>'string' or nullif(trim(code),'') is null then raise exception 'Referência inválida.' using errcode='22023'; end if;
   select t into item from jsonb_array_elements(old) t where t->>'code'=code;
   if item is null then
    if not exists(select from jsonb_array_elements(before_state->'products') x where x->>'code'=code and x->>'reason'='')
      then raise exception 'Referência indisponível para esta ocasião.' using errcode='22023'; end if;
    item:=jsonb_build_object('label',label,'code',code,'enabled',true);
   end if;
   carried:=carried||jsonb_build_array(item);
  end loop;
  inserted:=false; next_list:='[]';
  for item in select value from jsonb_array_elements(ideas) loop
   group_label:=lower(normalize(regexp_replace(trim(item->>'label'),'[[:space:]]+',' ','g'),NFC));
   if item->'enabled'='true'::jsonb and group_label=normalized then
    if not inserted then next_list:=next_list||carried;inserted:=true;end if;
   else next_list:=next_list||jsonb_build_array(item);end if;
  end loop;
  ideas:=case when inserted then next_list else next_list||carried end;
 end loop;
 for item in select value from jsonb_array_elements(p_plaster) order by value->>'id' loop
  if jsonb_typeof(item) is distinct from 'object' or (item-'id'-'code'-'stamp'-'assigned')<>'{}'::jsonb
   or jsonb_typeof(item->'id') is distinct from 'string' or jsonb_typeof(item->'code') is distinct from 'string'
   or jsonb_typeof(item->'assigned') is distinct from 'boolean' or jsonb_typeof(item->'stamp') is distinct from 'string'
   then raise exception 'Falta a versão da ficha.' using errcode='22023'; end if;
  select * into row_before from public.artessencia_v1_products where id=(item->>'id')::uuid and user_id=holder for update;
  if not found or row_before.updated_at is distinct from (item->>'stamp')::timestamptz
   or row_before.data->>'code' is distinct from item->>'code' or not exists(
    select from jsonb_array_elements(before_state->'products') x where x->>'id'=item->>'id' and x->'unique'='true'::jsonb)
   then raise exception 'A ficha mudou.' using errcode='40001'; end if;
  gesso:=row_before.data->'publicCharacteristics';actual:=row_before.data->'catalogNavigationV1';
  if coalesce(lower(trim(gesso->>'materialType')),lower(trim(gesso->>'material_type')),'')<>'gesso'
   or coalesce(lower(trim(gesso->>'material_type')),'gesso')<>'gesso'
   or (actual is not null and actual<>'null'::jsonb and actual not in ('{"category_id":"gesso","subcategory_id":null}'::jsonb,'{"category_id":null,"subcategory_id":null}'::jsonb))
   or coalesce(actual->>'category_id'='gesso',false)=(item->'assigned'='true'::jsonb)
   then raise exception 'Confirma o material e a categoria existente.' using errcode='22023'; end if;
  updates:=updates||jsonb_build_array(jsonb_build_object('id',row_before.id,'expected_updated_at',row_before.updated_at,
   'before',jsonb_build_object('present',row_before.data?'catalogNavigationV1','value',actual),
   'after',jsonb_build_object('present',item->'assigned','value',case when item->'assigned'='true'::jsonb
    then '{"category_id":"gesso","subcategory_id":null}'::jsonb else null end)));
 end loop;
 if p_groups<>'{}'::jsonb and ideas is distinct from p_revision->'ideas' then
  config:=coalesce(config,'{}'::jsonb);
  config:=jsonb_set(config,'{homepage}',coalesce(config->'homepage','{}'::jsonb)||jsonb_build_object('catalogGiftIdeasV1',ideas));
  if p_revision->'exists'='true'::jsonb then
   update public.artessencia_shop_settings set data=config,updated_at=greatest(clock_timestamp(),stamp+interval '1 microsecond')
    where user_id=holder and updated_at is not distinct from stamp;
  else
   insert into public.artessencia_shop_settings(user_id,data,updated_at) values(holder,config,clock_timestamp()) on conflict(user_id) do nothing;
  end if;
  if not found then raise exception 'As definições mudaram.' using errcode='40001'; end if;
  select data into after_config from public.artessencia_shop_settings where user_id=holder;
  if after_config is distinct from config then raise exception 'As definições não correspondem à edição.' using errcode='23514';end if;
 end if;
 if jsonb_array_length(updates)>0 then
  if jsonb_array_length(public.artessencia_save_catalog_classifications_v1(p_navigation,null::jsonb,updates)) is distinct from jsonb_array_length(updates)
  then raise exception 'Classificação por confirmar.' using errcode='40001'; end if;
 end if;
 return public.artessencia_offers_editor_v1();
end $save$;

revoke all on function public.artessencia_offers_editor_v1(),public.artessencia_save_offers_v1(jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.artessencia_offers_editor_v1(),public.artessencia_save_offers_v1(jsonb,jsonb,jsonb,jsonb) to authenticated;
do $permissions$
begin
 if has_function_privilege('anon','public.artessencia_offers_editor_v1()','EXECUTE') or has_function_privilege('anon','public.artessencia_save_offers_v1(jsonb,jsonb,jsonb,jsonb)','EXECUTE')
 then raise exception 'Acesso anónimo inesperado.';end if;
end $permissions$;
notify pgrst,'reload schema';
commit;
