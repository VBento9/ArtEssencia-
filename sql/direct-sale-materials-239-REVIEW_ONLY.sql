-- Only for explicit consumption. The existing payment, promotion, fragrance
-- and idempotency checks run first, inside this same transaction.
create or replace function public.artessencia_commit_material_sale_v1(p_revision bigint,p_order jsonb,p_device text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 receipt jsonb; working jsonb; stock jsonb; moves jsonb; line jsonb; recipe jsonb; part jsonb;
 needs jsonb:='{}'; commitments jsonb:='{}'; ord jsonb; frozen jsonb; entry record;
 k text; n numeric; available numeric; hits int; updated public.artessencia_v1_state%rowtype;
begin
 if p_order->>'stockPolicy' is distinct from 'selected_materials_on_sale'
 or jsonb_typeof(p_order->'saleMaterialNeedsV1') is distinct from 'object' then raise exception 'SALE_RECIPE_CHANGED'; end if;
 receipt:=public.artessencia_commit_fragrance_sale_v1(p_revision,p_order,p_device);
 if receipt->'replayed'='true'::jsonb then return receipt; end if;
 working:=receipt#>'{state,data}';
 stock:=working->'stock'; moves:=coalesce(working->'stockMoves','[]');
 if jsonb_typeof(stock) is distinct from 'array' or jsonb_typeof(moves) is distinct from 'array' then raise exception 'SALE_STOCK_UNAVAILABLE'; end if;
 for line in select value from jsonb_array_elements(p_order->'items') where value->'consumeMaterialsV1'='true'::jsonb loop
  recipe:=working->'productRecipes'->(line->>'code');
  if line->'readyStockTracked' is distinct from 'false'::jsonb or jsonb_typeof(recipe) is distinct from 'array' or jsonb_array_length(recipe)=0
     or not exists(select 1 from public.artessencia_v1_products p where p.user_id=auth.uid() and p.data->>'code'=line->>'code' and p.data->'manufactured' is distinct from 'false'::jsonb)
  then raise exception 'SALE_RECIPE_CHANGED'; end if;
  for part in select value from jsonb_array_elements(recipe) loop
   k:=part->>'item'; n:=(part->>'qty')::numeric*(line->>'qty')::numeric;
   if nullif(btrim(k),'') is null or n is null or n<=0 or n::text in ('NaN','Infinity') then raise exception 'SALE_RECIPE_CHANGED'; end if;
   needs:=jsonb_set(needs,array[k],to_jsonb(coalesce((needs->>k)::numeric,0)+n));
  end loop;
 end loop;
 if needs='{}'::jsonb or (select count(*) from jsonb_object_keys(needs))<>(select count(*) from jsonb_object_keys(p_order->'saleMaterialNeedsV1'))
 then raise exception 'SALE_RECIPE_CHANGED'; end if;

 -- Reserve unproduced orders, including their captured recipes and packaging.
 for ord in select o.data from public.artessencia_v1_orders o where o.user_id=auth.uid()
  and o.data->>'status' in ('Confirmada','Em produção','Produção')
  and not exists(select 1 from jsonb_array_elements(working->'productionRuns') r where (r->'orders') ? (o.data->>'id'))
  for share nowait loop
  for entry in select value,ordinality from jsonb_array_elements(ord->'items') with ordinality loop
   line:=entry.value;
   if line->>'type' in ('quote_discount','quote_adjustment','quote_extra') then continue; end if;
   select x into frozen from jsonb_array_elements(ord#>'{technicalSnapshotV1757,lines}') x
     where (x->>'index')::int=entry.ordinality-1 or x->>'code'=line->>'code'
     order by ((x->>'index')::int=entry.ordinality-1) desc nulls last limit 1;
   recipe:=case when frozen->'materialsCaptured'='true'::jsonb then frozen->'materials' else working->'productRecipes'->(line->>'code') end;
   for part in select value from jsonb_array_elements(recipe) loop
    k:=part->>'item';
    if k='fragrâncias Artficium' and needs?'Fragrância Artficium' then k:='Fragrância Artficium'; end if;
    if needs?k then
     n:=coalesce(part->>'qtyPerUnit',part->>'qty')::numeric*(line->>'qty')::numeric;
     if n is null or n<0 or n::text='NaN' then raise exception 'SALE_STOCK_UNAVAILABLE'; end if;
     commitments:=jsonb_set(commitments,array[k],to_jsonb(coalesce((commitments->>k)::numeric,0)+n));
    end if;
   end loop;
  end loop;
  k:=btrim(ord->>'box');
  if needs?k then commitments:=jsonb_set(commitments,array[k],to_jsonb(coalesce((commitments->>k)::numeric,0)+greatest(0,(ord->>'boxes')::numeric))); end if;
 end loop;
 for k,n in select key,value::numeric from jsonb_each_text(needs) loop
  if jsonb_typeof(p_order->'saleMaterialNeedsV1'->k) is distinct from 'number' or abs((p_order->'saleMaterialNeedsV1'->>k)::numeric-n)>0.00000001 then raise exception 'SALE_RECIPE_CHANGED'; end if;
  select count(*),min((x->>'qty')::numeric) into hits,available from jsonb_array_elements(stock) x where x->>'name'=k;
  if hits<>1 or available is null or available::text in ('NaN','Infinity') or available<n+coalesce((commitments->>k)::numeric,0) then raise exception 'SALE_STOCK_UNAVAILABLE'; end if;
  select jsonb_agg(case when x->>'name'=k then jsonb_set(x,'{qty}',to_jsonb(available-n)) else x end order by pos)
    into stock from jsonb_array_elements(stock) with ordinality t(x,pos);
  moves:=moves||jsonb_build_array(jsonb_build_object('date',clock_timestamp(),'item',k,'type','production','qty',n,
    'beforeQty',available,'afterQty',available-n,'orderIds',jsonb_build_array(p_order->>'id'),'note','Venda direta '||(p_order->>'id')));
 end loop;
 update public.artessencia_v1_state set data=jsonb_set(jsonb_set(working,'{stock}',stock),'{stockMoves}',moves),
 revision=revision+1,updated_at=clock_timestamp(),device_id=p_device
 where user_id=auth.uid() and revision=(receipt#>>'{state,revision}')::bigint returning * into strict updated;
 return jsonb_set(receipt,'{state}',to_jsonb(updated));
end;
$$;
revoke all on function public.artessencia_commit_material_sale_v1(bigint,jsonb,text) from public,anon;
grant execute on function public.artessencia_commit_material_sale_v1(bigint,jsonb,text) to authenticated;
