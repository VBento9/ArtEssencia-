// Ensaio de integração em Chromium. Sem acesso do navegador à rede externa.
// Utiliza uma conta inventada e um cliente simulado em memória.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(process.argv[2]||'public'),prefix='https://ensaio.invalid';
function send(data){console.log(JSON.stringify(data))}
function adapter({f,mode}){
 const who={...f.identity,email:'sessao-ficticia@example.invalid'};
 if(who.role!=='authenticated'||f.products.length!==1||f.products[0].data.code!=='SIM-0'||f.products[0].user_id!==who.id||f.state[0].user_id!==who.id)throw Error('Conta de ensaio inválida');
 window.qa={mode,history:0,state:0,patches:0,verified:0,attempted:[],blocked:[],side:0};
 if(!sessionStorage.qaInit){

  localStorage.setItem('artessencia_v1_cloud_meta.stock-read.'+who.id,'0|ENS');
  sessionStorage.qaInit='1';
 }
 qa.events=[];qa.rpc=[];qa.writes=[];qa.reads=[];qa.trace=[];qa.on=false;
 const record=(a,k)=>{if(qa.on)qa.events.push({a,k})};
 for(const fn of ['setItem','removeItem']){
  const native=Storage.prototype[fn];
  Storage.prototype[fn]=function(k,...params){const r=native.call(this,k,...params);if(this===localStorage)record(fn,k);return r};
 }
 window.sample=f;
 const copy=structuredClone;
 const session={user:who,expires_at:Math.floor(Date.now()/1000)+1800};
 const client={
  auth:{
   async signInWithPassword({email,password}){if(email!==who.email||password!=='ensaio-local')throw Error('Identidade');return {data:{user:copy(who),session:copy(session)},error:null}},
   getUser(){qa.verified++;return Promise.resolve({data:{user:copy(who)},error:null})},
   async getSession(){return {data:{session:copy(session)},error:null}},
   onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}
  },
  schema(){return this},channel(){return {on(){return this},subscribe(){return this}}},removeChannel(){},
  rpc(k){if(qa.on)qa.rpc.push(k);
   if(k==='artessencia_get_online_orders_v1')return {async abortSignal(){
    qa.history++;qa.during=document.getElementById('cloudStatusText').textContent;
    // Simular um marcador criado depois de começar a validação de arranque.
    if(qa.mode==='later')stockCheckV1(who).beforeWrite(f.state[0].revision);
    return {data:copy(f.history),error:null};
   }};
   if(['artessencia_catalog_navigation_admin_v1','store_public_navigation_v1'].includes(k))return Promise.resolve({data:null,error:null});
   const response={data:[],error:null};
   return {abortSignal:async()=>response,then:(resolve,reject)=>Promise.resolve(response).then(resolve,reject)}
  },
  from(k){
   const filters={};let fields='*',write=null,amount;
   function data(){if(qa.on)qa.reads.push(k);
    if(k.startsWith('artessencia_v1_')&&k!=='artessencia_v1_clients'&&filters.user_id!==who.id)throw Error('Leitura sem titular');
    if(k==='artessencia_v1_state'){
     qa.state++;return copy(fields.includes('data')?f.state:qa.state%2?f.check2:f.check1)
    }
    if(k==='artessencia_v1_products')return copy(f.products);
    if(k==='artessencia_v1_clients')return copy(f.clients);
    if(k==='artessencia_v1_orders')return copy(fields==='id,user_id,updated_at'?f.orders.map(({id,user_id,updated_at})=>({id,user_id,updated_at})):f.orders);
    if(k==='artessencia_v1_quotes')return copy(f.quotes);
    if(k==='artessencia_quote_deletions_v1')return copy(f.removed);
    return [];
   }
   function response(){let a=data();return {data:a,error:null,count:a.length}}
   return {select(x){fields=x;return this},eq(k,v){filters[k]=v;return this},order(){return this},limit(n){amount=n;return this},gt(){return this},
    lte(){return this},gte(){return this},is(){return this},neq(){return this},not(){return this},or(){return this},
    async abortSignal(){
      if(qa.on&&k==='artessencia_v1_orders'){
       if(qa.mode==='partial')return {data:[],count:1,error:null};
       if(qa.mode==='switch')cloudClient={...client};
       if(qa.mode==='token'&&fields.includes('data'))stockCheckV1(who).beforeWrite(1000);
       if(qa.mode==='timeout')throw Error('Falha simulada');
       if(qa.mode==='drift')f.check1=f.check2=[{...f.check1[0],revision:13}];
       if(qa.mode==='saleDrift'&&!fields.includes('data'))f.orders[0].updated_at='2026-12-03T00:00:00Z';
      }
      if(qa.on&&k==='artessencia_v1_orders'&&qa.mode==='race'&&!qa.inflight){
       qa.inflight=true;
       await new Promise(resolve=>{qa.resume=resolve});
      }
      return response()
    },async range(){return response()},then(res,rej){return Promise.resolve(response()).then(res,rej)},
    async in(key,values){const rows=data();return {data:rows.filter(r=>values.includes(key==='id'?r.id:r.data.code))}},
    insert(){qa.writes.push(['insert',k]);throw Error('offline')},
    upsert(){qa.writes.push(['upsert',k]);throw Error('offline')},
    delete(){qa.writes.push(['delete',k]);throw Error('offline')},
    update(obj){qa.writes.push(['update',k,obj.data?.price]);if(k!=='artessencia_v1_products')throw Error('Gravação bloqueada');write=copy(obj);return this},
    async maybeSingle(){
     if(!write)return {data:data()[0]||null,error:null};
     if(k!=='artessencia_v1_products'||filters.user_id!==who.id||filters.id!==f.products[0].id||!filters.updated_at)throw Error('Alteração fora do ensaio');
     qa.patches++;
     if(filters.updated_at!==f.products[0].updated_at)return {data:null,error:null};
     Object.assign(f.products[0],copy(write));return {data:copy(f.products[0]),error:null}
    }
   };
  }
 };
 window.supabase={createClient(url){if(url!=='https://ensaio.invalid')throw Error('Destino inválido');return client}};
}
let browser;
async function tab(fixture,mode){
 const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block',locale:'pt-PT'});
 const p=await ctx.newPage();const errors=[],missing=[];
 const source=root;
 let html=fs.readFileSync(path.join(source,'index.html'),'utf8');
 html=html.replace(/const ARTESSENCIA_SUPABASE_V1421=\{.*?\};/,"const ARTESSENCIA_SUPABASE_V1421={url:'',key:''};")
  .replace('const isolatedPreviewConfig=null;',"const isolatedPreviewConfig={url:'https://ensaio.invalid',key:'local'};");
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());if(u.origin!==prefix||r.request().method()!=='GET')return r.abort();
  if(u.pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
  const rel=u.pathname.slice(1);
  if(!/^(?:promotions\/)?[\w.-]+\.(js|json|css|webp)$/.test(rel)||rel==='pwa-update.js')return r.abort();
  const file=path.join(source,rel);
  if(!fs.existsSync(file)){if(rel.endsWith('.js'))missing.push(rel);return r.abort()}
  return r.fulfill({path:file});
 });
 await p.addInitScript(adapter,{f:fixture,mode});
 p.on('pageerror',e=>errors.push(e.message.slice(0,120)));
 const open=async(reload=false)=>{
  if(reload)await p.reload({waitUntil:'domcontentloaded'});else await p.goto(prefix+'/',{waitUntil:'domcontentloaded'});
  await p.evaluate(()=>{
   // Os módulos públicos e as gravações fora da ficha de ensaio ficam desativados.
   syncStoreCatalogV1421=async()=>{qa.side++;return true};
   syncProductEditionAvailabilityV12618=async()=>true;
   syncProductPublicCharacteristicsV1820=async()=>true;
   startEmailNotificationPollingV1710=()=>{};
   window.ArtEssenciaCatalogCapacityInbox=undefined;
  });
  await p.waitForFunction(()=>cloudStartupDone&&cloudUser?.id&&!cloudHydrating&&qa.verified>0,{},{timeout:12500}).catch(async e=>{throw Error('Arranque '+JSON.stringify([errors,await p.evaluate(()=>[window.qa?.verified,document.querySelector('#cloudLog')?.textContent?.slice(0,120)])]))});
  await p.waitForFunction(()=>!productSyncBusyV19104,null,{timeout:150000});
  await p.waitForTimeout(210);
  await p.locator('#cloudUnlockPasswordV19135').fill('ensaio-local',{timeout:4500});await p.locator('#unlockCloudButtonV19135').click({timeout:4500});
  await p.waitForFunction(()=>unlocked===true,null,{timeout:90000});
 };
 const info=()=>p.evaluate(()=>({status:document.querySelector('#cloudStatusText').textContent,detail:document.querySelector('#cloudStatus').title,stock:aeStockReadPendingV1(),
   confirmed:cloudMeta().verified,dirty:cloudMeta().dirty,pending:Object.keys(pendingProductEditsV19102()).length,activity:cloudLogData().slice(0,2),
   validation:cloudValidationFailureV19131,rows:db.products.length,local:JSON.parse(localStorage.getItem(KEY)||'{}')?.products?.[0]?.name,...qa}));
 const dialog=async()=>{
  await p.evaluate(()=>go('products'));
  const button=p.locator('.ae-bulk-trigger');await button.waitFor({state:'attached',timeout:3000});
  await button.click({timeout:4200});await p.waitForFunction(()=>document.querySelector('#bulkReload192')?.disabled===false,null,{timeout:4000});
  const blocked=await p.locator('#bulkSearch192').isDisabled();
  if(!blocked){await p.locator('#bulkState192').selectOption('all');await p.locator('#bulkSearch192').fill('SIM-0')}
  const details=await p.evaluate(()=>({message:document.querySelector('#bulkStatus192').textContent,found:document.querySelector('#bulkRows192')?.innerText.includes('SIM-0'),enabledRow:!!document.querySelector('#bulkRows192 input[type=checkbox]:enabled'),chosen:document.querySelector('#bulkCount192')?.textContent}));
  await p.locator('#bulkClose192').evaluate(b=>b.click());return {blocked,...details}
 };
 const close=async()=>{await ctx.close();assert.deepEqual(errors,[]);assert.deepEqual(missing,[])};
 await open();return {p,ctx,close,open,info,dialog};
}
function fixture(){
 const id='00000000-0000-4000-8000-000000000267',rid='00000000-0000-4000-8000-000000000123';
 const stamp='2026-12-01T10:00:00.010Z',common={user_id:id,revision:12,updated_at:stamp,device_id:'simulado'};
 const data={code:'SIM-0',_rid:rid,name:'Ficha fictícia',category:'Velas em molde',price:4,cost:0};
 return {identity:{id,role:'authenticated'},state:[{...common,data:{settings:{},stock:[{name:'Material de ensaio',qty:11,unit:'un'}],productionRuns:[],stockMoves:[],cash:[],productRecipes:{}}}],check1:[common],check2:[common],products:[{id:rid,user_id:id,updated_at:stamp,name:data.name,data,price:4,category:data.category,active:true}],clients:[],quotes:[],orders:[],history:[],removed:[]};
}
async function run(scenario){
 const f=fixture();
 if(scenario==='units')f.state[0].data.stock[0].unit=' Unidades ';
 if(scenario==='scale')f.state[0].data.stock[0].unit='kg';
 if(['reserved','reservedChange'].includes(scenario)){
  f.orders.push({id:'00000000-0000-4000-8000-000000000033',user_id:f.identity.id,updated_at:f.check1[0].updated_at,
   data:{id:'ENS-C',source:'manual',paymentHistory:[],status:'Confirmada',delivery:'2026-12-30',items:[{code:'SIM-0',qty:1}]}});
 }
 if(['sales','saleDrift','void'].includes(scenario)){
  f.state[0].data.productionRuns=[{id:'ENS-R',kind:'ready_stock',mode:'already',products:[{code:'SIM-0',qty:3}]}];
  f.orders.push({id:'00000000-0000-4000-8000-000000000022',user_id:f.identity.id,updated_at:f.check1[0].updated_at,
   data:{id:'ENS-D',source:'direct_sale',paymentHistory:[],deliveredAt:'2026-11-30T12:00:00Z',items:[{code:'SIM-0',qty:1,readyStockTracked:true}]}});
 }
 const t=await tab(f,'later');
 const p=t.p,initial=await t.info();
 assert.equal(initial.status,'Stock por confirmar',JSON.stringify([initial.status,initial.detail,initial.activity]));
 assert.equal(initial.pending,0); assert.equal(initial.dirty,false);
 const first=await t.dialog();
 assert.ok(first.blocked);
 await p.evaluate((scenario)=>{
  qa.mode=scenario;
  window.openReadyStock(true);
  const remote=sample.state[0];
  if(scenario==='newer')stockCheckV1(cloudUser).beforeWrite(remote.revision+1);
  if(scenario==='reservedChange')sample.orders[0].data.items[0].qty=2;
  if(scenario==='queued')cloudPushPending=true;
  if(scenario==='missing')sample.orders.push({id:'ENS-A',user_id:sample.identity.id,updated_at:remote.updated_at,data:{}});
  if(scenario==='owner')sample.orders.push({id:'ENS-B',user_id:'outra',updated_at:remote.updated_at,data:{id:'ENS-B'}});
  if(scenario==='changed'){
   remote.revision++;remote.updated_at='2026-12-02T00:00:00.001Z';
   remote.data.stock[0].qty=15;
   sample.check1=sample.check2=[{...remote,data:undefined}];
  }
  if(scenario==='void')Object.assign(sample.orders[0].data,{voidedAt:'2026-12-03T11:00:00Z',readyRestocked:true});
  if(scenario==='sale')sample.orders.push({id:'00000000-0000-4000-8000-000000000023',user_id:sample.identity.id,updated_at:remote.updated_at,
    data:{id:'ENS-ADICIONAL',source:'direct_sale',items:[{code:'SIM-0',qty:2,readyStockTracked:true}]}});
  if(scenario==='inconsistent'){
    const disk=JSON.parse(localStorage.getItem(KEY));disk.stock[0].qty=10;
    localStorage.setItem(KEY,JSON.stringify(disk));
  }
  if(scenario==='corrupt')localStorage.setItem(REL_ORDER_PENDING,'{');
  if(scenario==='conflict')localStorage.setItem(CLOUD_META,JSON.stringify({...cloudMeta(),conflict:true}));
  if(scenario==='pending'){
    const disk=JSON.parse(localStorage.getItem(KEY));
    const draft=disk.products.find(x=>x.code==='SIM-0');
    localStorage.setItem(PRODUCT_PENDING_V19102,JSON.stringify({'SIM-0':{base:structuredClone(draft),storedDraftV1:true,recordedAt:'2026-12-03T00:00:00Z'}}));
    draft.price=7; db.products[0].price=7;
    localStorage.setItem(KEY,JSON.stringify(disk));
    localStorage.setItem(REL_DIRTY,'1');
    localStorage.setItem(CLOUD_META,JSON.stringify({...cloudMeta(),dirty:true,verified:false}));
  }
  if(scenario==='other'){
   const disk=JSON.parse(localStorage.getItem(KEY));
   disk.orders.push({id:'ENS-OUTRA',source:'manual',items:[],notes:'pendente'});
   localStorage.setItem(KEY,JSON.stringify(disk));
   localStorage.setItem(REL_ORDER_PENDING,JSON.stringify(['id:ENS-OUTRA']));
   localStorage.setItem(REL_DIRTY,'1');
   localStorage.setItem(CLOUD_META,JSON.stringify({...cloudMeta(),dirty:true,verified:false}));
  }
  qa.pre={data:localStorage.getItem(KEY),price:JSON.parse(localStorage.getItem(KEY)).products[0]?.price,pending:localStorage.getItem(PRODUCT_PENDING_V19102),orders:[...relOrderPendingSet()],stock:JSON.parse(localStorage.getItem(KEY)).stock[0]?.qty};
  for(const name of ['cloudPullNow','scheduleCloudPushV1860','cloudPushNow','syncPendingProductsIndependentV19104','relPruneOrphanPendingOrdersV1741']){
   const base=window[name];
   window[name]=function(...args){
    const val=base.apply(this,args);
    if(qa.on)qa.trace.push([name]);
    return val;
   }
  }
  qa.events=[];qa.writes=[];qa.on=true;
 },scenario);
 const retry=p.locator('#readyRetryStock');
 await retry.waitFor({state:'visible',timeout:3500});
 await retry.click({timeout:3800});
 if(scenario==='race'){
    await p.waitForFunction(()=>qa.inflight,null,{timeout:4600});
    const result=await p.evaluate(()=>{
      if(!stockReadActiveV1(true)||document.querySelector('#cloudStatusText').textContent!=='A sincronizar')throw Error('Sem leitura em curso');
      const prod=db.products.find(x=>x.code==='SIM-0'),base=structuredClone(prod);
      prod.price=9;
      const saved=save('none',{code:'SIM-0',base});
      return {saved,queue:Object.keys(pendingProductEditsV19102()),isBusy:cloudBusy,price:JSON.parse(localStorage.getItem(KEY)).products[0].price}
    });
    assert.ok(result.saved);assert.deepEqual(result.queue,['SIM-0']);assert.equal(result.price,9);
    await p.waitForTimeout(875);
    await p.evaluate(()=>{qa.trace.push(['beforeRelease',cloudPushPending,cloudBusy]);qa.resume()});
 }
 await p.waitForFunction(()=>!document.querySelector('#readyRetryStock').disabled,null,{timeout:9000});
 await p.waitForTimeout(scenario==='race'?1120:280);
 const obs=await p.evaluate(()=>{
  qa.on=false;
  const disk=JSON.parse(localStorage.getItem(KEY));
  return {reason:document.querySelector('#readySyncNotice p').textContent,changedKeys:qa.events,version:APP_VERSION,status:document.querySelector('#cloudStatusText').textContent,pendingStock:aeStockReadPendingV1(),notice:!document.querySelector('#readySyncNotice').hidden,pre:{stock:qa.pre.stock,price:qa.pre.price,orders:qa.pre.orders},stock:disk.stock[0]?.qty,runs:disk.productionRuns?.length,moves:disk.stockMoves?.length,price:disk.products[0].price,products:Object.keys(pendingProductEditsV19102()),orderQueue:[...relOrderPendingSet()],diskOrders:disk.orders.map(x=>x.id),sameData:qa.pre.data===localStorage.getItem(KEY),sameProductQueue:qa.pre.pending===localStorage.getItem(PRODUCT_PENDING_V19102),events:qa.events.length,keyWrites:qa.events.filter(x=>x.k===KEY).length,reads:[...new Set(qa.reads)],rpc:qa.rpc,writes:qa.writes,trace:qa.trace,priceInSimulatedCloud:sample.products[0].data.price};
 });

 const pass=['match','sales','units','reserved'].includes(scenario);
 if(process.env.DEBUG_QA||pass===obs.pendingStock)send({scenario,obs});
 assert.deepEqual(obs.writes,[]);assert.deepEqual(obs.rpc,[]);assert.equal(obs.priceInSimulatedCloud,4);
 assert.ok(obs.trace.every(x=>x[0]==='scheduleCloudPushV1860'||x[0]==='beforeRelease'));
 assert.equal(obs.pendingStock,!pass);assert.equal(obs.notice,!pass);
 assert.equal(obs.stock,obs.pre.stock);
 if(scenario==='race'){
   assert.deepEqual(obs.products,['SIM-0']);assert.equal(obs.price,9);
   assert.equal(obs.status,'Guardado neste dispositivo');
 }else{
   assert.equal(obs.keyWrites,0);assert.ok(obs.sameData&&obs.sameProductQueue);
   assert.deepEqual(obs.orderQueue,obs.pre.orders);
   if(scenario!=='token')assert.deepEqual(obs.changedKeys,pass?[{a:'removeItem',k:'artessencia_v1_cloud_meta.stock-read.'+f.identity.id}]:[]);
 }
 if(['pending','other','corrupt','conflict','queued','inconsistent','newer'].includes(scenario))assert.deepEqual(obs.reads,[]);
 if(['pending','other'].includes(scenario))assert.equal(obs.status,'Guardado neste dispositivo');
 if(scenario==='pending'){assert.deepEqual(obs.products,['SIM-0']);assert.equal(obs.price,7)}
 if(scenario==='saleDrift')assert.equal(await p.evaluate(()=>sample.orders[0].updated_at),'2026-12-03T00:00:00Z');
 if(scenario==='token')assert.ok(await p.evaluate(()=>localStorage.getItem(stockCheckKeyV1(cloudUser.id)).startsWith('1000|')));
 if(pass){
   assert.equal(obs.status,'Sincronizado');
   assert.deepEqual(obs.reads,['artessencia_v1_state','artessencia_v1_orders']);
   if(scenario==='sales')assert.equal(await p.evaluate(()=>window.readyStockInventory().get('SIM-0').available),2);
 }
 await p.evaluate(()=>document.querySelector('#readySyncNotice').closest('dialog').close());
 const after=await t.dialog();
 assert.equal(after.blocked,!pass);
 if(pass){assert.ok(after.found&&after.enabledRow);assert.equal(after.chosen,'0 de 25 selecionados')}
 assert.deepEqual(await p.evaluate(()=>qa.writes),[]);
 if(scenario==='race'){
    // Só uma ação independente posterior pode retomar o envio. Intercetar antes de qualquer pedido.
    await p.evaluate(()=>{qa.resumed=0;cloudPushNow=async()=>{qa.resumed++};scheduleCloudPushV1860(250)});
    await p.waitForFunction(()=>qa.resumed===1,null,{timeout:1500});
    assert.deepEqual(await p.evaluate(()=>qa.writes),[]);
 }
 await t.close();
 send({scenario,success:true,state:obs.status,search:!after.blocked,writes:obs.writes.length});
}
async function twoTabs(){
  const {p,ctx,close}=await tab(fixture(),'later');
  await ctx.route(prefix+'/simulado',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>Simulação de uma gravação de outra janela</title>'}));
  const second=await ctx.newPage();
  await second.goto(prefix+'/simulado');
  await p.bringToFront();
  await p.waitForTimeout(1200);
  await p.evaluate(()=>{
    qa.mode='ok';
    window.openReadyStock(true);
    qa.events=[];qa.rpc=[];qa.writes=[];qa.reads=[];qa.on=true;
    const prune=relPruneOrphanPendingOrdersV1741;
    relPruneOrphanPendingOrdersV1741=function(...args){
      const stack=new Error().stack.split('\n').slice(1,9).map(s=>s.trim().split(' (')[0]);
      const n=prune(...args);qa.trace.push([n,stack]);
      return n
    };
  });
  const button=p.locator('#readyRetryStock');await button.waitFor({state:'visible',timeout:3300});
  const get=()=>p.evaluate(()=>({status:document.querySelector('#cloudStatusText').textContent,stock:aeStockReadPendingV1(),ordersMemory:db.orders.map(o=>o.id),ordersDisk:JSON.parse(localStorage.getItem(KEY)).orders.map(o=>o.id),pending:[...relOrderPendingSet()],dirty:cloudMeta().dirty,localWrites:qa.events.length,writes:qa.writes,trace:qa.trace}));
  const setup=await get();
  assert.equal(setup.status,'Stock por confirmar');
  const keys=await p.evaluate(()=>({data:KEY,pending:REL_ORDER_PENDING,dirty:REL_DIRTY,meta:CLOUD_META}));
  await second.evaluate(keys=>{
    const disk=JSON.parse(localStorage.getItem(keys.data));
    disk.orders.push({id:'ENS-SEGUNDA',_rid:'00000000-0000-4000-8000-000000000022',source:'manual',items:[],notes:'Fictícia'});
    localStorage.setItem(keys.pending,JSON.stringify(['rid:00000000-0000-4000-8000-000000000022']));
    localStorage.setItem(keys.dirty,'1');
    localStorage.setItem(keys.meta,JSON.stringify({...JSON.parse(localStorage.getItem(keys.meta)),dirty:true,verified:false}));
    localStorage.setItem(keys.data,JSON.stringify(disk));
  },keys);
  await p.waitForTimeout(750);
  const before=await get();
  assert.equal(before.pending.length,1);{
    await button.click({timeout:4000});
    await p.waitForTimeout(550);
    const after=await get();
    const seenFromOther=await second.evaluate(k=>JSON.parse(localStorage.getItem(k)),keys.pending);
    assert.deepEqual(after.pending,before.pending);
    assert.deepEqual(after.ordersDisk,['ENS-SEGUNDA']);
    assert.equal(after.dirty,true);
    assert.equal(after.writes.length,0);
    assert.deepEqual(seenFromOther,before.pending);
    assert.deepEqual(after.trace,[]);assert.equal(after.localWrites,0);assert.ok(after.stock);
    assert.equal(after.status,'Guardado neste dispositivo');
    send({scenario:'twoTabs',success:true,pending:seenFromOther.length,writes:after.writes.length});
  }
  await close();
}
const scenarios=['match','sales','changed','pending','other','race','twoTabs','sale','void','drift','saleDrift','partial','token','switch','timeout','inconsistent','corrupt','conflict','queued','missing','owner','units','scale','reserved','reservedChange','newer'];
(async()=>{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{for(const scenario of (process.argv.length>3?process.argv.slice(3):scenarios)){
  try{if(scenario==='twoTabs')await twoTabs();else await run(scenario)}catch(e){send({scenario,error:String(e).slice(0,395),at:e.stack.split('\n')[1]});process.exitCode=1}
 }}finally{await browser.close()}
})()
