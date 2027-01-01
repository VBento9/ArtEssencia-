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
  'validateCloudRevisionBeforePushV1860','cloudPushNow'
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
 const state={writes:0};
 function from(table){
  assert.ok(['orders','clients','quotes'].includes(table));
  const tests=[];
  let mode='read',input,columns='*',single=false;
  async function run(){
   if(table!=='orders')return {data:[],count:0,error:null};
   const write=mode!=='read';
   if(write&&state.beforeWrite){const f=state.beforeWrite;delete state.beforeWrite;await f()}
   if(write&&state.fail==='before')return {error:Error('Sem ligação')};
   let rows=state.row&&tests.every(fn=>fn(state.row))?[state.row]:[];
   if(write&&(mode!=='update'||rows.length)){
    const row=clone(Array.isArray(input)?input[0]:input);
    assert.equal(row.user_id,owner);assert.equal(row.id,rid);
    if(mode==='insert'&&state.row)return {error:{code:'23505',message:'Referência repetida'}};
    state.row=jsonb({...state.row,...row,updated_at:'2090-03-01T10:00:0'+(++state.writes)+'Z'});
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
   return {data:single?data[0]??null:data,count:data.length,error:null};
  }
  return {
   select(c){columns=c;return this},
   eq(k,v){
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
