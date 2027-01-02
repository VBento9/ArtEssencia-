'use strict';
// Produção e confirmação de embalagens com dados fictícios e PostgreSQL em memória.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html');
const functions=[
 'productionSelectionV2','orderAlreadyProducedIds','productionReadyOnlyV1','productionLineIgnoredV148',
 'captureOrderTechnicalSnapshotV1757','productionOrderNeedsV12632','productionRecipeForOrderLineV1757',
 'productionUnresolvedLinesV148','productionMissingRecipesV1757','productionProductForLineV130',
 'orderSnapshotLineV1757','productManufacturedV130','stockByName','catalogBagNeedsV1','catalogReservedBagsV1',
 'catalogBagProblemV1','catalogReplacesBoxV1','orderPackagingStockNeedV1757','productionPackagingReviewV1',
 'productionNeedsSnapshotV148','productionOtherCommitmentsV20261021','productionActiveCommitmentOrdersV136',
 'productionComparableV1926','productionSessionV2','productionSessionMatchesV2','productionPendingRpcV20261202',
 'productionStockIssueV1','productionFmtQtyV12632','displayUnitV1','materialUnitCost','knownLineCostV20261202',
 'calcOrder','quotePackagingV1','consumeProduction','completeProductionAtomicV1926','resumeProductionV1926'
].map(name=>{
 const start=html.search(new RegExp('^(?:async )?function '+name+'\\(','m'));
 assert.ok(start>=0,name);
 const first=html.indexOf('\n',start);
 return html.slice(start,html[first-1]==='}'?first:html.indexOf('\n}',first)+2);
}).join('\n');
const code=new vm.Script(functions+'\n'+read('fragrance-ledger.js'));
const box='Caixa de ensaio',date='2026-01-03',stamp='2026-01-01T10:00:00Z';
const actor='11111111-1111-4111-8111-111111111111',oid='22222222-2222-4222-8222-222222222222',pid='33333333-3333-4333-8333-333333333333';
function fixture(){
 const line={code:'T',name:'Peça de teste',qty:1,price:8,cost:1};
 const order={_rid:oid,id:'ENS',sourceQuoteId:'ORC-1',delivery:date,status:'Em produção',items:[line],box,boxes:2,boxCostSnapshot:.43};
 const item={name:box,qty:3,unit:'un',unitCost:.4};
 const db={stock:[{name:'Cera',qty:50,unit:'g',unitCost:.1},item],stockMoves:[],productionRuns:[],orders:[order],
  products:[{_rid:pid,code:'T',name:line.name,manufactured:true}],productRecipes:{T:[{item:'Cera',qty:5}]},packaging:[{name:box,cost:.6}]};
 const notes=[],requests=[],writes=new Map(),api={db,document:{getElementById:()=>null},addEventListener(){},
  toast:m=>{notes.push(m);return false},productionOverlayV1926:m=>notes.push(m),
  orderEditorAvailableV2:()=>true,productionBusyV1926:false,localAccountMismatchV1:()=>false,productionBlockedV1926:()=>false,
  productionPendingV1926:()=>JSON.parse(writes.get('pending')||'null'),prodDate:{value:date},productionReviewGenerationV2:1,
  cloudUser:{id:actor},stableStringify:JSON.stringify,requestProductionActualDateV1:async(_,day,needs)=>{requests.push({...needs});return day},
  validProductionActualDateV1:()=>true,uid:()=> 'RUN',productProductionTypeV130:()=> 'wax_mold',productionOrderInstructionsV136:()=>[],
  cloudBusy:false,cloudPushRunning:false,cloudHydrating:false,cloudStartupDone:true,navigator:{onLine:true},relDetectChangedOrders(){},
  relOrderPendingSet:()=>new Set(),cloudMeta:()=>({}),getDeviceId:()=> 'TEST',REL_TABLES:{orders:'orders',products:'products'},
  localStorage:{getItem:k=>writes.get(k),setItem:(k,v)=>writes.set(k,v),removeItem:k=>writes.delete(k)},
  REL_DIRTY:'dirty',KEY:'key',PRODUCTION_PENDING_V1926:'pending',ensureCloudSession:async()=>api.cloudUser,
  CLOUD_OPERATIONAL_KEYS_V139:['stock','stockMoves','productionRuns'],relClone:structuredClone,relClearOrderPending(){},
  relShadowRememberOrder(){},setCloudMeta(){},saveConfirmedShadow(){},renderAll(){},
  operationalCloudSnapshotV139:()=>db,operationalCloudRowSnapshotV1858:r=>r.data,
  fetchCloudRowAuthoritative:async()=>({data:structuredClone(db),revision:1,user_id:actor}),
  relFetchAll:async table=>db[table].map(o=>({id:o._rid,data:structuredClone(o),updated_at:stamp}))};
 api.window=api;code.runInNewContext(api);api.captureOrderTechnicalSnapshotV1757(order);
 return {api,db,item,order,notes,requests,writes};
}
async function blocked(s,pattern){
 const before=structuredClone(s.db);
 assert.equal(await s.api.consumeProduction(),false);
 assert.match(s.notes.at(-1),pattern);
 assert.deepEqual(structuredClone(s.db),before);assert.equal(s.requests.length,0);assert.equal(s.writes.size,0);
}
test('Produção · travar o lote antes de confirmar se houver uma embalagem com unidade incompatível ou referência repetida',async()=>{
 for(const unit of ['g','ml','cm','',undefined]){
  const s=fixture();s.item.unit=unit;
  s.db.orders.unshift({...s.order,id:'OUTRA',box:'',boxes:0});
  await blocked(s,/ENS.*Caixa de ensaio.*unidades/);
 }
 const s=fixture();s.db.stock.push({...s.item});await blocked(s,/mais de um artigo/);
});
test('Produção · recusar contagens antigas inválidas na encomenda e no artigo',async()=>{
 for(const value of [1.5,-1,'',null,undefined,true,[2],'2e0',Infinity,Number.MAX_SAFE_INTEGER+1]){
  const s=fixture();s.order.boxes=value;await blocked(s,/caixas inteiras/);
  const t=fixture();t.item.qty=value;await blocked(t,/em Stock/);
 }
 const s=fixture();s.order.boxes=0;await blocked(s,/caixas inteiras/);
 const t=fixture();t.item.qty=0;await blocked(t,/disponível após compromissos/);
});
test('Produção · aceitar designações por unidade e conservar a reserva anterior',async()=>{
 for(const unit of ['un',' uni ','Unidade','UNIDADES']){
  const s=fixture();s.item.unit=unit;s.order.boxes='2';
  s.db.orders.push({...s.order,id:'OUTRA',status:'Confirmada'});
  await blocked(s,/disponível após compromissos 1 un/);
 }
});
test('Produção · ignorar a caixa substituída pelo Catálogo e conservar a validação do saco',async()=>{
 const s=fixture();s.item.unit='g';s.order.boxes=0;
 s.order.catalogExtrasV1={items:[{qty:1,replaces_box:true,stock_ref:'Saco'}]};
 await blocked(s,/Stock · Saco/);
 s.db.stock.push({name:'Saco',qty:1,unit:'un'});
 s.api.completeProductionAtomicV1926=async run=>run;
 const run=await s.api.consumeProduction();
 assert.deepEqual({...run.materials},{Cera:5,Saco:1});assert.equal(s.api.calcOrder(s.order).boxCost,0);
});
test('Produção · verificar novamente a unidade após a confirmação e a leitura assíncrona',async()=>{
 for(const fn of ['requestProductionActualDateV1','fetchCloudRowAuthoritative']){
  const s=fixture(),original=s.api[fn];
  s.api[fn]=async(...args)=>{s.item.unit='g';return original(...args)};
  assert.equal(await s.api.consumeProduction(),false);
  assert.match(s.notes.at(-1),/ENS.*Caixa de ensaio.*unidades/);
  assert.equal(s.requests.length,1);assert.equal(s.writes.size,0);assert.equal(s.db.stockMoves.length,0);
 }
});
test('Produção · descontar só após corrigir a unidade e manter como custo uma caixa sem artigo de stock',async t=>{
 const {PGlite}=require('@electric-sql/pglite');
 const pg=new PGlite();t.after(()=>pg.close());
 await pg.exec("create schema auth;create function auth.uid() returns uuid language sql as $$select '"+actor+"'::uuid$$;"+
  "create table artessencia_v1_state(user_id uuid primary key,data jsonb,revision bigint,updated_at timestamptz,device_id text,app_version text);"+
  "create table artessencia_v1_orders(id uuid primary key,user_id uuid,status text,updated_at timestamptz,data jsonb);"+
  "create table artessencia_v1_products(id uuid primary key,user_id uuid,updated_at timestamptz,data jsonb);");
 const sql=read('supabase/sql/catalog_stock_v1.sql');
 const start=sql.indexOf('CREATE OR REPLACE FUNCTION public.artessencia_complete_production_fragrance_v1(');
 const end=sql.indexOf('$function$;',start);
 assert.ok(start>=0&&end>start);
 await pg.exec(sql.slice(start,end+'$function$;'.length));
 for(const tracked of [true,false]){
  const s=fixture(),{api,db,order}=s;
  Object.assign(order,api.quotePackagingV1(box,'2',{box,boxCostSnapshot:.43}));
  if(tracked){
   s.item.unit='g';await blocked(s,/unidades/);
   s.item.unit='un';
  }else db.stock.pop();
  await pg.exec('truncate artessencia_v1_state,artessencia_v1_orders,artessencia_v1_products');
  await pg.query('insert into artessencia_v1_state values($1,$2,1)',[actor,db]);
  await pg.query('insert into artessencia_v1_orders values($1,$2,$3,$4,$5)',[oid,actor,order.status,stamp,order]);
  await pg.query('insert into artessencia_v1_products values($1,$2,$3,$4)',[pid,actor,stamp,db.products[0]]);
  let submitted;
  api.cloudClient={async rpc(fn,args){
   assert.equal(fn,'artessencia_complete_production_fragrance_v1');submitted=args;
   const result=await pg.query('select artessencia_complete_production_fragrance_v1($1,$2,$3,$4,$5) as r',
    [args.p_revision,args.p_run,args.p_orders,args.p_products,args.p_device]);
   return {data:result.rows[0].r};
  }};
  assert.equal(await api.consumeProduction(),true,s.notes.join(' '));
  const expected=tracked?{Cera:5,[box]:2}:{Cera:5};
  assert.deepEqual(s.requests,[expected]);assert.deepEqual(db.productionRuns[0].orderMaterials.ENS,expected);
  assert.equal(api.calcOrder(db.orders[0]).boxCost,.86);assert.equal(db.orders[0].status,'Pronta');
  assert.equal(db.stock[0].qty,45);assert.equal(db.stock[1]?.qty,tracked?1:undefined);
  assert.equal(db.stockMoves.length,tracked?2:1);assert.equal(s.writes.has('pending'),false);
  const retry=await api.cloudClient.rpc('artessencia_complete_production_fragrance_v1',submitted);
  assert.equal(retry.data.replayed,true);assert.deepEqual(retry.data.state.data.stock,db.stock);
  assert.deepEqual(retry.data.state.data.stockMoves,db.stockMoves);
 }
});
test('Produção · verificar a quantidade reservada pela mesma caixa apenas nos compromissos aplicáveis',async()=>{
 for(const boxes of [0,null,'',-1,1.5,'2e0']){
  const s=fixture();
  s.db.orders.push({...s.order,id:'ANT',delivery:'2026-01-02',status:'Confirmada',boxes});
  await blocked(s,/ANT.*Caixa de ensaio.*caixas inteiras/);
 }
 const s=fixture();
 for(const [id,changes] of Object.entries({
  futura:{delivery:'2026-01-04'},anulada:{status:'Cancelado'},diferente:{box:'Outro artigo'},
  pronta:{status:'Pronta'},substituida:{catalogExtrasV1:{items:[{qty:1,replaces_box:true,stock_ref:''}]}}
 }))s.db.orders.push({...s.order,id,status:'Confirmada',boxes:0,...changes});
 s.api.completeProductionAtomicV1926=async run=>run;
 assert.deepEqual({...((await s.api.consumeProduction()).materials)},{Cera:5,[box]:2});
});
test('Produção · não enviar o consumo se a disponibilidade se alterar durante a confirmação na Cloud',async()=>{
 for(const change of [
  s=>{s.item.qty=1},
  s=>{s.db.stock.pop()},
  s=>{s.db.orders.push({...s.order,id:'NOVA',_rid:'outra',status:'Confirmada'})},
  s=>{s.order.boxes=1},
  s=>{s.order.box='Outra caixa'},
  s=>{s.order.catalogExtrasV1={items:[{replaces_box:true,qty:1,stock_ref:''}]}},
  s=>{s.db.orders[0]={...s.order,boxes:1}}
 ]){
  const s=fixture(),original=s.api.fetchCloudRowAuthoritative;
  s.api.fetchCloudRowAuthoritative=async()=>{change(s);return original()};
  let calls=0;s.api.cloudClient={async rpc(){calls++;throw Error('Não deve enviar')}};
  assert.equal(await s.api.consumeProduction(),false);
  assert.equal(calls,0,change.toString());assert.equal(s.writes.size,0);
  assert.match(s.notes.at(-1),/mudou|mudaram|disponível|confirma/i);
  assert.equal(s.db.stockMoves.length,0);assert.equal(s.db.productionRuns.length,0);
 }
});
test('Produção · uma alteração remota dos extras invalida a caixa revista antes de iniciar a transação',async()=>{
 const s=fixture(),read=s.api.relFetchAll;
 s.api.relFetchAll=async t=>{
  const rows=await read(t);
  if(t==='orders')rows[0].data.catalogExtrasV1={items:[{qty:1,replaces_box:true,stock_ref:''}]};
  return rows;
 };
 assert.equal(await s.api.consumeProduction(),false);
 assert.equal(s.writes.size,0);assert.match(s.notes.at(-1),/mudou|mudaram/);
});
test('Produção · detetar reservas novas da mesma referência na Cloud sem bloquear artigos independentes',async()=>{
 for(const overlap of [true,false]){
  const s=fixture(),read=s.api.relFetchAll;let calls=0;
  s.api.relFetchAll=async t=>{
   const rows=await read(t);
   if(t==='orders')rows.push({id:'extra',data:{...s.order,id:'NOVA',status:'Confirmada',box:overlap?box:'Outra caixa'}});
   return rows;
  };
  s.api.resumeProductionV1926=()=>{calls++;return true};
  assert.equal(await s.api.consumeProduction(),!overlap);
  assert.equal(calls,overlap?0:1);assert.equal(s.writes.has('pending'),!overlap);
  if(overlap)assert.match(s.notes.at(-1),/mudaram/);
 }
});
