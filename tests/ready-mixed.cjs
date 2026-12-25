'use strict';
// Cálculo local na aplicação e passagem pelo verificador real da Biblioteca.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const pack=require('../preparation-pack-v1.js');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html');
const definitions=[
 'productionSelectionV2','orderAlreadyProducedIds','productionReadyOnlyV1','productionLineIgnoredV148',
 'captureOrderTechnicalSnapshotV1757','productionOrderNeedsV12632','productionRecipeForOrderLineV1757',
 'productionUnresolvedLinesV148','productionMissingRecipesV1757','productionProductForLineV130',
 'orderSnapshotLineV1757','productManufacturedV130','stockByName','catalogBagNeedsV1','catalogReservedBagsV1',
 'catalogReplacesBoxV1','orderPackagingStockNeedV1757','directOrderLineInstructionsV19158',
 'productionNeedsSnapshotV148','productionOtherCommitmentsV20261021','productionActiveCommitmentOrdersV136',
 'consumeProduction'
].map(name=>{
 const start=html.search(new RegExp('^(?:async )?function '+name+'\\(','m'));
 assert.ok(start>=0,name);
 const first=html.indexOf('\n',start);
 return html.slice(start,html[first-1]==='}'?first:html.indexOf('\n}',first)+2);
}).join('\n');
const ready={code:'VEL',name:'Vela',qty:3,fulfillment:'ready',readyStockTracked:true,
 fragranceLibraryPolicyV1:'already_accounted',fragrance:'Lavanda',
 fragranceSelectionV1:[{id:'a',name:'Lavanda',qty:3}]};
const make={code:'VEL',name:'Vela',qty:2,fulfillment:'make',fragrance:'Figo',
 fragranceSelectionV1:[{id:'b',name:'Figo',qty:2,quantityPerUnit:5,unit:'ml'}]};
const date='2026-01-15';
const lib=[{id:'a',name:'Lavanda',movements:[{type:'refill',delta:0}]},{id:'b',name:'Figo',movements:[{type:'refill',delta:50000}]}];
const recipe=[{item:'Cera',qty:25},{item:'Fragrância',qty:5},{item:'Caixa',qty:1}];
const initial={stock:[{name:'Cera',unit:'g',qty:300},{name:'Fragrância',unit:'ml',qty:50},{name:'Caixa',unit:'un',qty:20},{name:'Extra',unit:'un',qty:2}],
 productRecipes:{VEL:recipe},productionRuns:[],settings:{manualFragranceLibraryV1:lib}};
function fixture(items=[ready,make]){
 const o={id:'ENS',delivery:date,status:'Em produção',items:structuredClone(items)};
 const db={...structuredClone(initial),products:[{code:'VEL',name:'Vela'}],orders:[o]};
 const api={db,document:{getElementById:()=>null},addEventListener(){},toast:m=>{throw Error(m)},
  orderEditorAvailableV2:()=>true,productionBusyV1926:false,localAccountMismatchV1:()=>false,productionPendingV1926:()=>false,
  prodDate:{value:date},productionReviewGenerationV2:1,cloudUser:{id:'ensaio'},stableStringify:JSON.stringify,
  productionComparableV1926:JSON.stringify,requestProductionActualDateV1:async()=>date,
  validProductionActualDateV1:()=>true,uid:()=> 'RUN',calcOrder:o=>({qty:o.items.reduce((s,i)=>s+i.qty,0)}),
  materialUnitCost:()=>1,productProductionTypeV130:()=> 'wax_mold',productionOrderInstructionsV136:()=>[],
  completeProductionAtomicV1926:async run=>run};
 api.window=api;
 vm.runInNewContext(definitions+'\n'+read('fragrance-ledger.js'),api);
 return {api,o,db};
}
const plain=x=>JSON.parse(JSON.stringify(x));
test('A produção da mesma referência mantém o índice e só desconta as unidades a fabricar',async()=>{
 const {api,o,db}=fixture();
 api.captureOrderTechnicalSnapshotV1757(o);
 assert.deepEqual(plain(o.technicalSnapshotV1757.lines.map(x=>x.index)),[1]);
 db.productRecipes.VEL[0].qty=200;
 const expected={Cera:50,'Fragrância':10,Caixa:2};
 assert.deepEqual(plain(api.productionOrderNeedsV12632(o)),expected);
 assert.deepEqual(plain(api.productionMissingRecipesV1757([o])),[]);
 const run=await api.consumeProduction();
 assert.equal(run.total,2);
 assert.equal(run.fragranceContractV1,true);
 assert.deepEqual(plain(run.orderProducts.ENS),[{code:'VEL',name:'Vela',qty:2}]);
 assert.deepEqual(plain(run.materials),expected);
 assert.deepEqual(db.settings.manualFragranceLibraryV1,lib);
 assert.equal(api.FragranceLedger.fragranceCommitments(db,[o]).get('a'),undefined);
 assert.equal(api.FragranceLedger.fragranceCommitments(db,[o]).get('b'),10000);
});
test('Uma reserva não entra em fabrico. Extras da encomenda são tratados uma vez',()=>{
 const {api,o,db}=fixture([ready]);
 assert.equal(api.productionSelectionV2(date).orders.length,0);
 db.products=[];
 assert.deepEqual(plain(api.productionUnresolvedLinesV148([o])),[]);
 assert.deepEqual(plain(api.productionOrderNeedsV12632(o)),{});
 o.catalogExtrasV1={items:[{stock_ref:'Extra',qty:1}]};
 assert.equal(api.productionSelectionV2(date).orders.length,1);
 assert.deepEqual(plain(api.productionOrderNeedsV12632(o)),{Extra:1});
});
test('Preparação e etiquetas conservam ambas as linhas, sem repetir a embalagem da ficha',()=>{
 const {api,o}=fixture();
 const r=pack.prepareOrder(o,{done:new Set(),ignored:api.productionLineIgnoredV148,product:api.productionProductForLineV130,
  snapshot:api.orderSnapshotLineV1757,manufactured:api.productManufacturedV130,recipe:api.productionRecipeForOrderLineV1757,
  unit:name=>api.stockByName(name)?.unit,instructions:api.directOrderLineInstructionsV19158,
  replaces:api.catalogReplacesBoxV1,candle:()=>true});
 assert.deepEqual(r.products.map(x=>[x.stage,x.qty]),[['Separar',3],['Produzir',2]]);
 assert.deepEqual(r.wicks,[{name:'Lavanda',qty:3},{name:'Figo',qty:2}]);
 assert.deepEqual(r.materials.map(x=>[x.name,x.qty]),[['Caixa',2]]);
});
test('Sem marcador de peça pronta continua a aplicar-se a ficha inteira',()=>{
 const old=structuredClone(make);delete old.fulfillment;
 const {api,o}=fixture([old]);
 assert.deepEqual(plain(api.productionOrderNeedsV12632(o)),{Cera:50,'Fragrância':10,Caixa:2});
});

// Ficheiros sem linhas de negócio. Utilizar apenas a saída pg_get_functiondef
// de artessencia_complete_production_fragrance_v1 (mixed-base.sql),
// artessencia_complete_production_backoffice_v1 (mixed-legacy.sql) e
// artessencia_fragrance_ready_ledger_v1 (mixed-ledger.sql) do projeto isolado.
const directory=process.env.AE_MIXED_SQL_DIR;
test('Produção mista em PostgreSQL em memória',{skip:!directory&&'Indicar AE_MIXED_SQL_DIR com as três definições SQL'},async t=>{
 const {PGlite}=require('@electric-sql/pglite');
 const db=new PGlite(); t.after(()=>db.close());
 const u='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222',pid='33333333-3333-4333-8333-333333333333';
 const stamp='2026-01-01T10:00:00Z';
 await db.exec(`
 create role anon; create role authenticated;
 create schema ae_promo_private; create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${u}'::uuid$$;
 create table artessencia_v1_state(user_id uuid primary key,data jsonb,revision bigint,updated_at timestamptz,device_id text,app_version text);
 create table artessencia_v1_orders(id uuid primary key,user_id uuid,status text,updated_at timestamptz,data jsonb);
 create table artessencia_v1_products(id uuid primary key,user_id uuid,updated_at timestamptz,data jsonb);`);
 for(const f of ['mixed-ledger','mixed-legacy','mixed-base'])await db.exec(fs.readFileSync(path.resolve(directory,f+'.sql'),'utf8')+';');
 const migration=read('supabase/sql/ready_mixed_production_v1.sql');
 await db.exec('begin;'+migration+'commit;');
 const product={id:pid,data:{name:'Vela',code:'VEL'},updated_at:stamp};
 await db.query('insert into artessencia_v1_state(user_id,data,revision) values ($1,$2,1)',[u,initial]);
 await db.query('insert into artessencia_v1_products values ($1,$2,$3,$4)',[pid,u,stamp,product.data]);
 const exec=async(stmt,...params)=>(await db.query(stmt,params)).rows[0].v;
 const scenario=(title,body)=>t.test(title,async()=>{
  await db.exec('begin;');
  try{await body()}finally{await db.exec('rollback;')}
 });
 const reject=async(work,re)=>{
  await db.exec('savepoint bad');
  try{await assert.rejects(work,re)}finally{await db.exec('rollback to bad;release savepoint bad;')}
 };
 const submit=async(items,extras={})=>{
  const data={id:'ENS',status:'Em produção',items,...extras};
  const source={id:oid,data,updated_at:stamp};
  await db.query('insert into artessencia_v1_orders values ($1,$2,$3,$4,$5)',[oid,u,data.status,stamp,data]);
  return (materials,old=false)=>exec(
   'select public.artessencia_complete_production_'+(old?'backoffice':'fragrance')+'_v1(1,$1,$2,$3,$4) v',
   {id:'RUN',date,materials},JSON.stringify([source]),JSON.stringify([product]),'isolado');
 };
 const need={Cera:50,'Fragrância':10,Caixa:2};
 await scenario('Recusa consumos em duplicado e o percurso antigo, respeita a receita congelada e a repetição',async()=>{
  const send=await submit([ready,make],{technicalSnapshotV1757:{lines:[
   {index:0,code:'VEL',materialsCaptured:true,materials:[{item:'Cera',qtyPerUnit:999}]},
   {index:1,code:'VEL',materialsCaptured:true,materials:recipe.map(r=>({item:r.item,qtyPerUnit:r.qty}))}
  ]}});
  await reject(()=>send(need,true),/USE_MIXED_PRODUCTION/);
  await reject(()=>send({...need,Cera:125}),/MATERIAL_CONTRACT_MISMATCH/);
  const x=await send(need);
  assert.equal(x.orders[0].status,'Pronta');
  assert.equal(x.state.revision,2);
  assert.deepEqual(x.state.data.stock.map(s=>s.qty),[250,40,18,2]);
  assert.deepEqual(x.state.data.productionRuns[0].fragranceAuditV1.map(i=>i.lineIndex),[1]);
  const rows=x.state.data.settings.manualFragranceLibraryV1;
  assert.deepEqual(rows[0],lib[0]);assert.equal(rows[1].movements.at(-1).delta,-10000);
  const replay=await send(need);
  assert.equal(replay.replayed,true);assert.deepEqual(replay.state,x.state);
 });
 await scenario('Não cria sessão se a reserva não precisar de nenhum consumo',async()=>{
  const send=await submit([ready]);
  await reject(()=>send({}),/READY_ORDER_NO_PRODUCTION/);
 });
 await scenario('Reserva sem fabrico que precisa de uma embalagem adicional',async()=>{
  const send=await submit([ready],{catalogExtrasV1:{items:[{stock_ref:'Extra',qty:1}]}});
  const result=await send({Extra:1});
  assert.deepEqual(result.state.data.stock.map(s=>s.qty),[300,50,20,1]);
  assert.deepEqual(result.state.data.settings.manualFragranceLibraryV1,lib);
  assert.deepEqual(result.state.data.productionRuns[0].orderExtraMaterialsV1,{ENS:{Extra:1}});
 });
 await scenario('Marcador incoerente interrompe a transação',async()=>{
  const send=await submit([{...ready,readyStockTracked:false},make]);
  await reject(()=>send(need),/INVALID_READY_ALLOCATION/);
 });
 await scenario('As duas definições originais ficam recuperáveis',async()=>{
  const rows=(await db.query('select signature,previous_def from ae_promo_private.ready_mixed_def_v1')).rows;
  assert.equal(rows.length,2);
  await db.exec(read('supabase/sql/ready_mixed_production_rollback_v1.sql'));
  for(const r of rows)assert.equal(await exec('select pg_get_functiondef($1::regprocedure) v',r.signature),r.previous_def);
  await db.exec(migration);
 });
});
