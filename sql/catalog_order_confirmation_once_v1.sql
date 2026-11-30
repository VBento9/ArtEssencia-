-- Review and test in disposable PostgreSQL before deployment.
create unique index if not exists artessencia_catalog_order_once_v1
 on public.artessencia_v1_orders(user_id,(data->>'sourceCatalogRequestId'))
 where nullif(data->>'sourceCatalogRequestId','') is not null;

create or replace function public.artessencia_confirm_catalog_order_v1(p_request uuid,p_order jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
 payload jsonb;
 line_index integer; original jsonb; requested jsonb; expected_colors text;
begin
 if u is null then raise exception 'Inicia sessão para confirmar a encomenda.'; end if;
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
 update public.artessencia_shop_event_requests set status='converted',updated_at=now(),
 personalization=personalization||jsonb_build_object('linked_order_id',o.data->>'id','linked_order_rid',o.id)
 where user_id=u and request_id=p_request;
 if not found then raise exception 'Não foi possível associar o pedido.';end if;
 return jsonb_build_object('order',o.data,'reused',false);
end;
$$;
revoke all on function public.artessencia_confirm_catalog_order_v1(uuid,jsonb) from public,anon;
grant execute on function public.artessencia_confirm_catalog_order_v1(uuid,jsonb) to authenticated;
