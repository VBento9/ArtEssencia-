-- REVIEW ONLY. Exact production RPC definitions inspected 02/12/2026, modified in isolated branch.
-- Requires reserve/transfer primitives. Confirmation privilege change requires review and RLS parity tests.
-- Do not apply until cancellation, public abuse limits and compatibility tests are complete.
CREATE OR REPLACE FUNCTION public.catalog_submit_order_v2(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_owner uuid; v_id uuid; v_existing uuid; v_delivery date; v_delivery_text text;
 v_name text; v_phone text; v_email text; v_message text;
 v_kind text; v_code text; v_product text; v_token text;
 v_requested jsonb; v_public_product jsonb; v_quantity numeric; v_colors jsonb; v_fragrance text; v_mode text; v_price numeric; v_color jsonb;
 v_multi boolean:=p_payload#>'{requested_order,version}'='2'::jsonb;
 v_lines jsonb:='[]'; v_source jsonb; v_catalog jsonb; v_total integer:=0;
 v_promo text; v_fingerprint text; v_prior jsonb; v_application jsonb;
 v_personalization jsonb; v_products jsonb := '[]'::jsonb;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Pedido inválido'; end if;
 if pg_catalog.octet_length(p_payload::text)>(case when v_multi then 64000 else 5000 end) then raise exception 'Pedido demasiado extenso'; end if;
 if coalesce(p_payload->>'website','') <> '' then raise exception 'Pedido inválido'; end if;
 if coalesce(p_payload->>'privacy_consent','false') <> 'true' then raise exception 'Consentimento obrigatório'; end if;
 select user_id into v_owner from public.store_owner where active is true order by created_at limit 1;
 if v_owner is null then raise exception 'Receção de pedidos indisponível'; end if;
 v_name := pg_catalog.btrim(coalesce(p_payload->>'name',''));
 v_phone := pg_catalog.regexp_replace(coalesce(p_payload->>'phone',''),'[^0-9+]','','g');
 v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(p_payload->>'email','')));
 v_message := pg_catalog.btrim(coalesce(p_payload->>'message',''));
 v_kind := pg_catalog.btrim(coalesce(p_payload->>'kind',''));
 v_code := pg_catalog.upper(pg_catalog.btrim(coalesce(p_payload->>'product_ref','')));
 v_token := pg_catalog.btrim(coalesce(p_payload->>'client_request_id',''));
 if p_payload ? 'promo_code' and jsonb_typeof(p_payload->'promo_code') is distinct from 'string' then raise exception 'Código promocional inválido';end if;
 v_promo:=upper(btrim(coalesce(p_payload->>'promo_code','')));
 if length(v_promo)>100 then raise exception 'Código promocional inválido';end if;
 v_fingerprint:=encode(sha256(convert_to((p_payload-'promo_code'-'website'||jsonb_build_object('promo_code',v_promo))::text,'UTF8')),'hex');
 if length(v_name) not between 2 and 120 then raise exception 'Nome inválido'; end if;
 if v_phone !~ '^\+?[0-9]{9,15}$' then raise exception 'Telemóvel inválido'; end if;
 if length(v_email)>180 or (v_email <> '' and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
 then raise exception 'Email inválido'; end if;
 if length(v_message) not between 10 and 1500 then raise exception 'Mensagem inválida'; end if;
 if v_kind <> 'order' or not coalesce(v_multi,false) then raise exception 'Encomenda completa obrigatória'; end if;
 if length(v_code)>45 then raise exception 'Referência demasiado extensa'; end if;
 if v_token !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
 then raise exception 'Identificador de pedido inválido'; end if;
 -- Recover an already committed request before checking the live catalogue or lead times.
 -- Serialize replay by request token, even across different contact numbers.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('catalog-token:'||v_owner::text||':'||v_token,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text||':'||v_phone,0));
 select request_id,personalization into v_existing,v_prior from public.artessencia_shop_event_requests
 where user_id=v_owner and personalization->>'source'='catalog'
 and personalization->>'request_kind'='catalog_contact'
 and personalization->>'client_request_id'=v_token
 limit 1;
 if v_existing is not null then
  if v_prior ? 'submissionFingerprint' then
   if v_prior->>'submissionFingerprint' is distinct from v_fingerprint then raise exception 'O pedido já foi enviado com dados diferentes';end if;
  elsif v_promo<>'' then raise exception 'O pedido já foi enviado. Cria um novo pedido para aplicar um código';end if;
  return v_existing;
 end if;
 if v_multi then
  if v_kind<>'order' or jsonb_typeof(p_payload#>'{requested_order,items}') is distinct from 'array' then raise exception 'Lista de artigos inválida';end if;
  if jsonb_array_length(p_payload#>'{requested_order,items}') not between 1 and 50 then raise exception 'Seleciona entre 1 e 50 linhas';end if;
 end if;
 if v_code <> '' and not coalesce(v_multi,false) then
  select name into v_product from public.store_products
  where upper(code)=v_code and active=true limit 1;
  if v_product is null then raise exception 'Artigo não encontrado no catálogo'; end if;
  v_products := pg_catalog.jsonb_build_array(v_code || ' — ' || v_product);
 end if;
 -- New structured orders use the same public catalog source as the customer.
 if p_payload ? 'requested_order' then
  v_catalog:=public.store_public_catalog_v1()->'products';
  for v_source in select value from jsonb_array_elements(case when v_multi then p_payload#>'{requested_order,items}' else jsonb_build_array(p_payload->'requested_order') end) loop
  v_price:=null;
  v_requested:=v_source;
  if v_multi then v_code:=upper(btrim(coalesce(v_source->>'product_ref','')));end if;
  if v_kind<>'order' or v_code='' or jsonb_typeof(v_requested) is distinct from 'object' or v_requested->'version' is distinct from '1'::jsonb
    or jsonb_typeof(v_requested->'quantity') is distinct from 'number'
    or jsonb_typeof(v_requested->'colors') is distinct from 'array'
    or jsonb_typeof(v_requested->'fragrance') is distinct from 'string' then raise exception 'Dados de encomenda inválidos'; end if;
  v_quantity:=(v_requested->>'quantity')::numeric;
  if v_quantity not between 1 and 9999 or trunc(v_quantity)<>v_quantity then raise exception 'Quantidade inválida'; end if;
  select value into v_public_product from jsonb_array_elements(v_catalog) where upper(value->>'code')=v_code limit 1;
  if v_public_product is null then raise exception 'Artigo indisponível no catálogo'; end if;
  v_colors:=v_requested->'colors'; v_fragrance:=v_requested->>'fragrance';
  if jsonb_array_length(v_colors)>coalesce((v_public_product#>>'{personalization,colors,max}')::int,0)
    or length(v_fragrance)>200 then raise exception 'Personalização inválida'; end if;
  for v_color in select value from jsonb_array_elements(v_colors) loop
   if jsonb_typeof(v_color)<>'string' or not exists(select 1 from jsonb_array_elements(coalesce(v_public_product#>'{personalization,colors,palette}','[]'::jsonb)) c where c->'name'=v_color)
   then raise exception 'Cor indisponível'; end if;
  end loop;
  if jsonb_array_length(v_colors)<>(select count(distinct value) from jsonb_array_elements(v_colors)) then raise exception 'Cores repetidas'; end if;
  if v_fragrance<>'' and (coalesce(v_public_product#>>'{personalization,fragrance,enabled}','false')<>'true'
    or not (coalesce(v_public_product#>'{personalization,fragrance,options}','[]'::jsonb) ? v_fragrance)) then raise exception 'Fragrância indisponível'; end if;
  v_mode:=coalesce(v_public_product#>>'{personalization,pricing,mode}','fixed');
  if v_mode not in ('fixed','from','quote') then v_mode:='fixed'; end if;
  if v_mode='fixed' then
   if jsonb_typeof(v_public_product->'price_direct')='number' then v_price:=(v_public_product->>'price_direct')::numeric; end if;
   if v_price is null or v_price<0 then v_price:=null;v_mode:='quote';end if;
  end if;
  if v_requested->>'price_mode' is distinct from v_mode or v_requested->'unit_price' is distinct from coalesce(to_jsonb(v_price),'null'::jsonb) then
   raise exception 'O preço do catálogo mudou. Atualiza o artigo e revê a encomenda.';
  end if;
  v_requested:=jsonb_build_object('version',1,'quantity',v_quantity,'colors',v_colors,'fragrance',v_fragrance,'price_mode',v_mode,'unit_price',v_price);
  if v_multi then
   v_lines:=v_lines||jsonb_build_array(v_requested||jsonb_build_object('product_ref',v_code));
   v_products:=v_products||jsonb_build_array(v_code||' — '||coalesce(v_public_product->>'name',v_code));
   v_total:=v_total+v_quantity::int;
  end if;
  end loop;
  if v_multi then
   v_requested:=jsonb_build_object('version',2,'items',v_lines);
   v_quantity:=v_total; v_code:='';
  end if;
 end if;
 -- Encerramento do Catálogo impede novas encomendas; não consulta o estado da Loja.
 -- Uma repetição de um pedido já recebido mantém a referência original.
 if v_kind='order' and exists (
  select 1 from public.store_settings
  where key='catalog_status'
    and (lower(btrim(coalesce(value->>'mode','open')))='closed'
         or value->'enabled'='false'::jsonb)
 ) then raise exception 'Catálogo temporariamente fechado a novas encomendas'; end if;
 v_delivery_text:=coalesce(p_payload->>'delivery_date','');
 if v_delivery_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Indica a data pretendida de entrega'; end if;
 begin v_delivery:=v_delivery_text::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'Data pretendida inválida'; end;
 -- Antecedência em dias de calendário de Lisboa, pela soma de unidades já validada.
 if v_delivery < (now() at time zone 'Europe/Lisbon')::date + (case when v_total<=4 then 2 when v_total<=10 then 6 else 7 end)
 then raise exception 'A data pretendida não respeita a antecedência mínima da encomenda (% artigos: % dias)',v_total,(case when v_total<=4 then 2 when v_total<=10 then 6 else 7 end); end if;
 if exists(select 1 from public.artessencia_shop_event_requests
   where user_id=v_owner and phone=v_phone and created_at>now()-interval '90 seconds')
 then raise exception 'Já recebemos um pedido deste contacto. Aguarda antes de enviar outro.'; end if;
 if (select count(*) from public.artessencia_shop_event_requests
   where user_id=v_owner and phone=v_phone and created_at>now()-interval '15 minutes')>=3
 then raise exception 'Demasiados pedidos num curto período.'; end if;
 if (select count(*) from public.artessencia_shop_event_requests
   where user_id=v_owner and phone=v_phone and created_at>now()-interval '24 hours')>=8
 then raise exception 'Limite diário de pedidos atingido.'; end if;
 v_personalization := pg_catalog.jsonb_build_object(
   'source','catalog','request_kind','catalog_contact','intent',v_kind,
   'product_ref',nullif(v_code,''),'client_request_id',v_token,
   'privacy_consent',true,'requested_delivery_date',v_delivery,'submissionFingerprint',v_fingerprint
 );
 if v_requested is not null then v_personalization:=v_personalization||jsonb_build_object('requested_order',v_requested); end if;
 insert into public.artessencia_shop_event_requests (
  user_id,customer_name,phone,email,event_type,event_date,unidade_qty,
  products,personalization,notes,status,created_at,updated_at
 ) values (
  v_owner,v_name,v_phone,nullif(v_email,''),
  case v_kind when 'order' then 'Interesse em encomendar'
  when 'favorites' then 'Informação sobre favoritos'
  else 'Pedido de informação' end,
  v_delivery,v_quantity::integer,v_products,v_personalization,v_message,'new',now(),now()
 ) returning request_id into v_id;
 if v_promo<>'' then
  begin
   v_application:=ae_promo_private.reserve_catalog_money_v1(v_owner,v_id,v_promo,v_phone,v_lines);
  exception when sqlstate 'P0001' then
   -- Hide campaign/customer/budget details from unauthenticated callers.
   raise exception 'Código promocional indisponível para esta encomenda';
  end;
  update public.artessencia_shop_event_requests set personalization=personalization||jsonb_build_object('catalogPromotion',jsonb_build_object('code',v_promo,'subtotal',v_application->'subtotal','discount',v_application->'discount','total',v_application->'total','state','reserved')||jsonb_strip_nulls(jsonb_build_object('benefit',v_application->'benefit'))) where user_id=v_owner and request_id=v_id;
  if not found then raise exception 'Não foi possível registar a promoção';end if;
 end if;
 return v_id;
end;
$function$
;
revoke all on function public.catalog_submit_order_v2(jsonb) from public,authenticated;
grant execute on function public.catalog_submit_order_v2(jsonb) to anon,service_role;

CREATE OR REPLACE FUNCTION public.artessencia_confirm_catalog_order_v1(p_request uuid, p_order jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 u uuid:=auth.uid();
 r public.artessencia_shop_event_requests%rowtype;
 o public.artessencia_v1_orders%rowtype;
 rid uuid;
 item jsonb;
 amount numeric:=0;
 delivery_date date;
 product_ref text;
 matched boolean:=false;
 payload jsonb; promo_application jsonb;
 line_index integer; original jsonb; requested jsonb; expected_colors text;
begin
 if u is null then raise exception 'Inicia sessão para confirmar a encomenda.'; end if;
 if not exists(select 1 from public.store_owner where user_id=u and active) then raise exception 'Acesso reservado ao proprietário.';end if;
 select * into r from public.artessencia_shop_event_requests
 where user_id=u and request_id=p_request and personalization->>'request_kind'='catalog_contact'
 and personalization->>'intent'='order' for update;
 if not found then raise exception 'Pedido de encomenda não encontrado.'; end if;
 select * into o from public.artessencia_v1_orders
 where user_id=u and data->>'sourceCatalogRequestId'=p_request::text;
 if found then return jsonb_build_object('order',o.data||jsonb_build_object('_rid',o.id),'reused',true); end if;
 if r.status not in ('new','reviewing') or nullif(r.personalization->>'linked_order_id','') is not null
 then raise exception 'Pedido indisponível para confirmação.'; end if;
 if jsonb_typeof(p_order) is distinct from 'object' or octet_length(p_order::text)>100000
 or coalesce(p_order->>'id','') !~ '^AS-[0-9]{4}-[0-9]{4,}$'
 or coalesce(p_order->>'delivery','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
 or coalesce(p_order->>'payment','') not in ('Dinheiro','MB Way','Transferência','Outro')
 or jsonb_typeof(p_order->'items') is distinct from 'array' then raise exception 'Revê os dados da encomenda.';end if;
 if jsonb_array_length(p_order->'items') not between 1 and 100 then raise exception 'Indica os produtos.';end if;
 delivery_date:=(p_order->>'delivery')::date;
 if delivery_date<current_date then raise exception 'Data de entrega anterior a hoje.';end if;
 product_ref:=nullif(r.personalization->>'product_ref','');
 for item in select value from jsonb_array_elements(p_order->'items') loop
 if jsonb_typeof(item) is distinct from 'object' or nullif(item->>'code','') is null
 or nullif(item->>'name','') is null or jsonb_typeof(item->'qty') is distinct from 'number'
 or jsonb_typeof(item->'price') is distinct from 'number' then raise exception 'Linha de produto inválida.';end if;
 if (item->>'qty')::numeric not between 1 and 10000 or (item->>'qty')::numeric<>trunc((item->>'qty')::numeric)
 or (item->>'price')::numeric not between 0 and 100000 then raise exception 'Quantidade ou preço inválido.';end if;
 if upper(item->>'code')=upper(product_ref) then matched:=true;end if;
 amount:=amount+(item->>'qty')::numeric*(item->>'price')::numeric;
 end loop;
 if product_ref is not null and not matched then raise exception 'O artigo original deve constar da encomenda.';end if;
 requested:=r.personalization->'requested_order';
 if requested->'version' in ('1'::jsonb,'2'::jsonb) then
  if jsonb_array_length(p_order->'items')<>(case when requested->'version'='2'::jsonb then jsonb_array_length(requested->'items') else 1 end)
  then raise exception 'Confirma todas as linhas do pedido original.';end if;
  for line_index in 0..jsonb_array_length(p_order->'items')-1 loop
   original:=case when requested->'version'='2'::jsonb then requested->'items'->line_index else requested end;
   item:=p_order->'items'->line_index;
  select coalesce(string_agg(value,', ' order by ord),'') into expected_colors from jsonb_array_elements_text(original->'colors') with ordinality as c(value,ord);
  if upper(item->>'code') is distinct from upper(coalesce(original->>'product_ref',product_ref))
    or item->'qty' is distinct from original->'quantity'
    or (expected_colors<>'' and coalesce(item->>'color','')<>expected_colors)
    or (coalesce(original->>'fragrance','')<>'' and coalesce(item->>'fragrance','')<>original->>'fragrance')
    or (original->>'price_mode'='fixed' and item->'price' is distinct from original->'unit_price')
  then raise exception 'Os dados da confirmação divergem do pedido original. Contacta o cliente.';end if;
  end loop;
 end if;
 amount:=round(amount,2);
 rid:=gen_random_uuid();
 payload:=jsonb_build_object('_rid',rid,'id',p_order->>'id','client',r.customer_name,'contact',coalesce(r.phone,''),'email',coalesce(r.email,''),
 'created',current_date,'delivery',delivery_date,'payment',p_order->>'payment','status','Confirmada',
 'source','catalog_contact','sourceCatalogRequestId',p_request,'notes',left(coalesce(p_order->>'notes',''),4000),
 'requestedCatalogOrder',requested,'items',p_order->'items','subtotal',amount,'total',amount,'discountTotal',0,'paid',0,
 'box','','boxes',0,'boxCostSnapshot',0,'paymentHistory','[]'::jsonb);
 insert into public.artessencia_v1_orders(id,user_id,client_id,status,order_date,due_at,subtotal,total,notes,data)
 values(rid,u,null,'Confirmada',current_date,(delivery_date::text||'T12:00:00Z')::timestamptz,amount,amount,payload->>'notes',payload)
 returning * into o;
 -- Existing authenticated owner check remains mandatory; the private helper is not publicly executable.
 promo_application:=ae_promo_private.transfer_catalog_money_v1(p_request,o.id);
 if (r.personalization ? 'catalogPromotion') and promo_application is null then raise exception 'Reserva promocional em falta';end if;
 if promo_application is not null then
  select * into strict o from public.artessencia_v1_orders where user_id=u and id=rid;
 end if;
 update public.artessencia_shop_event_requests set status='converted',updated_at=now(),
 personalization=personalization||jsonb_build_object('linked_order_id',o.data->>'id','linked_order_rid',o.id)||case when promo_application is not null then jsonb_build_object('catalogPromotion',coalesce(personalization->'catalogPromotion','{}'::jsonb)||jsonb_build_object('state','transferred')) else '{}'::jsonb end
 where user_id=u and request_id=p_request;
 if not found then raise exception 'Não foi possível associar o pedido.';end if;
 return jsonb_build_object('order',o.data,'reused',false);
end;
$function$
;
revoke all on function public.artessencia_confirm_catalog_order_v1(uuid,jsonb) from public,anon;
grant execute on function public.artessencia_confirm_catalog_order_v1(uuid,jsonb) to authenticated,service_role;
