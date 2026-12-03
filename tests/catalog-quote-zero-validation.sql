-- Synthetic regression of the common price validator extracted from all three production functions.
-- No tables, writes, or external dependencies. Does not replace end-to-end catalog tests.
do $test$
declare v_public_product jsonb; v_requested jsonb; v_mode text; v_price numeric; c record; rejected boolean;
begin
 for c in select * from (values
 ('fixed positive','{"price_direct":15.5}'::jsonb,'{"price_mode":"fixed","unit_price":15.5}'::jsonb,true),
 ('zero pending','{"price_direct":0}'::jsonb,'{"price_mode":"quote","unit_price":null}'::jsonb,true),
 ('zero not free','{"price_direct":0}'::jsonb,'{"price_mode":"fixed","unit_price":0}'::jsonb,false),
 ('missing price','{}'::jsonb,'{"price_mode":"quote","unit_price":null}'::jsonb,true),
 ('negative price','{"price_direct":-1}'::jsonb,'{"price_mode":"quote","unit_price":null}'::jsonb,true),
 ('explicit quote','{"price_direct":25,"personalization":{"pricing":{"mode":"quote"}}}'::jsonb,'{"price_mode":"quote","unit_price":null}'::jsonb,true),
 ('from price','{"price_direct":25,"personalization":{"pricing":{"mode":"from"}}}'::jsonb,'{"price_mode":"from","unit_price":null}'::jsonb,true),
 ('stale positive','{"price_direct":15.5}'::jsonb,'{"price_mode":"fixed","unit_price":16.2}'::jsonb,false),
 ('positive not pending','{"price_direct":15.5}'::jsonb,'{"price_mode":"quote","unit_price":null}'::jsonb,false)
 ) as scenarios(label,product,requested,accepted) loop
  v_public_product:=c.product;v_requested:=c.requested;v_price:=null;rejected:=false;
  begin
  v_mode:=coalesce(v_public_product#>>'{personalization,pricing,mode}','fixed');
  if v_mode not in ('fixed','from','quote') then v_mode:='fixed'; end if;
  if v_mode='fixed' then
   if jsonb_typeof(v_public_product->'price_direct')='number' then v_price:=(v_public_product->>'price_direct')::numeric; end if;
   if v_price is null or v_price<=0 then v_price:=null;v_mode:='quote';end if;
  end if;
  if v_requested->>'price_mode' is distinct from v_mode or v_requested->'unit_price' is distinct from coalesce(to_jsonb(v_price),'null'::jsonb) then
   raise exception 'O preço do catálogo mudou. Atualiza o artigo e revê a encomenda.';
  end if;
  
  exception when raise_exception then
   if sqlerrm<>'O preço do catálogo mudou. Atualiza o artigo e revê a encomenda.' then raise;end if;
   rejected:=true;
  end;
  if rejected=c.accepted then raise exception 'Unexpected result: %',c.label; end if;
 end loop;
end
$test$;
select '9/9 price normalization checks passed' as result;
