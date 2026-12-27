-- Backoffice 1.9.276 e Catálogo 2.7.48. Aplicar numa transação após catalog_stock_v1.
-- Não cria opções nem altera a configuração do comerciante ou os pedidos já recebidos.
set local lock_timeout='5s';
do $pre$
begin
 if md5(pg_get_functiondef('public.catalog_extras_save_v1'::regproc)) is distinct from 'fc3bf95b3962eb3f96faa8efd4a49813'
 or md5(pg_get_functiondef('public.catalog_extras_public_v1'::regproc)) is distinct from 'cdb036fbe04e8eb566b533dad210e82c'
 or md5(pg_get_functiondef('public.catalog_submit_with_extras_v1'::regproc)) is distinct from 'c691b084dd71e5671ff30adfbc3349a1'
 or md5(pg_get_functiondef('public.artessencia_confirm_catalog_extras_v1'::regproc)) is distinct from 'df8b209b45d45842a68247115d345b75'
 or not exists(select from pg_trigger where tgrelid='public.artessencia_v1_orders'::regclass and tgname='catalog_reserve_extras_v1' and tgenabled='O')
 then raise exception 'REVIEW_CURRENT_CATALOG_STOCK'; end if;
end $pre$;

-- Uma referência por perfil, uma ligação de stock por variante.
-- Medidas úteis em mm e peso em g, já com a margem da embalagem.
create function ae_promo_private.catalog_bag_validate_v1(cfg jsonb)
returns void language plpgsql immutable set search_path='' as $validate$
declare
 boxes jsonb:=coalesce(cfg->'bag_boxes','[]'); opts jsonb:=cfg->'options'; b jsonb; e jsonb;
 dim text; v jsonb; refs text[]:='{}'; ids text[]:='{}'; links text[]; sizes text[]:='{}'; k text;
begin
 if jsonb_typeof(boxes) is distinct from 'array' or jsonb_array_length(boxes)>50 then raise exception 'EXTRAS_INVALID';end if;
 for b in select value from jsonb_array_elements(boxes)
          union all select value->'bag' from jsonb_array_elements(opts) where value?'bag' loop
  if jsonb_typeof(b) is distinct from 'object' then raise exception 'EXTRAS_INVALID';end if;
  foreach dim in array array['w','d','h','g'] loop
   if jsonb_typeof(b->dim) is distinct from 'number' or (b->>dim)!~'^[1-9][0-9]{0,5}$'
      or (b->>dim)::int > (case when dim='g' then 100000 else 3000 end) then raise exception 'EXTRAS_INVALID';end if;
  end loop;
 end loop;
 for b in select value from jsonb_array_elements(boxes) loop
  if b-array['id','name','refs','w','d','h','g']<>'{}'::jsonb
    or coalesce(b->>'id','')!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or (b->>'id')=any(ids)
    or jsonb_typeof(b->'name') is distinct from 'string' or length(btrim(b->>'name'))<1
    or length(b->>'name')>80 or (b->>'name')~'[[:cntrl:]]'
    or jsonb_typeof(b->'refs') is distinct from 'array' or jsonb_array_length(b->'refs') not between 1 and 100
  then raise exception 'EXTRAS_INVALID';end if;
  ids:=array_append(ids,b->>'id');
  for v in select value from jsonb_array_elements(b->'refs') loop
   k:=v#>>'{}';
   if jsonb_typeof(v) is distinct from 'string' or length(k) not between 1 and 45 or k<>btrim(k)
      or k~'[[:cntrl:]]' or lower(k)=any(refs) then raise exception 'EXTRAS_INVALID';end if;
   refs:=array_append(refs,lower(k));
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(opts) where value?'bag' loop
  b:=e->'bag';
  if b-array['style','size','w','d','h','g','boxes']<>'{}'::jsonb
    or jsonb_typeof(b->'style') is distinct from 'string' or length(b->>'style') not between 1 and 50
    or jsonb_typeof(b->'size') is distinct from 'string' or length(b->>'size') not between 1 and 20
    or btrim(b->>'style')<>b->>'style' or btrim(b->>'size')<>b->>'size'
    or (b->>'size')~'[[:cntrl:]]' or (b->>'style')~'[[:cntrl:]]'
    or jsonb_typeof(b->'boxes') is distinct from 'array' or jsonb_array_length(b->'boxes') not between 1 and 50
    or coalesce(btrim(e->>'stock_ref'),'')='' or (e->>'id')=any(ids)
    or (select count(*) from jsonb_array_elements(opts) o where o->>'stock_ref'=e->>'stock_ref')<>1
  then raise exception 'EXTRAS_INVALID';end if;
  k:=lower(jsonb_build_array(b->>'style',b->>'size')::text);
  if k=any(sizes) then raise exception 'EXTRAS_INVALID';end if;
  sizes:=array_append(sizes,k);
  links:='{}';
  for v in select value from jsonb_array_elements(b->'boxes') loop
   k:=v#>>'{}';
   if jsonb_typeof(v) is distinct from 'string' or not(k=any(ids)) or k=any(links) then raise exception 'EXTRAS_INVALID';end if;
   links:=array_append(links,k);
  end loop;
 end loop;
end $validate$;
revoke all on function ae_promo_private.catalog_bag_validate_v1(jsonb) from public,anon,authenticated;

-- Uma unidade do artigo corresponde a uma caixa. As dimensões são úteis, em mm.
-- O mesmo cálculo é usado na consulta e na validação do pedido no servidor.
create or replace function ae_promo_private.catalog_bag_plans_v1(
 p_owner uuid,p_config jsonb,p_state jsonb,p_items jsonb
) returns jsonb language plpgsql stable security invoker set search_path='' as $plans$
declare
 parcels jsonb; units int; mass bigint; free_stock jsonb;
 family record; variant jsonb; bag jsonb; part jsonb; target jsonb;
 mode_name text; picked jsonb; lines jsonb; chosen text; needed int;
 width_mm int; depth_mm int; x int; y int; row_depth int;
 w int; d int; pass int; n int; fits boolean;
 plans jsonb:='[]';
begin
 if p_owner is null or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_typeof(p_config->'bag_boxes') is distinct from 'array'
    or jsonb_typeof(p_config->'options') is distinct from 'array'
    or jsonb_typeof(p_state->'stock') is distinct from 'array' then return plans; end if;
 if jsonb_array_length(p_items) not between 1 and 50
    or jsonb_array_length(p_config->'options') not between 1 and 30 then return plans; end if;
 if exists(select from jsonb_array_elements(p_items) t(v)
   where jsonb_typeof(v->'product_ref') is distinct from 'string' or btrim(v->>'product_ref')=''
      or jsonb_typeof(v->'quantity') is distinct from 'number' or v->>'quantity' !~ '^[1-9][0-9]?$')
 then return plans; end if;

 -- Uma referência sem caixa, ou ligada a várias caixas, exige confirmação.
 with basket as (
   select v->>'product_ref' ref,sum((v->>'quantity')::int)::int qty
   from jsonb_array_elements(p_items) t(v) group by 1
 ), mapped as (
   select b, sum(a.qty)::int qty from basket a
   left join lateral (
     select (jsonb_agg(v)->0) b from jsonb_array_elements(p_config->'bag_boxes') t(v)
     where v->'refs' ? a.ref having count(*)=1
   ) m on true group by b
 )
 select jsonb_agg((b-'refs'-'name')||jsonb_build_object('qty',qty)
                  order by greatest((b->>'w')::int,(b->>'d')::int) desc,
                           least((b->>'w')::int,(b->>'d')::int) desc,b->>'id'),
        sum(qty),sum((b->>'g')::bigint*qty)
 into parcels,units,mass from mapped having bool_and(b is not null);
 if units is null or units>99 or mass is null then return plans; end if;

 -- A mesma regra de reserva da produção, inclusive para entregas futuras.
 with reserved as (
   select item->>'stock_ref' ref,sum((item->>'qty')::numeric) qty
   from public.artessencia_v1_orders o
   cross join lateral jsonb_array_elements(o.data#>'{catalogExtrasV1,items}') item
   where o.user_id=p_owner and o.data?'catalogExtrasV1'
     and o.status in ('Confirmada','Em produção','Produção') and coalesce(item->>'stock_ref','')<>''
     and not exists(select from jsonb_array_elements(p_state->'productionRuns') r where r->'orders' ? (o.data->>'id'))
   group by 1
 ), stock as (
   select s->>'name' ref,min(case when lower(btrim(s->>'unit')) in ('un','uni','unidade','unidades')
                          and jsonb_typeof(s->'qty')='number' then (s->>'qty')::numeric end) qty
   from jsonb_array_elements(p_state->'stock') s
   where s->>'name' in (select v->>'stock_ref' from jsonb_array_elements(p_config->'options') t(v)
                        where v?'bag' and coalesce(v->>'stock_ref','')<>'')
   group by 1 having count(*)=1
 )
 select jsonb_object_agg(s.ref,s.qty-coalesce(r.qty,0)) into free_stock
 from stock s left join reserved r using(ref) where s.qty is not null;
 if free_stock is null then return plans; end if;

 -- O volume serve só para ordenar tamanhos. A compatibilidade é verificada nas três dimensões.
 for family in
   select v#>>'{bag,style}' style,
          jsonb_agg(v order by (v#>>'{bag,w}')::bigint*(v#>>'{bag,d}')::bigint*(v#>>'{bag,h}')::bigint,
                               (v->>'price_cents')::int,pos) variants
   from jsonb_array_elements(p_config->'options') with ordinality t(v,pos)
   where v->'active'='true'::jsonb and jsonb_typeof(v->'bag')='object'
   group by 1 order by min(pos)
 loop
  <<modes>>
  foreach mode_name in array array['joint','individual'] loop
   if mode_name='individual' and units=1 then continue; end if;
   picked:='{}';
   -- Para um saco conjunto testa-se a encomenda inteira. Para oferta, testa-se
   -- cada tipo de caixa uma vez e multiplica-se pelo número de unidades.
   for target in select value from jsonb_array_elements(
       case when mode_name='joint' then jsonb_build_array(parcels) else parcels end)
   loop
    chosen:=null;
    needed:=case when mode_name='joint' then 1 else (target->>'qty')::int end;
    <<variants>>
    for variant in select value from jsonb_array_elements(family.variants) loop
     bag:=variant->'bag';
     if mode_name='individual' then
      if bag->'boxes' ? (target->>'id') and (target->>'g')::int<=(bag->>'g')::int
         and (target->>'h')::int<=(bag->>'h')::int
         and least((target->>'w')::int,(target->>'d')::int)<=least((bag->>'w')::int,(bag->>'d')::int)
         and greatest((target->>'w')::int,(target->>'d')::int)<=greatest((bag->>'w')::int,(bag->>'d')::int)
      then chosen:=variant->>'id'; exit variants; end if;
      continue variants;
     end if;
     if mass>(bag->>'g')::int or exists(select from jsonb_array_elements(target) t(b)
          where (bag->'boxes' ? (b->>'id')) is not true or (b->>'h')::int>(bag->>'h')::int)
     then continue variants; end if;
     -- Disposição conservadora em filas sem empilhar. Tenta os dois eixos do
     -- saco e as duas orientações da base. A altura de cada caixa fica fixa.
     for pass in 0..3 loop
      width_mm:=case when pass<2 then (bag->>'w')::int else (bag->>'d')::int end;
      depth_mm:=case when pass<2 then (bag->>'d')::int else (bag->>'w')::int end;
      x:=0; y:=0; row_depth:=0; fits:=true;
      <<rows_of_boxes>>
      for part in select value from jsonb_array_elements(target) loop
       for n in 1..(part->>'qty')::int loop
        w:=least((part->>'w')::int,(part->>'d')::int);
        d:=greatest((part->>'w')::int,(part->>'d')::int);
        if pass%2=1 then select d,w into w,d; end if;
        if not ((x+w<=width_mm and y+d<=depth_mm) or (x+d<=width_mm and y+w<=depth_mm)) then
         y:=y+row_depth; x:=0; row_depth:=0;
        end if;
        if x+w>width_mm or y+d>depth_mm then select d,w into w,d; end if;
        if x+w>width_mm or y+d>depth_mm then fits:=false; exit rows_of_boxes; end if;
        x:=x+w; row_depth:=greatest(row_depth,d);
       end loop;
      end loop rows_of_boxes;
      if fits then chosen:=variant->>'id'; exit variants; end if;
     end loop;
    end loop variants;
    if chosen is null then continue modes; end if;
    picked:=jsonb_set(picked,array[chosen],to_jsonb(coalesce((picked->>chosen)::int,0)+needed));
   end loop;
   -- Não trocar um tamanho adequado por um maior em caso de rutura ou limite.
   if exists(select from jsonb_array_elements(family.variants) t(v)
      where picked ? (v->>'id') group by v->>'stock_ref'
      having sum((picked->>(v->>'id'))::int)>coalesce((free_stock->>(v->>'stock_ref'))::numeric,0)
         or bool_or((picked->>(v->>'id'))::int>(v->>'max_qty')::int))
   then continue modes; end if;
   select jsonb_agg(jsonb_build_object('id',v->'id','name',v->'name','description',v->'description',
       'image',v->'image','qty',picked->(v->>'id'),'price_cents',v->'price_cents','size',v#>'{bag,size}') order by pos)
   into lines from jsonb_array_elements(family.variants) with ordinality t(v,pos) where picked ? (v->>'id');
   plans:=plans||jsonb_build_array(jsonb_build_object('mode',mode_name,'style',family.style,'items',lines));
  end loop modes;
 end loop;
 return plans;
end $plans$;
revoke all on function ae_promo_private.catalog_bag_plans_v1(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.catalog_extras_save_v1(p_expected_revision integer, p_config jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid(); entry jsonb; names text[]:='{}'; ids text[]:='{}'; img text; next_version int;
begin
 if public.catalog_extras_owner_v1() is not true then raise exception 'AUTH_REQUIRED'; end if;
 if jsonb_typeof(p_config) is distinct from 'object' or octet_length(p_config::text)>90000
 or jsonb_typeof(p_config->'standard') is distinct from 'object' or jsonb_typeof(p_config->'options') is distinct from 'array'
 or p_config-array['standard','options','bag_boxes']<>'{}'::jsonb then raise exception 'EXTRAS_INVALID'; end if;
 if jsonb_array_length(p_config->'options')>30 or (p_config->'standard')-array['name','description','image']<>'{}'::jsonb then raise exception 'EXTRAS_INVALID'; end if;
 for entry in select value from jsonb_array_elements(jsonb_build_array(p_config->'standard')||(p_config->'options')) loop
  if jsonb_typeof(entry) is distinct from 'object'
    or jsonb_typeof(entry->'name') is distinct from 'string' or length(btrim(entry->>'name')) not between 1 and 80
    or length(entry->>'name')>80 or (entry->>'name')~'[[:cntrl:]]'
    or lower(btrim(entry->>'name'))=any(names)
    or jsonb_typeof(entry->'description') is distinct from 'string' or length(entry->>'description')>220
    or jsonb_typeof(entry->'image') is distinct from 'string' then raise exception 'EXTRAS_INVALID'; end if;
  img:=entry->>'image';
  if img<>'' and (img !~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/catalog-extras/'||u::text||'/[a-f0-9-]{36}\.(webp|jpg)$')
   or not exists(select 1 from storage.objects where bucket_id='catalog-extras' and name=split_part(img,'/catalog-extras/',2))) then raise exception 'EXTRAS_INVALID'; end if;
  if cardinality(names)>0 then
   if entry-array['id','name','description','image','price_cents','cost_cents','stock_ref','max_qty','active','replaces_box','bag']<>'{}'::jsonb
    or coalesce(entry->>'id','')!~'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or (entry->>'id')=any(ids)
    or (entry?'replaces_box' and jsonb_typeof(entry->'replaces_box') is distinct from 'boolean')
    or jsonb_typeof(entry->'active') is distinct from 'boolean'
    or jsonb_typeof(entry->'stock_ref') is distinct from 'string' or length(entry->>'stock_ref')>200
    or jsonb_typeof(entry->'price_cents') is distinct from 'number' or (entry->>'price_cents')!~'^[0-9]{1,6}$'
    or jsonb_typeof(entry->'cost_cents') is distinct from 'number' or (entry->>'cost_cents')!~'^[0-9]{1,6}$'
    or jsonb_typeof(entry->'max_qty') is distinct from 'number' or (entry->>'max_qty')!~'^[1-9][0-9]?$'
   then raise exception 'EXTRAS_INVALID'; end if;
   if entry->>'stock_ref'<>'' and (entry->'active')='true'::jsonb then
    if not exists(
      select 1 from public.artessencia_v1_state s cross join lateral jsonb_array_elements(s.data->'stock') x
      where s.user_id=u and x->>'name'=entry->>'stock_ref'
      having count(*)=1 and bool_and(lower(btrim(x->>'unit')) in ('un','uni','unidade','unidades') and jsonb_typeof(x->'qty')='number')
    ) then raise exception 'EXTRAS_STOCK_REFERENCE';end if;
   end if;
   ids:=array_append(ids,entry->>'id');
  end if;
  names:=array_append(names,lower(btrim(entry->>'name')));
 end loop;
 perform ae_promo_private.catalog_bag_validate_v1(p_config);
 -- Um editor antigo não reconhece os perfis e poderia apagá-los sem aviso.
 if not (p_config?'bag_boxes') and exists(select from ae_promo_private.catalog_extras_config_v1 where user_id=u and config?'bag_boxes')
 then raise exception 'EXTRAS_CHANGED';end if;
 if p_expected_revision=0 then
  insert into ae_promo_private.catalog_extras_config_v1(user_id,revision,config) values(u,1,p_config)
  on conflict do nothing returning revision into next_version;
 else
  update ae_promo_private.catalog_extras_config_v1 set config=p_config,revision=revision+1,updated_at=now()
  where user_id=u and revision=p_expected_revision returning revision into next_version;
 end if;
 if next_version is null then raise exception 'EXTRAS_CHANGED'; end if;
 return p_config||jsonb_build_object('revision',next_version);
end $function$;

CREATE OR REPLACE FUNCTION public.catalog_extras_public_v1()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select jsonb_build_object('revision',c.revision,'standard',c.config->'standard',
 'options',coalesce((select jsonb_agg(jsonb_build_object('id',v->'id','name',v->'name','description',v->'description',
 'image',v->'image','price_cents',v->'price_cents','max_qty',v->'max_qty') order by pos)
 from jsonb_array_elements(c.config->'options') with ordinality as a(v,pos) where v->'active'='true'::jsonb and not(v?'bag')),'[]'::jsonb))
 from ae_promo_private.catalog_extras_config_v1 c where c.user_id=(select user_id from public.store_owner where active order by created_at limit 1)),
 '{"revision":0,"options":[]}'::jsonb)
$function$;

-- Um pedido pequeno por cesto. Só devolve preços públicos e combinações autorizadas.
-- A projeção lê dados privados. A API só chama a função predefinida, sem acesso ao esquema interno.
create function ae_promo_private.catalog_basket_options_v1(p_items jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $basket$
declare
 u uuid; cfg jsonb; plans jsonb:='[]'; configured boolean:=false; st jsonb;
begin
 if p_items is null or octet_length(p_items::text)>64000 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items) not between 1 and 50
 then raise exception 'EXTRAS_INVALID';end if;
 select c.user_id,c.config into u,cfg from ae_promo_private.catalog_extras_config_v1 c
 where c.user_id=(select user_id from public.store_owner where active order by created_at limit 1);
 configured:=exists(select 1 from jsonb_array_elements(cfg->'options') v where v?'bag' and v->'active'='true'::jsonb);
 if configured then
  select data into st from public.artessencia_v1_state where user_id=u;
  plans:=ae_promo_private.catalog_bag_plans_v1(u,cfg,st,p_items);
 end if;
 return public.catalog_extras_public_v1()||jsonb_build_object('bags_enabled',configured,'bag_plans',plans);
end $basket$;
revoke all on function ae_promo_private.catalog_basket_options_v1(jsonb) from public,anon,authenticated;
grant execute on function ae_promo_private.catalog_basket_options_v1(jsonb) to anon,authenticated;
create or replace function public.catalog_extras_for_basket_v1(p_items jsonb)
returns jsonb language sql stable security invoker set search_path=''
return ae_promo_private.catalog_basket_options_v1(p_items);
revoke all on function public.catalog_extras_for_basket_v1(jsonb) from public,anon,authenticated;
grant execute on function public.catalog_extras_for_basket_v1(jsonb) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.catalog_submit_with_extras_v1(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid; k uuid; result jsonb; choice jsonb:=p_payload->'extras'; cfg jsonb; rev int;
 line jsonb; opt jsonb; qty int; total int:=0; cost int:=0; lines jsonb:='[]'; ids text[]:='{}';
 snap jsonb; tok text:=btrim(p_payload->>'client_request_id'); prior uuid;
 plan jsonb; picked jsonb:=choice->'bag_choice'; plans jsonb; st jsonb; bag_count int:=0;
begin
 if octet_length(p_payload::text)>64000 or p_payload->>'kind' is distinct from 'order'
   or p_payload#>'{requested_order,version}' is distinct from '2'::jsonb
   or length(coalesce(tok,''))<>36 or jsonb_typeof(choice) is distinct from 'object' then raise exception 'EXTRAS_INVALID'; end if;
 if choice-array['revision','items','bag_choice']<>'{}'::jsonb or jsonb_typeof(choice->'revision') is distinct from 'number'
   or jsonb_typeof(choice->'items') is distinct from 'array' then raise exception 'EXTRAS_INVALID'; end if;
 if jsonb_array_length(choice->'items')>30 then raise exception 'EXTRAS_INVALID'; end if;
 select user_id into strict u from public.store_owner where active order by created_at limit 1;
 perform pg_advisory_xact_lock(hashtextextended('catalog-token:'||u::text||':'||tok,0));
 select request_id into prior from public.artessencia_shop_event_requests
 where user_id=u and personalization->>'client_request_id'=tok and personalization->>'source'='catalog'
 and personalization->>'request_kind'='catalog_contact' limit 1;
 if prior is not null then
  if not exists(select 1 from ae_promo_private.catalog_extras_request_v1 where user_id=u and request_id=prior and selection=choice)
  then raise exception 'EXTRAS_CONFLICT'; end if;
 else
  select revision,config into rev,cfg from ae_promo_private.catalog_extras_config_v1 where user_id=u for share;
  if rev is null or choice->'revision' is distinct from to_jsonb(rev) then raise exception 'EXTRAS_CHANGED'; end if;
  -- A repetição de um pedido já aceite reutiliza o registo acima. Só um pedido novo
  -- volta a validar disponibilidade, dimensão, estilo, quantidade e preço exatos.
  if picked is not null then
   if jsonb_typeof(picked) is distinct from 'object' or not exists(
     select from jsonb_array_elements(cfg->'options') v where v?'bag' and v->'active'='true'::jsonb
   ) then raise exception 'EXTRAS_CHANGED';end if;
   select data into st from public.artessencia_v1_state where user_id=u;
   plans:=ae_promo_private.catalog_bag_plans_v1(u,cfg,st,p_payload#>'{requested_order,items}');
   if picked='{"mode":"review"}'::jsonb then
    if exists(select from jsonb_array_elements(plans) b where b->>'mode'='joint') then raise exception 'EXTRAS_CHANGED';end if;
   else
    select value into plan from jsonb_array_elements(plans) where (value-'items')=picked;
    if plan is null then raise exception 'EXTRAS_CHANGED';end if;
   end if;
  end if;
  for line in select value from jsonb_array_elements(choice->'items') loop
   if jsonb_typeof(line) is distinct from 'object' or jsonb_typeof(line->'id') is distinct from 'string'
    or (line->>'id')=any(ids) or line-array['id','qty','price_cents']<>'{}'::jsonb
    or jsonb_typeof(line->'qty') is distinct from 'number' or (line->>'qty')!~'^[1-9][0-9]?$' then raise exception 'EXTRAS_INVALID'; end if;
   select value into opt from jsonb_array_elements(cfg->'options') where value->>'id'=line->>'id' and value->'active'='true'::jsonb;
   if opt is null or line->'price_cents' is distinct from opt->'price_cents' then raise exception 'EXTRAS_CHANGED'; end if;
   qty:=(line->>'qty')::int;
   if qty>(opt->>'max_qty')::int then raise exception 'EXTRAS_INVALID'; end if;
   if opt?'bag' then
    if plan is null or not exists(select from jsonb_array_elements(plan->'items') b
         where b->'id'=line->'id' and b->'qty'=line->'qty' and b->'price_cents'=line->'price_cents')
    then raise exception 'EXTRAS_CHANGED';end if;
    bag_count:=bag_count+1;
    opt:=(opt-'bag')||jsonb_build_object('bag_size',opt#>'{bag,size}');
   end if;
   lines:=lines||jsonb_build_array((opt-array['image','description','active','max_qty'])||jsonb_build_object('qty',qty));
   total:=total+qty*(opt->>'price_cents')::int;
   cost:=cost+qty*(opt->>'cost_cents')::int;
   ids:=array_append(ids,line->>'id');
  end loop;
  if bag_count<>coalesce(jsonb_array_length(plan->'items'),0) then raise exception 'EXTRAS_CHANGED';end if;
  snap:=jsonb_build_object('revision',rev,'standard',(cfg->'standard')-'image','items',lines,'total_cents',total,'cost_cents',cost);
  if picked is not null then snap:=snap||jsonb_build_object('bag_choice',picked);end if;
 end if;
 if coalesce(btrim(p_payload->>'promo_code'),'')<>'' then
  result:=public.catalog_submit_promo_order_v1(p_payload);
  if result?'error' then return result; end if;
  k:=(result->>'request_id')::uuid;
 else
  k:=public.catalog_submit_order_v2(p_payload);
  result:=jsonb_build_object('request_id',k);
 end if;
 if prior is not null then
  if prior is distinct from k then raise exception 'EXTRAS_INVALID'; end if;
  return result;
 end if;
 insert into ae_promo_private.catalog_extras_request_v1(request_id,user_id,selection,snapshot) values(k,u,choice,snap);
 update public.artessencia_shop_event_requests set personalization=personalization||jsonb_build_object('catalogExtrasV1',snap)
 where request_id=k and user_id=u and personalization->>'client_request_id'=tok
 and personalization->>'intent'='order' and not(personalization?'catalogExtrasV1');
 if not found then raise exception 'EXTRAS_INVALID'; end if;
 return result;
end $function$;


-- Após confirmar, impedir alterações silenciosas às referências/quantidades
-- que serviram para determinar a capacidade e o preço dos sacos.
create function ae_promo_private.catalog_preserve_bag_items_v1() returns trigger
language plpgsql set search_path='' as $guard$
begin
 if (select jsonb_agg(jsonb_build_array(x->'code',x->'qty') order by i)
     from jsonb_array_elements(old.data->'items') with ordinality t(x,i))
   is distinct from
    (select jsonb_agg(jsonb_build_array(x->'code',x->'qty') order by i)
     from jsonb_array_elements(new.data->'items') with ordinality t(x,i))
 then raise exception 'EXTRAS_ORDER_CHANGED';end if;
 return new;
end $guard$;
revoke all on function ae_promo_private.catalog_preserve_bag_items_v1() from public,anon,authenticated;
create trigger catalog_preserve_bag_items_v1 before update of data on public.artessencia_v1_orders
for each row when (old.data#>>'{catalogExtrasV1,bag_choice,mode}' in ('joint','individual')
   and old.data->'items' is distinct from new.data->'items')
execute function ae_promo_private.catalog_preserve_bag_items_v1();

-- A lista pública continua sem referências de stock, pesos, custos ou dados do perfil.
notify pgrst,'reload schema';
