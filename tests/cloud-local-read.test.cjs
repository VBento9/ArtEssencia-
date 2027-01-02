'use strict';
// Verifica com as rotinas reais de arranque, reconciliação, histórico e aviso.
// O armazenamento, as respostas de rede e a árvore do aviso são locais.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),{test}=require('node:test');
const html=fs.readFileSync(process.env.AE_SYNC_FIXTURE||path.resolve(__dirname,'../index.html'),'utf8');
const parts=[
 ["function cloudPresentationV1(m){", "function renderCloudUI(){"],
 ["function cloudErrText(e){", "async function cloudApiDiagnostic("],
 ["function operationalLocalPendingV1949(){", "function finalizeCloudCleanV1739("],
 ["let cloudReadErrorV1=null;", "async function revalidateCloudConflictV19106("],
 ["async function receiveCloudForegroundV19231(){", "document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleCloudForegroundV19231()"],
 ["async function cloudStartup(){", "function relUuid("],
 ["function orderNumberConflictV1(", "function requireOrderIdentityV1("],
 ["function requireDistinctOrderRowsV1(", "async function bindOrderRidFromCloud("],
 ["async function relationalHydrateCore(", "document.addEventListener('input',e=>"],
 ["async function pullOnlineOrders(", "async function relFetchAll("],
 ["function stableStringify(", "// Backoffice-only production transaction"],
 ["function relOrderPendingSet(", "function relSaveOrderPending("],
 ["function pendingProductEditsV19102(", "// Evitar que uma gravação noutro separador"],
 ["function withSharedProductsV1(", "async function relationalHydrateCore("],
 ["function relClone(", "function manualOrderNumber("]
];
const source=parts.map(([first,after])=>{
 const a=html.indexOf(first), b=html.indexOf(after,a+1);
 assert.ok(a>=0&&b>a,first);
 return html.slice(a,b);
}).join('\n');
function fixture(){
 const cache=new Map(),storage={
  getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,String(v)),removeItem:k=>cache.delete(k)
 };
 const notice={dataset:{},classList:{contains:()=>false},
  replaceChildren(t){this.firstChild=t;this.button=null},
  querySelector:q=>q==='button'?notice.button:null,append:(space,b)=>{notice.button=b}};
 const win={addEventListener(){},dispatchEvent(){},document:{
  getElementById:id=>id==='syncNoticeV1'?notice:null,querySelector:()=>null,
  createElement:()=>({}),createTextNode:nodeValue=>({nodeValue})
 }};
 const db={clients:[],orders:[],products:[],quotes:[],stock:[],productionRuns:[]};
 const m={verified:false},log=[],calls=[];
 storage.setItem('data',JSON.stringify(db));
 const f={window:win,Event,document:win.document,localStorage:storage,navigator:{onLine:true},
  cloudClient:{},cloudUser:{id:'test'},unlocked:true,cloudMeta:()=>m,setCloudMeta:p=>Object.assign(m,p),
  CLOUD_META:'test',REL_DIRTY:'dirty',KEY:'data',REL_ORDER_PENDING:'orders',PRODUCT_PENDING_V19102:'products',
  localSaveFailedV1926:false,cloudBusy:false,cloudHydrating:false,cloudApplying:false,cloudForegroundRunningV19231:false,
  cloudStartupDone:false,cloudPushRunning:false,cloudPushPending:false,cloudConflict:null,
  cloudValidationFailureV19131:'',cloudValidationStageV19131:'',cloudValidationStartedV19129:0,cloudChannel:null,
  cloudLogMsg:x=>log.push(x),startCloudValidationNoticeV19129(){},cloudApiDiagnostic:async()=>true,
  productSyncBusyV19104:false,orderWritesV1:0,sendFailureV1:'',operationalFailureV1:'',db,
  productionPendingV1926:()=>false,productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,
  localAccountMismatchV1:()=>false,uid:()=>String(calls.length),

  AbortController,setTimeout,clearTimeout,REL_MIGRATED:'migrated',
  REL_TABLES:{orders:'orders',quotes:'quotes',clients:'clients'},
  relFetchAll:async table=>{calls.push(table);return []},
  fetchQuoteDeletionIdsV19189:async()=>new Set(),readProductRowsV19231:async()=>[],
  relOrderShadowMap:()=>({}),relShadowRememberOrders(){},relIsOrderPending:()=>false,
  quoteDeletionFilterV19189:rows=>rows,
  ensureClientsFromOrders(){},renderAll(){},toast(){},subscribeCloud:async()=>calls.push('subscribe'),
  operationalReadV19248:null,confirmedForegroundV19248:()=>null,saveConfirmedShadow(){},
  mergeOperationalCloudSnapshotV139:state=>{f.db.stock=state.stock;return true},
  fetchCloudRowAuthoritative:async(u,opts)=>{
   calls.push('stock');
   return {user_id:u.id,device_id:'ensaio',revision:17,updated_at:'2026-01-01',data:{stock:[]}};
  },
  confirm:()=>assert.fail('Tentativa de forçar o carregamento'),
  scheduleCloudPushV1860:()=>assert.fail('Envio inesperado')
 };
 f.cloudClient.rpc=(name,args,options)=>{
  assert.equal(name,'artessencia_get_online_orders_v1');
  return {abortSignal:async()=>{calls.push('history');f.onHistory?.();return {data:[],error:null,count:options?.count==='exact'?0:null,status:200}}};
 };
 f.renderCloudUI=()=>f.renderSyncNoticesV1(f.cloudPresentationV1(m));
 vm.createContext(f);
 vm.runInContext(source,f);
 return Object.assign(f,{log,calls,m,notice});
}
// Outra janela terminou uma leitura e atualizou a cópia partilhada sem edições pendentes.
function otherTab(f){
 f.readProductRowsV19231=async()=>{
  f.localStorage.setItem('data',JSON.stringify({...f.db,products:[{code:'FICT-01',name:'Amostra de ensaio'}]}));
  f.readProductRowsV19231=async()=>[{id:'fake',data:{code:'FICT-01',name:'Amostra de ensaio'}}];
  return [];
 };
}
test('Janela concorrente durante a consulta das fichas permite uma nova leitura manual',async()=>{
 const f=fixture();otherTab(f);
 assert.equal(await f.cloudStartup(),false);
 assert.ok(f.aeStockReadPendingV1());assert.equal(f.m.verified,false);
 assert.equal(f.calls.includes('history'),false);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).products.length,1);
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados',JSON.stringify([f.notice.firstChild.nodeValue,...f.log]));
 assert.equal(await f.notice.button.onclick(),true,JSON.stringify(f.log));
 assert.equal(f.aeStockReadPendingV1(),false);
 assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
 assert.equal(f.db.products[0].code,'FICT-01');
 assert.deepEqual(f.calls.slice(-6),['stock','clients','orders','quotes','history','subscribe']);
});
test('HTTP 200 com uma alteração concorrente no histórico preserva a cópia local',async()=>{
 const f=fixture();
 f.onHistory=()=>f.localStorage.setItem('data',JSON.stringify({...f.db,stock:[{name:'Material de ensaio',qty:7}]}));
 assert.equal(await f.cloudStartup(),false);
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados',JSON.stringify(f.log));
 assert.match(f.log.join(' '),/histórico adiada/);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).stock[0].qty,7);
 assert.equal(f.aeStockReadPendingV1(),true);
});
test('A interrupção não oferece releitura se entretanto houver pendências',async t=>{
 const blockers={
  'edição local':f=>f.m.dirty=true,
  'conflito':f=>f.m.conflict=true,
  'fila de fichas':f=>f.localStorage.setItem('dirty','1'),
  'encomenda pendente':f=>f.relOrderPendingSet=()=>new Set(['ensaio']),
  'produto pendente':f=>f.hasPendingProductEditsV19102=()=>true,
  'falha local':f=>f.localSaveFailedV1926=true,
  'outra sessão':f=>f.cloudClient={},
  'outra conta':f=>f.cloudUser={id:'outra'},
  'restauro':f=>f.hasRestorePendingV12645=()=>true,
  'operação de produção':f=>f.productionBlockedV1926=()=>true
 };
 for(const [name,block] of Object.entries(blockers))await t.test(name,async()=>{
  const f=fixture();otherTab(f);
  const load=f.readProductRowsV19231;
  f.readProductRowsV19231=async()=>{const rows=await load();block(f);return rows};
  assert.equal(await f.cloudStartup(),false);
  assert.notEqual(f.notice.button?.textContent,'Voltar a receber dados');
  assert.equal(f.canRepeatReadV1(),false);
  assert.ok(f.localStorage.getItem('test.stock-read.test'));
  assert.equal(JSON.parse(f.localStorage.getItem('data')).products.length,1);
  assert.equal(f.calls.includes('history'),false);
 });
});
test('Uma edição entre o aviso e o toque impede a leitura e conserva o produto',async()=>{
 const f=fixture();otherTab(f);await f.cloudStartup();
 const b=f.notice.button;
 assert.equal(b?.textContent,'Voltar a receber dados');
 const before=f.localStorage.getItem('data');
 f.calls.length=0;f.m.dirty=true;
 assert.equal(await b.onclick(),false);
 assert.deepEqual(f.calls,[]);
 assert.equal(f.localStorage.getItem('data'),before);
 assert.ok(f.aeStockReadPendingV1());
});
test('Interrupção numa atualização normal não cria um erro de arranque',async()=>{
 const f=fixture();otherTab(f);f.cloudStartupDone=true;
 assert.equal(await f.relationalHydrateCore(false),false);
 assert.equal(f.cloudValidationFailureV19131,'');
 assert.equal(f.canRepeatReadV1(),false);
});
test('Dois separadores a alterar a cópia novamente mantêm o bloqueio até à leitura estável',async()=>{
 const f=fixture();otherTab(f);await f.cloudStartup();
 const read=f.readProductRowsV19231;
 f.readProductRowsV19231=async()=>{
  f.localStorage.setItem('data',JSON.stringify({...f.db,products:[{code:'FICT-02'}]}));
  f.readProductRowsV19231=read;
  return [];
 };
 assert.equal(await f.notice.button.onclick(),false);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).products[0].code,'FICT-02');
 assert.ok(f.aeStockReadPendingV1());
 assert.equal(await f.notice.button.onclick(),true);
 assert.equal(f.aeStockReadPendingV1(),false);
 assert.ok(f.db.products.some(p=>p.code==='FICT-02'));
});
test('A fila partilhada tem de ser legível e vazia, inclusive ao tocar no botão',async t=>{
 for(const [key,value] of [['products','{'],['orders','['],['orders','{}'],['products','[]']]){
  await t.test(key+' = '+value,async()=>{
   const f=fixture();otherTab(f);await f.cloudStartup();
   const b=f.notice.button;
   assert.equal(b?.textContent,'Voltar a receber dados');
   f.localStorage.setItem(key,value);f.calls.length=0;f.renderCloudUI();
   assert.equal(f.canRepeatReadV1(),false);
   assert.equal(f.notice.button,null);
   assert.equal(await b.onclick(),false);
   assert.deepEqual(f.calls,[]);
   assert.equal(f.localStorage.getItem(key),value);
   assert.ok(f.aeStockReadPendingV1());
  });
 }
});

// No regresso à aplicação o aviso é desenhado antes de terminar a leitura automática.
function foreground(){
 const f=fixture();
 f.cloudStartupDone=true;f.document.visibilityState='visible';f.cloudForegroundAgainV19231=false;
 f.cloudChannel={};f.cloudCfg=()=>({});
 const stateBox={};
 const get=f.document.getElementById;
 f.document.getElementById=id=>id==='cloudStateBox'?stateBox:get(id);
 f.renderCloudUI=()=>f.renderCloudUICore(f.cloudPresentationV1(f.m));
 f.stateBox=stateBox;
 f.receiveProductsV19107=async()=>true;
 f.refreshVisualCatalogsFromCloudV1944=async()=>true;
 f.setTimeout=(fn,ms)=>ms===900?0:setTimeout(fn,ms);
 return f;
}
for(const stage of ['stock','histórico','alteração durante o histórico']){
 test('Regresso à aplicação · releitura manual depois de interrupção em '+stage,async()=>{
  const f=foreground();
  const fetchStock=f.fetchCloudRowAuthoritative;
  if(stage==='stock')f.fetchCloudRowAuthoritative=async()=>{f.calls.push('stock');throw Error('Leitura de ensaio indisponível')};
  else f.onHistory=()=>{
   if(stage==='histórico')throw Error('Histórico de ensaio indisponível');
   f.localStorage.setItem('data',JSON.stringify({...f.db,stock:[{name:'Material de ensaio',qty:7}]}));
  };
  let during;
  f.refreshVisualCatalogsFromCloudV1944=async()=>{
   during={safe:f.canRepeatReadV1(),button:!!f.notice.button};
  };
  await f.receiveCloudForegroundV19231();
  assert.deepEqual(during,{safe:false,button:false});
  assert.ok(f.canRepeatReadV1());
  assert.equal(f.calls.filter(c=>c==='stock').length,1);
  assert.equal(f.calls.includes('subscribe'),false);
  if(stage!=='stock')assert.ok(f.aeStockReadPendingV1());
  if(stage.startsWith('alteração'))assert.equal(JSON.parse(f.localStorage.getItem('data')).stock[0].qty,7);
  assert.equal(f.notice.button?.textContent,'Voltar a receber dados',f.notice.firstChild?.nodeValue);
  if(stage!=='stock'){
   assert.match(f.notice.firstChild.nodeValue,/Leitura interrompida/);
   assert.match(f.stateBox.textContent,/Leitura interrompida/);
  }
  if(stage.startsWith('alteração'))return;
  f.fetchCloudRowAuthoritative=fetchStock;f.onHistory=null;f.calls.length=0;
  assert.equal(await f.notice.button.onclick(),true);
  assert.deepEqual(f.calls,['stock','clients','orders','quotes','history']);
  assert.equal(f.aeStockReadPendingV1(),false);
  assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
  assert.ok(!f.notice.button);
 });
}
test('Regresso à aplicação · não oferece a releitura se entretanto surgirem impedimentos',async t=>{
 for(const [name,block] of Object.entries({
  'edição pendente':f=>f.m.dirty=true,'outra sessão':f=>f.cloudClient={},
  'outra conta':f=>f.cloudUser={id:'outra'},'conflito':f=>f.m.conflict=true,
  'fila ilegível':f=>f.localStorage.setItem('orders','['),'dispositivo bloqueado':f=>f.unlocked=false
 }))await t.test(name,async()=>{
  const f=foreground();
  f.onHistory=()=>{throw Error('Histórico de ensaio indisponível')};
  f.refreshVisualCatalogsFromCloudV1944=async()=>block(f);
  await f.receiveCloudForegroundV19231();
  assert.equal(f.canRepeatReadV1(),false);assert.ok(!f.notice.button);
  assert.equal(f.calls.filter(c=>c==='stock').length,1);
  assert.ok(f.localStorage.getItem('test.stock-read.test'));
 });
});
test('Regresso à aplicação · uma leitura completa não pede outra nem oferece o botão',async()=>{
 const f=foreground();
 await f.receiveCloudForegroundV19231();
 assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
 assert.ok(!f.notice.button);
 assert.deepEqual(f.calls,['stock','clients','orders','quotes','history']);
});
test('Regresso à aplicação · queda de rede mantém o botão inativo e a proteção de stock',async()=>{
 const f=foreground();
 f.onHistory=()=>{f.navigator.onLine=false;throw Error('Sem rede')};
 await f.receiveCloudForegroundV19231();
 const button=f.notice.button;
 assert.equal(button?.disabled,true);
 const saved=f.localStorage.getItem('data');
 f.calls.length=0;
 assert.equal(await button.onclick(),false);
 assert.deepEqual(f.calls,[]);
 assert.equal(f.localStorage.getItem('data'),saved);
 assert.ok(f.aeStockReadPendingV1());
});
test('Regresso à aplicação · uma edição após o aviso impede a ação do botão antigo',async()=>{
 const f=foreground();
 f.onHistory=()=>{throw Error('Interrupção de ensaio')};
 await f.receiveCloudForegroundV19231();
 const button=f.notice.button;
 assert.equal(button?.textContent,'Voltar a receber dados');
 const pending=JSON.stringify(['PENDENTE']);
 f.localStorage.setItem('orders',pending);
 f.calls.length=0;
 assert.equal(await button.onclick(),false);
 assert.deepEqual(f.calls,[]);
 assert.equal(f.localStorage.getItem('orders'),pending);
 assert.ok(f.aeStockReadPendingV1());
});
test('Regresso à aplicação · mantém o reagendamento existente sem duplicar a consulta',async()=>{
 const f=foreground();
 let scheduled=0;
 f.scheduleCloudForegroundV19231=()=>{scheduled++};
 f.onHistory=()=>{f.cloudForegroundAgainV19231=true;throw Error('Interrupção de ensaio')};
 await f.receiveCloudForegroundV19231();
 assert.equal(scheduled,1);
 assert.equal(f.calls.filter(c=>c==='stock').length,1);
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados');
});

// Duas rotinas da própria janela podem alterar a cópia durante a leitura.
// Exercitar o evento real e a atualização das sugestões, sem ligar à rede.
function sameWindowFixture(){
 const f=fixture();
 f.window.addEventListener=(name,fn)=>{if(name==='online')f.online=fn};
 Object.assign(f,{
  CLIENT_PRODUCT_QUARANTINE_IDS:new Set(),CLIENT_PRODUCT_QUARANTINE_NAMES:new Set(),
  todayISO:()=>'2026-01-02',renderAprecoOrganizationV1761(){},
  refreshVisualCatalogsFromCloudV1944(){},publishPublicTechnicalProfilesV12815(){},
  startEmailNotificationPollingV1710(){}
 });
 const sections=[
  ['function productTabConflictV1(', 'function planProductSaveV1('],
  ['async function receiveProductsV19107(', 'async function receiveProductEventV19107('],
  ['function productVersionMatchesV19104(', 'async function syncPendingProductsIndependentV19104('],
  ["window.addEventListener('offline',", 'function flushCloudIfDirty('],
  ['function normalizePhone(v){','function upsertClientFromOrder('],
  [html.includes('function prepareClientSuggestionsV1(')?'function prepareClientSuggestionsV1(':'function renderClientSuggestions(){','function renderSaleClientMatchesV1756('],
  ['function isQuarantinedProductClient(c){','function renderClients(){']
 ];
 vm.runInContext(sections.map(([first,after])=>{
  const a=html.indexOf(first),b=html.indexOf(after,a+1);
  assert.ok(a>=0&&b>a,first);
  return html.slice(a,b);
 }).join('\n'),f);
 f.renderAll=()=>f.renderClientSuggestions();
 f.db.products=[{_rid:'p1',code:'FICT-01',name:'Anterior'}];
 f.productTabV1={products:structuredClone(f.db.products)};
 f.db.orders=[{_rid:'e1',id:'ENC-01',status:'Em produção',created:'2026-01-02',paid:0}];
 f.localStorage.setItem('data',JSON.stringify(f.db));
 f.inputs={
  orders:[{id:'e1',data:{id:'ENC-01',status:'Entregue',created:'2026-01-02',paid:9}}],
  clients:[],quotes:[]
 };
 f.relFetchAll=async table=>f.inputs[table];
 f.readProductRowsV19231=async()=>[{id:'p1',updated_at:'2026-01-02',data:{code:'FICT-01',name:'Atual'}}];
 return f;
}
for(const inFlight of [false,true]){
 test(inFlight?'Uma resposta de produtos já em voo não interrompe o arranque':
  'O regresso da rede durante a consulta das fichas não interrompe o arranque',async()=>{
  const f=sameWindowFixture(),products=f.readProductRowsV19231;
  let release,started=0,during;
  const waiting=new Promise(resolve=>{release=resolve});
  f.readProductRowsV19231=async(...args)=>{
   if(inFlight&&++started===1)await waiting;
   return products(...args);
  };
  if(inFlight){
   f.cloudStartupDone=true;f.online();
   assert.equal(started,1);
  }
  f.relFetchAll=async table=>{
   if(table==='orders'){
    if(inFlight)release();else f.online();
    await new Promise(resolve=>setImmediate(resolve));
    during=JSON.parse(f.localStorage.getItem('data')).products[0].name;
   }
   return f.inputs[table];
  };
  assert.equal(await f.cloudStartup(),true,JSON.stringify(f.log));
  assert.equal(during,'Anterior');
  const saved=JSON.parse(f.localStorage.getItem('data'));
  for(const copy of [saved,f.db]){
   assert.equal(copy.products[0].name,'Atual');
   assert.equal(copy.orders[0].status,'Entregue');
   assert.equal(copy.orders[0].paid,9);
  }
  assert.equal(f.aeStockReadPendingV1(),false);
  assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
  assert.equal(f.calls.filter(x=>x==='history').length,1);
  assert.ok(!f.notice.button);
 });
}
test('O evento online continua a receber fichas fora do arranque',async()=>{
 const f=sameWindowFixture();f.cloudStartupDone=true;
 f.online();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.db.products[0].name,'Atual');
 assert.equal(JSON.parse(f.localStorage.getItem('data')).products[0].name,'Atual');
});
test('Associar o cliente de uma encomenda recebida não invalida a leitura do histórico',async()=>{
 const f=sameWindowFixture();
 const client={id:'CLI-01',name:'Cliente de ensaio',email:'ensaio@example.invalid',created:'2026-01-02'};
 f.inputs.clients.push({id:'c1',data:client});
 Object.assign(f.inputs.orders[0].data,{client:client.name,email:client.email});
 assert.equal(await f.cloudStartup(),true,JSON.stringify(f.log));
 assert.equal(f.calls.filter(x=>x==='history').length,1);
 assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
 for(const copy of [f.db,JSON.parse(f.localStorage.getItem('data'))]){
  assert.equal(copy.orders[0].clientId,client.id);
  assert.equal(copy.clients.length,1);
 }
});
test('A atualização normal das sugestões ainda associa a encomenda ao cliente existente',()=>{
 const f=sameWindowFixture();
 f.db.clients.push({id:'CLI-01',name:'Cliente de ensaio',email:'ensaio@example.invalid'});
 Object.assign(f.db.orders[0],{client:'Cliente de ensaio',email:'ensaio@example.invalid'});
 f.cloudStartupDone=true;f.renderAll();
 assert.equal(f.db.orders[0].clientId,'CLI-01');
 assert.equal(f.db.clients.length,1);
});

// Prova de leitura no separador atual. A hora é só informativa, nunca uma autorização.
function dashboardFixture(){
 const f=foreground(),daily={dataset:{}},cloud={dataset:{}},memory=new Map();
 const get=f.document.getElementById;
 f.document.getElementById=id=>({dashboardReadV1:daily,cloudReadAtV1:cloud})[id]||get(id);
 f.sessionStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v))};
 f.entryReadyV1=null;f.resetIdle=()=>{};
 f.window.addEventListener=(name,fn)=>{if(name==='offline'||name==='online')f[name]=fn};
 vm.runInContext(html.slice(html.indexOf("window.addEventListener('offline',"),html.indexOf("function flushCloudIfDirty(")),f);
 f.publishPublicTechnicalProfilesV12815=async()=>{};
 f.startEmailNotificationPollingV1710=()=>{};
 f.renderAprecoOrganizationV1761=()=>{};
 vm.runInContext(html.slice(html.indexOf('function finishAppUnlockV19135(){'),html.indexOf('function configureLock(){')),f);
 return Object.assign(f,{daily,cloud,memory});
}
test('Os valores provisórios estão identificados antes dos cartões e na Cloud',()=>{
 const day=html.indexOf('id="dashboardReadV1"');
 assert.ok(day>html.indexOf('id="dashboard"')&&day<html.indexOf('id="dashboardOpsStrip"'));
 assert.match(html,/id="dashboardReadV1"[^>]*role="status"[^>]*>[^<]*por confirmar/i);
 assert.ok(html.includes('id="cloudReadAtV1"'));
});
test('Nem uma gravação nem a hora de outra sessão confirmam a primeira leitura',()=>{
 const f=dashboardFixture();f.m.verified=true;f.m.lastSync='2001-02-03T08:30:00Z';f.renderCloudUI();
 assert.equal(f.daily.dataset.confirmed,'false');
 assert.match(f.daily.textContent,/Cópia local.*por confirmar/);
 assert.doesNotMatch(f.daily.textContent,/2001/);
 assert.notEqual(f.cloudPresentationV1(f.m).label,'Sincronizado');
});
test('Apenas a leitura completa confirma os valores e a data correspondente',async()=>{
 const f=dashboardFixture();
 let during;
 f.onHistory=()=>{f.renderCloudUI();during=f.daily.dataset.confirmed};
 assert.equal(await f.cloudStartup(),true,JSON.stringify(f.log));
 assert.equal(during,'false');assert.equal(f.daily.dataset.confirmed,'true');
 assert.match(f.daily.textContent,/Última leitura completa.*\d{2}\/\d{2}\/\d{4}.*\d{2}:\d{2}/);
 assert.equal(f.cloud.textContent,f.daily.textContent);
 const confirmed=f.daily.textContent;
 f.m.lastSync='2001-02-03T08:30:00Z';f.renderCloudUI();
 assert.equal(f.daily.textContent,confirmed);
 f.navigator.onLine=false;f.renderCloudUI();
 assert.equal(f.daily.dataset.confirmed,'false');assert.ok(f.daily.textContent.includes(confirmed));
});
test('Uma falha antes de receber o stock mantém a última data e assinala os valores antigos',async()=>{
 const f=dashboardFixture();
 await f.receiveCloudForegroundV19231();
 const stamp=f.daily.textContent;
 f.fetchCloudRowAuthoritative=async()=>{throw Error('Rede interrompida')};
 await f.receiveCloudForegroundV19231();
 assert.equal(f.aeStockReadPendingV1(),false);
 assert.equal(f.daily.dataset.confirmed,'false');assert.match(f.daily.textContent,/por confirmar/);
 assert.ok(f.daily.textContent.includes(stamp));
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados');
});
test('Ao desbloquear, o aviso permite recuperar uma única vez sem iniciar pedidos',async()=>{
 const f=dashboardFixture();f.unlocked=false;f.onHistory=()=>{throw Error('Rede interrompida')};
 assert.equal(await f.cloudStartup(),false);
 assert.ok(!f.notice.button);f.calls.length=0;
 assert.equal(f.finishAppUnlockV19135(),true);
 assert.deepEqual(f.calls,[]);assert.equal(f.notice.button?.textContent,'Voltar a receber dados');
 assert.equal(f.daily.dataset.confirmed,'false');assert.equal(f.memory.size,0);
 f.onHistory=null;
 assert.equal(await f.notice.button.onclick(),true);
 assert.deepEqual(f.calls,['stock','clients','orders','quotes','history']);
 assert.equal(f.daily.dataset.confirmed,'true');assert.ok(!f.notice.button);
});
test('Uma edição pendente impede a releitura ao desbloquear e conserva a fila',async()=>{
 const f=dashboardFixture();f.unlocked=false;f.onHistory=()=>{throw Error('Rede interrompida')};
 await f.cloudStartup();f.calls.length=0;
 f.localStorage.setItem('orders','["LOCAL-01"]');f.m.dirty=true;
 assert.equal(f.finishAppUnlockV19135(),true);
 assert.ok(!f.notice.button);assert.deepEqual(f.calls,[]);
 assert.equal(f.localStorage.getItem('orders'),'["LOCAL-01"]');assert.equal(f.daily.dataset.confirmed,'false');
});
test('Outra conta ou ligação não herda a confirmação e outra conta não vê a hora',async()=>{
 const f=dashboardFixture();
 await f.receiveCloudForegroundV19231();
 const stamp=f.daily.textContent;assert.ok(stamp);
 f.cloudClient={};f.renderCloudUI();assert.equal(f.daily.dataset.confirmed,'false');
 f.cloudUser={id:'outra'};f.renderCloudUI();
 assert.equal(f.daily.dataset.confirmed,'false');assert.ok(!f.daily.textContent.includes(stamp));
 assert.doesNotMatch(f.cloud.textContent,/\d{2}:\d{2}/);
});
test('Recarregar preserva a data mas exige uma nova leitura',async()=>{
 const a=dashboardFixture();await a.receiveCloudForegroundV19231();
 const b=dashboardFixture();b.sessionStorage=a.sessionStorage;b.m.verified=true;b.renderCloudUI();
 assert.ok(a.daily.textContent&&b.daily.textContent.includes(a.daily.textContent));
 assert.equal(b.daily.dataset.confirmed,'false');
 assert.notEqual(b.cloudPresentationV1(b.m).label,'Sincronizado');
});
test('Uma divergência noutra janela durante o histórico mantém o aviso local',async()=>{
 const f=dashboardFixture();
 f.onHistory=()=>f.localStorage.setItem('data',JSON.stringify({...f.db,stock:[{name:'Amostra',qty:4}]}));
 await f.receiveCloudForegroundV19231();
 assert.equal(f.daily.dataset.confirmed,'false');assert.equal(f.memory.size,0);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).stock[0].qty,4);
 assert.ok(f.aeStockReadPendingV1());
});
test('A hora informativa não depende de acesso ao armazenamento da sessão',async()=>{
 const f=dashboardFixture();
 f.sessionStorage.getItem=f.sessionStorage.setItem=()=>{throw Error('Sem acesso')};
 assert.equal(await f.cloudStartup(),true);
 assert.equal(f.daily.dataset.confirmed,'true');
 assert.match(f.daily.textContent,/Última leitura completa/);
});
test('Voltar a ter rede não confirma valores sem reler stock, fichas e histórico',async()=>{
 const f=dashboardFixture();await f.receiveCloudForegroundV19231();
 const stamp=f.daily.textContent;
 f.calls.length=0;f.navigator.onLine=false;f.offline();f.navigator.onLine=true;f.online();
 assert.deepEqual(f.calls,[]);assert.ok(f.daily.textContent.includes(stamp));
 assert.equal(f.daily.dataset.confirmed,'false');assert.notEqual(f.cloudPresentationV1(f.m).label,'Sincronizado');
 await f.receiveCloudForegroundV19231();
 assert.equal(f.daily.dataset.confirmed,'true');
 assert.deepEqual(f.calls,['stock','clients','orders','quotes','history']);
});
test('Os indicadores ficam por confirmar no início da leitura, antes da primeira resposta',async()=>{
 const f=dashboardFixture();await f.receiveCloudForegroundV19231();
 let release;
 const first=f.fetchCloudRowAuthoritative;
 f.fetchCloudRowAuthoritative=async(...args)=>{await new Promise(r=>{release=r});return first(...args)};
 const request=f.cloudPullNow(false);
 assert.equal(f.daily.dataset.confirmed,'false');
 release();await request;
 assert.equal(f.daily.dataset.confirmed,'true');
});
test('Focar a pesquisa de clientes durante o histórico não altera a encomenda em memória',async()=>{
 const f=sameWindowFixture();
 f.inputs.clients.push({id:'c1',data:{id:'CLI-01',name:'Amostra',email:'exemplo@example.invalid'}});
 Object.assign(f.inputs.orders[0].data,{client:'Amostra',email:'exemplo@example.invalid'});
 let before,after;
 f.onHistory=()=>{before=f.db.orders[0].clientId;f.saleClientMatchesV1756('');after=f.db.orders[0].clientId};
 assert.equal(await f.cloudStartup(),true,JSON.stringify(f.log));
 assert.equal(before,undefined);assert.equal(after,undefined);assert.equal(f.db.orders[0].clientId,'CLI-01');
});
for(const [key,value] of [['orders','['],['orders','{}'],['products','{'],['products','[]']]){
 test('Fila inválida preservada sem confirmar os valores · '+key+' '+value,async()=>{
  const f=dashboardFixture();f.localStorage.setItem(key,value);
  await f.cloudStartup();
  assert.equal(f.localStorage.getItem(key),value);
  assert.notEqual(f.cloudPresentationV1(f.m).label,'Sincronizado');
  assert.equal(f.daily.dataset.confirmed,'false');assert.equal(f.memory.size,0);
  assert.ok(!f.notice.button);
 });
}

test('uma leitura vazia sem erro no arranque conserva a venda antiga e permite repetir a leitura',async()=>{
 const f=fixture();
 const sale={id:'WEB-TESTE',_rid:'r1',source:'online_store',paid:17,status:'Entregue',items:[]};
 f.db.orders.push({...sale});
 f.localStorage.setItem('data',JSON.stringify(f.db));
 assert.equal(await f.cloudStartup(),false,JSON.stringify(f.log));
 assert.equal(f.db.orders[0].paid,17);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).orders[0].paid,17);
 assert.equal(f.calls.includes('subscribe'),false);
 assert.notEqual(f.cloudPresentationV1(f.m).label,'Sincronizado');
 f.cloudClient.rpc=()=>({abortSignal:async()=>({data:[{id:'r1',data:sale}],error:null,count:1})});
 f.ensureOnlineOrderCostSnapshotV12644=()=>{};
 f.todayISO=()=>'2026-01-02';
 assert.equal(await f.notice.button.onclick(),true,JSON.stringify(f.log));
 assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
 assert.equal(f.db.orders.length,1);
 assert.equal(f.db.orders[0].paid,17);
});

function historicalSaleFixture(){
 const f=fixture(),sends=[],record={id:'WEB-TESTE',_rid:'r1',source:'online_store',paid:17,status:'Entregue',items:[],created:'2026-01-02'};
 const sections=[
  ['function relOrderKey(', '// ArtEssencia V1.7.53'],
  ['function requireOrderIdentityV1(', 'function requireDistinctOrderRowsV1('],
  ['async function bindOrderRidFromCloud(', 'async function reconcilePromoOrderBeforeWriteV1('],
  ['async function relationalSyncCore(', 'function withSharedProductsV1('],
  ['function storedOrderV1(', 'async function syncOrderBusinessStateV1757('],
  ['async function syncPendingOrdersOnly(', 'function scheduleCloudPushV1860('],
  ['function canDeleteTestOrder(', 'let ordersView=']
 ];
 vm.runInContext(sections.map(([a,b])=>{
  const i=html.indexOf(a),j=html.indexOf(b,i);
  assert.ok(i>=0&&j>i,a);
  return html.slice(i,j);
 }).join('\n'),f);
 Object.assign(f,{
  sends,record,REL_ORDER_SHADOW:'shadow',changedRelationalRowsV19100:()=>[],clearConfirmedProductEditsV19102(){},
  relUuid:o=>o._rid,relClientRid:()=>null,relDate:x=>x||null,relDue:()=>null,calcOrder:o=>({total:o.paid}),
  todayISO:()=>'2026-01-02',ensureOnlineOrderCostSnapshotV12644(){},reconcilePromoOrderBeforeWriteV1:async()=>false,
  receiveProductsV19107:async()=>{},refreshVisualCatalogsFromCloudV1944:async()=>{},publishPublicTechnicalProfilesV12815:async()=>{},startEmailNotificationPollingV1710(){},
  onlineApprovalProductionMode:()=>false,destructiveDeleteAllowedV1420:()=>true,confirm:()=>true,alert(){},setTimeout(fn,ms){if(ms===80)fn();else return setTimeout(fn,ms)},
  scheduleCloudPushV1860(){sends.push('schedule')}
 });
 f.db.orders.push({...record});
 f.db.cash=[{orderId:record.id,value:17}];
 f.localStorage.setItem('data',JSON.stringify(f.db));
 f.relShadowRememberOrders([record]);
 f.cloudClient.from=table=>{
  const filter={},q={
   select(){return this},eq(k,v){filter[k]=v;return this},or(){return this},
   limit:async()=>({data:f.visible?[{id:'r1',number:record.id}]:[]}),
   async upsert(rows){sends.push('upsert');return {error:null}},
   update(row){sends.push({update:row.data.paid,filter});return this},
   delete(){sends.push({remove:table,filter});return this},
   then(resolve){resolve({data:f.updated||[],error:null})}
  };
  return q;
 };
 return f;
}
test('Antes da normalização, o histórico tolera os formatos antigos sem alterar a cópia',()=>{
 const f=historicalSaleFixture();
 const old={orders:{},cash:{},stock:[{name:'Amostra de ensaio',qty:5}]};
 assert.equal(f.historyCopyV1(old),'');
 assert.equal(f.historyCopyV1({...old,orders:[f.record]}),f.historyCopyV1({orders:[f.record],cash:[]}));
 assert.equal(old.stock[0].qty,5);
});

function changePaymentElsewhereV1(f){
 const other=JSON.parse(f.localStorage.getItem('data'));
 other.orders[0].paid=32;
 other.orders[0].paymentHistory=[{id:'p1',amount:17},{id:'p2',amount:15}];
 other.cash[0].value=32;
 other.stock.push({name:'Stock fictício',qty:33});
 const saved=JSON.stringify(other);
 f.localStorage.setItem('data',saved);
 f.relMarkOrderPending(other.orders[0]);
 return saved;
}
function addSaveFixtureV1(f){
 for(const [a,b] of [['function productTabSnapshotV1(','function sharedProductV1('],['function save(scope=', 'function saveFromCloud(']]){
  const i=html.indexOf(a),j=html.indexOf(b,i);
  assert.ok(i>=0&&j>i,a);
  vm.runInContext(html.slice(i,j),f);
 }
 f.renderAfterSaveV1800=()=>{};
 f.showLocalSaveRecoveryV1926=e=>f.log.push(e.message);
}
for(const method of ['save','syncPendingOrdersOnly','relationalSyncCore','deleteTestOrder']){
 test(method+' não substitui uma venda nem os recebimentos já guardados noutro separador',async()=>{
  const f=historicalSaleFixture();
  if(method==='save')addSaveFixtureV1(f);
  f.visible=true;f.updated=[{id:'r1'}];
  f.cloudClient.rpc=async()=>{f.sends.push('rpc');return {data:true}};
  const saved=changePaymentElsewhereV1(f);
  const result=await f[method](method==='deleteTestOrder'?f.record.id:undefined);
  assert.notEqual(result,true);
  assert.equal(f.localStorage.getItem('data'),saved);
  assert.equal(f.relOrderPendingSet().size,1);
  assert.deepEqual(f.sends,[]);
 });
}
test('A mesma janela pode guardar dois recebimentos seguidos e confirmar o último',async()=>{
 const f=historicalSaleFixture();addSaveFixtureV1(f);
 f.visible=true;f.updated=[{id:'r1'}];
 for(const value of [20,32]){
  f.db.orders[0].paid=value;
  f.db.cash[0].value=value;
  assert.equal(f.save(),true,JSON.stringify(f.log));
  assert.equal(JSON.parse(f.localStorage.getItem('data')).cash[0].value,value);
  assert.equal(f.relOrderPendingSet().size,1);
 }
 assert.equal(await f.syncPendingOrdersOnly(),true,JSON.stringify(f.log));
 assert.equal(f.relOrderPendingSet().size,0);
 assert.equal(f.sends.at(-1).update,32);
});
for(const method of ['syncPendingOrdersOnly','relationalSyncCore']){
 test(method+' mantém a fila se o pagamento mudar durante a verificação do número',async()=>{
  const f=historicalSaleFixture();
  f.relMarkOrderPending(f.db.orders[0]);f.updated=[{id:'r1'}];
  let saved;
  f.bindOrderRidFromCloud=async()=>{saved=changePaymentElsewhereV1(f);return {id:'r1'}};
  assert.equal(await f[method](),false);
  assert.equal(f.localStorage.getItem('data'),saved);
  assert.deepEqual(f.sends,[]);
  assert.equal(f.relOrderPendingSet().size,1);
 });
}
test('Uma resposta atrasada não elimina a edição já guardada na fila partilhada',async()=>{
 const f=historicalSaleFixture();
 f.relMarkOrderPending(f.db.orders[0]);f.visible=true;
 const from=f.cloudClient.from;
 let saved;
 f.cloudClient.from=table=>{
  const q=from(table);
  q.then=resolve=>{saved=changePaymentElsewhereV1(f);resolve({data:[{id:'r1'}]})};
  return q;
 };
 assert.equal(await f.syncPendingOrdersOnly(),false);
 assert.equal(f.sends.length,1);
 assert.equal(f.localStorage.getItem('data'),saved);
 assert.equal(f.relOrderPendingSet().size,1);
});
test('Eliminar uma encomenda de teste não pode repor stock antigo de outra janela',async()=>{
 const f=historicalSaleFixture();
 const other=JSON.parse(f.localStorage.getItem('data'));
 other.stock.push({name:'Embalagem fictícia',qty:11});
 const saved=JSON.stringify(other);
 f.localStorage.setItem('data',saved);
 f.cloudClient.rpc=async()=>{f.sends.push('rpc');return {data:true}};
 await f.deleteTestOrder(f.record.id);
 assert.deepEqual(f.sends,[]);
 assert.equal(f.localStorage.getItem('data'),saved);
});

test('Uma venda ausente não é recriada ao guardar duas alterações de stock',async()=>{
 const f=historicalSaleFixture();
 assert.equal(await f.cloudStartup(),false);
 for(let i=0;i<2;i++){
  assert.equal(await f.notice.button.onclick(),false);
  assert.ok(f.aeStockReadPendingV1());
 }
 for(let i=0;i<2;i++){
  f.db.stock.push({name:'Ensaio '+i,qty:1});
  f.relDetectChangedOrders();
  assert.equal(f.relOrderPendingSet().size,0);
  assert.equal(await f.relationalSyncCore(false),true);
 }
 assert.deepEqual(f.sends,[]);
 assert.equal(f.db.orders[0].paid,17);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).orders[0].paid,17);
});
test('Receber a venda após recuperar o acesso não gera uma edição local',async()=>{
 const f=historicalSaleFixture();
 assert.equal(await f.cloudStartup(),false);
 f.cloudClient.rpc=()=>({abortSignal:async()=>({data:[{id:'r1',data:{...f.record,paid:19}}],error:null,count:1})});
 assert.equal(await f.notice.button.onclick(),true);
 assert.equal(f.cloudPresentationV1(f.m).label,'Sincronizado');
 assert.equal(f.db.orders[0].paid,19);
 for(let i=0;i<2;i++)f.relDetectChangedOrders();
 assert.equal(f.relOrderPendingSet().size,0);
 assert.deepEqual(f.sends,[]);
});
for(const method of ['syncPendingOrdersOnly','relationalSyncCore']){
 test(method+' preserva o pagamento pendente se a venda faltar ou for eliminada durante o envio',async()=>{
  const f=historicalSaleFixture(),o=f.db.orders[0];
  o.paid=20;
  f.localStorage.setItem('data',JSON.stringify(f.db));
  f.relDetectChangedOrders();
  assert.equal(f.relOrderPendingSet().size,1);
  assert.equal(await f[method](false),false);
  assert.equal(f.relOrderPendingSet().size,1);
  assert.deepEqual(f.sends,[]);
  f.visible=true;
  assert.equal(await f[method](false),false);
  assert.equal(f.relOrderPendingSet().size,1);
  assert.equal(JSON.parse(f.localStorage.getItem('data')).orders[0].paid,20);
  assert.deepEqual(f.sends,[{update:20,filter:{user_id:'test',id:'r1','data->>source':'online_store','data->>id':'WEB-TESTE'}}]);
  f.updated=[{id:'r1'}];
  assert.equal(await f[method](false),true,JSON.stringify(f.log));
  assert.equal(f.relOrderPendingSet().size,0);
  assert.equal(o.paid,20);
  assert.equal(f.sends.length,2);
  assert.equal(f.sends.includes('upsert'),false);
 });
}
for(const [name,response] of [['false',{data:false}],['nulo',{data:null}],['P0001',{error:{code:'P0001',message:'online test order not found'}}]]){
 test('Eliminar teste preserva venda e movimentos perante '+name,async()=>{
  const f=historicalSaleFixture(),saved=f.localStorage.getItem('data');
  f.cloudClient.rpc=async()=>response;
  await f.deleteTestOrder(f.record.id);
  assert.deepEqual(f.sends,[]);
  assert.equal(f.localStorage.getItem('data'),saved);
  assert.equal(f.db.orders[0].paid,17);
  assert.equal(f.db.cash[0].value,17);
 });
}
test('A confirmação positiva permite limpar o teste uma única vez',async()=>{
 const f=historicalSaleFixture();
 f.cloudClient.rpc=async(name,args)=>{
  assert.equal(name,'artessencia_delete_online_test_order_v1');
  assert.equal(args.p_order_id,'r1');assert.equal(args.p_public_id,'WEB-TESTE');
  return {data:true};
 };
 await f.deleteTestOrder(f.record.id);
 await f.deleteTestOrder(f.record.id);
 assert.deepEqual(f.sends,[{remove:'artessencia_v10_order_items',filter:{user_id:'test',order_id:'r1'}},'schedule']);
 assert.equal(f.db.orders.length,0);
 assert.equal(f.db.cash.length,0);
});

for(const [reason,change] of [
 ['número repetido noutra referência',row=>{row.id='r2'}],
 ['referência com outro número',row=>{row.data.id='WEB-OUTRA'}],
 ['troca de origem',row=>{row.data.source='manual'}],
 ['ficha em falta',row=>{row.data=null}]
]){
 test('A leitura relacional rejeita uma colisão antes de substituir a venda · '+reason,async()=>{
  const f=historicalSaleFixture(),row={id:'r1',data:{...f.record,paid:0}};
  change(row);
  f.relFetchAll=async table=>table==='orders'?[row]:[];
  const saved=f.localStorage.getItem('data');
  assert.equal(await f.relationalHydrateCore(),false);
  assert.equal(f.localStorage.getItem('data'),saved);
  assert.equal(f.db.orders[0].paid,17);
  assert.equal(f.db.cash[0].value,17);
  assert.equal(f.relOrderPendingSet().size,0);
 });
}
for(const stage of ['relacional','histórico']){
 for(const [reason,change] of [
  ['pagamento ausente',sale=>delete sale.paid],
  ['pagamento vazio',sale=>{sale.paid=' '}],
  ['pagamento inválido',sale=>{sale.paid='não confirmado'}],
  ['pagamento nulo',sale=>{sale.paid=null}],
  ['pagamento booleano',sale=>{sale.paid=true}],
  ['lista de artigos ausente',sale=>delete sale.items],
  ['lista de artigos inválida',sale=>{sale.items={}}],
  ['artigo ilegível',sale=>{sale.items=[null]}],
  ['movimentos omitidos',sale=>delete sale.paymentHistory]
 ]){
  test(stage+' mantém a venda paga e a caixa perante '+reason,async()=>{
   const f=historicalSaleFixture(),sale=f.db.orders[0];
   sale.items=[{code:'DEMO',qty:1,price:20}];
   sale.paymentHistory=[{id:'p1',amount:17}];
   const saved=JSON.stringify(f.db);
   f.localStorage.setItem('data',saved);
   const row={id:'r1',data:structuredClone(sale)};
   change(row.data);
   f.relFetchAll=async table=>table==='orders'&&stage==='relacional'?[row]:[];
   f.cloudClient.rpc=()=>({abortSignal:async()=>({data:[row],count:1,error:null})});
   assert.equal(await f.cloudStartup(),false);
   for(const state of [f.db,JSON.parse(f.localStorage.getItem('data'))]){
    assert.equal(state.orders[0].paid,17);
    assert.equal(state.orders[0].items[0].code,'DEMO');
    assert.equal(state.orders[0].paymentHistory[0].amount,17);
    assert.equal(state.cash[0].value,17);
   }
   assert.notEqual(f.cloudPresentationV1(f.m).label,'Sincronizado');
   assert.equal(f.sends.length,0);
  });
 }
 test(stage+' aceita uma correção explícita para zero e retoma a leitura',async()=>{
  const f=historicalSaleFixture(),row={id:'r1',data:{...f.record,paid:0}};
  f.relFetchAll=async table=>table==='orders'&&stage==='relacional'?[row]:[];
  f.cloudClient.rpc=()=>({abortSignal:async()=>({data:[row],count:1,error:null})});
  assert.equal(await f.cloudStartup(),true,JSON.stringify(f.log));
  assert.equal(f.db.orders[0].paid,0);
  assert.equal(f.relOrderPendingSet().size,0);
 });
}

test('O histórico vazio adicionado pelo ecrã da Caixa não adia a próxima leitura',async()=>{
 const f=historicalSaleFixture();
 f.db.orders[0].paymentHistory=[];
 f.cloudClient.rpc=()=>({abortSignal:async()=>({data:[{id:'r1',data:f.record}],count:1,error:null})});
 for(let i=0;i<2;i++){
  assert.equal(await f.pullOnlineOrders(),true,JSON.stringify(f.log));
  assert.equal(f.db.orders[0].paid,17);
  assert.equal(f.db.orders[0].paymentHistory.length,0);
  f.relDetectChangedOrders();
  assert.equal(f.relOrderPendingSet().size,0);
 }
 const shared=JSON.parse(f.localStorage.getItem('data'));
 shared.orders[0].paymentHistory=[{id:'p1',amount:17}];
 f.localStorage.setItem('data',JSON.stringify(shared));
 assert.equal(await f.pullOnlineOrders(),false);
 assert.equal(JSON.parse(f.localStorage.getItem('data')).orders[0].paymentHistory[0].amount,17);
});

test('Regresso da rede · atualizar os valores sem reabrir, sem envio e com um único toque efetivo',async()=>{
 const f=dashboardFixture();await f.receiveCloudForegroundV19231();
 f.navigator.onLine=false;f.offline();f.calls.length=0;
 assert.ok(!f.notice.button);
 f.navigator.onLine=true;f.online();
 assert.deepEqual(f.calls,[]);
 assert.equal(f.daily.dataset.confirmed,'false');
 assert.doesNotMatch(f.daily.textContent,/volta a abrir/i);
 const button=f.notice.button;
 assert.equal(button?.textContent,'Atualizar dados');
 assert.equal(f.notice.hidden,false);
 const [first,second]=await Promise.all([button.onclick(),button.onclick()]);
 assert.equal(first,true);assert.equal(second,false);
 assert.deepEqual(f.calls,['stock','clients','orders','quotes','history']);
 assert.equal(f.daily.dataset.confirmed,'true');
 assert.equal(f.cloud.textContent,f.daily.textContent);
 assert.ok(!f.notice.button);
 assert.equal(await button.onclick(),false);
});
test('Arranque sem rede · atualização disponível só após desbloqueio e leitura integral da conta',async()=>{
 const f=dashboardFixture();f.unlocked=false;f.cloudChannel=null;
 f.navigator.onLine=false;f.offline();f.navigator.onLine=true;f.online();
 assert.ok(!f.notice.button);assert.deepEqual(f.calls,[]);
 assert.equal(f.finishAppUnlockV19135(),true);
 assert.equal(f.notice.button?.textContent,'Atualizar dados');
 assert.deepEqual(f.calls,[]);
 assert.equal(await f.notice.button.onclick(),true);
 assert.deepEqual(f.calls,['stock','clients','orders','quotes','history','subscribe']);
 assert.equal(f.daily.dataset.confirmed,'true');
});
test('Atualização manual indisponível se surgir uma alteração local, mudança de sessão ou nova leitura',async()=>{
 for(const prevent of [f=>f.cloudClient={},f=>f.cloudUser={id:'outra'},f=>f.localAccountMismatchV1=()=>true,
  f=>f.m.dirty=true,f=>f.m.conflict=true,f=>f.unlocked=false,f=>f.orderWritesV1=1,f=>f.cloudBusy=true,
  f=>f.cloudForegroundRunningV19231=true,f=>f.navigator.onLine=false,f=>f.hasRestorePendingV12645=()=>true,
  f=>f.localStorage.setItem('orders','["LOCAL"]'),f=>f.localStorage.setItem('products','{'),
  f=>f.db.orders.push({promoReconciliationPending:{}}),f=>f.productionBlockedV1926=()=>true]){
  const f=dashboardFixture();f.m.verified=true;f.renderCloudUI();
  const button=f.notice.button;
  assert.equal(button?.textContent,'Atualizar dados');
  prevent(f);
  assert.equal(await button.onclick(),false);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.daily.dataset.confirmed,'false');
 }
});
test('Receção interrompida ao atualizar a cópia local permite recuperar sem confirmar valores incompletos',async()=>{
 const f=dashboardFixture();f.m.verified=true;f.renderCloudUI();
 const button=f.notice.button;
 assert.equal(button?.textContent,'Atualizar dados');
 f.onHistory=()=>{throw Error('Rede interrompida')};
 assert.equal(await button.onclick(),false);
 assert.equal(f.daily.dataset.confirmed,'false');
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados');
 assert.equal(await button.onclick(),false);
 f.onHistory=null;
 assert.equal(await f.notice.button.onclick(),true);
 assert.equal(f.daily.dataset.confirmed,'true');
});
test('Uma segunda perda de rede durante o histórico mantém o botão de recuperação',async()=>{
 const f=dashboardFixture();f.m.verified=true;f.renderCloudUI();
 const button=f.notice.button;
 f.onHistory=()=>{f.navigator.onLine=false;f.offline()};
 assert.equal(await button.onclick(),false);
 assert.equal(f.daily.dataset.confirmed,'false');assert.ok(f.aeStockReadPendingV1());
 assert.equal(f.notice.button?.disabled,true);
 f.onHistory=null;f.navigator.onLine=true;f.online();
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados');
 assert.equal(await f.notice.button.onclick(),true);
 assert.equal(f.daily.dataset.confirmed,'true');
 assert.equal(f.calls.filter(x=>x==='stock').length,2);
});
test('Uma atualização concorrente durante a receção mantém a cópia e permite uma nova tentativa',async()=>{
 const f=dashboardFixture();f.m.verified=true;f.renderCloudUI();otherTab(f);
 assert.equal(await f.notice.button.onclick(),false);
 assert.equal(f.daily.dataset.confirmed,'false');
 assert.equal(JSON.parse(f.localStorage.getItem('data')).products[0].code,'FICT-01');
 assert.equal(f.notice.button?.textContent,'Voltar a receber dados');
 assert.equal(await f.notice.button.onclick(),true);
 assert.equal(f.daily.dataset.confirmed,'true');
});
