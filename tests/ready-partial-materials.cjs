'use strict';
// Apenas fixtures. AE_ORDER_SQL_DIR aponta às definições de referência de ensaio.
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {test}=require('node:test');
const ready=require('../ready-stock.js');
const {partialDetails,canRegularize,plan,inventory}=ready;
const {AE_ORDER_SQL_DIR,AE_FRAGRANCE_LEDGER_SOURCE}=process.env;
const product={id:'11111111-1234-4123-8123-111111111111',data:{name:'Vela de ensaio',code:'ENS'},updated_at:'2025-01-01T10:00:00Z'};
const code=product.data.code;
const recipe=[{item:'Cera',qty:90},{item:'Fragrância',qty:10},{item:'Caixa',qty:1},{item:'Cera',qty:1}];
const products=[{code,name:product.data.name,qty:3}];
const lib=[{name:'Banana de ensaio',id:'A',movements:[{type:'consumption',delta:-10000},{type:'refill',delta:10000}]}];
const state={stock:[{name:'Cera',qty:400,unit:'g',unitCost:0.01},{name:'Fragrância',qty:0,unit:'ml',unitCost:0.05},
 {name:'Caixa',qty:5,unit:'un',unitCost:0.3}],settings:{manualFragranceLibraryV1:lib},stockMoves:[],productionRuns:[],productRecipes:{[code]:recipe}};
const breakdown={waste:0.1,labor:1,editionLabor:0,energy:0.1,fixed:0.3,other:0};
const details=(s=state,committed={})=>partialDetails(product.data,3,s.productRecipes,s.stock,committed,breakdown);
const info=details();
const run={id:'LOT-001',kind:'ready_stock',mode:'consume',partialMaterialsV1:'fragrance',fragranceLibraryPolicyV1:'already_accounted',
 date:'2025-01-01',products,total:3,fragranceSelectionV1:[{id:'A',name:lib[0].name,qty:3,unit:'ml',quantityPerUnit:10}],
 materials:info.needs,fullMaterialsV1:info.full,recipeSnapshotV1:recipe,materialUnitCosts:info.costs,readyCostSnapshotV20261202:info.snapshot};
const prior={kind:'ready_stock',mode:'already',products,id:run.id,date:run.date,total:3,materials:{},fragranceSelectionV1:run.fragranceSelectionV1,
 fragranceLibraryPolicyV1:'already_accounted',readyCostSnapshotV20261202:null};
test('Quantidades físicas sem fragrância, com custo completo e sem modificar a ficha',()=>{
 assert.deepEqual({...info.needs},{Cera:273,Caixa:3});
 assert.deepEqual({...info.full},{Cera:273,'Fragrância':30,Caixa:3});
 assert.ok(Math.abs(info.snapshot.materials-1.71)<1e-8);
 assert.ok(Math.abs(info.snapshot.unitCost-3.21)<1e-8);
 assert.throws(()=>plan(product.data,3,'consume',state.productRecipes,state.stock),/insuficiente/);
 assert.deepEqual(plan(product.data,3,'already',state.productRecipes,state.stock),{});
 assert.equal(recipe[1].qty,10);assert.equal(state.stock[1].qty,0);
});
test('Não aceitar custos desconhecidos, unidades de fragrância incompatíveis ou material reservado',()=>{
 assert.throws(()=>details(state,{Cera:128}),/insuficiente/);
 const copy=structuredClone(state);copy.stock[1].unit='g';
 assert.throws(()=>details(copy),/ml/);
 copy.stock[1].unit='ml';delete copy.stock[2].unitCost;
 assert.throws(()=>details(copy),/custo/);
 assert.throws(()=>plan(product.data,1,'partial',{ENS:[recipe[0]]},state.stock),/não inclui/);
 assert.throws(()=>plan(product.data,1,'partial',{ENS:[recipe[1]]},state.stock),/outros materiais/);
});
test('Somente um lote anterior sem saídas de materiais identificadas pode ser regularizado',()=>{
 assert.equal(canRegularize(prior,code,[]),true);
 assert.equal(canRegularize(prior,code,[{productionRunId:prior.id}]),false);
 assert.equal(canRegularize({...prior,materialRegularizationV1:{}},code,[]),false);
 assert.equal(canRegularize(run,code,[]),false);
});
test('Lotes, movimentos e repetição em PostgreSQL isolado',{skip:!AE_FRAGRANCE_LEDGER_SOURCE&&!AE_ORDER_SQL_DIR&&'Falta a função da biblioteca'},async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 const rpc='artessencia_register_ready_partial_v1';
 const owner='22222222-1234-4123-8123-111111111111';
 await db.exec(`
 create role anon;
 create role authenticated;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
 create table artessencia_v1_state(user_id uuid primary key,data jsonb,revision bigint,updated_at timestamptz,device_id text);
 create table artessencia_v1_orders(user_id uuid,data jsonb,status text);
 create table artessencia_v1_products(user_id uuid,id uuid primary key,data jsonb,updated_at timestamptz);
 `);
 await db.exec(AE_FRAGRANCE_LEDGER_SOURCE||fs.readFileSync(path.join(AE_ORDER_SQL_DIR,'artessencia_fragrance_ready_ledger_v1.sql'),'utf8'));
 await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/sql/ready_partial_materials_v1.sql'),'utf8'));
 await db.query('insert into artessencia_v1_products values ($1,$2,$3,$4)',[owner,product.id,product.data,product.updated_at]);
 const once=async(s,params=[])=>(await db.query(s,params)).rows[0].v;
 const read=()=>once('select data v from artessencia_v1_state');
 const call=(r=run,rev=1)=>once('select public.'+rpc+'($1,$2,$3,$4) v',[rev,r,product,'device']);
 const setup=async s=>{await db.exec('delete from artessencia_v1_state;delete from artessencia_v1_orders');
  await db.query('insert into artessencia_v1_state(user_id,data,revision) values ($1,$2,1)',[owner,s])};
 await t.test('Acesso do cliente público recusado e da aplicação autenticada permitido',async()=>{
  for(const role of ['anon','authenticated'])assert.equal(await once("select has_function_privilege($1,$2,'execute') v",[role,rpc+'(bigint,jsonb,jsonb,text)']),role==='authenticated');
 });
 await t.test('Registo parcial com biblioteca a zero e repetição segura',async()=>{
  await setup(state);
  const a=await call();
  assert.equal(a.replayed,false);
  const next=await read(),lot=next.productionRuns[0];
  assert.deepEqual(next.productRecipes,state.productRecipes);
  assert.deepEqual(next.stock.map(x=>x.qty),[127,0,2]);
  assert.deepEqual(next.settings,state.settings);
  assert.deepEqual(next.stockMoves.map(x=>x.item).sort(),['Caixa','Cera']);
  assert.equal(lot.materialCostTotal,5.13);assert.equal(lot.movementCostV1,3.63);
  assert.equal(lot.fragranceLibraryPolicyV1,'already_accounted');
  assert.equal(inventory(next.productionRuns,[]).get(code).made,3);
  assert.equal((await call()).replayed,true);assert.deepEqual(await read(),next);
  await assert.rejects(call({...run,materials:{Cera:1}}),/IDEMPOTENCY_CONFLICT/);
  assert.deepEqual(await read(),next);
 });
 await t.test('Regularizar lote histórico sem somar peças, alterar vendas ou inventar o custo original',async()=>{
  const existing={...state,productionRuns:[prior]},fix={...run,regularizeRunV1:true};
  await setup(existing);await assert.rejects(call(),/IDEMPOTENCY_CONFLICT/);
  await call(fix);
  const next=await read(),{materialRegularizationV1,...original}=next.productionRuns[0];
  assert.deepEqual(next.stock.map(x=>x.qty),[127,0,2]);assert.equal(next.productionRuns.length,1);
  assert.deepEqual(next.settings,state.settings);assert.deepEqual(original,prior);
  assert.equal(materialRegularizationV1.movementCost,3.63);
  assert.equal((await call(fix)).replayed,true);assert.deepEqual(await read(),next);
  await setup({...existing,stockMoves:[{productionRunId:prior.id}]});
  await assert.rejects(call(fix),/IDEMPOTENCY_CONFLICT/);
 });
 await t.test('Recusar repetição da fragrância, alteração da dose, custo falso ou falta de stock sem alterações parciais',async()=>{
  await setup(state);
  await assert.rejects(call({...run,materials:run.fullMaterialsV1}),/SALE_RECIPE_CHANGED/);
  await assert.rejects(call({...run,fragranceSelectionV1:[{...run.fragranceSelectionV1[0],quantityPerUnit:5}]}),/INVALID_FRAGRANCE_ALLOCATION/);
  await assert.rejects(call({...run,materialUnitCosts:{...info.costs,Cera:0}}),/SALE_RECIPE_CHANGED/);
  await assert.rejects(call(run,0),/cloud_revision_conflict/);
  assert.deepEqual(await read(),state);
  const order={id:'ORD',items:[{code,qty:2}]};
  await db.query("insert into artessencia_v1_orders values ($1,$2,'Confirmada')",[owner,order]);
  await assert.rejects(call(),/SALE_STOCK_UNAVAILABLE/);
  assert.deepEqual(await read(),state);
  order.items[0].fulfillment='ready';
  await db.query('update artessencia_v1_orders set data=$1',[order]);assert.equal((await call()).replayed,false);
 });
});

test('Diálogo de produtos acabados e recuperação do mesmo pedido sem duplicar lotes',async t=>{
 const {JSDOM}=require('jsdom');
 const {window:w}=new JSDOM('<body></body>',{url:'https://ensaio.invalid',runScripts:'outside-only'});
 t.after(()=>w.close());
 const el=id=>w.document.getElementById(id);
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 const notices=[];
 const p={...product.data,_rid:product.id};
 Object.assign(w,{db:{products:[p],orders:[],...structuredClone(state)},unlocked:true,cloudStartupDone:true,cloudBusy:false,
  cloudHydrating:false,cloudPushRunning:false,productionBusyV1926:false,REL_DIRTY:'dirty',REL_TABLES:{products:'products'},
  PRODUCTION_PENDING_V1926:'pending',productionBlockedV1926:()=>false,relDetectChangedOrders:()=>{},relOrderPendingSet:()=>new Set(),
  cloudMeta:()=>({}),getDeviceId:()=> 'TEST',uid:()=> 'NEW',todayISO:()=> '2025-03-01',toast:s=>notices.push(s),
  productionOtherCommitmentsV20261021:()=>({}),productUsableV1803:()=>true,displayQuantityV1:(n,u)=>n+' '+u,
  stockByName:name=>state.stock.find(x=>x.name===name),euro:n=>n.toFixed(2),productCostBreakdownV110:()=>breakdown,
  productionPendingRpcV20261202:()=> 'fallback',ensureCloudSession:async()=>({id:'demo'}),
  fetchCloudRowAuthoritative:async()=>({revision:1}),relFetchAll:async()=>[product],stableStringify:JSON.stringify,
  operationalCloudSnapshotV139:()=>({}),operationalCloudRowSnapshotV1858:()=>({}),productionComparableV1926:()=> 'ok',
  resumeProductionV1926:async()=>true});
 for(const source of ['fragrance-ledger.js','ready-stock.js'])w.eval(fs.readFileSync(path.join(__dirname,'..',source),'utf8'));
 const change=(x,v)=>{x.value=v;x.onchange()};
 w.openReadyStock();
 change(el('readyProduct'),code);change(el('readyQty'),'3');change(el('readyMode'),'partial');
 const pick=el('readyPreview').querySelector('fieldset select');
 assert.ok(pick,el('readyPreview').textContent);change(pick,'A');
 el('readyConfirm').click();assert.equal(el('readySubmit').disabled,false);
 await el('readySubmit').onclick();
 assert.deepEqual(notices,[]);
 let pending=JSON.parse(w.localStorage.getItem('pending'));
 assert.equal(w.productionPendingRpcV20261202(pending),'artessencia_register_ready_partial_v1');
 assert.equal(w.productionPendingRpcV20261202({...pending,rpcVersion:2}),'artessencia_register_ready_stock_v2');
 assert.equal(w.productionPendingRpcV20261202({...pending,rpcVersion:1}),'fallback');
 assert.deepEqual(pending.args.p_run.materials,{Cera:273,Caixa:3});
 assert.equal(pending.args.p_run.id,'NEW');assert.equal(pending.args.p_run.mode,'consume');
 assert.equal(pending.args.p_run.fragranceLibraryPolicyV1,'already_accounted');
 assert.equal(pending.args.p_run.partialMaterialsV1,'fragrance');
 assert.ok(Math.abs(pending.args.p_run.materialCostTotal-5.13)<1e-8);
 w.db.productionRuns=[prior];w.openReadyStock();
 change(el('readyMode'),'partial');assert.equal(el('readyPartialLot').value,'');
 el('readyConfirm').click();assert.equal(el('readySubmit').disabled,true);
 change(el('readyPartialLot'),prior.id);assert.equal(el('readyQty').disabled,true);
 assert.match(el('readyPreview').textContent,/O lote já existe/);
 el('readyConfirm').click();assert.equal(el('readySubmit').disabled,false);
 await el('readySubmit').onclick();assert.deepEqual(notices,[]);
 pending=JSON.parse(w.localStorage.getItem('pending'));
 assert.equal(pending.args.p_run.regularizeRunV1,true);assert.equal(pending.args.p_run.id,prior.id);
 assert.deepEqual(pending.args.p_run.fragranceSelectionV1,prior.fragranceSelectionV1);
});
