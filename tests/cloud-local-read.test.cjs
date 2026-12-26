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
 f.cloudClient.rpc=name=>{
  assert.equal(name,'artessencia_get_online_orders_v1');
  return {abortSignal:async()=>{calls.push('history');f.onHistory?.();return {data:[],error:null,status:200}}};
 };
 f.renderCloudUI=()=>f.renderSyncNoticesV1(f.cloudPresentationV1(m));
 vm.runInNewContext(source,f);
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
