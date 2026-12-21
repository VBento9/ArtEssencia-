-- Owner-scoped, transactional reservation on the existing catalogue request.
-- All caller-supplied capacity metadata is overwritten by the server.
create or replace function ae_promo_private.catalog_capacity_reserve_v1()
returns trigger language plpgsql volatile security invoker set search_path=pg_catalog
as $$
declare
 state_data jsonb; orders_data jsonb; requests_data jsonb; input_items jsonb; result jsonb;
 today date:=(clock_timestamp() at time zone 'Europe/Lisbon')::date;
begin
 if new.personalization->>'source' is distinct from 'catalog' or new.personalization->>'intent' is distinct from 'order' then return new;end if;
 if new.user_id is null or new.status is distinct from 'new' then raise exception 'Pedido de catálogo inválido';end if;
 -- All concurrent public submissions for the owner share this transaction lock.
 perform pg_advisory_xact_lock(hashtextextended('catalog-capacity-v1:'||new.user_id::text,0));
 select data into state_data from public.artessencia_v1_state where user_id=new.user_id;
 if state_data is null then raise exception 'Não foi possível verificar o prazo de preparação';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'status',status,'data',data)),'[]'::jsonb) into orders_data from public.artessencia_v1_orders where user_id=new.user_id;
 select coalesce(jsonb_agg(jsonb_build_object('request_id',request_id,'status',status,'personalization',personalization)),'[]'::jsonb) into requests_data from public.artessencia_shop_event_requests where user_id=new.user_id and personalization->>'source'='catalog' and personalization->>'intent'='order';
 if new.personalization#>'{requested_order,version}'='2'::jsonb then
  select coalesce(jsonb_agg(jsonb_build_object('product',upper(btrim(x->>'product_ref')),'qty',x->'quantity')),'[]'::jsonb) into input_items from jsonb_array_elements(new.personalization#>'{requested_order,items}') x;
 elsif new.personalization#>'{requested_order,version}'='1'::jsonb then
  input_items:=jsonb_build_array(jsonb_build_object('product',upper(btrim(new.personalization->>'product_ref')),'qty',new.personalization#>'{requested_order,quantity}'));
 else
  -- Legacy information/order enquiry without a structured list: no date promised.
  new.personalization:=(new.personalization-'catalogCapacityV1')||jsonb_build_object('catalogCapacityV1',jsonb_build_object('configured',true,'quote',true,'estimatedDate',null));
  return new;
 end if;
 if jsonb_array_length(input_items)=0 then raise exception 'Lista de artigos inválida';end if;
 result:=public.artessencia_capacity_estimate_v1(public.artessencia_capacity_load_v1(state_data,orders_data,requests_data,today)||jsonb_build_object('items',input_items,'date',today));
 new.personalization:=(new.personalization-'catalogCapacityV1')||jsonb_build_object('catalogCapacityV1',result-'pendingUnits'-'additionalDays');
 return new;
end $$;
revoke all on function ae_promo_private.catalog_capacity_reserve_v1() from public,anon,authenticated;
grant execute on function ae_promo_private.catalog_capacity_reserve_v1() to service_role;
create trigger ae_catalog_capacity_reserve_v1 before insert on public.artessencia_shop_event_requests for each row execute function ae_promo_private.catalog_capacity_reserve_v1();
