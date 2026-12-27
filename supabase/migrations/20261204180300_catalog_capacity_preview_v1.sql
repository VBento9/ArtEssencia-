CREATE OR REPLACE FUNCTION ae_promo_private.catalog_capacity_preview_for_owner_v1(p_owner uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
declare s jsonb; o jsonb; r jsonb; line jsonb; items jsonb:='[]'::jsonb; result jsonb;
 today date:=(statement_timestamp() at time zone 'Europe/Lisbon')::date;
begin
 if p_owner is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 or octet_length(p_items::text)>16000 then raise exception 'Pedido de prazo inválido';end if;
 for line in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(line->'product_ref') is distinct from 'string' or length(btrim(line->>'product_ref')) not between 1 and 45 or jsonb_typeof(line->'quantity') is distinct from 'number' or (line->>'quantity')::numeric not between 1 and 9999 or trunc((line->>'quantity')::numeric)<>(line->>'quantity')::numeric then raise exception 'Artigo inválido';end if;
  items:=items||jsonb_build_array(jsonb_build_object('product',upper(btrim(line->>'product_ref')),'qty',line->'quantity'));
 end loop;
 select data into s from public.artessencia_v1_state where user_id=p_owner;
 if s is null then raise exception 'Não foi possível verificar o prazo de preparação';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'status',status,'data',data)),'[]'::jsonb) into o from public.artessencia_v1_orders where user_id=p_owner;
 select coalesce(jsonb_agg(jsonb_build_object('request_id',request_id,'status',status,'personalization',personalization)),'[]'::jsonb) into r from public.artessencia_shop_event_requests where user_id=p_owner and personalization->>'source'='catalog' and personalization->>'intent'='order';
 result:=public.artessencia_capacity_estimate_v1(public.artessencia_capacity_load_v1(s,o,r,today)||jsonb_build_object('items',items,'date',today));
 return jsonb_build_object('configured',result->'configured','quote',result->'quote','estimatedDate',result->'estimatedDate');
end $function$;

CREATE OR REPLACE FUNCTION public.catalog_capacity_preview_v1(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare owner_id uuid; products jsonb; line jsonb;
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 or octet_length(p_items::text)>16000 then raise exception 'Pedido de prazo inválido';end if;
 select user_id into owner_id from public.store_owner where active is true order by created_at limit 1;
 if owner_id is null then raise exception 'Prazo indisponível';end if;
 products:=public.store_public_catalog_v1()->'products';
 if jsonb_typeof(products) is distinct from 'array' then raise exception 'Prazo indisponível';end if;
 for line in select value from jsonb_array_elements(p_items) loop
  if not exists(select 1 from jsonb_array_elements(products) p where upper(p->>'code')=upper(btrim(line->>'product_ref'))) then raise exception 'Artigo indisponível';end if;
 end loop;
 return ae_promo_private.catalog_capacity_preview_for_owner_v1(owner_id,p_items);
end $function$;

revoke all on function ae_promo_private.catalog_capacity_preview_for_owner_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function ae_promo_private.catalog_capacity_preview_for_owner_v1(uuid,jsonb) to service_role;
revoke all on function public.catalog_capacity_preview_v1(jsonb) from public,anon,authenticated;
grant execute on function public.catalog_capacity_preview_v1(jsonb) to anon,authenticated,service_role;
