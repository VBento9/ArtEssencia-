-- Só no Supabase isolado com o titular fictício. Sem encomendas nem comunicações.
begin;
do $guard$
begin
 if exists(select from cron.job where active)
 or exists(select from ae_promo_private.catalog_communication_scheduler_v1 where enabled)
 or (select count(*) from public.store_owner where active)<>1
 or not exists(select from public.store_owner o join auth.users u on u.id=o.user_id
               where active and u.raw_app_meta_data->'artessencia_promo_test'='true')
 or not exists(select from public.artessencia_v1_products where data->>'code'='AE-ENS-275' and data->'manufactured'='false')
 then raise exception 'ISOLATED_FIXTURE_REQUIRED';end if;
end $guard$;
-- MIGRATION_HERE
select set_config('request.jwt.claims',jsonb_build_object('sub',o.user_id,'role','authenticated',
       'app_metadata',jsonb_build_object('artessencia_promo_test',true))::text,true) is not null
from public.store_owner o where o.active;
set local role authenticated;
do $admin$
declare
 prev jsonb:=public.catalog_extras_admin_v1();
 cfg jsonb:='{"standard":{"name":"Embalagem de ensaio","description":"","image":""},
   "bag_boxes":[{"id":"f0000000-0000-4000-8000-000000000001","name":"Caixa tripla",
    "refs":["XX-L","XX-N","XX-P"],"w":90,"d":90,"h":90,"g":120}],"options":[]}';
 box jsonb; old_cfg jsonb; saved jsonb; bad jsonb; opt record; stock jsonb:='[]';
begin
 -- A primeira gravação usa o formato antigo. Não altera a revisão do editor fora da transação.
 saved:=public.catalog_extras_save_v1((prev->>'revision')::int,cfg);
 if saved-'revision' is distinct from cfg then raise exception 'LEGACY_ROUNDTRIP';end if;
 for opt in select * from (values ('M',200,550,80),('S',100,150,50),('L',300,700,130)) t(size,w,g,price) loop
  cfg:=jsonb_set(cfg,'{options}',(cfg->'options')||jsonb_build_array(jsonb_build_object(
   'id',gen_random_uuid(),'name','Modelo '||opt.size,'description','','image','','active',true,
   'max_qty',10,'price_cents',opt.price,'cost_cents',30,'stock_ref','Ensaio peso '||opt.size,
   'replaces_box',false,'bag',jsonb_build_object('style','Kraft','size',opt.size,
   'w',opt.w,'d',100,'h',120,'g',opt.g,'boxes',jsonb_build_array(cfg#>'{bag_boxes,0,id}')))));
  stock:=stock||jsonb_build_array(jsonb_build_object('name','Ensaio peso '||opt.size,'qty',10,'unit','un','unitCost',0.3));
 end loop;
 update public.artessencia_v1_state set data=jsonb_set(data,'{stock}',coalesce(data->'stock','[]')||stock),
       revision=revision+1 where user_id=auth.uid();
 old_cfg:=cfg;
 box:=cfg#>'{bag_boxes,0}'||'{"weights":{"XX-L":100,"XX-P":450},"stock_ref":"Caixa interna"}'::jsonb;
 cfg:=jsonb_set(cfg,'{bag_boxes,0}',box)||'{"bag_profiles_version":2}'::jsonb;
 for bad in select v from (values
   (jsonb_set(cfg,'{bag_profiles_version}','3')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','[]')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','null')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"XX-Z":200}')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"xx-p":100}')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"XX-P":0}')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"XX-P":100001}')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"XX-P":1.5}')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"XX-P":"100"}')),
   (jsonb_set(cfg,'{bag_boxes,0,weights}','{"XX-P":null}')),
   (jsonb_set(cfg,'{bag_boxes,0,stock_ref}','42')),
   (jsonb_set(cfg,'{bag_boxes,0,stock_ref}','""')),
   (jsonb_set(cfg,'{bag_boxes,0,stock_ref}','" Caixa"')),
   (jsonb_set(cfg,'{bag_boxes,0,stock_ref}',to_jsonb('Caixa'||chr(10)))),
   (jsonb_set(cfg,'{bag_boxes,0,stock_ref}',to_jsonb(repeat('x',201))))
  ) t(v) loop
  begin
   perform public.catalog_extras_save_v1((saved->>'revision')::int,bad);
   raise exception 'INVALID_PROFILE_SAVED';
  exception when raise_exception then if sqlerrm<>'EXTRAS_INVALID' then raise;end if;end;
 end loop;
 saved:=public.catalog_extras_save_v1((saved->>'revision')::int,cfg);
 if saved-'revision' is distinct from cfg-'bag_profiles_version'
    or public.catalog_extras_admin_v1() is distinct from saved then raise exception 'WEIGHTS_NOT_PRESERVED';end if;
 begin
  perform public.catalog_extras_save_v1((saved->>'revision')::int,old_cfg);
  raise exception 'LEGACY_DATA_LOSS';
 exception when raise_exception then if sqlerrm<>'EXTRAS_CHANGED' then raise;end if;end;
 perform set_config('app.profile_v2_revision',saved->>'revision',true);
end $admin$;
reset role;

select set_config('request.jwt.claims','{"role":"anon"}',true) is not null;
set local role anon;
do $store$
declare
 light jsonb:='[{"product_ref":"XX-L","quantity":1}]';
 normal jsonb:='[{"product_ref":"XX-N","quantity":1}]';
 heavy jsonb:='[{"product_ref":"XX-P","quantity":1}]';
 testcase record; pub jsonb; summary jsonb;
begin
 for testcase in select * from (values
  ('peso específico',heavy,'{"joint":{"M":1}}'::jsonb),
  ('peso normal',normal,'{"joint":{"S":1}}'),
  ('limite exato de 550 g',heavy||light,'{"joint":{"M":1},"individual":{"M":1,"S":1}}'),
  ('peso normal supera limite',heavy||normal,'{"joint":{"L":1},"individual":{"M":1,"S":1}}'),
  ('referência repetida',heavy||light||light,'{"joint":{"L":1},"individual":{"M":1,"S":2}}'),
  ('quantidade agregada',heavy||jsonb_set(light,'{0,quantity}','2'),'{"joint":{"L":1},"individual":{"M":1,"S":2}}'),
  ('sem opção conjunta',heavy||heavy,'{"individual":{"M":2}}'),
  ('produto desconhecido',heavy||'[{"product_ref":"XX-X","quantity":1}]'::jsonb,'{}')
 ) t(label,items,expected) loop
  pub:=public.catalog_extras_for_basket_v1(testcase.items);
  if pub::text ~ 'weights|bag_boxes|stock_ref|cost_cents|bag_profiles_version|Caixa interna|XX-'
     or pub->>'revision' is distinct from current_setting('app.profile_v2_revision')
     or pub->'bags_enabled' is distinct from 'true'::jsonb
     or pub->'options' is distinct from '[]'::jsonb
     or exists(select from jsonb_array_elements(pub->'bag_plans') p cross join lateral jsonb_array_elements(p->'items') i
               where (i->>'price_cents')::int is distinct from (case i->>'size' when 'S' then 50 when 'M' then 80 when 'L' then 130 end))
  then raise exception 'BAG_RESPONSE_INVALID';end if;
  select coalesce(jsonb_object_agg(p->>'mode',(
   select jsonb_object_agg(i->>'size',i->'qty') from jsonb_array_elements(p->'items') i
  )),'{}') into summary from jsonb_array_elements(pub->'bag_plans') p;
  if summary is distinct from testcase.expected then raise exception 'FALHA (%) %',testcase.label,summary;end if;
 end loop;
end $store$;
reset role;
select 'OK' as bag_profiles, 8 as baskets, 15 as invalid_configurations;
rollback;
