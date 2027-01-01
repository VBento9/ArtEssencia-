'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new vm.Script(m[1]);
const start=html.indexOf('// Backoffice-only production transaction');
const end=html.indexOf('function relOrderPendingSet()',start);
assert.ok(start>=0&&end>start,'Production and history helpers must be available to save');
const helpers=html.slice(start,end);
function fixture(){
 const storage=new Map(),els=new Map(),listeners={};let calls=0,fail=null;
 function el(){return {id:'',style:{},children:[],setAttribute(){},append(...c){this.children.push(...c);for(const e of c)if(e.id)els.set(e.id,e)},replaceChildren(){this.children=[]},remove(){els.delete(this.id)},focus(){}}}
 const order={id:'O',_rid:'row-o',status:'Em produção',items:[{code:'P',qty:1}],delivery:'2026-10-25'},product={_rid:'row-p',code:'P',name:'Product',manufactured:true};
 const state={user_id:'owner',revision:1,data:{stock:[{name:'wax',qty:100}],stockMoves:[],productionRuns:[],productRecipes:{P:[{item:'wax',qty:20}]}}};
 const result={state:{user_id:'owner',revision:2,data:{...state.data,stock:[{name:'wax',qty:80}],stockMoves:[{productionRunId:'RUN'}],productionRuns:[{id:'RUN'}]}},orders:[{id:'row-o',status:'Pronta',data:{...order,status:'Pronta'}}]};
 const c={window:{addEventListener:(n,f)=>listeners[n]=f},document:{getElementById:id=>els.get(id),createElement:()=>el(),body:el()},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>{if(fail==='quota')throw new Error('QuotaExceededError');storage.set(k,v)},removeItem:k=>storage.delete(k)},parseLocal:k=>JSON.parse(storage.get(k)||'null'),relClone:x=>JSON.parse(JSON.stringify(x)),stableStringify:x=>JSON.stringify(x),db:{...JSON.parse(JSON.stringify(state.data)),orders:[order],products:[product]},navigator:{onLine:true},cloudBusy:false,cloudPushRunning:false,cloudHydrating:false,cloudStartupDone:true,cloudMeta:()=>({}),REL_DIRTY:'dirty',KEY:'db',CLOUD_META:'cloud-meta',relOrderPendingSet:()=>new Set(),relDetectChangedOrders:()=>{},scheduleCloudPushV1860:()=>{},ensureCloudSession:async()=>({id:'owner'}),fetchCloudRowAuthoritative:async()=>state,relFetchAll:async table=>table==='orders'?[{id:'row-o',data:order}]:[{id:'row-p',data:product}],REL_TABLES:{orders:'orders',products:'products'},operationalCloudSnapshotV139:()=>state.data,operationalCloudRowSnapshotV1858:s=>s.data,productionLineIgnoredV148:()=>false,productionProductForLineV130:()=>product,getDeviceId:()=> 'test',relClearOrderPending:()=>{},relShadowRememberOrder:()=>{},saveConfirmedShadow:()=>{},setCloudMeta:()=>{},CLOUD_OPERATIONAL_KEYS_V139:Object.keys(state.data),renderAll:()=>{},toast:m=>c.messages.push(m),messages:[],cloudClient:{rpc:async()=>{calls++;if(fail==='network')throw new Error('network');if(fail==='reject')return {error:{code:'40001',message:'cloud_revision_conflict'}};return {data:result}}}};
 vm.createContext(c);vm.runInContext(helpers,c);return {c,storage,els,listeners,order,result,calls:()=>calls,fail:value=>fail=value};
}
(async()=>{
 const f=fixture(),run={id:'RUN',materials:{wax:20}};f.fail('network');await f.c.completeProductionAtomicV1926(run,[f.order]);assert.equal(f.c.db.stock[0].qty,100);assert.equal(f.order.status,'Em produção');assert.equal(f.c.productionBlockedV1926(),true);assert.equal(f.c.messages.length,0);const pending=f.c.productionPendingV1926();assert.equal(pending.args.p_run.id,'RUN');
 f.fail(null);await f.c.resumeProductionV1926();assert.equal(f.c.db.stock[0].qty,80);assert.equal(f.c.db.orders[0].status,'Pronta');assert.equal(f.c.productionPendingV1926(),null);assert.equal(f.calls(),2);assert.ok(f.c.messages[0].includes('confirmada na Cloud'));
 const r=fixture();r.fail('reject');await r.c.completeProductionAtomicV1926(run,[r.order]);assert.equal(r.c.db.stock[0].qty,100);assert.equal(r.c.productionPendingV1926(),null);assert.ok(r.c.messages[0].includes('não concluída'));
 const q=fixture();q.fail('quota');await q.c.completeProductionAtomicV1926(run,[q.order]);assert.equal(q.calls(),0);assert.equal(q.c.db.stock[0].qty,100);
 const reload=fixture();reload.storage.set('artessencia_production_pending_v1926',JSON.stringify(pending));reload.listeners.load();assert.ok(reload.els.has('productionTransactionV1926'));assert.equal(reload.c.productionBlockedV1926(),true);await reload.c.resumeProductionV1926();assert.equal(reload.c.db.stock[0].qty,80);
 console.log('PASS: no optimistic consumption; ambiguous response retains journal; retry/restart; rejection; no RPC without durable journal.');
 const quota=fixture();
 let scheduled=0;
 Object.assign(quota.c,{cloudApplying:false,renderAfterSaveV1800:()=>{},scheduleCloudPushV1860:()=>scheduled++});
 const saveStart=html.indexOf("function save(scope='all',editorIntent=null,writeResult=null){"),saveEnd=html.indexOf('function saveFromCloud()',saveStart);
 assert.ok(saveStart>=0&&saveEnd>saveStart,'Current save function must be extracted for quota recovery test');
 vm.runInContext(html.slice(saveStart,saveEnd),quota.c);
 quota.c.db.orders.push({id:'DEMO-PAID',source:'online_store',paid:17});
 quota.fail('quota');
 assert.equal(quota.c.save(),false);
 assert.equal(scheduled,1);
 assert.ok(quota.els.has('localSaveRecoveryV1926'));
 assert.equal(quota.c.historyCopyV1.seen,undefined);
 let prevented=false;
 quota.listeners.beforeunload({preventDefault:()=>prevented=true});
 assert.ok(prevented);
 quota.fail(null);
 assert.equal(quota.c.save(),true);
 assert.equal(quota.els.has('localSaveRecoveryV1926'),false);
 const restored=quota.c.parseLocal(quota.c.KEY);
 assert.equal(restored.orders.find(o=>o.id==='DEMO-PAID').paid,17);
 assert.equal(quota.c.historyCopyV1.seen,quota.c.historyCopyV1(restored));
 console.log('PASS: quota failure is visible, preserves memory, schedules sync, protects closing and supports retry.');
 // A falha no marcador depois da cópia local não permite repetir a compra.
 const late=fixture(),receipt={persisted:false};
 Object.assign(late.c,{cloudApplying:false,renderAfterSaveV1800:()=>{}});
 vm.runInContext(html.slice(saveStart,saveEnd),late.c);
 late.c.db.purchases=[{id:'P1',qty:25,total:12}];
 const write=late.c.localStorage.setItem;
 late.c.localStorage.setItem=(k,v)=>{if(k===late.c.REL_DIRTY)throw Error('QuotaExceededError');write(k,v)};
 assert.equal(late.c.save('all',null,receipt),false);
 assert.equal(receipt.persisted,true);
 assert.equal(late.c.parseLocal(late.c.KEY).purchases[0].total,12);
 assert.ok(late.els.has('localSaveRecoveryV1926'));
 console.log('PASS: a failed sync marker after a local write reports the persisted purchase.');
 const x=fixture();
 // O histórico usa o mesmo formatador de quantidades que o Stock e as Compras.
 const unitStart=html.indexOf('function displayUnitV1('),unitEnd=html.indexOf('function reportPromoKey(',unitStart);
 assert.ok(unitStart>=0&&unitEnd>unitStart);
 vm.runInContext(html.slice(unitStart,unitEnd),x.c);
 Object.assign(x.c,{stockDialogTitle:{},stockHistoryDetail:{},stockDialog:{showModal(){}},stockTargetValueV135:()=>0,formatUnitCostV145:()=>'',euro:()=>''});x.c.db.stock=[{name:'Test',unit:'g',qty:0.0004}];x.c.db.purchases=[];x.c.db.stockMoves=[{item:'Test',note:'<img src=x onerror="alert(1)">',type:'in',qty:1}];vm.runInContext(html.split('\n').find(l=>l.startsWith('function escapeHtml(s)')),x.c);vm.runInContext(html.split('\n').find(l=>l.startsWith('function showStockHistory(i)')),x.c);x.c.showStockHistory(0);assert.ok(x.c.stockHistoryDetail.innerHTML.includes('0,0004 g'));assert.ok(!x.c.stockHistoryDetail.innerHTML.includes('<img'));assert.ok(x.c.stockHistoryDetail.innerHTML.includes('&lt;img'));console.log('PASS: stock history displays hostile notes as text.');
 const handlers={},cache=new Map();let offline=false;const sw={URL,Response,self:{location:{origin:'https://test.invalid'},addEventListener:(n,f)=>handlers[n]=f,skipWaiting(){},clients:{claim:async()=>{}}},caches:{open:async()=>({addAll:async urls=>{for(const u of urls)cache.set(u,new Response('cached:'+u))},put:async(r,v)=>cache.set(r.url,v),match:async r=>cache.get(typeof r==='string'?r:r.url)||cache.get(new URL(r.url).pathname)})},fetch:async()=>{if(offline)throw new Error('offline');return new Response('fresh')}};vm.createContext(sw);vm.runInContext(fs.readFileSync('sw.js','utf8'),sw);let task;handlers.install({waitUntil:p=>task=p});await task;offline=true;for(const path of ['/pwa-update.js','/stock-compact-ui.js','/stock-compact-ui.css']){handlers.fetch({request:{method:'GET',url:'https://test.invalid'+path},respondWith:p=>task=p});assert.match(await(await task).text(),/cached:/)}handlers.fetch({request:{method:'GET',url:'https://test.invalid/version.json'},respondWith:p=>task=p});await assert.rejects(task,/offline/);console.log('PASS: current-release code/CSS recover offline; version discovery never uses stale cache.');
})().catch(e=>{console.error(e);process.exitCode=1});

(async()=>{
 const quota=Object.assign(new Error('quota'),{code:22,name:'QuotaExceededError'});
 const old={clients:[{id:'one',name:'Original'}],products:[],orders:[],quotes:[]};
 const noop=()=>{},no=()=>false,meta=[];
 const c={db:structuredClone(old),cloudBusy:false,cloudUser:{id:'fixture'},cloudClient:{},cloudReadErrorV1:null,cloudApplying:false,cloudPushPending:false,
  productionBlockedV1926:no,cloudMeta:()=>({}),hasPendingProductEditsV19102:no,cloudLocalChangedMsV1739:()=>0,
  localStorage:{getItem:()=>null,setItem(){throw quota}},KEY:'db',REL_DIRTY:'dirty',REL_TABLES:{clients:'clients'},
  renderCloudUI:noop,relFetchAll:async table=>table==='clients'?[{id:'rid',data:{id:'one',name:'Remote'}}]:[],
  readProductRowsV19231:async()=>[],fetchQuoteDeletionIdsV19189:async()=>[],relClone:structuredClone,
  stableStringify:JSON.stringify,relOrderPendingSet:()=>new Set(),relOrderShadowMap:()=>({}),quoteDeletionFilterV19189:x=>x,
  setCloudMeta:m=>meta.push(m),cloudLogMsg:noop,cloudValidationFailureV19131:'',cloudConflict:null,
  todayISO:()=>'',hasRestorePendingV12645:no,pullOperationalCloudStateV139:async()=>{throw quota}};
 vm.createContext(c);
 const start=html.indexOf('async function relationalHydrateCore(');
 vm.runInContext(html.slice(start,html.indexOf("document.addEventListener('input'",start))+'\n'+
  html.slice(html.indexOf('function orderNumberConflictV1('),html.indexOf('async function bindOrderRidFromCloud('))+'\n'+
  html.slice(html.indexOf('function noteCloudReadErrorV1('),html.indexOf('async function cloudPullNow('))+'\n'+
  html.split('\n').find(l=>l.startsWith('function cloudErrText('))+'\n'+
  html.slice(html.indexOf('async function hydrateOperationalCloudStartupV1755('),html.indexOf('function cloudLocalChangedMsV1739(')),c);
 assert.equal(await c.relationalHydrateCore(true),false);
 assert.match(c.cloudValidationFailureV19131,/Sem espaço local/);
 assert.equal(JSON.stringify(c.db),JSON.stringify(old));
 assert.equal(meta.length,2);assert.equal(meta[0].localOwnerV1,c.cloudUser.id);assert.equal(meta[1].verified,false);assert.equal(c.cloudReadErrorV1.message,c.cloudValidationFailureV19131);assert.equal(c.cloudApplying,false);
 await assert.rejects(c.hydrateOperationalCloudStartupV1755(c.cloudUser),{code:22});
 console.log('PASS: incomplete Cloud download cannot confirm sync or mutate prior client data on quota failure.');
})().catch(e=>{console.error(e);process.exitCode=1});
