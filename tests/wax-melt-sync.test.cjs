'use strict';
// Dois dispositivos com VMs, filas e armazenamento independentes.
// Só a cópia relacional em memória é partilhada. Não abrir ligações externas.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html=read('index.html').split(/\r?\n/);
function source(name){
 const i=html.findIndex(l=>l.startsWith('function '+name+'(')||l.startsWith('async function '+name+'('));
 const j=html[i]?.endsWith('}')?i:html.findIndex((l,k)=>k>i&&l.startsWith('}'));
 assert.ok(i>=0&&j>=i,name);
 return html.slice(i,j+1).join('\n');
}
const code=new vm.Script([
 html.find(l=>l.startsWith('const CLOUD_OPERATIONAL_KEYS_V139=')),
 ...[
  'waxOrderWithDosesV1','waxOrderBoxesV1','dashboardUniqueOrderV1','isOrderProduced',
  'knownLineCostV20261202','orderSnapshotLineV1757','productionOrderNeedsV12632',
  'productionStockIssueV1','productionOtherCommitmentsV20261021','productionActiveCommitmentOrdersV136',
  'orderAlreadyProducedIds','productionLineIgnoredV148','productionProductForLineV130',
  'productManufacturedV130','productProductionTypeV130','productionRecipeForOrderLineV1757','stockByName','catalogReplacesBoxV1',
  'orderPackagingStockNeedV1757','captureOrderTechnicalSnapshotV1757','calcOrder',
  'historyCopyV1','stableStringify','dataFingerprint','parseLocal','normText',
  'localOwnerV1','localAccountMismatchV1','requireLocalAccountV1','cloudMeta','setCloudMeta',
  'relOrderPendingSet','relSaveOrderPending','relPruneOrphanPendingOrdersV1741','relOrderKey',
  'relOrderShadowMap','relDetectChangedOrders','relMarkOrderPending','relClearOrderPending','relIsOrderPending',
  'relShadowRememberOrders','relShadowRememberOrder','relOrderFingerprint','relClone','relDate',
  'relDue','relUuid','relClientRid','requireOrderIdentityV1','requireDistinctOrderRowsV1',
  'orderNumberConflictV1','bindOrderRidFromCloud','reconcilePromoOrderBeforeWriteV1',
  'storedOrderV1','persistOrderConfirmationV1','relFetchAll','withSharedProductsV1',
  'mergeRemoteRelationalRow','relationalHydrateCore','changedRelationalRowsV19100','relationalSyncCore','syncPendingOrdersOnly',
  'checkWaxLocalOrdersV1','usesWaxOrderSyncV1','waxOrderConflictV1','checkWaxOrderBaseV1','writeWaxOrderV1',
  'syncSingleOrderToCloud','cloudLocalChangedMsV1739','finalizeCloudCleanV1739',
  'operationalCloudSnapshotV139','operationalCloudRowSnapshotV1858','operationalCloudPushStateV1858',
  'validateCloudRevisionBeforePushV1860','cloudPushNow','cloudPullNow','cloudResolveConflict','revalidateCloudConflictV19106'
 ].map(source),
 ...['fragrance-ledger.js','wax-melt-boxes-v1.js','wax-melt-card-v1.js','wax-melt-order-save-v1.js'].map(read)
].join('\n'),{filename:'Encomendas-caixas-sync.js'});

const owner='dono-ficticio',sku='WM-TEST',pack='Caixa de ensaio',large='Caixa grande de ensaio',noop=()=>{};
const orderId='TESTE-2090-10',rid='00000000-0000-4000-8000-000000000010';
const clone=o=>JSON.parse(JSON.stringify(o));
const doses=(a,b)=>[{id:'a',qty:a},{id:'b',qty:b}];
const boxes=n=>[doses(n,5-n),doses(5-n,n)].map(doses=>({box:pack,capacity:5,doses}));
// A gravação JSONB pode devolver chaves por outra ordem.
function jsonb(o){
 if(Array.isArray(o))return o.map(jsonb);
 return o&&typeof o==='object'?Object.fromEntries(Object.keys(o).sort().map(k=>[k,jsonb(o[k])])):o;
}
function server(){
 const state={writes:0,updates:[]};
 function from(table){
  assert.ok(['orders','clients','quotes'].includes(table));
  const tests=[],filters={};
  let mode='read',input,columns='*',single=false;
  async function run(){
   if(table!=='orders')return {data:[],count:0,error:null};
   const write=mode!=='read';
   if(!write&&state.fail==='read')return {error:Error('Leitura interrompida')};
   if(write&&state.beforeWrite){const f=state.beforeWrite;delete state.beforeWrite;await f()}
   if(write&&state.fail==='before')return {error:Error('Sem ligação')};
   let rows=[state.row,...(state.others||[])].filter(row=>row&&tests.every(fn=>fn(row)));
   if(write&&(mode!=='update'||rows.length)){
    const row=clone(Array.isArray(input)?input[0]:input);
    if(mode==='update'){
     state.updates.push({filters:clone(filters),body:row});
     assert.equal(filters.user_id,owner);assert.equal(filters.id,rid);
     assert.equal(filters['data->>id'],orderId);assert.equal(filters.updated_at,state.row.updated_at);
    }
    if(mode!=='update'||'user_id' in row)assert.equal(row.user_id,owner);
    if(mode!=='update'||'id' in row)assert.equal(row.id,rid);
    if(mode==='insert'&&state.row)return {error:{code:'23505',message:'Referência repetida'}};
    state.row=jsonb({...state.row,...row,updated_at:'2090-03-01T10:00:0'+(++state.writes)+'Z'});
    if(state.afterWrite){const f=state.afterWrite;delete state.afterWrite;await f()}
    if(state.fail==='after')return {error:Error('Resposta perdida')};
    rows=[state.reply??state.row];
   }
   const data=rows.map(row=>{
    if(columns==='*')return clone(row);
    const data={};
    for(const field of columns.split(',')){
     const [alias,key]=field.split(':data->>');
     data[alias]=key?row.data[key]??null:row[field];
    }
    return data;
   });
   if(!write&&state.afterRead){const f=state.afterRead;delete state.afterRead;await f()}
   return {data:single?data[0]??null:data,count:data.length,error:null};
  }
  return {
   select(c){columns=c;return this},
   eq(k,v){
    filters[k]=v;
    tests.push(row=>(k==='data->>id'?row.data.id:row[k])===v);
    return this;
   },
   or(filter){
    assert.equal(filter,'id.eq."'+rid+'",data->>id.eq."'+orderId+'"');
    tests.push(row=>row.id===rid||row.data.id===orderId);
    return this;
   },
   order(){return this},limit(){return this},abortSignal(){return this},
   single(){single=true;return this},maybeSingle(){single=true;return this},
   upsert(x){mode='upsert';input=x;return this},update(x){mode='update';input=x;return this},
   insert(x){mode='insert';input=x;return this},then(ok,fail){return run().then(ok,fail)}
  };
 }
 state.from=from;return state;
}

function device(remote,storage=new Map()){
 const log=[];
 const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
 const c={cloudUser:{id:owner},cloudClient:{from:remote.from},navigator:{onLine:true},localStorage,
  KEY:'local',REL_ORDER_PENDING:'pending',REL_ORDER_SHADOW:'shadow',REL_MIGRATED:'migrated',PRODUCT_PENDING_V19102:'pending-products',
  REL_DIRTY:'dirty',CLOUD_META:'meta',REL_TABLES:{orders:'orders',clients:'clients',quotes:'quotes'},
  lockRevisionV1:1,cloudApplying:false,cloudBusy:false,cloudHydrating:false,cloudPushRunning:false,
  cloudConflict:null,cloudPushPending:false,cloudStartupDone:true,orderWritesV1:0,operationalFailureV1:'Falha',sendFailureV1:'',
  orderEditorAvailableV2:()=>true,orderDraftV2:()=>[],productionBlockedV1926:()=>false,AbortController,
  setTimeout:noop,clearTimeout:noop,renderAll:noop,renderCloudUI:noop,addEventListener:noop,
  scheduleCloudPushV1860:noop,scheduleRelationalSync:noop,refreshOperationalViewsV1413:noop,
  cloudLogMsg:x=>log.push(x),noteCloudReadErrorV1:noop,cloudErrText:e=>{
   assert.ok(!['TypeError','ReferenceError','AssertionError'].includes(e.name),e.stack);
   return e.message;
  },
  readProductRowsV19231:async()=>[],hasPendingProductEditsV19102:()=>false,
  fetchQuoteDeletionIdsV19189:async()=>new Set(),quoteDeletionFilterV19189:x=>x,
  hasRestorePendingV12645:()=>false,clearConfirmedProductEditsV19102:noop,
  fetchCloudRowAuthoritative:async()=>clone(remote.operational),saveConfirmedShadow:noop,
  publishPublicTechnicalProfilesV12815:noop,todayISO:()=> '2090-02-01'};
 c.window=c;code.runInNewContext(c);
 const local=()=>JSON.parse(storage.get('local'));
 c.db=storage.has('local')?local():{
  orders:[],clients:[],quotes:[],cash:[],productionRuns:[],products:[
   {_rid:'R1',code:sku,name:'Dose',manufactured:true,productionType:'wax_melt'},{_rid:'R2',code:'OUTRO',name:'Suporte',manufactured:false,productionType:'other'}],
  stock:[{name:large,unit:'un',qty:1},{name:pack,unit:'un',qty:2},{name:'Fragrância',qty:20,unit:'ml'},{name:'Cera',qty:70,unit:'g'}],
  packaging:[{name:pack,capacity:5,cost:.75},{name:large,capacity:10,cost:1.9}],
  productRecipes:{[sku]:[{item:'Fragrância',qty:.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'}]},
  settings:{manualFragranceLibraryV1:['a','b'].map(id=>c.FragranceLedger.apply({id,name:'Aroma '+id,movements:[],catalogMinimumUnitsV1:0},
   {id:'entrada-'+id,type:'refill',quantity:'10',date:'2090-02-01'}))}};
 remote.operational??={revision:1,data:clone(c.operationalCloudSnapshotV139())};
 if(!storage.has('meta'))c.setCloudMeta({localOwnerV1:owner,baseRevision:1});
 localStorage.setItem('local',JSON.stringify(c.db));
 const order=()=>c.db.orders[0];
 function edit(n){
  const o=order();
  c.orderDialog={open:true,aeOrderEditor:{order:o,valid:id=>id===o.id}};
  const guard=c.WaxMeltOrderSave.begin(o),distribution=Array.isArray(n)?n:boxes(n);
  assert.equal(guard.commit(c.waxOrderWithDosesV1(o,sku,distribution,'edit')),true);
  assert.ok(c.relIsOrderPending(o));
 }
 return {c,log,local,order,storage,edit,push:()=>c.cloudPushNow(false),pull:()=>c.relationalHydrateCore()};
}
async function pair(linked=true){
 const remote=server(),a=device(remote),b=device(remote);
 const row={id:orderId,_rid:rid,created:'2090-02-01',delivery:'2090-02-02',status:'Pedido',
  paid:0,total:22,items:[{code:'OUTRO',name:'Suporte',qty:1,price:2,cost:.1},{code:sku,name:'Dose',qty:10,price:2,cost:.5}]};
 a.c.db.orders.push(row);
 const first=a.c.waxOrderWithDosesV1(row,sku,boxes(1),'edit');
 if(linked){
  Object.assign(row,first);row.status='Confirmada';a.c.captureOrderTechnicalSnapshotV1757(row);
 }else row.items=first.items;
 a.storage.set('local',JSON.stringify(a.c.db));a.c.relMarkOrderPending(row);
 assert.equal(await a.push(),true,a.log.join(' '));
 assert.equal(await b.pull(),true,b.log.join(' '));
 assert.deepEqual(b.local().orders,[remote.row.data]);
 assert.deepEqual(b.local().orders,a.local().orders);
 return {a,b,remote};
}
test('A distribuição por caixa regressa ao primeiro dispositivo sem alterar o total de cada aroma',async()=>{
 const {a,b,remote}=await pair();
 const first=a.local();
 b.edit(2);
 assert.equal(await b.push(),true,b.log.join(' '));
 assert.equal(await a.pull(),true,a.log.join(' '));
 assert.deepEqual(a.local().orders,[remote.row.data]);
 assert.deepEqual(a.local().orders,b.local().orders);
 const after=a.order();
 assert.deepEqual(clone(a.c.waxOrderBoxesV1(after)),boxes(2));
 assert.deepEqual(clone(after.items),first.orders[0].items);
 assert.deepEqual(a.local().stock,first.stock);
 assert.deepEqual(a.local().settings,first.settings);
 assert.equal(a.c.calcOrder(after).total,22);
 assert.equal(a.c.calcOrder(after).boxCost,1.5);
 assert.deepEqual(clone(a.c.WaxMeltCard.validate(after).groups.map(g=>g.scents.map(d=>d.qty))),[[2,3],[3,2]]);
 assert.deepEqual(clone([...a.c.FragranceLedger.fragranceCommitments(a.c.db,[after])]),[['a',2500],['b',2500]]);
});
for(const phase of ['before','after'])test('Retomar noutro arranque após '+(phase==='before'?'perda de ligação':'perda da resposta'),async()=>{
 const {a,b,remote}=await pair();
 b.edit(3);remote.fail=phase;
 const expected=b.local().orders;
 assert.equal(await b.push(),false);
 assert.equal(b.c.relOrderPendingSet().size,1);
 assert.equal(await b.pull(),false);
 delete remote.fail;
 const restart=device(remote,b.storage);
 assert.equal(await restart.push(),true,restart.log.join(' '));
 assert.equal(restart.c.relOrderPendingSet().size,0);
 assert.equal(await a.pull(),true);
 assert.deepEqual(a.local().orders,expected);
 assert.equal(remote.writes,2,'Só uma criação e uma edição confirmadas');
});
for(const mode of ['fila','lote','simultâneo'])test('Uma edição concorrente preserva as duas distribuições · '+mode,async()=>{
 const {a,b,remote}=await pair();
 a.edit(2);b.edit(3);
 const winner=a.local().orders,local=b.local().orders;
 const sendA=async()=>assert.equal(await a.push(),true,a.log.join(' '));
 if(mode==='simultâneo')remote.beforeWrite=sendA;
 else await sendA();
 const ok=mode==='lote'?await b.c.relationalSyncCore():await b.push();
 assert.equal(ok,false,b.log.join(' '));
 assert.equal(b.c.relOrderPendingSet().size,1);
 assert.deepEqual([remote.row.data],winner);
 assert.deepEqual(b.local().orders,local);
 assert.equal(remote.writes,2);
});
test('Um pedido já guardado e entretanto removido não é recriado na retoma',async()=>{
 const {b,remote}=await pair();
 b.edit(2);
 const current=b.local();
 delete remote.row;
 assert.equal(await b.push(),false);
 assert.equal(remote.row,undefined);
 assert.equal(remote.writes,1);
 assert.deepEqual(b.local(),current);
 assert.equal(b.c.relOrderPendingSet().size,1);
});
test('Receção forçada não promove uma versão concorrente a base da edição pendente',async()=>{
 const {a,b,remote}=await pair();
 a.edit(2);b.edit(3);
 const winner=a.local().orders,current=b.local(),base=b.storage.get('shadow');
 assert.equal(await a.push(),true);
 assert.equal(await b.c.relationalHydrateCore(false,true),false);
 assert.deepEqual(b.local(),current);
 assert.equal(b.storage.get('shadow'),base);
 assert.equal(await b.push(),false);
 assert.deepEqual([remote.row.data],winner);
 assert.equal(b.c.relOrderPendingSet().size,1);
});
test('Uma edição iniciada antes da atualização deve ser reaberta para guardar',async()=>{
 const {a,b}=await pair();
 const o=b.order();
 b.c.orderDialog={open:true,aeOrderEditor:{order:o,valid:id=>id===o.id}};
 const editor=b.c.WaxMeltOrderSave.begin(o);
 const local=b.c.waxOrderWithDosesV1(o,sku,boxes(3),'edit');
 a.edit(2);assert.equal(await a.push(),true);
 assert.equal(await b.pull(),true);
 assert.throws(()=>editor.commit(local),/mudou|Reabre/);
 assert.deepEqual(b.local().orders,a.local().orders);
 assert.equal(b.c.relOrderPendingSet().size,0);
});
test('Se a versão mudou na retoma, uma resposta perdida não permite substituir a edição seguinte',async()=>{
 const {a,b,remote}=await pair();
 b.edit(2);remote.fail='after';
 assert.equal(await b.push(),false);
 delete remote.fail;
 assert.equal(await a.pull(),true);
 a.edit(3);assert.equal(await a.push(),true,a.log.join(' '));
 const winner=a.local().orders;
 const restart=device(remote,b.storage);
 assert.equal(await restart.push(),false);
 assert.equal(restart.c.relOrderPendingSet().size,1);
 assert.deepEqual([remote.row.data],winner);
 assert.deepEqual(clone(restart.c.waxOrderBoxesV1(restart.order())),boxes(2));
});
for(const variant of ['artigo conhecido','artigo removido','gravação intercalada','gravação intercalada sem ficha'])
 test('Uma cópia do pedido anterior à ligação não apaga as caixas · '+variant,async()=>{
  const {a,b,remote}=await pair(false);
  assert.equal(b.order().waxMeltProductCodeV1,undefined);
  a.edit(2);
  if(variant==='artigo removido'||variant.endsWith('sem ficha'))b.c.db.products=[];
  b.order().notes='Nota fictícia noutro dispositivo';
  b.storage.set('local',JSON.stringify(b.c.db));
  b.c.relDetectChangedOrders();
  assert.ok(b.c.relIsOrderPending(b.order()));
  const associate=async()=>assert.equal(await a.push(),true,a.log.join(' '));
  if(variant.startsWith('gravação intercalada'))remote.beforeWrite=associate;
  else await associate();
  const prior=b.local();
  assert.equal(await b.push(),false,b.log.join(' '));
  assert.deepEqual([remote.row.data],a.local().orders);
  assert.deepEqual(b.local(),prior);
  assert.equal(b.c.relOrderPendingSet().size,1);
 });
test('Uma única caixa e nova embalagem regressam ao dispositivo de origem com os preços preservados',async()=>{
 const {a,b,remote}=await pair(false);
 a.edit(2);assert.equal(await a.push(),true);assert.equal(await b.pull(),true);
 b.edit([{box:large,capacity:10,doses:doses(5,5)}]);
 assert.equal(await b.c.relationalSyncCore(),true,b.log.join(' '));
 assert.equal(await a.pull(),true);
 assert.equal(a.order().boxes,1);
 assert.equal(a.order().box,large);
 assert.equal(a.c.calcOrder(a.order()).total,22);
 assert.equal(a.c.calcOrder(a.order()).boxCost,1.9);
 assert.deepEqual(a.local().orders,[remote.row.data]);
 assert.deepEqual(a.local().orders,b.local().orders);
 assert.equal(a.c.WaxMeltCard.validate(a.order()).groups[0].total,10);
});
test('Não aceitar uma confirmação com a distribuição anterior, mesmo com as mesmas doses por aroma',async()=>{
 const {a,b,remote}=await pair();
 b.edit(2);
 remote.reply=clone(remote.row);
 assert.equal(await b.push(),false);
 assert.equal(b.c.relOrderPendingSet().size,1);
 delete remote.reply;
 assert.equal(await b.push(),true);
 assert.equal(await a.pull(),true);
 assert.deepEqual(a.local().orders,b.local().orders);
 assert.equal(remote.writes,2);
});
test('O início da produção noutro dispositivo bloqueia um envio antigo da distribuição',async()=>{
 const {a,b,remote}=await pair();
 b.edit(3);
 a.order().status='Em produção';a.order().productionStartedAt='2090-02-01T20:00:00Z';
 a.storage.set('local',JSON.stringify(a.c.db));a.c.relDetectChangedOrders();
 assert.equal(await a.push(),true);
 await assert.rejects(b.c.syncSingleOrderToCloud(b.order()),{code:'WAX_ORDER_CONFLICT'});
 assert.equal(b.c.relOrderPendingSet().size,1);
 assert.deepEqual([remote.row.data],a.local().orders);
});
test('Uma resposta JSONB com as chaves reordenadas permite abrir, editar e voltar a gravar',async()=>{
 const {a,b}=await pair();
 assert.equal(await a.pull(),true);
 assert.deepEqual(clone(a.order()),a.local().orders[0]);
 a.edit(2);
 assert.equal(await a.push(),true);
 assert.equal(await b.pull(),true);
 assert.deepEqual(a.local().orders,b.local().orders);
});
test('Associar caixas a um pedido com o identificador interno apenas na coluna da tabela',async()=>{
 const {remote}=await pair(false);
 delete remote.row.data._rid;
 const b=device(remote);
 assert.equal(await b.pull(),true);
 assert.equal(b.order()._rid,rid);
 b.edit(2);
 assert.equal(await b.push(),true,b.log.join(' '));
 assert.equal(remote.row.id,rid);
 assert.deepEqual(b.local().orders,[remote.row.data]);
});
test('A receção incremental de uma distribuição permite a edição seguinte',async()=>{
 const {a,b,remote}=await pair();
 a.edit(2);
 assert.equal(await a.push(),true);
 assert.equal(b.c.mergeRemoteRelationalRow('orders',clone(remote.row)),true);
 assert.deepEqual(b.local().orders,a.local().orders);
 b.edit(3);
 assert.equal(await b.push(),true,b.log.join(' '));
 assert.equal(await a.pull(),true);
 assert.deepEqual(a.local().orders,b.local().orders);
});
for(const event of ['UPDATE','DELETE'])test('A receção incremental preserva a edição em fila · '+event,async()=>{
 const {a,b,remote}=await pair();
 a.edit(2);b.edit(3);
 const prior=b.local().orders,base=b.storage.get('shadow');
 assert.equal(await a.push(),true);
 const row=event==='DELETE'?{id:rid}:clone(remote.row);
 assert.equal(b.c.mergeRemoteRelationalRow('orders',row,event),false);
 assert.deepEqual(b.local().orders,prior);
 assert.deepEqual(clone(b.c.db.orders),prior);
 assert.equal(b.storage.get('shadow'),base);
 assert.equal(b.c.relOrderPendingSet().size,1);
});
for(const path of ['fila','lote'])test('Separador antigo não substitui a edição do mesmo dispositivo antes do envio · '+path,async()=>{
 const {b,remote}=await pair();
 const old=device(remote,b.storage);
 b.edit(2);
 const current=b.local().orders;
 const ok=path==='fila'?await old.push():await old.c.relationalSyncCore();
 assert.equal(ok,false);
 assert.equal(old.c.relOrderPendingSet().size,1);
 assert.deepEqual(b.local().orders,current);
 assert.equal(remote.writes,1);
 assert.equal(await b.push(),true);
 assert.deepEqual([remote.row.data],current);
});

test('A receção incremental preserva outro pedido guardado noutro separador',async()=>{
 const {a,b,remote}=await pair();
 const o={id:'OUTRA',_rid:'R1',items:[],status:'Pedido',notes:'Gravada no outro separador'};
 const other=device(remote,b.storage);
 b.c.db.orders.push(o);
 b.storage.set('local',JSON.stringify(b.c.db));
 a.edit(2);
 assert.equal(await a.push(),true);
 other.c.mergeRemoteRelationalRow('orders',clone(remote.row));
 assert.deepEqual(b.local().orders.find(x=>x.id==='OUTRA'),o);
});
test('Não retroceder com a ordem dos eventos trocada',async()=>{
 const {a,b,remote}=await pair();
 const earlier=clone(remote.row);
 a.edit(2);assert.equal(await a.push(),true);
 const newer=clone(remote.row);
 assert.equal(b.c.mergeRemoteRelationalRow('orders',newer),true);
 b.c.mergeRemoteRelationalRow('orders',earlier);
 assert.deepEqual(b.local().orders,[remote.row.data]);
});

// Duas distribuições válidas com os mesmos totais por fragrância.
// A primeira já foi enviada. A segunda ainda está na fila do outro dispositivo.
async function conflict(){
 const f=await pair(),{a,b,remote}=f;
 a.edit(2);b.edit(3);
 assert.equal(await a.push(),true);
 assert.equal(await b.push(),false);
 assert.equal(remote.writes,2);
 assert.ok(b.c.relIsOrderPending(b.order()));
 return f;
}
function review(d){
 const {c}=d,order=d.order();
 c.orderDialog={open:true,aeOrderEditor:{order,valid:id=>id===order.id}};
 return c.WaxMeltOrderSave.review(order);
}
const pending=d=>[...d.c.relOrderPendingSet()].sort();
function snapshot(d){
 return {local:d.local(),memory:clone(d.c.db.orders),pending:pending(d),shadow:d.storage.get('shadow')};
}
async function refused(fn){
 await assert.rejects(async()=>fn(),err=>{
  assert.ok(!['TypeError','ReferenceError','AssertionError'].includes(err.name),err.stack);
  return true;
 });
}
function confirmed(d,expected){
 const {c}=d;
 assert.deepEqual(d.local().orders[0],expected);
 assert.deepEqual(clone(d.order()),expected);
 assert.equal(c.relIsOrderPending(d.order()),false);
 assert.equal(c.relOrderShadowMap()['rid:'+rid],c.relOrderFingerprint(expected));
 assert.equal(c.relOrderShadowMap()['id:'+orderId],c.relOrderFingerprint(expected));
 assert.equal(c.calcOrder(d.order()).total,22);
 assert.equal(c.calcOrder(d.order()).boxCost,1.5);
 assert.equal(c.orderWritesV1,0);
 c.WaxMeltCard.validate(d.order());
}
for(const side of ['local','remote'])test('Rever e escolher a distribuição · '+side,async()=>{
 const {a,b,remote}=await conflict();
 const local=b.local(),cloud=clone(remote.row),expected=side==='local'?local.orders[0]:cloud.data;
 const r=await review(b);
 assert.equal(r.same,false);
 assert.deepEqual(clone(r.local),clone(b.c.WaxMeltCard.validate(local.orders[0]).groups));
 assert.deepEqual(clone(r.remote),clone(b.c.WaxMeltCard.validate(cloud.data).groups));
 assert.equal(await r.choose(side),true);
 confirmed(b,expected);confirmed(device(remote,b.storage),expected);
 assert.deepEqual(b.local(),{...local,orders:[expected]});
 assert.deepEqual(remote.row.data,expected);
 assert.equal(remote.writes,side==='local'?3:2);
 if(side==='local'){
  const {body,filters}=remote.updates.at(-1);
  assert.deepEqual(Object.keys(body).sort(),['data','updated_at']);
  assert.equal(filters.updated_at,cloud.updated_at);
  assert.ok(Date.parse(body.updated_at)>Date.parse(cloud.updated_at));
 }else assert.deepEqual(remote.row,cloud);
 await refused(()=>r.choose(side==='local'?'remote':'local'));
 assert.equal(await a.pull(),true);
 assert.deepEqual(a.local().orders,[expected]);
 assert.equal(await b.push(),true,b.log.join(' '));
 assert.equal(remote.writes,side==='local'?3:2);
});
test('Rever e fechar sem escolher conserva os dados locais e a versão remota',async()=>{
 const {b,remote}=await conflict();
 const before=snapshot(b),cloud=clone(remote.row),r=await review(b);
 b.c.orderDialog.open=false;
 assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,cloud);
 await refused(()=>r.choose('local'));
 assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,cloud);
 const reopened=await review(device(remote,b.storage));
 assert.deepEqual(clone(reopened.local),clone(r.local));
 assert.deepEqual(clone(reopened.remote),clone(r.remote));
});
test('Um valor de escolha desconhecido não seleciona nenhuma cópia',async()=>{
 const {b,remote}=await conflict();
 const before=snapshot(b),cloud=clone(remote.row),r=await review(b);
 await refused(()=>r.choose('ambas'));
 assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,cloud);
});
test('Dois toques na confirmação não duplicam o envio',async()=>{
 const {b,remote}=await conflict(),r=await review(b),expected=b.local().orders[0];
 const results=await Promise.allSettled([r.choose('local'),r.choose('local')]);
 assert.equal(results.filter(x=>x.status==='fulfilled'&&x.value===true).length,1);
 assert.equal(remote.writes,3);confirmed(b,expected);
});
for(const phase of ['before','after'])test('Recuperar uma escolha após falha · '+phase,async()=>{
 const {b,remote}=await conflict(),r=await review(b),before=snapshot(b),expected=b.local().orders[0];
 remote.fail=phase;
 await refused(()=>r.choose('local'));
 assert.deepEqual(snapshot(b),before);assert.equal(b.c.orderWritesV1,0);
 assert.equal(remote.writes,phase==='after'?3:2);
 delete remote.fail;
 const restart=device(remote,b.storage),retry=await review(restart);
 assert.equal(retry.same,phase==='after');
 assert.equal(await retry.choose('local'),true);
 assert.equal(remote.writes,3);confirmed(restart,expected);
});
for(const side of ['local','remote'])test('A escolha mantém a fila e os dados de outra encomenda · '+side,async()=>{
 const {b,remote}=await conflict(),{c}=b;
 const other={id:'OUTRA',_rid:'R1',items:[],status:'Pedido',notes:'Outro pedido de ensaio'};
 c.db.orders.push(other);b.storage.set('local',JSON.stringify(c.db));
 c.relMarkOrderPending(other,true);c.relShadowRememberOrder(other);
 const previous=c.relOrderShadowMap()['rid:R1'];
 const r=await review(b);
 assert.equal(await r.choose(side),true);
 assert.deepEqual(pending(b),['rid:R1']);
 assert.equal(c.relOrderShadowMap()['rid:R1'],previous);
 assert.deepEqual(b.local().orders[1],other);
 assert.deepEqual(clone(c.db.orders[1]),other);
 assert.equal(b.storage.get('dirty'),'1');assert.equal(c.cloudMeta().dirty,true);
});
for(const [name,change] of [
 ['sem ligação',({b})=>b.c.navigator.onLine=false],
 ['leitura interrompida',({remote})=>remote.fail='read'],
 ['outra conta',({b})=>b.c.cloudUser={id:'outra'}],
 ['titular remoto diferente',({remote})=>remote.row.user_id='outra'],
 ['identificador da tabela diferente',({remote})=>remote.row.id='OUTRA'],
 ['identificador interno diferente',({remote})=>remote.row.data._rid='OUTRA'],
 ['referência pública diferente',({remote})=>remote.row.data.id='OUTRA'],
 ['pedido removido',({remote})=>delete remote.row],
 ['estado da tabela incoerente',({remote})=>remote.row.status='Pronta'],
 ['produção iniciada',({remote})=>remote.row.status=remote.row.data.status='Em produção'],
 ['pagamento entretanto recebido',({remote})=>remote.row.data.paid=5],
 ['preço do outro artigo alterado',({remote})=>remote.row.data.items[0].price++],
 ['custo guardado da caixa alterado',({remote})=>remote.row.data.boxCostSnapshot++],
 ['custo do artigo alterado',({remote})=>remote.row.data.items[1].cost++],
 ['composição remota incompleta',({remote})=>remote.row.data.thematicBoxes[0].waxMeltDosesV1.pop()]
])test('Impedir revisão insegura · '+name,async()=>{
 const f=await conflict(),{b,remote}=f;
 change(f);
 const before=snapshot(b),cloud=structuredClone(remote.row);
 await refused(()=>review(b));
 assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,cloud);
 assert.equal(remote.writes,2);
});
for(const [name,change] of [
 ['sem ligação',({b})=>b.c.navigator.onLine=false],
 ['conta alterada',({b})=>b.c.cloudUser={id:'outra'}],
 ['ficha substituída',({b})=>b.c.orderDialog.aeOrderEditor={...b.c.orderDialog.aeOrderEditor}],
 ['alteração na memória',({b})=>b.order().paid++],
 ['nova edição noutro separador',({b,remote})=>device(remote,b.storage).edit(4)],
 ['remoção remota',({remote})=>delete remote.row],
 ['outro pagamento',({remote})=>remote.row.data.paid=1],
 ['início da produção',({remote})=>remote.row.status=remote.row.data.status='Em produção'],
 ['terceira distribuição',async({a})=>{a.edit(4);assert.equal(await a.push(),true)}],
 ['estado operacional mais recente',({remote})=>remote.operational.revision++],
 ['embalagens insuficientes',({remote})=>remote.operational.data.stock[1].qty=1],
 ['capacidade reduzida',({remote})=>remote.operational.data.packaging[0].capacity=4],
 ['cera insuficiente',({remote})=>remote.operational.data.stock[3].qty=69],
 ['saldo de aroma insuficiente',({remote})=>remote.operational.data.settings.manualFragranceLibraryV1[0].movements[0].delta=2499]
])test('Mudança entre a leitura e a escolha · '+name,async()=>{
 for(const side of ['local','remote']){
  const f=await conflict(),{b,remote}=f,r=await review(b);
  await change(f);
  const before=snapshot(b),cloud=structuredClone(remote.row);
  await refused(()=>r.choose(side));
  assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,cloud);
 }
});
test('O estado operacional não permite escolher uma versão acima da capacidade ou do saldo',async()=>{
 for(const change of [db=>db.packaging[0].capacity=4,db=>db.stock[1].qty=1,db=>db.stock[3].qty=69,
  db=>db.settings.manualFragranceLibraryV1[0].movements[0].delta=2499]){
  const {b,remote}=await conflict();
  change(b.c.db);change(remote.operational.data);b.storage.set('local',JSON.stringify(b.c.db));
  const before=snapshot(b),cloud=clone(remote.row);
  await refused(async()=>{const r=await review(b);await r.choose('local')});
  assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,cloud);
 }
});
test('A escrita condicional não substitui uma terceira distribuição após a releitura',async()=>{
 const {a,b,remote}=await conflict(),r=await review(b),before=snapshot(b);
 remote.beforeWrite=async()=>{a.edit(4);assert.equal(await a.push(),true)};
 await refused(()=>r.choose('local'));
 assert.equal(remote.writes,3);assert.deepEqual([remote.row.data],a.local().orders);
 assert.deepEqual(snapshot(b),before);
});
test('Uma edição noutro separador durante o envio continua pendente',async()=>{
 const {b,remote}=await conflict(),r=await review(b),sent=b.local().orders[0];
 const other=device(remote,b.storage);
 remote.afterWrite=()=>other.edit(4);
 await refused(()=>r.choose('local'));
 assert.deepEqual(remote.row.data,sent);assert.equal(remote.writes,3);
 assert.deepEqual(clone(other.c.waxOrderBoxesV1(other.local().orders[0])),boxes(4));
 assert.ok(other.c.relIsOrderPending(other.order()));
});
test('Uma resposta tardia não confirma a composição depois de uma terceira edição',async()=>{
 const {a,b,remote}=await conflict(),r=await review(b),before=snapshot(b);
 remote.afterWrite=async()=>{
  assert.equal(await a.pull(),true);
  a.edit(4);assert.equal(await a.push(),true);
 };
 await refused(()=>r.choose('local'));
 assert.deepEqual([remote.row.data],a.local().orders);assert.equal(remote.writes,4);
 assert.deepEqual(snapshot(b),before);
});
test('Uma mudança de conta enquanto a primeira leitura decorre mantém a fila original',async()=>{
 const {b,remote}=await conflict(),before=snapshot(b);
 remote.afterRead=()=>b.c.cloudUser={id:'outra'};
 await refused(()=>review(b));
 assert.equal(remote.writes,2);assert.deepEqual(snapshot(b),before);
});
test('Uma atribuição diferente por aroma atualiza a reserva sem descontar stock físico',async()=>{
 const {a,b,remote}=await conflict();
 const revised=boxes(3);revised[1].doses=doses(4,1);
 b.edit(revised);
 const expected=b.local().orders[0],stock=b.local().stock;
 const r=await review(b);
 assert.equal(await r.choose('local'),true);
 assert.equal(await a.pull(),true);confirmed(b,expected);
 assert.deepEqual(a.local().orders,[expected]);
 assert.deepEqual(a.local().stock,stock);
 assert.deepEqual(clone([...a.c.FragranceLedger.fragranceCommitments(a.c.db,a.c.db.orders)]),[['a',3500],['b',1500]]);
 assert.equal(remote.writes,3);
});
test('Uma nova reserva noutro dispositivo impede alterar os totais por aroma sem revisão',async()=>{
 const {b,remote}=await conflict();
 const revised=boxes(3);revised[1].doses=doses(4,1);
 b.edit(revised);
 const r=await review(b),before=snapshot(b),other=clone(remote.row);
 other.id=other.data._rid='00000000-0000-4000-8000-000000000022';
 other.data.id='OUTRA-2090';
 remote.others=[other];
 await refused(()=>r.choose('local'));
 assert.equal(remote.writes,2);assert.deepEqual(snapshot(b),before);
});
for(const key of ['local','pending','shadow'])test('Falha ao guardar a versão escolhida · '+key,async()=>{
 for(const side of ['local','remote']){
  const {b,remote}=await conflict(),r=await review(b),before=snapshot(b);
  const write=b.c.localStorage.setItem;
  b.c.localStorage.setItem=(k,v)=>{if(k===key)throw Error('Espaço esgotado');write(k,v)};
  await refused(()=>r.choose(side));
  assert.deepEqual(snapshot(b),before);
  const restart=device(remote,b.storage),retry=await review(restart);
  assert.equal(await retry.choose(side),true);
  confirmed(restart,remote.row.data);
  assert.equal(remote.writes,side==='local'?3:2);
 }
});
for(const [action,run] of [
 ['receção forçada',c=>c.cloudPullNow(true)],
 ['revalidar conflito',c=>c.revalidateCloudConflictV19106()],
 ['manter o dispositivo inteiro',c=>c.cloudResolveConflict('local')],
 ['substituir pela Cloud',c=>c.cloudResolveConflict('remote')]
])test('Não começar outra operação antes de rever as duas composições · '+action,async()=>{
 const {b,remote}=await conflict();
 const before=snapshot(b),saved=clone(remote.row),notices=[];
 b.c.toast=message=>notices.push(message);
 b.c.pullOperationalCloudStateV139=b.c.pushOperationalCloudStateV139=()=>assert.fail('O estado operacional deve ser preservado');
 assert.equal(await run(b.c),false);
 assert.match(notices.join(' '),/Comparar caixas/);
 assert.deepEqual(snapshot(b),before);assert.deepEqual(remote.row,saved);
 assert.equal(remote.writes,2);
});
test('Uma gravação geral noutro separador não pode desfazer a escolha da Cloud',async()=>{
 const {b,remote}=await conflict(),other=device(remote,b.storage);
 const reviewNow=await review(b);
 await reviewNow.choose('remote');
 assert.throws(()=>other.c.WaxMeltOrderSave.checkStoredBoxes(other.local()),/noutro separador/);
 assert.doesNotThrow(()=>b.c.WaxMeltOrderSave.checkStoredBoxes(b.local()));
 assert.deepEqual(other.local().orders,[remote.row.data]);
 assert.equal(b.c.WaxMeltOrderSave.hasPending(),false);
});
test('A entrega tardia do evento anterior não desfaz a escolha local',async()=>{
 const {b,remote}=await conflict(),old=clone(remote.row);
 await (await review(b)).choose('local');
 assert.equal(b.c.mergeRemoteRelationalRow('orders',old),false);
 confirmed(b,remote.row.data);
});
test('A ordem da primeira dose de cada aroma não obriga a ler as outras encomendas',async()=>{
 const {b,remote}=await conflict();
 const inverse=['b','a'].map(id=>({box:pack,capacity:5,doses:[{id,qty:5}]}));
 b.edit(inverse);
 const expected=b.local().orders[0];
 assert.deepEqual(expected.items[1].fragranceSelectionV1.map(d=>d.id),['b','a']);
 b.c.relFetchAll=()=>assert.fail('O total reservado por aroma não mudou');
 const choice=await review(b);
 assert.equal(await choice.choose('local'),true);
 confirmed(b,expected);assert.deepEqual(remote.row.data,expected);
});

// A decisão confirma só esta encomenda. Os avisos seguintes não devem provocar
// um envio geral nem apagar um pedido ainda por confirmar.
async function nextDistribution(side='remote',prepare=()=>{}){
 const {a,b,remote}=await pair();
 b.c.setCloudMeta({remoteRevision:remote.operational.revision,verified:true});
 prepare(b);
 a.edit(2);b.edit(3);
 assert.equal(await a.push(),true);
 assert.equal(await b.push(),false);
 const r=await review(b);
 let calls=0;
 b.c.scheduleCloudPushV1860=b.c.scheduleRelationalSync=()=>calls++;
 await r.choose(side);
 const before=clone(remote.row);
 if(side==='local')assert.equal(a.c.mergeRemoteRelationalRow('orders',clone(remote.row)),true);
 a.edit(4);
 assert.equal(await a.push(),true);
 const row=clone(remote.row);
 const {c}=b;
 Object.assign(c,{cloudChannel:null,CLOUD_TABLE:'operacional',pendingProductEditsV19102:()=>({})});
 let dispatch;
 c.cloudClient.channel=()=>({
  on(type,options,cb){
   if(options.table==='orders'){
    assert.equal(options.filter,'user_id=eq.'+owner);
    dispatch=(next,eventType='UPDATE')=>cb({eventType,new:next,old:next});
   }
   return this;
  },
  subscribe(){return this}
 });
 vm.runInContext(source('subscribeCloud'),c);
 await c.subscribeCloud();
 assert.equal(typeof dispatch,'function');
 assert.equal(calls,0);
 return {b,remote,row,before,dispatch,calls:()=>calls};
}
for(const side of ['remote','local'])test('Receber uma redistribuição posterior sem enviar outras pendências · '+side,async()=>{
 const {b,remote,row,before,dispatch,calls}=await nextDistribution(side);
 const {c}=b;
 const dirty=b.storage.get('dirty');
 assert.equal(dirty,'1');
 dispatch(before);
 confirmed(b,before.data);
 dispatch(row);
 confirmed(b,remote.row.data);
 dispatch(before);
 confirmed(b,remote.row.data);
 assert.equal(c.cloudMeta().dirty,true);
 assert.equal(c.cloudMeta().verified,false);
 assert.equal(b.storage.get('dirty'),dirty);
 assert.equal(calls(),0);
});
test('Receção após revisão limitada à distribuição da mesma encomenda',async()=>{
 const {b,row,before,dispatch,calls}=await nextDistribution();
 const saved=snapshot(b);
 for(const change of [
  r=>r.user_id='outra-conta',r=>r.id='outra-linha',r=>r.data.id='outro-pedido',
  r=>r.data._rid='outra-linha',r=>r.status=r.data.status='Pedido',r=>r.total=50,
  r=>r.data.total=50,r=>r.data.notes='outra edição',r=>r.data.paid=10,
  r=>r.data.items[1].fragranceSelectionV1[0].qty++,
  r=>r.data.thematicBoxes[0].waxMeltDosesV1[0].qty++,
  r=>r.updated_at=before.updated_at,r=>r.updated_at='inválido'
 ]){
  const next=clone(row);change(next);dispatch(next);assert.deepEqual(snapshot(b),saved);
 }
 for(const type of ['INSERT','DELETE']){dispatch(row,type);assert.deepEqual(snapshot(b),saved)}
 assert.equal(calls(),0);
});
test('Sem exceção de receção se a edição começou com outras pendências',async()=>{
 const {b,row,dispatch,calls}=await nextDistribution('remote',d=>d.c.setCloudMeta({dirty:true}));
 const saved=snapshot(b);
 dispatch(row);
 assert.deepEqual(snapshot(b),saved);
 assert.equal(calls(),0);
});
test('Outra sessão, revisão, alteração local ou fila pendente preserva a cópia anterior',async()=>{
 for(const change of [
  c=>c.cloudUser={id:owner},c=>c.cloudClient={...c.cloudClient},c=>c.lockRevisionV1++,
  c=>c.setCloudMeta({baseRevision:2}),c=>c.setCloudMeta({remoteRevision:2}),
  c=>c.setCloudMeta({pendingOwnerV1:'outra-conta'}),c=>c.setCloudMeta({localChangedAt:'2090-10-10'}),
  c=>c.cloudBusy=true,c=>c.cloudPushPending=true,c=>c.cloudConflict={},
  c=>c.hasRestorePendingV12645=()=>true,c=>c.hasPendingProductEditsV19102=()=>true,
  (c,b)=>b.storage.set('pending','["id:OUTRA-2090"]'),(c,b)=>b.storage.set('shadow','{}'),
  (c,b)=>b.storage.set('local',JSON.stringify({...b.local(),cash:[{amount:10}]})),
  (c,b)=>{c.db.stock[0].qty++;b.storage.set('local',JSON.stringify(c.db))},
  (c,b)=>{c.db.products[0].name='Ficha diferente';b.storage.set('local',JSON.stringify(c.db))}
 ]){
  const {b,row,dispatch,calls}=await nextDistribution();
  change(b.c,b);
  const saved=snapshot(b);
  dispatch(row);
  assert.deepEqual(snapshot(b),saved);
  assert.equal(calls(),0);
 }
});
test('Não antecipar a receção sem prova da edição inicial',async()=>{
 for(const prepare of [
  d=>d.c.setCloudMeta({verified:false}),
  d=>d.c.setCloudMeta({remoteRevision:2})
 ]){
  const {b,row,dispatch,calls}=await nextDistribution('remote',prepare);
  const saved=snapshot(b);
  dispatch(row);
  assert.deepEqual(snapshot(b),saved);
  assert.equal(calls(),0);
 }
});

test('A edição continua a chegar com um arquivo local grande sem alterar os outros dados',async()=>{
 const archive='x'.repeat(530000);
 const {b,remote,row,dispatch,calls}=await nextDistribution('remote',d=>{
  d.c.db.archive=archive;d.storage.set('local',JSON.stringify(d.c.db));
 });
 dispatch(row);
 confirmed(b,remote.row.data);
 assert.equal(b.local().archive,archive);
 assert.equal(calls(),0);
});
