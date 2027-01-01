const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('index.html','utf8');
const read=source.slice(source.indexOf('let cloudReadErrorV1='),source.indexOf('async function revalidateCloudConflictV19106'));
function setup(){
 const data=new Map();
 let seq=0;
 const s={
  localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
  window:{addEventListener(name,fn){this[name]=fn},dispatchEvent(){}},Event,CLOUD_META:'meta',uid:()=>String(++seq),
  cloudClient:{},cloudUser:{id:'A'},cloudValidationFailureV19131:'',cloudErrText:e=>e.message,
  cloudLogMsg:()=>{},renderCloudUI:()=>{},productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,
  cloudMeta:()=>({verified:true}),operationalLocalPendingV1949:()=>false,relOrderPendingSet:()=>new Set(),
  pullOperationalCloudStateV139:async(u,{verification})=>{verification.checked=true},
  relationalHydrateCore:async()=>true,pullOnlineOrders:async()=>true
 };
 vm.runInNewContext(read,s);
 s.check=()=>s.cloudPullNow(false,{verifyStock:true});
 s.fail=()=>s.noteCloudReadErrorV1(s.cloudUser,Error('Leitura interrompida'));
 return s;
}
test('a falha transitória só desaparece quando terminam todas as leituras',async()=>{
 const s=setup();s.fail();
 s.pullOnlineOrders=async()=>false;
 assert.equal(await s.check(),false);assert.equal(s.cloudValidationFailureV19131,'Leitura interrompida');
 s.pullOnlineOrders=async()=>true;
 assert.equal(await s.check(),true);assert.equal(s.cloudValidationFailureV19131,'');
});
test('a receção de stock não apaga uma falha de outra conta, ligação ou operação',async()=>{
 for(const change of [s=>s.cloudUser={id:'B'},s=>s.cloudClient={},s=>s.cloudValidationFailureV19131='Falha ao guardar']){
  const s=setup();s.fail();change(s);
  const original=s.cloudValidationFailureV19131;
  assert.equal(await s.check(),false);assert.equal(s.cloudValidationFailureV19131,original);
 }
});
test('a contagem não fica disponível com revisão incerta, conflito ou encomenda local por enviar',async()=>{
 for(const change of [s=>s.pullOperationalCloudStateV139=async()=>false,s=>s.operationalLocalPendingV1949=()=>true,
  s=>s.cloudMeta=()=>({verified:false}),s=>s.relOrderPendingSet=()=>new Set(['AE-002'])]){
  const s=setup();s.fail();change(s);
  assert.equal(await s.check(),false);assert.equal(s.cloudValidationFailureV19131,'Leitura interrompida');
 }
});
test('uma nova falha durante a retoma não fica escondida por uma resposta anterior',async()=>{
 const s=setup();s.fail();
 s.pullOnlineOrders=async()=>{s.fail();return true};
 assert.equal(await s.check(),false);
 assert.equal(s.cloudValidationFailureV19131,'Leitura interrompida');
});
test('a proteção de stock fica associada à conta e só a leitura mais recente a pode retirar',()=>{
 const s=setup(),a=s.cloudUser,first=s.stockCheckV1(a);
 first.beforeWrite(3);
 assert.equal(s.aeStockReadPendingV1(),true);
 s.cloudUser={id:'B'};
 assert.equal(s.aeStockReadPendingV1(),false);
 first.finish();
 s.cloudUser=a;
 assert.equal(s.aeStockReadPendingV1(),true);
 const second=s.stockCheckV1(a);
 second.beforeWrite(4);first.finish();
 assert.equal(s.aeStockReadPendingV1(),true);
 second.finish();
 assert.equal(s.aeStockReadPendingV1(),false);
});
test('a contagem incompleta persiste até receber também as vendas',async()=>{
 const s=setup();
 s.stockCheckV1(s.cloudUser).beforeWrite(3);
 s.relationalHydrateCore=async()=>false;
 assert.equal(await s.check(),false);assert.equal(s.aeStockReadPendingV1(),true);
 s.relationalHydrateCore=async()=>true;
 assert.equal(await s.check(),true);assert.equal(s.aeStockReadPendingV1(),false);
});
test('se não há espaço para a proteção, a leitura para antes de substituir o inventário',async()=>{
 const s=setup();let wrote=false;
 s.localStorage.setItem=()=>{throw Error('Sem espaço')};
 s.pullOperationalCloudStateV139=async(u,{verification})=>{verification.beforeWrite(4);wrote=true;verification.checked=true};
 assert.equal(await s.check(),false);assert.equal(wrote,false);
 assert.equal(s.cloudValidationFailureV19131,'Sem espaço');
});
test('a confirmação noutro separador não atualiza as vendas em memória neste separador',async()=>{
 const s=setup(),key=s.stockCheckKeyV1('A');
 s.stockCheckV1(s.cloudUser).beforeWrite(3);
 const old=s.stockCheckV1(s.cloudUser);
 s.localStorage.removeItem(key);s.window.storage({key,newValue:null});
 old.finish();
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.equal(await s.check(),true);assert.equal(s.aeStockReadPendingV1(),false);
 s.window.storage({key,newValue:'4'});s.window.storage({key,newValue:null});
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.equal(await s.check(),true);assert.equal(s.aeStockReadPendingV1(),false);
});

// A leitura do histórico pede a contagem exata. Sem esse pedido o serviço
// não devolve uma contagem, mesmo para uma lista vazia.
function historyRpc(rows){
 return (name,params,options)=>{
  assert.equal(name,'artessencia_get_online_orders_v1');
  return {abortSignal:async()=>{
   const data=typeof rows==='function'?rows():rows;
   return {data,count:options?.count==='exact'?data?.length:null,error:null};
  }};
 };
}
function historyFixture(){
 const s=setup(),noop=()=>{};
 function part(start,end){
  const i=source.indexOf(start),j=source.indexOf(end,i);
  assert.ok(i>=0&&j>i,start);
  return source.slice(i,j);
 }
 let meta={verified:true};
 Object.assign(s,{
  KEY:'data',REL_DIRTY:'dirty',AbortController,setTimeout,clearTimeout,
  db:{orders:[],clients:[],products:[],quotes:[],stock:[],productRecipes:{}},
  cloudConflict:null,cloudPushPending:false,cloudMeta:()=>meta,
  setCloudMeta:patch=>{meta={...meta,...patch}},
  hasPendingProductEditsV19102:()=>false,cloudApiDiagnostic:async()=>true,
  startCloudValidationNoticeV19129:noop,renderAprecoOrganizationV1761:noop,subscribeCloud:async()=>{},
  receiveProductsV19107:noop,refreshVisualCatalogsFromCloudV1944:noop,
  publishPublicTechnicalProfilesV12815:noop,startEmailNotificationPollingV1710:noop,
  ensureClientsFromOrders:noop,renderAll:noop,ensureOnlineOrderCostSnapshotV12644:noop,
  REL_TABLES:{clients:'clients',orders:'orders',quotes:'quotes'},REL_MIGRATED:'migrated',
  inputs:{clients:[],orders:[],quotes:[]},relFetchAll:async table=>s.inputs[table],
  readProductRowsV19231:async()=>[],fetchQuoteDeletionIdsV19189:async()=>new Set(),
  cloudLocalChangedMsV1739:()=>0,cloudBusy:false,cloudPushRunning:false,relShadowRememberOrders:noop,
  quoteDeletionFilterV19189:a=>a,relClone:structuredClone,relOrderShadowMap:()=>({}),
  todayISO:()=> '2026-01-01',save:x=>s.localStorage.setItem(s.KEY,JSON.stringify(x||s.db)),
  stored:()=>JSON.parse(s.localStorage.getItem(s.KEY))
 });
 s.cloudClient.rpc=historyRpc([]);
 vm.runInContext([
  part('function stableStringify(', 'function dataFingerprint('),
  part('async function hydrateOperationalCloudStartupV1755(', 'function cloudLocalChangedMsV1739('),
  part('async function cloudStartup(', 'function relUuid('),
  part('async function pullOnlineOrders(', 'async function relFetchAll('),
  part('function relIsOrderPending(', 'function relShadowRememberOrders('),
  part('function orderNumberConflictV1(', 'async function bindOrderRidFromCloud('),
  part('function withSharedProductsV1(', "document.addEventListener('input',e=>{"),
  part('function operationalLocalPendingV1949(', 'function applyOperationalCloudRowSafelyV1949('),
  part('async function reconcilePromoOrderBeforeWriteV1(', 'async function syncOrderBusinessStateV1757('),
  part('async function trySafeOperationalRebaseV19102(', 'async function recoverStaleCloudConflictV19103(')
 ].join('\n'),s);
 s.localStorage.setItem(s.KEY,JSON.stringify(s.db));
 return s;
}

test('o arranque confirma o stock anterior apenas depois do histórico válido',async()=>{
 const s=historyFixture();
 s.stockCheckV1(s.cloudUser).beforeWrite(3);
 let protectedDuringRead=false;
 s.cloudClient.rpc=historyRpc(()=>{
  protectedDuringRead=s.aeStockReadPendingV1();
  return [];
 });
 assert.equal(await s.cloudStartup(),true);
 assert.equal(protectedDuringRead,true);
 assert.equal(s.aeStockReadPendingV1(),false);
});

test('a receção relacional seguida de histórico inválido mantém a venda local e permite retomar a leitura da mesma conta',async()=>{
 const s=historyFixture();
 s.db.orders.push({id:'ENS-1',source:'online_store'});
 const before=JSON.stringify(s.db);
 s.localStorage.setItem(s.KEY,before);
 s.stockCheckV1(s.cloudUser).beforeWrite(5);
 s.cloudClient.rpc=historyRpc(null);
 assert.equal(await s.cloudStartup(),false);
 assert.equal(s.localStorage.getItem(s.KEY),before);
 assert.equal(s.db.orders.length,1);
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.match(s.cloudValidationFailureV19131,/Histórico/);
 // Uma lista vazia não comprova a venda já guardada.
 s.cloudClient.rpc=historyRpc([]);
 assert.equal(await s.check(),false);
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.equal(s.localStorage.getItem(s.KEY),before);
 s.cloudClient.rpc=historyRpc([{id:'ens1',data:{id:'ENS-1',source:'online_store'}}]);
 assert.equal(await s.check(),true);
 assert.deepEqual(s.stored().orders.map(o=>o.id),['ENS-1']);
 assert.equal(s.aeStockReadPendingV1(),false);
 assert.equal(s.cloudValidationFailureV19131,'');
});

test('uma ligação substituída durante a consulta não pode alterar o histórico',async()=>{
 const s=historyFixture();
 s.db.orders.push({id:'ENS-2',source:'online_store'});
 s.localStorage.setItem(s.KEY,JSON.stringify(s.db));
 s.cloudClient.rpc=historyRpc(()=>{s.cloudClient={};return []});
 assert.equal(await s.pullOnlineOrders(false),false);
 assert.equal(s.db.orders.length,1);
 assert.equal(JSON.parse(s.localStorage.getItem(s.KEY)).orders.length,1);
});

test('a leitura de vendas num separador antigo conserva a ficha, a receita e o stock já guardados',async()=>{
 const s=historyFixture();
 const shared={...s.db,products:[{code:'ENS-A'}],productRecipes:{'ENS-A':[{material:'Cera',qty:25}]},
  stock:[{name:'Cera',qty:80}],cash:[{id:'ENS-C'}]};
 s.localStorage.setItem(s.KEY,JSON.stringify(shared));
 assert.equal(await s.pullOnlineOrders(false),true);
 assert.deepEqual(JSON.parse(s.localStorage.getItem(s.KEY)),shared);
});

test('uma venda sem identificador ou repetida não pode substituir o histórico nem validar o stock',async()=>{
 for(const data of [[{}],[{id:' '}],[{id:'H1',data:[]}],[{id:'H1'},{id:'H1'}],
                   [{id:'H1',data:{id:'N1'}},{id:'H2',data:{id:'N1'}}]]){
  const s=historyFixture();
  s.db.orders.push({id:'ENS-3',_rid:'ens3',source:'online_store'});
  const before=JSON.stringify(s.db);
  s.localStorage.setItem(s.KEY,before);
  s.stockCheckV1(s.cloudUser).beforeWrite(6);
  s.cloudClient.rpc=historyRpc(data);
  assert.equal(await s.cloudStartup(),false);
  assert.equal(s.localStorage.getItem(s.KEY),before);
  assert.equal(JSON.stringify(s.db),before);
  assert.equal(s.aeStockReadPendingV1(),true);
 }
});

test('histórico adiado se falta uma encomenda local ou a edição pendente vem de outra janela',async()=>{
 for(const kind of ['nova','alterada','cliente']){
  const s=historyFixture();
  s.db.orders=[{id:'ENS-4',note:'antes'}];
  const shared=structuredClone(s.db);
  if(kind==='nova')shared.orders.push({id:'ENS-5'});
  if(kind==='cliente')shared.clients.push({id:'C-1'});
  if(kind==='alterada'){
   s.relOrderPendingSet=()=>new Set(['id:ENS-4']);
   shared.orders[0].note='depois';
  }
  const before=JSON.stringify(shared);
  s.localStorage.setItem(s.KEY,before);
  assert.equal(await s.pullOnlineOrders(false),false);
  assert.equal(s.localStorage.getItem(s.KEY),before);
 }
});

test('uma venda válida reconciliada duas vezes conserva uma única cópia',async()=>{
 const s=historyFixture();
 const data=[{id:'hist-1',data:{id:'ENS-6',created:'2026-01-15'}}];
 s.cloudClient.rpc=historyRpc(data);
 for(let attempt=0;attempt<2;attempt++){
  assert.equal(await s.pullOnlineOrders(false),true);
  assert.equal(s.db.orders.length,1);
  assert.deepEqual(JSON.parse(s.localStorage.getItem(s.KEY)).orders.map(o=>o.id),['ENS-6']);
 }
});

test('uma atualização de clientes não substitui stock ou receitas guardados por outro separador',async()=>{
 const s=historyFixture();
 s.inputs.clients.push({id:'c1',data:{id:'cli-1',name:'Ensaio'}});
 const latest={...s.db,stock:[{name:'A',qty:99}],productRecipes:{F:[{qty:5}]},cash:[{id:'X'}]};
 s.save(latest);
 assert.equal(await s.cloudStartup(),true);
 assert.equal(s.stored().clients.length,1);
 for(const key of ['stock','productRecipes','cash'])assert.deepEqual(s.stored()[key],latest[key]);
});

test('a leitura do histórico não repõe a nota antiga numa encomenda com o mesmo identificador',async()=>{
 const s=historyFixture();
 s.db.orders=[{id:'E-1',notes:'antiga'}];
 s.save({...s.db,orders:[{id:'E-1',notes:'atual'}]});
 assert.equal(await s.pullOnlineOrders(false),false);
 assert.equal(s.stored().orders[0].notes,'atual');
});

test('depois de confirmada a edição concorrente, é possível validar o histórico sem forçar a Cloud',async()=>{
 const s=historyFixture(),ok=s.cloudClient.rpc;
 s.stockCheckV1(s.cloudUser).beforeWrite(8);
 s.cloudClient.rpc=historyRpc(()=>{
  const latest=s.stored();
  latest.products.push({code:'F-1'});
  latest.productRecipes['F-1']=[];
  s.save(latest);
  s.setCloudMeta({dirty:true});
  return [];
 });
 assert.equal(await s.cloudStartup(),false);
 assert.equal(s.aeStockReadPendingV1(),true);
 s.setCloudMeta({dirty:false,verified:true});
 s.cloudClient.rpc=ok;
 assert.equal(await s.check(),true);
 assert.equal(s.aeStockReadPendingV1(),false);
 assert.equal(s.stored().products[0].code,'F-1');
 assert.deepEqual(s.stored().productRecipes,{'F-1':[]});
});

test('a confirmação de uma encomenda conserva a edição de produto ainda em fila noutro separador',async()=>{
 const s=historyFixture(),noop=()=>{};
 const order={id:'EN-1',_rid:'r-1',source:'direct_sale'};
 s.db.orders.push(order);
 s.db.products=[{code:'F-2',price:4}];
 s.save();
 Object.assign(s,{navigator:{onLine:true},bindOrderRidFromCloud:noop,calcOrder:()=>({total:2}),
  relDate:String,relDue:String,relOrderFingerprint:JSON.stringify,relShadowRememberOrder:noop,relClearOrderPending:noop});
 s.cloudClient.from=table=>({async upsert(){
  assert.equal(table,'orders');
  const latest=s.stored();
  latest.products[0].price=9;
  latest.productRecipes['F-2']=[{qty:3}];
  s.save(latest);
  s.localStorage.setItem('pending',JSON.stringify({'F-2':{storedDraftV1:true}}));
  return {error:null};
 }});
 assert.equal(await s.syncSingleOrderToCloud(order),true);
 assert.equal(s.stored().products[0].price,9);
 assert.deepEqual(s.stored().productRecipes['F-2'],[{qty:3}]);
 assert.ok(s.localStorage.getItem('pending'));
});

test('a mudança de revisão operacional preserva o rascunho de outra janela',async()=>{
 const s=historyFixture();
 s.db.products=[{code:'F-3',price:4}];
 s.save({...s.db,products:[{code:'F-3',price:9}]});
 Object.assign(s,{CLOUD_OPERATIONAL_KEYS_V139:['stock'],operationalCloudSnapshotV139:()=>({stock:[]}),
  operationalCloudRowSnapshotV1858:row=>row.data,readShadowV19245:()=>({revision:1,data:{stock:[]}}),
  assertManualFragranceHistoryV1:()=>{},saveConfirmedShadow:()=>{}});
 assert.equal(await s.trySafeOperationalRebaseV19102({revision:2,data:{stock:[]}},1),true);
 assert.equal(s.stored().products[0].price,9);
});

test('uma falha de armazenamento durante a receção do histórico mantém memória e cópia persistente',async()=>{
 const s=historyFixture();
 s.db.orders.push({id:'ENS-7',_rid:'ens7',source:'online_store'});
 s.save();
 const before=s.stored();
 s.cloudClient.rpc=historyRpc([{id:'ens7',data:{id:'ENS-7',source:'online_store'}}]);
 let writes=0;
 s.localStorage.setItem=()=>{writes++;throw Error('Sem espaço')};
 assert.equal(await s.pullOnlineOrders(false),false);
 assert.equal(writes,1);
 assert.deepEqual(s.stored(),before);
 assert.deepEqual(s.db.orders,before.orders);
});

test('a confirmação em voo não apaga uma nota mais recente nem retira a encomenda da fila',async()=>{
 const s=historyFixture(),noop=()=>{};
 const order={id:'EN-2',_rid:'r-2',source:'direct_sale',notes:'antiga'};
 s.db.orders.push(order);
 s.save();
 let cleared=false;
 Object.assign(s,{navigator:{onLine:true},bindOrderRidFromCloud:noop,calcOrder:()=>({total:2}),
  relDate:String,relDue:String,relOrderFingerprint:JSON.stringify,relShadowRememberOrder:noop,
  relClearOrderPending:()=>{cleared=true}});
 s.cloudClient.from=()=>({async upsert(){
  const latest=s.stored();
  latest.orders[0].notes='mais recente';
  s.save(latest);
  return {error:null};
 }});
 await assert.rejects(s.syncSingleOrderToCloud(order),/outro separador/);
 assert.equal(s.stored().orders[0].notes,'mais recente');
 assert.equal(cleared,false);
});

test('uma interrupção operacional no arranque retoma a leitura e a subscrição uma única vez',async()=>{
 const s=historyFixture(),normal=s.pullOperationalCloudStateV139;
 s.stockCheckV1(s.cloudUser).beforeWrite(9);
 let subscriptions=0;
 s.cloudChannel=null;
 s.subscribeCloud=async()=>{subscriptions++;s.cloudChannel={}};
 s.pullOperationalCloudStateV139=async()=>{throw Error('Leitura de stock interrompida')};
 assert.equal(await s.cloudStartup(),false);
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.equal(subscriptions,0);
 s.pullOperationalCloudStateV139=normal;
 assert.equal(await s.check(),true);
 assert.equal(await s.check(),true);
 assert.equal(subscriptions,1);
 assert.equal(s.cloudValidationFailureV19131,'');
 assert.equal(s.aeStockReadPendingV1(),false);
});

test('uma resposta relacional de uma ligação substituída não chega ao armazenamento partilhado',async()=>{
 const s=historyFixture();
 s.inputs.clients.push({id:'c02',data:{name:'Amostra de ensaio'}});
 const before=s.stored();
 s.readProductRowsV19231=async()=>{s.cloudClient={};return []};
 assert.equal(await s.relationalHydrateCore(true),false);
 assert.deepEqual(s.stored(),before);
 assert.equal(s.db.clients.length,0);
});
test('um histórico sem contagem exata ou incompleto mantém a disponibilidade por confirmar',async()=>{
 for(const count of [undefined,null,0,2]){
  const s=historyFixture();
  const data=[{id:'hist-8',data:{id:'ENS-8',created:'2026-01-15'}}];
  s.stockCheckV1(s.cloudUser).beforeWrite(9);
  const before=s.localStorage.getItem(s.KEY);
  const log=[];s.cloudLogMsg=message=>log.push(message);
  s.cloudClient.rpc=()=>({abortSignal:async()=>({data,count,error:null})});
  assert.equal(await s.check(),false);
  assert.match(s.cloudValidationFailureV19131,/Histórico de vendas por confirmar/);
  assert.match(log.join(' '),/incompleta ou sem contagem/);
  assert.equal(s.aeStockReadPendingV1(),true);
  assert.equal(s.localStorage.getItem(s.KEY),before);
  s.cloudClient.rpc=historyRpc(data);
  assert.equal(await s.check(),true);
  assert.equal(s.aeStockReadPendingV1(),false);
  assert.deepEqual(s.stored().orders.map(o=>o.id),['ENS-8']);
 }
});
