'use strict';
// Em memória. O arranque, o marcador por conta, os avisos e a repetição são os do Backoffice.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {test}=require('node:test'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const html=fs.readFileSync(process.env.AE_SYNC_FIXTURE||path.resolve(__dirname,'../index.html'),'utf8');
function part(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start+1);
 assert.ok(start>0&&end>start,a);return html.slice(start,end)
}
const source=[
 part('function cloudPresentationV1(m){','function renderCloudUICore('),
 part('function cloudErrText(e){','async function cloudApiDiagnostic('),
 part('function operationalLocalPendingV1949(){','function applyOperationalCloudRowSafelyV1949('),
 part('let cloudReadErrorV1=null;','async function revalidateCloudConflictV19106('),
 part('async function cloudStartup(){','function relUuid(')
].join('\n');
function fixture(){
 const dom=new JSDOM('<div id="syncNoticeV1"></div>',{url:'https://test.invalid/'});
 const win=dom.window,storage=win.localStorage,m={verified:false},log=[],calls=[];
 const f={window:win,Event:win.Event,document:win.document,localStorage:storage,navigator:{onLine:true},
  cloudClient:{},cloudUser:{id:'test'},unlocked:true,cloudMeta:()=>m,setCloudMeta:p=>Object.assign(m,p),
  CLOUD_META:'test',REL_DIRTY:'dirty',KEY:'data',REL_ORDER_PENDING:'orders',PRODUCT_PENDING_V19102:'products',
  localSaveFailedV1926:false,cloudBusy:false,cloudHydrating:false,cloudApplying:false,cloudForegroundRunningV19231:false,
  cloudStartupDone:false,cloudPushRunning:false,cloudPushPending:false,cloudConflict:null,
  cloudValidationFailureV19131:'',cloudValidationStageV19131:'',cloudValidationStartedV19129:0,cloudChannel:null,
  cloudLogMsg:x=>log.push(x),startCloudValidationNoticeV19129(){},cloudApiDiagnostic:async()=>true,
  productSyncBusyV19104:false,orderWritesV1:0,sendFailureV1:'',operationalFailureV1:'',db:{orders:[]},
  relOrderPendingSet:()=>new Set(),pendingProductEditsV19102:()=>({}),hasPendingProductEditsV19102:()=>false,
  productionPendingV1926:()=>false,productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,
  localAccountMismatchV1:()=>false,uid:()=>String(calls.length),
  hydrateOperationalCloudStartupV1755:async(u,source,check)=>{check.beforeWrite(17);check.checked=true;m.verified=true},
  relationalHydrateCore:async(...args)=>{calls.push(['fichas',...args]);m.verified=true;return true},
  pullOnlineOrders:async(force)=>{calls.push(['historico',force]);return f.historyOk},
  pullOperationalCloudStateV139:async(u,opts)=>{calls.push(['stock',opts.force,opts.foreground]);opts.verification.checked=true},
  subscribeCloud:async()=>calls.push(['subscribe']),toast(){},historyOk:false};
 const ctx=vm.createContext(f);
 f.current=()=>f.cloudPresentationV1(m);
 f.renderCloudUI=()=>f.renderSyncNoticesV1(f.current());
 vm.runInContext(source,ctx);
 f.notice=win.document.getElementById('syncNoticeV1');
 f.button=()=>f.notice.querySelector('button');
 f.fail=async()=>{
  assert.equal(await f.cloudStartup(),false);
  assert.equal(f.current().waiting,false);
  assert.ok(f.aeStockReadPendingV1());
  assert.equal(f.current().error,true);
  assert.match(f.notice.textContent,/Stock por confirmar/i);
  assert.match(await f.confirmReadyAvailabilityV1(),/bloqueada/);
  assert.match(log.at(-1),/histórico comercial/i);
  calls.length=0;f.historyOk=true;
 };
 Object.assign(f,{calls,m,log});return f;
}
test('Interrupção do histórico após a entrada de stock, sem edições locais',async()=>{
 const f=fixture();await f.fail();
 if(process.env.AE_SYNC_FIXTURE){
  console.log(f.notice.textContent,'· botão de recuperação',!!f.button());
  assert.equal(await f.cloudPullNow(false,{verifyStock:true}),true);
 }else{
  assert.match(f.button().textContent,/Voltar a receber dados/);
  await f.button().onclick();
 }
 assert.equal(f.aeStockReadPendingV1(),false);
 assert.equal(f.current().label,'Sincronizado');
 assert.deepEqual(f.calls,[['stock',false,true],['fichas',false,false],['historico',false],['subscribe']]);
 assert.equal(f.button(),null);
});
if(!process.env.AE_SYNC_FIXTURE){
 test('O botão desatualizado não força a leitura durante alterações, conflitos ou outra sessão',async()=>{
  for(const block of [f=>f.m.dirty=true,f=>f.m.conflict=true,f=>f.cloudClient={},f=>f.cloudUser={id:'outra'},
    f=>f.cloudValidationFailureV19131='outro erro',f=>f.unlocked=false,f=>f.hasRestorePendingV12645=()=>true,
    f=>f.db.orders.push({promoReconciliationPending:{}}),f=>f.localStorage.setItem('dirty','1'),
    f=>f.productSyncBusyV19104=true,f=>f.orderWritesV1=1,f=>f.navigator.onLine=false,
    f=>f.productionBlockedV1926=()=>true,f=>f.localAccountMismatchV1=()=>true,f=>f.cloudForegroundRunningV19231=true]){
    const f=fixture();await f.fail();const button=f.button();block(f);
    await button.onclick();assert.deepEqual(f.calls,[]);assert.ok(f.localStorage.getItem('test.stock-read.test'));
  }
 });
 test('Segunda falha e duplo toque preservam o bloqueio. Uma nova tentativa confirmada recupera',async()=>{
  const f=fixture();await f.fail();const b=f.button();f.historyOk=false;
  await Promise.all([b.onclick(),b.onclick()]);
  assert.equal(f.calls.length,3);assert.ok(f.aeStockReadPendingV1());assert.ok(f.current().error);
  f.historyOk=true;await f.button().onclick();assert.equal(f.current().label,'Sincronizado');
 });
 test('A conta ou o dispositivo mudaram durante a primeira consulta',async()=>{
  const f=fixture();await f.fail();
  f.pullOperationalCloudStateV139=async(u,opts)=>{opts.verification.checked=true;f.cloudClient={}};
  await f.button().onclick();assert.deepEqual(f.calls,[]);assert.ok(f.aeStockReadPendingV1());
 });
 test('Uma resposta incompleta não confirma o stock nem apaga um novo marcador',async()=>{
  const f=fixture();await f.fail();f.pullOperationalCloudStateV139=async()=>{};
  await f.button().onclick();assert.ok(f.aeStockReadPendingV1());assert.ok(f.current().error);
  const g=fixture();await g.fail();g.pullOnlineOrders=async()=>{g.localStorage.setItem('test.stock-read.test','18|nova');return true};
  await g.button().onclick();assert.ok(g.aeStockReadPendingV1());assert.equal(g.localStorage.getItem('test.stock-read.test'),'18|nova');
 });
}
