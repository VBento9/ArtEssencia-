'use strict';
// PostgreSQL em memória, sem rede, emails ou dados do atelier.
// AE_BASELINE_SQL é o mesmo ficheiro de definições de catalog-ready-public.cjs.
// AE_ORDER_SQL_DIR contém apenas pg_get_functiondef das funções em baseline,
// uma por ficheiro <nome>.sql. Simulam-se identidade, prazo e ausência de promoção.
const test=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {AE_BASELINE_SQL,AE_ORDER_SQL_DIR}=process.env;
const baseline=['artessencia_catalog_fragrance_available_v1','catalog_fragrance_check_line_v1',
 'catalog_quote_core_v1','catalog_quote_promo_v1','catalog_submit_promo_order_v1','submit_promo_core_v1',
 'catalog_submit_order_core_v2','catalog_submit_order_v2','artessencia_confirm_catalog_order_v1'];
const migrations=['catalog_ready_backup_v1','catalog_ready_fragrances_v1','catalog_ready_public_v1','catalog_ready_order_v1'];
const sql=(dir,name)=>fs.readFileSync(path.resolve(dir,name+'.sql'),'utf8');
const owner='11111111-1111-4111-8111-111111111111';
const a={id:'a',name:'Lavanda & Camomila'},b={id:'b',name:'Frutos Vermelhos'},c={id:'c',name:'Baunilha'};
const options={fragrance:{enabled:true,required:true,referenceIdsV1:[a.id,b.id,c.id]}};
const product={code:'VEL',personalizationV1773:options,publicCharacteristics:{publicStatus:'available'}};
const state={
 productionRuns:[{kind:'ready_stock',mode:'already',id:'lote',total:3,products:[{code:'VEL',qty:3}],
  fragranceLibraryPolicyV1:'already_accounted',fragranceSelectionV1:[{...a,qty:1},{...c,qty:2}]}],
 stock:[{name:'Fragrância',qty:50,unit:'ml'}],
 productRecipes:{VEL:[{item:'Fragrância',qty:5,unit:'ml'}]},
 settings:{manualFragranceLibraryV1:[a,b,c].map(ref=>({...ref,catalogMinimumUnitsV1:30000,
  movements:[{type:'refill',delta:ref===b?50000:0}]}))}
};
const make=(ref,quantity=1)=>({version:1,product_ref:'VEL',quantity,colors:[],
 fragrance:ref.name,fragrance_id:ref.id,price_mode:'fixed',unit_price:9});
const ready=(ref,qty)=>({...make(ref,qty),fulfillment:'ready'});
let sequence=0;
const payload=(...items)=>({kind:'order',name:'Exemplo de ensaio',phone:String(100000000+(++sequence)),
 email:'ensaio@example.invalid',message:'Pedido de ensaio local',privacy_consent:true,
 client_request_id:randomUUID(),requested_order:{version:2,items}});
const order=(...items)=>({id:'AS-2090-'+String(++sequence).padStart(4,'0'),payment:'MB Way',
 delivery:'2090-10-25',items:items.map(x=>{
  const allocation={id:x.fragrance_id,name:x.fragrance,qty:x.quantity};
  return {code:x.product_ref,name:'Vela',price:x.unit_price,qty:x.quantity,fragrance:x.fragrance,
   ...(x.fulfillment==='ready'
    ?{fulfillment:'ready',fragranceLibraryPolicyV1:'already_accounted',readyStockTracked:true,
      fragranceSelectionV1:[allocation]}
    :{...(items.some(i=>i.fulfillment==='ready')?{fulfillment:'make'}:{}),
      fragranceSelectionV1:[{...allocation,unit:'ml',quantityPerUnit:5}]})};
 })});

async function setup(db){
 await db.exec(`
 create role anon; create role authenticated;
 create schema ae_promo_private; create schema auth;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
 create function ae_promo_private.catalog_capacity_delivery_compat_v1(jsonb,integer,date)
  returns date language sql as $$select $3+10$$;
 create function ae_promo_private.catalog_promo_allow_v1(text) returns boolean language sql as $$select true$$;
 create function ae_promo_private.reserve_catalog_money_v1(uuid,uuid,text,text,jsonb)
 returns jsonb language sql as $$select '{"subtotal":9,"discount":1,"total":8}'::jsonb$$;
 create function ae_promo_private.transfer_catalog_money_v1(uuid,uuid) returns jsonb language sql as $$select null::jsonb$$;
 create table store_owner(user_id uuid primary key,active boolean,created_at date);
 create table store_settings(key text,value jsonb);
 create table artessencia_v1_state(user_id uuid primary key,data jsonb,revision bigint default 1);
 create table artessencia_shop_special_editions(user_id uuid,active boolean,starts_at date,ends_at date,data jsonb);
 create table artessencia_v1_products(user_id uuid,id text,price numeric,data jsonb);
 create table store_products(id text,backoffice_product_id text,code text,slug text,name text,description text,
   category_id text,price_online numeric,image_url text,customizable boolean,personalization jsonb,
   active boolean,available boolean,sort_order int);
 create table store_categories(id text,name text,slug text,sort_order int,active boolean);
 create table artessencia_v1_orders(id uuid primary key,user_id uuid,client_id uuid,status text,order_date date,
   due_at timestamptz,subtotal numeric,total numeric,notes text,data jsonb,created_at timestamptz default now(),updated_at timestamptz);
 create table artessencia_shop_event_requests(request_id uuid primary key default gen_random_uuid(),
   user_id uuid,customer_name text,phone text,email text,event_type text,event_date date,unidade_qty integer,
   products jsonb,personalization jsonb,notes text,status text,created_at timestamptz,updated_at timestamptz);
 insert into store_owner values ('${owner}',true,current_date);
 insert into store_categories values ('cat','Velas','velas',1,true);
 `);
 await db.query('insert into artessencia_v1_state(user_id,data) values ($1,$2)',[owner,state]);
 await db.query("insert into artessencia_v1_products values ($1,'bp',9,$2)",[owner,product]);
 await db.query("insert into store_products values ('1','bp','VEL','vela','Vela','Vela em lata','cat',9,null,true,$1,true,true,1)",[options]);
 await db.exec(fs.readFileSync(AE_BASELINE_SQL,'utf8'));
 for(const name of baseline)await db.exec(sql(AE_ORDER_SQL_DIR,name)+';');
 await db.exec('begin;\n'+migrations.map(n=>sql(path.join(__dirname,'../supabase/sql'),n)).join('\n')+'\ncommit;');
}

test('Do pedido à confirmação das peças prontas',{
 skip:!(AE_BASELINE_SQL&&AE_ORDER_SQL_DIR)&&'Faltam definições SQL de referência'
},async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await setup(db);
 const one=async(s,...params)=>(await db.query(s,params)).rows[0].v;
 const inRole=async(role,s,...params)=>{
  await db.exec('set local role '+role);
  const result=await one(s,...params);
  await db.exec('reset role');
  return result;
 };
 const submit=p=>inRole('anon','select public.catalog_submit_order_v2($1) v',p);
 const confirm=(id,o)=>inRole('authenticated','select public.artessencia_confirm_catalog_order_v1($1,$2) v',id,o);
 const live=()=>inRole('anon',"select public.store_public_catalog_v1()#>'{products,0}' v");
 const stock=async()=>(await live()).readyFragrancesV1;
 const inspect=id=>one("select personalization#>'{requested_order,items}' v from artessencia_shop_event_requests where request_id=$1",id);
 const cancel=id=>db.query(`update artessencia_v1_orders set status='Cancelada',
  data=data||'{"status":"Cancelada"}'::jsonb where id=$1`,[id]);
 const reject=async(work,re)=>{
  await db.exec('savepoint invalid_input');
  try{await assert.rejects(work,re)}
  finally{await db.exec('rollback to invalid_input; release savepoint invalid_input')}
 };
 const scenario=(title,work)=>t.test(title,async()=>{
  await db.exec(`begin;set local fixture.uid='${owner}'`);
  try{await work()}
  finally{await db.exec('rollback')}
 });
 const unavailable=/READY_STOCK_UNAVAILABLE/;
 const invalidProduction=/Fragrância indisponível|FRAGRANCE_UNAVAILABLE/;

 const undo=()=>db.exec(sql(path.join(__dirname,'../supabase/sql'),'catalog_ready_rollback_v1'));
 await scenario('Reversão das definições e bloqueio perante um pedido existente',async()=>{
  await db.exec('savepoint before_request');
  await submit(payload(ready(a)));
  await reject(undo,/REVIEW_READY_ACTIVITY/);
  await db.exec('rollback to before_request');
  const originals=(await db.query('select signature,previous_def from ae_promo_private.ready_rollback_v1')).rows;
  assert.equal(originals.length,6);
  await undo();
  for(const f of originals)assert.equal(await one('select pg_get_functiondef($1::regprocedure) v',f.signature),f.previous_def);
  assert.equal(await stock(),undefined);
  assert.equal(await one("select to_regprocedure('ae_promo_private.catalog_ready_units_v1(jsonb,jsonb)') v"),null);
 });
 await scenario('Promoção simulada mantém o mesmo controlo de unidades e sinaliza esgotamento',async()=>{
  for(const name of ['catalog_quote_promo_v1','catalog_submit_promo_order_v1']){
   const send=item=>inRole('anon','select public.'+name+'($1) v',{...payload(item),promo_code:'ENSAIO',expected_discount:1});
   assert.equal((await send(ready(a,2))).error,'READY_STOCK_UNAVAILABLE');
   assert.equal((await send(make(a))).error,'FRAGRANCE_UNAVAILABLE');
   const r=await send(ready(a));
   assert.equal((r.promotion||r).discount,1);
   if(r.request_id)assert.deepEqual(await inspect(r.request_id),[ready(a)]);
  }
 });
 await scenario('Saldos e validação internos, confirmação apenas pelo titular',async()=>{
  for(const role of ['anon','authenticated']){
   for(const fn of ['catalog_ready_units_v1(jsonb,jsonb)','catalog_check_ready_lines_v1(uuid,jsonb,jsonb)']){
    assert.equal(await one("select has_function_privilege($1,$2,'execute') v",role,'ae_promo_private.'+fn),false);
   }
  }
  const id=await submit(payload(ready(a)));
  await db.exec("set local fixture.uid='22222222-2222-4222-8222-222222222222'");
  await reject(()=>confirm(id,order(ready(a))),/reservado ao proprietário/);
  assert.equal(await one('select count(*)::int v from artessencia_v1_orders'),0);
 });
 await scenario('A peça pronta pode ser pedida com a biblioteca a zero, mas não fabricada',async()=>{
  const publicProduct=await live();
  assert.deepEqual(publicProduct.readyFragrancesV1,[c,a]);
  assert.deepEqual(publicProduct.personalization.fragrance.referencesV1,[b]);
  const request=payload(ready(a)),id=await submit(request);
  assert.deepEqual(await inspect(id),request.requested_order.items);
  assert.equal(await submit(request),id);
  await reject(()=>submit({...request,requested_order:{version:2,items:[ready(c)]}}),/dados diferentes/);
  assert.deepEqual(await stock(),[c,a]);
  assert.equal(await one('select count(*)::int v from artessencia_v1_orders'),0);
  await reject(()=>submit(payload(make(a))),invalidProduction);
  await reject(()=>submit(payload(ready(b))),unavailable);
  assert.equal(await one('select count(*)::int v from artessencia_shop_event_requests'),1);
 });
 await scenario('Somar linhas repetidas por referência e aroma, preservando a validação de produção',async()=>{
  await reject(()=>submit(payload(ready(a,2))),unavailable);
  await reject(()=>submit(payload(ready(a),ready(c),ready(a))),unavailable);
  await reject(()=>submit(payload(ready(c),ready(c,2))),unavailable);
  await reject(()=>submit(payload(ready(a),make(b,6),make(b,5))),invalidProduction);
  const valid=payload(ready(a),ready(c),ready(c),make(b));
  assert.deepEqual(await inspect(await submit(valid)),valid.requested_order.items);
 });
 await scenario('Aroma, cor, quantidade e preço do pedido são verificados no servidor',async()=>{
  await reject(()=>submit(payload({...ready(a),fragrance:c.name})),unavailable);
  await reject(()=>submit(payload({...ready(a),colors:['Verde']})),/READY_STOCK_UNAVAILABLE|Personalização inválida|Cor indisponível/);
  await reject(()=>submit(payload(ready(a,0.5))),/Quantidade inválida|READY_STOCK_UNAVAILABLE/);
  await reject(()=>submit(payload({...ready(a),unit_price:1})),/preço do catálogo|READY_STOCK_UNAVAILABLE/);
  assert.equal(await one('select count(*)::int v from artessencia_shop_event_requests'),0);
 });
 await scenario('Exclusividade fora do prazo e remoção do catálogo invalidam a escolha',async()=>{
  await db.query(`insert into artessencia_shop_special_editions values($1,true,current_date-4,current_date-1,$2)`,
   [owner,{products:[{id:'bp',exclusive:true}]}]);
  await reject(()=>submit(payload(ready(a))),/indisponível no catálogo|READY_STOCK_UNAVAILABLE/);
  await db.exec('update artessencia_shop_special_editions set ends_at=current_date+4');
  const id=await submit(payload(ready(a)));
  await db.exec('update store_products set available=false');
  await reject(()=>submit(payload(ready(a))),/indisponível no catálogo|READY_STOCK_UNAVAILABLE/);
  await reject(()=>confirm(id,order(ready(a))),/indisponível|READY_STOCK_UNAVAILABLE/);
  assert.equal(await one('select count(*)::int v from artessencia_v1_orders'),0);
 });
 await scenario('Categoria inativa, peça de teste e catálogo fechado não aceitam novos pedidos',async()=>{
  await db.exec('update store_categories set active=false');
  await reject(()=>submit(payload(ready(a))),unavailable);
  await db.exec("update store_categories set active=true;update store_products set name='Vela de teste'");
  await reject(()=>submit(payload(ready(a))),unavailable);
  await db.exec(`update store_products set name='Vela';insert into store_settings values ('catalog_status','{"mode":"closed"}')`);
  await reject(()=>submit(payload(ready(a))),/fechado/);
  assert.equal(await one('select count(*)::int v from artessencia_shop_event_requests'),0);
 });
 await scenario('Venda da peça entre pedido e confirmação, sem substituição por outro aroma',async()=>{
  const id=await submit(payload(ready(a)));
  const sale={source:'direct_sale',items:[{code:'VEL',qty:1,readyStockTracked:true,fragranceSelectionV1:[{...a,qty:1}]}]};
  await db.query("insert into artessencia_v1_orders(id,user_id,status,data) values(gen_random_uuid(),$1,'Entregue',$2)",[owner,sale]);
  assert.deepEqual(await stock(),[c]);
  await reject(()=>confirm(id,order(ready(a))),unavailable);
  assert.equal(await one('select status v from artessencia_shop_event_requests where request_id=$1',id),'new');
  assert.deepEqual(await inspect(id),[ready(a)]);
 });
 await scenario('Dois pedidos do último exemplar, confirmação idempotente e libertação no cancelamento',async()=>{
  // PGlite usa uma só sessão. Este teste cobre a revalidação em série, não mede contenção entre sessões.
  const first=payload(ready(a)),id=await submit(first),other=await submit(payload(ready(a)));
  const doc=order(ready(a)),next=order(ready(a));
  const saved=await confirm(id,doc);
  assert.equal(saved.reused,false);
  assert.equal(saved.order.items[0].fulfillment,'ready');
  assert.equal(saved.order.items[0].fragranceLibraryPolicyV1,'already_accounted');
  assert.equal(saved.order.items[0].readyStockTracked,true);
  assert.equal(await submit(first),id);
  assert.equal((await confirm(id,doc)).reused,true);
  assert.deepEqual(await stock(),[c]);
  await reject(()=>confirm(other,next),unavailable);
  await reject(()=>submit(payload(ready(a))),unavailable);
  assert.equal(await one('select count(*)::int v from artessencia_v1_orders'),1);
  assert.equal(await one('select status v from artessencia_shop_event_requests where request_id=$1',other),'new');
  await cancel(saved.order._rid);
  assert.deepEqual(await stock(),[c,a]);
  assert.equal((await confirm(other,next)).reused,false);
  assert.deepEqual(await one('select data v from artessencia_v1_state'),state);
 });
 await scenario('A confirmação mista mantém a alocação sem converter peças prontas em fabrico',async()=>{
  const req=payload(ready(a),make(b)),id=await submit(req);
  await reject(()=>confirm(id,order(make(a),make(b))),/READY_|divergem/);
  const {order:result}=await confirm(id,order(ready(a),make(b)));
  assert.equal(result.items[0].fulfillment,'ready');
  assert.equal(result.items[1].fulfillment,'make');
  assert.deepEqual(await stock(),[c]);
  assert.ok(await submit(payload(ready(c,2))));
  assert.equal(result.total,18);
  assert.equal(result.paid,0);
  assert.deepEqual(await one('select data v from artessencia_v1_state'),state);
  assert.equal(await one(`select public.artessencia_catalog_fragrance_usable_v1(
   s.data,(select jsonb_agg(data) from artessencia_v1_orders),'b')::int v from artessencia_v1_state s`),45000);
 });
});
