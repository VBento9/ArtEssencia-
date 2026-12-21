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
  db:{orders:[],clients:[],products:[],stock:[],productRecipes:{}},
  cloudConflict:null,cloudPushPending:false,cloudMeta:()=>meta,
  setCloudMeta:patch=>{meta={...meta,...patch}},
  hasPendingProductEditsV19102:()=>false,cloudApiDiagnostic:async()=>true,
  startCloudValidationNoticeV19129:noop,renderAprecoOrganizationV1761:noop,subscribeCloud:noop,
  receiveProductsV19107:noop,refreshVisualCatalogsFromCloudV1944:noop,
  publishPublicTechnicalProfilesV12815:noop,startEmailNotificationPollingV1710:noop,
  relIsOrderPending:()=>false,requireDistinctOrderRowsV1:noop,ensureClientsFromOrders:noop,renderAll:noop,
  relationalHydrateCore:async()=>{meta.verified=true;return true}
 });
 s.cloudClient.rpc=name=>{
  assert.equal(name,'artessencia_get_online_orders_v1');
  return {abortSignal:async()=>({data:[],error:null})};
 };
 vm.runInContext([
  part('function stableStringify(', 'function dataFingerprint('),
  part('async function hydrateOperationalCloudStartupV1755(', 'function cloudLocalChangedMsV1739('),
  part('async function cloudStartup(', 'function relUuid('),
  part('async function pullOnlineOrders(', 'async function relFetchAll('),
  part('function withSharedProductsV1(', 'async function relationalHydrateCore(')
 ].join('\n'),s);
 s.localStorage.setItem(s.KEY,JSON.stringify(s.db));
 return s;
}

test('o arranque confirma o stock anterior apenas depois do histórico válido',async()=>{
 const s=historyFixture();
 s.stockCheckV1(s.cloudUser).beforeWrite(3);
 let protectedDuringRead=false;
 s.cloudClient.rpc=()=>({abortSignal:async()=>{
  protectedDuringRead=s.aeStockReadPendingV1();
  return {data:[],error:null};
 }});
 assert.equal(await s.cloudStartup(),true);
 assert.equal(protectedDuringRead,true);
 assert.equal(s.aeStockReadPendingV1(),false);
});

test('histórico inválido mantém a venda local e permite retomar a leitura da mesma conta',async()=>{
 const s=historyFixture();
 s.db.orders.push({id:'ENS-1',source:'online_store'});
 const before=JSON.stringify(s.db);
 s.localStorage.setItem(s.KEY,before);
 s.stockCheckV1(s.cloudUser).beforeWrite(5);
 const ok=s.cloudClient.rpc;
 s.cloudClient.rpc=()=>({abortSignal:async()=>({data:null,error:null})});
 assert.equal(await s.cloudStartup(),false);
 assert.equal(s.localStorage.getItem(s.KEY),before);
 assert.equal(s.db.orders.length,1);
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.match(s.cloudValidationFailureV19131,/Histórico/);
 s.cloudClient.rpc=ok;
 assert.equal(await s.check(),true);
 assert.equal(s.aeStockReadPendingV1(),false);
 assert.equal(s.cloudValidationFailureV19131,'');
});

test('uma ligação substituída durante a consulta não pode alterar o histórico',async()=>{
 const s=historyFixture();
 s.db.orders.push({id:'ENS-2',source:'online_store'});
 s.localStorage.setItem(s.KEY,JSON.stringify(s.db));
 s.cloudClient.rpc=()=>({abortSignal:async()=>{s.cloudClient={};return {data:[],error:null}}});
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
  s.cloudClient.rpc=()=>({abortSignal:async()=>({data,error:null})});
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
 s.ensureOnlineOrderCostSnapshotV12644=()=>{};
 s.relClone=structuredClone;
 const data=[{id:'hist-1',data:{id:'ENS-6',created:'2026-01-15'}}];
 s.cloudClient.rpc=()=>({abortSignal:async()=>({data,error:null})});
 for(let attempt=0;attempt<2;attempt++){
  assert.equal(await s.pullOnlineOrders(false),true);
  assert.equal(s.db.orders.length,1);
  assert.deepEqual(JSON.parse(s.localStorage.getItem(s.KEY)).orders.map(o=>o.id),['ENS-6']);
 }
});
