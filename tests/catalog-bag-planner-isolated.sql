-- Supabase isolado. Apenas dados de ensaio em memória, sem encomendas ou envios.
begin read only;
do $test$
declare
 owner_id uuid:=gen_random_uuid();
 cfg jsonb:='{
  "bag_boxes":[
   {"id":"f0000000-0000-4000-8000-000000000001","name":"Rena grande","refs":["REN","REN2"],"w":100,"d":100,"h":100,"g":240},
   {"id":"f0000000-0000-4000-8000-000000000002","name":"Anjo","refs":["ANJ"],"w":60,"d":60,"h":80,"g":120},
   {"id":"f0000000-0000-4000-8000-000000000003","name":"Retangular","refs":["RET"],"w":120,"d":45,"h":95,"g":220}
  ],
  "options":[]
 }';
 st jsonb:='{"stock":[],"productionRuns":[]}';
 one_box jsonb:='[{"product_ref":"REN","quantity":1}]';
 two_boxes jsonb:='[{"product_ref":"REN","quantity":2}]';
 mixed jsonb:='[{"product_ref":"ANJ","quantity":1},{"product_ref":"REN","quantity":1}]';
 variant record; testcase record; actual jsonb; summary jsonb; bulk_cfg jsonb; bulk_st jsonb;
begin
 -- A ordem de apresentação não decide o tamanho. A primeira variante é a maior.
 for variant in select * from (values
   ('XL',310,300,150,1800,200),('M',100,125,110,310,100),
   ('S',70,70,90,160,50),('L',220,120,110,900,150)
 ) x(size,w,d,h,g,price) loop
  cfg:=jsonb_set(cfg,'{options}',(cfg->'options')||jsonb_build_array(jsonb_build_object(
   'id',gen_random_uuid(),'name','Kraft '||variant.size,'description','','image','',
   'active',true,'max_qty',10,'price_cents',variant.price,'cost_cents',25,
   'stock_ref','Interno '||variant.size,'replaces_box',false,
   'bag',jsonb_build_object('style','Kraft','size',variant.size,
    'w',variant.w,'d',variant.d,'h',variant.h,'g',variant.g,
    'boxes',jsonb_build_array(cfg#>'{bag_boxes,0,id}',cfg#>'{bag_boxes,1,id}',cfg#>'{bag_boxes,2,id}')))));
  st:=jsonb_set(st,'{stock}',(st->'stock')||jsonb_build_array(
    jsonb_build_object('name','Interno '||variant.size,'qty',20,'unit','un')));
 end loop;
 bulk_cfg:=jsonb_set(jsonb_set(cfg,'{options,1,max_qty}','99'),'{options,2,max_qty}','99');
 bulk_st:=jsonb_set(jsonb_set(st,'{stock,1,qty}','99'),'{stock,2,qty}','99');
 for testcase in select * from (values
  ('Uma unidade',cfg,st,one_box,'{"joint":{"M":1}}'::jsonb),
  ('Base rodada',cfg,st,'[{"product_ref":"RET","quantity":1}]','{"joint":{"M":1}}'),
  ('Duas unidades',cfg,st,two_boxes,'{"joint":{"L":1},"individual":{"M":2}}'),
  ('Mesma caixa',cfg,st,one_box||'[{"product_ref":"REN2","quantity":1}]'::jsonb,'{"joint":{"L":1},"individual":{"M":2}}'),
  ('Referência repetida',cfg,st,one_box||one_box,'{"joint":{"L":1},"individual":{"M":2}}'),
  ('Caixas diferentes',cfg,st,mixed,'{"joint":{"L":1},"individual":{"S":1,"M":1}}'),
  ('Várias filas',cfg,st,'[{"product_ref":"REN","quantity":4}]','{"joint":{"XL":1},"individual":{"M":4}}'),
  ('Peso total excedido',cfg,st,'[{"product_ref":"REN","quantity":9}]','{"individual":{"M":9}}'),
  ('Peso unitário excedido',jsonb_set(cfg,'{options,1,bag,g}','239'),st,one_box,'{"joint":{"L":1}}'),
  ('Altura excedida',jsonb_set(cfg,'{bag_boxes,0,h}','151'),st,one_box,'{}'),
  ('Volume suficiente, base incompatível',jsonb_set(cfg,'{bag_boxes,0,w}','311'),st,one_box,'{}'),
  ('Compatibilidade retirada',jsonb_set(cfg,'{options,1,bag,boxes}',jsonb_build_array(cfg#>'{bag_boxes,1,id}')),st,one_box,'{"joint":{"L":1}}'),
  ('Caixa em falta',cfg,st,one_box||'[{"product_ref":"X","quantity":1}]'::jsonb,'{}'),
  ('Caixa ambígua',jsonb_set(cfg,'{bag_boxes,1,refs}','["REN","ANJ"]'),st,one_box,'{}'),
  ('Quantidade fracionária',cfg,st,jsonb_set(one_box,'{0,quantity}','1.5'),'{}'),
  ('99 unidades',bulk_cfg,bulk_st,'[{"product_ref":"ANJ","quantity":49},{"product_ref":"REN","quantity":50}]','{"individual":{"S":49,"M":50}}'),
  ('100 unidades',bulk_cfg,bulk_st,'[{"product_ref":"ANJ","quantity":50},{"product_ref":"REN","quantity":50}]','{}'),
  ('Máximo da variante',jsonb_set(cfg,'{options,1,max_qty}','1'),st,two_boxes,'{"joint":{"L":1}}'),
  ('Rutura de M sem promoção a L',cfg,jsonb_set(st,'{stock,1,qty}','0'),one_box,'{}'),
  ('Rutura de L sem promoção a XL',cfg,jsonb_set(st,'{stock,3,qty}','0'),two_boxes,'{"individual":{"M":2}}'),
  ('Stock insuficiente para dois individuais',cfg,jsonb_set(st,'{stock,1,qty}','1'),two_boxes,'{"joint":{"L":1}}'),
  ('Unidade inválida',cfg,jsonb_set(st,'{stock,1,unit}','"g"'),one_box,'{}'),
  ('Referência de stock duplicada',cfg,jsonb_set(st,'{stock}',(st->'stock')||jsonb_build_array(st#>'{stock,1}')),one_box,'{}'),
  ('Stock partilhado',jsonb_set(cfg,'{options,2,stock_ref}','"Interno M"'),jsonb_set(st,'{stock,1,qty}','1'),mixed,'{"joint":{"L":1}}')
 ) cases(label,config,state,items,expected) loop
  actual:=ae_promo_private.catalog_bag_plans_v1(owner_id,testcase.config,testcase.state,testcase.items);
  if jsonb_typeof(actual) is distinct from 'array' or actual::text ~ 'Interno|cost_cents|stock_ref|max_qty|product_ref|bag_boxes'
     or exists(select from jsonb_array_elements(actual) p where p->>'style' is distinct from 'Kraft'
       or jsonb_array_length(p->'items')<>(select count(distinct i->>'id') from jsonb_array_elements(p->'items') i))
     or exists(select from jsonb_array_elements(actual) p cross join lateral jsonb_array_elements(p->'items') i
       where not exists(select from jsonb_array_elements(testcase.config->'options') v where v->'id'=i->'id'
          and v->'price_cents'=i->'price_cents' and v->'name'=i->'name' and v#>'{bag,size}'=i->'size'))
  then raise exception 'Resultado público inválido (%)',testcase.label;end if;
  select coalesce(jsonb_object_agg(p->>'mode',(
    select jsonb_object_agg(i->>'size',i->'qty') from jsonb_array_elements(p->'items') i
  )),'{}') into summary from jsonb_array_elements(actual) p;
  if summary is distinct from testcase.expected or jsonb_array_length(actual)<>(select count(*) from jsonb_object_keys(summary))
  then raise exception 'Falha (%) obtido % esperado %',testcase.label,summary,testcase.expected;end if;
 end loop;
end $test$;
select 'OK' as bag_planner;
rollback;
