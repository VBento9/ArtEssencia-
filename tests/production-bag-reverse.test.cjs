'use strict';
const fs=require('node:fs'),test=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
function part(from,to){
 const start=html.indexOf(from),end=html.indexOf(to,start+1);
 assert.ok(start>=0&&end>start,from);return html.slice(start,end);
}
const functions=part('function stableStringify(','function dataFingerprint(')
 +part('function productionSessionV2(','async function completeProductionAtomicV1926(')
 +part('function productionPendingRpcV20261202(','function relOrderKey(')
 +part('function aeEditorSnapshotV1(','// As quantidades por confirmar')
 +'\nfunction showHistory(d){'+part(' const runs=(db.productionRuns||[]).filter(r=>(r.deliveryDateV1||r.date)===d',' renderProductionDailyCenterV12653(d)')+'}';
function setup(t){
 const dom=new JSDOM('<div id="productionHistory"></div>',{runScripts:'outside-only',url:'https://ensaio.invalid/'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),date='2026-12-23';
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 const run={id:'PROD-1',catalogStockV1:true,orderExtraMaterialsV1:{'AS-1':{Saco:2}},date,orders:['AS-1','AS-2'],materials:{Saco:2,Cera:120}};
 const orders=run.orders.map(id=>({id,_rid:id+'-row',status:'Pronta',readyAt:date,paid:3}));
 const state={settings:{},stock:[{name:'Saco',qty:3}],stockMoves:[],productionRuns:[run]};
 const messages=[],calls=[],events=[],owner='gestor';
 const pending=()=>JSON.parse(w.localStorage.getItem('pending'));
 const response=()=>({data:{state:{user_id:owner,revision:8,data:{stock:[{name:'Saco',qty:5}],stockMoves:[],productionRuns:[],
  settings:{productionPackagingReversalsV1:[{run,reason:'Lote incorreto'}]}}},
  orders:run.orders.map(id=>({id:id+'-row',status:'Em produção',data:{id,status:'Em produção',paid:3}}))}});
 Object.assign(w,{db:{...structuredClone(state),orders},cloudUser:{id:owner},productionReviewGenerationV2:0,
  productionBusyV1926:false,cloudBusy:false,cloudPushRunning:false,cloudHydrating:false,cloudStartupDone:true,
  KEY:'work',PRODUCTION_PENDING_V1926:'pending',REL_DIRTY:'dirty',CLOUD_OPERATIONAL_KEYS_V139:Object.keys(state),
  cloudMeta:()=>({}),relOrderPendingSet:()=>new Set(),relDetectChangedOrders:()=>{},orderEditorAvailableV2:()=>true,
  localAccountMismatchV1:()=>false,productionBlockedV1926:()=>w.productionBusyV1926||!!pending(),
  productionPendingV1926:pending,productionOverlayV1926:(message,retry)=>events.push({message,retry}),
  getDeviceId:()=>'ensaio',toast:s=>messages.push(s),scheduleCloudPushV1860:()=>{},aeFitEditorV1:()=>{},confirm:()=>true,
  relClone:structuredClone,relClearOrderPending:()=>{},relShadowRememberOrder:()=>{},saveConfirmedShadow:()=>{},
  setCloudMeta:()=>{},renderAll:()=>{},escapeHtml:s=>String(s).replaceAll('<','&lt;'),ensureCloudSession:async()=>w.cloudUser,
  fetchCloudRowAuthoritative:async()=>({revision:7,user_id:owner,data:structuredClone(state)}),
  operationalCloudSnapshotV139:()=>Object.fromEntries(Object.keys(state).map(k=>[k,w.db[k]])),
  operationalCloudRowSnapshotV1858:r=>r.data,
  cloudClient:{rpc:async(name,args)=>{calls.push({name,args:structuredClone(args)});return w.reply()}},reply:response
 });
 w.eval(functions);
 const open=()=>w.reverseCatalogProductionV1(w.db.productionRuns[0]);
 function submit(value='Lote incorreto'){
  get('dialog textarea').value=value;get('dialog form').dispatchEvent(new w.Event('submit',{cancelable:true}));
 }
 return {w,get,run,orders,calls,events,messages,pending,response,open,submit};
}
test('Histórico permite anular só a sessão com consumos de extras e exige motivo para o lote inteiro',async t=>{
 const {w,get,run,calls,open,submit}=setup(t);
 w.db.productionRuns.push({...run,id:'legacy',catalogStockV1:undefined},{...run,id:'empty',orderExtraMaterialsV1:{}},{...run,id:'pieces',kind:'ready_stock'});
 w.showHistory(run.date);
 assert.equal(w.document.querySelectorAll('#productionHistory button').length,1);
 get('#productionHistory button').click();
 assert.match(get('dialog').textContent,/partilhada/);
 assert.deepEqual([...w.document.querySelectorAll('dialog li')].map(e=>e.textContent),run.orders);
 submit(' ab ');assert.match(get('dialog [role=alert]').textContent,/motivo/);
 get('dialog [type=button]').click();
 assert.equal(get('dialog'),null);
 const result=open();get('dialog').parkDateV2();
 assert.equal(await result,false);assert.equal(calls.length,0);
});
test('Resposta perdida e incompleta mantém a mesma operação, sem repor sacos localmente',async t=>{
 const {w,open,submit,calls,pending,events,response,messages}=setup(t);
 w.reply=()=>{throw Error('ligação interrompida')};
 const result=open();submit(' Lote incorreto ');assert.equal(await result,false);
 assert.equal(pending().kind,'catalog_reverse');assert.equal(events.at(-1).retry,true);
 assert.equal(calls[0].name,'artessencia_reverse_catalog_production_v1');
 assert.deepEqual(calls[0].args,{p_revision:7,p_run_id:'PROD-1',p_reason:'Lote incorreto',p_confirmed:true,p_device:'ensaio'});
 w.reply=()=>{const r=response();r.data.orders.pop();return r};
 assert.equal(await w.resumeProductionV1926(),false);assert.ok(pending());
 assert.equal(w.db.stock[0].qty,3);assert.equal(w.db.productionRuns.length,1);
 w.reply=response;
 assert.equal(await w.resumeProductionV1926(),true);
 assert.deepEqual(calls[0],calls[1]);assert.deepEqual(calls[0],calls[2]);
 assert.equal(w.db.stock[0].qty,5);assert.equal(w.db.productionRuns.length,0);
 assert.ok(w.db.orders.every(o=>o.status==='Em produção'&&o.paid===3&&!('readyAt' in o)));
 assert.equal(pending(),null);assert.match(messages.at(-1),/repostos/);
 assert.equal(await w.resumeProductionV1926(),false);assert.equal(calls.length,3);
});
test('Bloqueia alterações locais, troca de conta, dados desatualizados e encomendas entregues',async t=>{
 for(const change of [w=>w.cloudMeta=()=>({dirty:true}),w=>w.cloudUser={id:'outra'},w=>w.db.stock[0].qty++,
  w=>w.db.orders[1].status='Entregue',w=>w.productionReviewGenerationV2++]){
  const {w,open,submit,calls,pending}=setup(t),result=open();
  change(w);submit();await result;
  assert.equal(calls.length,0);assert.equal(pending(),null);
 }
});
test('Um movimento posterior bloqueia a anulação e preserva o consumo confirmado',async t=>{
 const {w,open,submit,pending,messages}=setup(t);
 w.reply=()=>({error:{code:'P0001',message:'STOCK_CHANGED_AFTER_PRODUCTION'}});
 const result=open();submit();assert.equal(await result,false);assert.equal(pending(),null);
 assert.equal(w.db.stock[0].qty,3);assert.equal(w.db.productionRuns.length,1);
 assert.match(messages.at(-1),/movimentos posteriores/);
});
test('A conclusão de produção explica os conflitos de stock dos sacos e as sessões anuladas',async t=>{
 const {w,pending,messages}=setup(t);
 for(const [message,pattern] of [['EXTRAS_STOCK_INSUFFICIENT',/reservas/],['EXTRAS_STOCK_REFERENCE',/único artigo de stock/],['RUN_ALREADY_REVERSED',/já foi anulada/]]){
  w.localStorage.setItem('pending',JSON.stringify({userId:'gestor',args:{p_run:{id:'PROD-1'}}}));
  w.reply=()=>({error:{code:'P0001',message}});
  assert.equal(await w.resumeProductionV1926(),false);
  assert.match(messages.at(-1),pattern);assert.equal(pending(),null);
 }
});
