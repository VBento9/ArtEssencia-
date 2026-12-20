'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync('index.html','utf8');
function part(first,next){
 const a=html.indexOf(first),b=html.indexOf(next,a);
 assert(a>=0&&b>a);return html.slice(a,b);
}
function agenda(){
 const day='2026-12-22',context={hidden:false},done=new Set();
 const orders=['A','B'].map(id=>({id,_rid:id+'-1',delivery:day,status:'Em produção'}));
 const s={db:{orders},productionListOriginV1915:{id:'B',rid:'B-1'},document:{getElementById:()=>context},orderAlreadyProducedIds:()=>done};
 vm.runInNewContext(part('function productionOriginDeliveryDay()', 'function renderOrderAgendaContext('),s);
 return {s,orders,done,context,ids:(when=day)=>Array.from(s.productionSelectionV2(when).orders,o=>o.id)};
}
test('ficha individual limita a conclusão e mantém os consumos das restantes encomendas como compromissos',()=>{
 const {s,ids,context,orders}=agenda();
 vm.runInNewContext(part('function productionActiveCommitmentOrdersV136(', 'function productionCommittedNeedsV136('),s);
 s.productionOrderNeedsV12632=o=>({Cera:o.id==='A'?100:85.5});
 assert.deepEqual(ids(),['B']);
 assert.equal(s.productionOtherCommitmentsV20261021('2026-12-22',[orders[1]]).Cera,100);
 context.hidden=true;assert.deepEqual(ids(),['A','B']);
 orders[0].voidedAt='2026-12-20';assert.deepEqual(ids(),['B']);
});
test('sem data, fora do dia, sem registo ou após produção, a ficha nunca seleciona outra encomenda',()=>{
 const {ids,done,orders}=agenda();
 assert.deepEqual(ids('2026-12-23'),[]);
 orders[1].delivery='';assert.deepEqual(ids(),[]);
 orders[1].delivery='2026-12-22';done.add('B');assert.deepEqual(ids(),[]);
 done.clear();orders[1].status='Pronta';assert.deepEqual(ids(),[]);
 orders.pop();assert.deepEqual(ids(),[]);
});
test('um número repetido ou outra identidade técnica impede uma conclusão a partir da ficha anterior',()=>{
 const {ids,orders}=agenda();
 orders.push({...orders[1],_rid:'novo'});assert.deepEqual(ids(),[]);
 orders.splice(1,1);assert.deepEqual(ids(),[]);
});
function fixture(kind){
 const order={id:'A',_rid:'r',delivery:'2026-12-22',status:'Em produção',items:[]};
 const run={id:'L',materials:{}},user={id:'dono'},state={user_id:user.id,revision:1,data:{stock:[{qty:10}],productionRuns:[]}};
 const pending={kind,userId:user.id,args:{p_run:run,p_orders:[order],p_revision:1}};
 const remote=structuredClone(state);remote.revision=2;remote.data.productionRuns=[run];
 let record=pending;const msgs=[];
 const s={cloudUser:user,productionReviewGenerationV2:0,orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false,cloudClient:{},
  document:{getElementById:()=>null},toast:m=>msgs.push(m),productionOverlayV1926(){},productionPendingV1926:()=>record,productionBusyV1926:false,
  productionBlockedV1926:()=>false,cloudBusy:false,cloudPushRunning:false,cloudHydrating:false,cloudStartupDone:true,navigator:{onLine:true},
  db:{...structuredClone(state.data),orders:[order]},relDetectChangedOrders(){},relOrderPendingSet:()=>new Set(),cloudMeta:()=>({}),getDeviceId:()=>1,
  localStorage:{getItem(){},setItem(k){if(k==='pending')throw Error('A execução não pode gravar um novo pedido')},removeItem(k){if(k==='pending')record=null}},
  fetchCloudRowAuthoritative:async()=>state,relFetchAll:async table=>table==='orders'?[{id:'r',data:order}]:[],
  operationalCloudSnapshotV139:()=>state.data,operationalCloudRowSnapshotV1858:r=>r.data,stableStringify:JSON.stringify,
  REL_TABLES:{orders:'orders',products:'products'},REL_DIRTY:'dirty',KEY:'key',PRODUCTION_PENDING_V1926:'pending',
  ensureCloudSession:async()=>s.cloudUser,CLOUD_OPERATIONAL_KEYS_V139:['stock','productionRuns'],relClone:structuredClone,relClearOrderPending(){},relShadowRememberOrder(){},
  setCloudMeta(){},saveConfirmedShadow(){},renderAll(){}};
 const data={state:remote,orders:[{id:'r',data:{...order,status:'Pronta'},status:'Pronta'}]};
 vm.runInNewContext(part('function productionComparableV1926(', 'function relOrderKey('),s);
 return {s,order,data,run,pending,msgs};
}
test('troca ou bloqueio durante a preparação cancela o pedido antes de consumir materiais',async()=>{
 for(const change of [s=>s.cloudUser={id:'B'},s=>s.productionReviewGenerationV2++]){
  const {s,order,run,msgs}=fixture();s.productionPendingV1926=()=>null;
  const read=s.fetchCloudRowAuthoritative;s.fetchCloudRowAuthoritative=()=>{change(s);return read()};
  assert.equal(await s.completeProductionAtomicV1926(run,[order]),false);
  assert.match(msgs[0],/sessão mudou/);assert.equal(s.db.productionRuns.length,0);
 }
});
for(const kind of [undefined,'ready_stock'])test('uma resposta tardia de '+(kind?'stock acabado':'produção')+' aguarda a conta original e mantém o identificador',async()=>{
 const {s,data,pending,msgs}=fixture(kind);
 const calls=[];
 s.cloudClient.rpc=async(name,args)=>{calls.push(args.p_run.id);s.cloudUser={id:'outra'};return {data}};
 assert.equal(await s.resumeProductionV1926(),false);assert.equal(s.productionPendingV1926(),pending);
 assert.equal(s.db.productionRuns.length,0);assert.equal(s.db.orders[0].status,'Em produção');
 assert.equal(await s.resumeProductionV1926(),false);assert.deepEqual(calls,['L']);
 s.cloudUser={id:'dono'};s.cloudClient.rpc=async(name,args)=>{calls.push(args.p_run.id);return {data}};
 assert.equal(await s.resumeProductionV1926(),true);assert.equal(s.productionPendingV1926(),null);
 assert.equal(s.db.productionRuns.length,1);assert.deepEqual(calls,['L','L']);
 if(!kind)assert.match(msgs[0],/Sem desconto de materiais/);
});
