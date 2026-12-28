'use strict';
// Correr na raiz do Backoffice. A Cloud e o dispositivo só existem em memória.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const html=require('node:fs').readFileSync('index.html','utf8');
function section(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+1);
 assert.ok(start>=0&&end>start,a);
 return html.slice(start,end);
}
const source=[
 section('function relOrderKey(','function relDetectChangedOrders('),
 section('function relClone(','async function reconcilePromoOrderBeforeWriteV1('),
 section('async function relationalHydrateCore(','document.addEventListener('),
 section('async function pullOnlineOrders(','async function relFetchAll('),
 section('async function deleteOrderPermanent(','function productionBaseNeedsForQtyV12632(')
].join('\n');
const id='AS-2026-0028',rid='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const local={id,_rid:rid,client:'Duarte',source:'manual',notes:'Fita verde',paid:5,status:'Pedido',created:'2026-12-20'};
const remote={id:other,data:{id,client:'Leonor',paid:3,notes:'Rosa',sourceCatalogRequestId:'pedido-2',created:'2026-12-20'}};
const same={id:rid,data:{...local,notes:'Nota anterior'}};
const missing={...local};delete missing._rid;
function fixture(order,rows,pending=true){
 const saved=new Map(),events=[],deletes=[],alerts=[];
 const user={id:'conta-teste'};
 const db={clients:[],products:[],quotes:[],orders:[structuredClone(order)],cash:order.paid?[{orderId:id,value:order.paid}]:[]};
 let cloud=structuredClone(rows);
 const meta={dirty:pending};
 const c={db,cloudUser:user,cloudBusy:false,cloudPushPending:false,cloudApplying:false,cloudConflict:null,
  KEY:'base',REL_DIRTY:'dirty',REL_ORDER_PENDING:'queue',REL_ORDER_SHADOW:'shadow',REL_MIGRATED:'migrated',PRODUCT_PENDING_V19102:'products',
  localStorage:{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,String(v)),removeItem:k=>saved.delete(k)},
  parseLocal:k=>JSON.parse(saved.get(k)??'null'),stableStringify:JSON.stringify,dataFingerprint:JSON.stringify,
  AbortController,setTimeout,clearTimeout,REL_TABLES:{orders:'orders',clients:'clients',quotes:'quotes'},
  cloudClient:{
   rpc(name,args,options){
    assert.equal(name,'artessencia_get_online_orders_v1');
    assert.equal(options?.count,'exact');
    return {abortSignal:async()=>({data:structuredClone(cloud),count:cloud.length})};
   },
   from(table){
    const filters={};let remove=false;
    return {select(){return this},eq(k,v){filters[k]=v;return this},delete(){remove=true;return this},
     then(resolve){
      if(remove){
       deletes.push({table,...filters});
       if(table==='orders')cloud=cloud.filter(r=>r.id!==filters.id);
      }
      resolve({data:structuredClone(cloud)});
     }};
   }
  },
  relFetchAll:async table=>table==='orders'?structuredClone(cloud):[],
  readProductRowsV19231:async()=>[],fetchQuoteDeletionIdsV19189:async()=>new Set(),quoteDeletionFilterV19189:rows=>rows,
  cloudMeta:()=>meta,setCloudMeta:m=>Object.assign(meta,m),cloudLocalChangedMsV1739:()=>0,sendFailureV1:'',
  requireLocalAccountV1:u=>assert.equal(u.id,user.id),productionBlockedV1926:()=>false,hasPendingProductEditsV19102:()=>false,
  ensureOnlineOrderCostSnapshotV12644(){},ensureClientsFromOrders(){},renderAll(){},renderCloudUI(){},scheduleCloudPushV1860(){},
  destructiveDeleteAllowedV1420:()=>true,canDeleteOrder:o=>o.paid===0,canPermanentlyDeleteOrder:()=>true,orderProductionRuns:()=>[],
  cloudErrText:e=>e.message,supabaseDetailedError:e=>e.message,cloudLogMsg:m=>events.push(m),noteCloudReadErrorV1:(u,e)=>events.push(e.message),
  toast(){},confirm:()=>true,alert:m=>alerts.push(m)
 };
 vm.runInNewContext(source,c);
 saved.set(c.KEY,JSON.stringify(db));
 if(pending){c.relMarkOrderPending(db.orders[0]);saved.set(c.REL_DIRTY,'1')}
 const before=JSON.stringify(db),storeBefore=[...saved];
 function untouched(){
  assert.equal(JSON.stringify(db),before);
  assert.deepEqual([...saved],storeBefore);
  assert.deepEqual(cloud,rows);
  assert.deepEqual(deletes,[]);
 }
 return {c,events,deletes,alerts,untouched,cloud:()=>cloud};
}
for(const [kind,order,row] of [
 ['mesmo número e UUID diferentes',local,remote],
 ['encomenda antiga sem UUID',missing,remote],
 ['mesmo UUID e números diferentes',local,{...same,data:{...same.data,id:'AS-2026-0029'}}]
]){
 test('receção relacional bloqueia a mistura de fichas · '+kind,async()=>{
  const f=fixture(order,[row]);
  assert.equal(await f.c.relationalHydrateCore(true,true),false);
  assert.match(f.c.sendFailureV1,/AS-2026-0028/);
  f.untouched();
 });
}
test('receção relacional conserva a edição local pendente quando a referência coincide',async()=>{
 const f=fixture(local,[same]);
 assert.equal(await f.c.relationalHydrateCore(true,true),true,f.events.join(' '));
 assert.equal(f.c.db.orders.length,1);
 assert.equal(f.c.db.orders[0].notes,'Fita verde');
 assert.equal(f.c.db.orders[0]._rid,rid);
 assert.ok(f.c.relIsOrderPending(f.c.db.orders[0]));
 assert.equal(f.c.db.cash[0].value,5);
});
test('receção relacional atualiza a nota confirmada se não houver edições por enviar',async()=>{
 const f=fixture(local,[same],false);
 assert.equal(await f.c.relationalHydrateCore(),true,f.events.join(' '));
 assert.equal(f.c.db.orders[0].notes,'Nota anterior');
 assert.equal(f.c.relOrderPendingSet().size,0);
});
test('histórico não substitui uma encomenda manual nem altera uma ficha antes de detetar o conflito',async()=>{
 const f=fixture(local,[{id:'novo',data:{id:'WEB-TESTE',created:'2026-12-20'}},remote],false);
 assert.equal(await f.c.pullOnlineOrders(),false);
 assert.match(f.events.join(' '),/AS-2026-0028/);
 f.untouched();
});
test('histórico rejeita outra identidade mesmo que ambas as fichas sejam antigas',async()=>{
 const f=fixture({...local,source:'online_store'},[remote],false);
 assert.equal(await f.c.pullOnlineOrders(),false);
 assert.match(f.events.join(' '),/AS-2026-0028/);
 f.untouched();
});
test('histórico recebe apenas a atualização da própria ficha',async()=>{
 const f=fixture({...local,source:'online_store'},[same],false);
 assert.equal(await f.c.pullOnlineOrders(),true,f.events.join(' '));
 assert.equal(f.c.db.orders.length,1);
 assert.equal(f.c.db.orders[0].source,'online_store');
 assert.equal(f.c.db.orders[0]._rid,rid);
 assert.equal(f.c.db.orders[0].notes,'Nota anterior');
});
for(const method of ['deleteOrder','deleteOrderPermanent']){
 const order=method==='deleteOrder'?{...local,paid:0}:local;
 for(const [kind,o,rows] of [
  ['outro UUID',order,[remote]],
  ['sem UUID local',{...order,_rid:undefined},[remote]],
  ['duas fichas com o mesmo número',order,[same,remote]],
  ['mesmo UUID e outro número',order,[{...same,data:{...same.data,id:'AS-2026-0029'}}]]
 ]){
  test(method+' · impede a eliminação de outra encomenda · '+kind,async()=>{
   const f=fixture(o,rows);
   await f.c[method](id);
   assert.match(f.alerts.join(' '),/AS-2026-0028/);
   f.untouched();
  });
 }
 test(method+' · elimina só a encomenda confirmada e os respetivos itens de teste',async()=>{
  const unrelated={...remote,data:{...remote.data,id:'AS-2026-0029'}};
  const f=fixture(order,[{id:rid,data:order},unrelated]);
  await f.c[method](id);
  assert.deepEqual(f.alerts,[]);
  assert.deepEqual(f.deletes,[{table:'artessencia_v10_order_items',user_id:'conta-teste',order_id:rid},{table:'orders',user_id:'conta-teste',id:rid}]);
  assert.deepEqual(f.cloud(),[unrelated]);
  assert.equal(f.c.db.orders.length,0);
  assert.equal(f.c.db.cash.length,0);
  assert.equal(f.c.relOrderPendingSet().size,0);
 });
}
test('a ordem da resposta não permite misturar duas encomendas remotas com o mesmo número',async()=>{
 for(const rows of [[same,remote],[remote,same]]){
  const f=fixture(local,rows);
  assert.equal(await f.c.relationalHydrateCore(true,true),false);
  assert.match(f.events.join(' '),/AS-2026-0028/);
  f.untouched();
 }
});
test('o histórico deteta números repetidos mesmo antes da primeira importação',async()=>{
 const f=fixture({...local,_rid:'rid-3',id:'AS-2026-0027'},[remote,same],false);
 assert.equal(await f.c.pullOnlineOrders(),false);
 assert.match(f.events.join(' '),/AS-2026-0028/);
 f.untouched();
});
test('a recuperação de uma versão antiga com alterações locais não associa encomendas pelo número',async()=>{
 const f=fixture(local,[remote],false);
 f.c.localStorage.setItem('dirty','1');
 assert.equal(await f.c.relationalHydrateCore(true,true),false);
 assert.match(f.c.sendFailureV1,/AS-2026-0028/);
 assert.equal(JSON.stringify(f.c.db.orders[0]),JSON.stringify(local));
 assert.equal(f.c.localStorage.getItem('dirty'),'1');
});
test('a numeração usa o maior número do ano e respeita a reserva do contador',async()=>{
 const {c}=fixture(local,[]);
 const year=new Date().getFullYear(),format=n=>'AS-'+year+'-'+(''+n).padStart(4,'0');
 c.navigator={onLine:true};
 c.db.orders=[{id:format(17)},{id:'AS-'+(year-1)+'-9200'},{id:'WEB-5000'}];
 c.cloudClient.from=()=>({select(){return this},eq:async()=>({data:[{data:{id:format(27)}}]})});
 for(const [reserved,expected] of [[format(29),29],[{order_id:format(31)},31],[1,28],[null,28],[32,32]]){
  c.cloudClient.rpc=async()=>({data:reserved});
  assert.equal(await c.nextManualOrderId(),format(expected));
 }
 c.navigator.onLine=false;
 assert.equal(await c.nextManualOrderId(),format(18));
});
function writeFixture(before,after=before){
 const {c,events}=fixture(local,[]);
 const order=c.db.orders[0],written=[];
 let read=0;
 Object.assign(c,{
  navigator:{onLine:true},relDate:String,relDue:String,calcOrder:()=>({total:9.2}),
  cloudClient:{from(table){
   assert.equal(table,'orders');
   return {select(){return this},eq(){return this},contains(){return this},
    or(text){assert.ok(text.includes(order._rid)&&text.includes(order.id));return this},
    async limit(){return ++read===1?before:after},
    async upsert(row){written.push(structuredClone(row));return {error:{code:'23505'}}}
   };
  }}
 });
 vm.runInNewContext(section('async function reconcilePromoOrderBeforeWriteV1(','async function syncOrderBusinessStateV1757('),c);
 return {c,order,written,events};
}
for(const [kind,response] of [
 ['número ocupado',{data:[{id:other,number:id}]}],
 ['UUID com outro número',{data:[{id:rid,number:'AS-2026-0029'}]}],
 ['resposta sem número',{data:[{id:rid}]}],
 ['leitura sem confirmação',{data:null,error:new Error('Falha de ligação')}]
]){
 test('o envio individual preserva a fila antes de escrever · '+kind,async()=>{
  const {c,order,written}=writeFixture(response);
  await assert.rejects(c.syncSingleOrderToCloud(order));
  assert.equal(written.length,0);assert.equal(order._rid,rid);
  assert.equal(c.relIsOrderPending(order),true);
 });
}
test('outra sessão ocupa o número entre a consulta e a escrita e o erro 23505 não altera o UUID',async()=>{
 const {c,order,written}=writeFixture({data:[]},{data:[{id:other,number:id}]});
 await assert.rejects(c.syncSingleOrderToCloud(order),{code:'ORDER_NUMBER_TAKEN'});
 assert.deepEqual(written.map(x=>x.id),[rid]);
 assert.equal(order._rid,rid);assert.equal(c.relIsOrderPending(order),true);
 assert.equal(c.db.cash.length,1);assert.equal(c.db.cash[0].value,5);
});
test('a Caixa não envia o sinal de uma encomenda pendente durante outra confirmação',async()=>{
 const {c}=fixture(local,[]);
 let writes=0;
 Object.assign(c,{APP_VERSION:'ensaio',operationalCloudSnapshotV139:()=>({}),saveCloudStateSimple:async()=>{writes++}});
 vm.runInNewContext(section('async function pushOperationalCloudStateV139(','function operationalLocalPendingV1949('),c);
 await assert.rejects(c.pushOperationalCloudStateV139(c.cloudUser),/Caixa/);
 assert.equal(writes,0);assert.equal(c.db.cash[0].value,5);
 c.relClearOrderPending(c.db.orders[0]);
 await c.pushOperationalCloudStateV139(c.cloudUser);assert.equal(writes,1);
});
test('falha no envio individual impede uma segunda escrita no lote ou na Caixa',async()=>{
 const {c}=fixture(local,[]);
 let batch=0,cash=0;
 Object.assign(c,{cloudPushRunning:false,cloudStartupDone:true,cloudHydrating:false,navigator:{onLine:true},hasRestorePendingV12645:()=>false,
  validateCloudRevisionBeforePushV1860:async()=>true,syncPendingOrdersOnly:async()=>false,
  relationalSyncCore:async()=>{batch++;return true},operationalCloudPushStateV1858:async()=>{cash++},publishPublicTechnicalProfilesV12815:async()=>{}});
 vm.runInNewContext(section('async function cloudPushNow(','function hasMeaningfulLocalData('),c);
 assert.equal(await c.cloudPushNow(false),false);
 assert.equal(batch,0);assert.equal(cash,0);assert.ok(c.relIsOrderPending(c.db.orders[0]));
});
