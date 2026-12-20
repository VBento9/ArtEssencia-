const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');const {JSDOM}=require('jsdom');
const tick=()=>new Promise(setImmediate);
function setup({custom=false,rejectQuote=false}={}){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://test.invalid',runScripts:'outside-only'}),w=dom.window,calls=[],messages=[];
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 Object.assign(w,{cloudUser:{id:'test-user'},unlocked:true,KEY:'fixture',REL_DIRTY:'dirty',PRODUCTION_PENDING_V1926:'pending',cloudBusy:false,cloudPushRunning:false,cloudHydrating:false,cloudStartupDone:true,productionBusyV1926:false,
 db:{products:[{code:'V1',name:'Vela de teste',category:'Velas',price:10}],orders:[],cash:[]},
 FragranceLedger:require('../fragrance-ledger.js'),readyStockSaleCostV20261202:()=>({cost:3}),readyStockInventory:()=>new Map([['V1',{available:5}]]),escapeHtml:s=>s,euro:n=>Number(n).toFixed(2)+' €',productUsableV1803:()=>true,visualProductImageV192:()=>'',effectiveProduct:()=>({cost:3}),ensureLineDetailedCostSnapshotV1769:l=>l,
 toast:m=>messages.push(m),productionBlockedV1926:()=>false,relDetectChangedOrders:()=>{},cloudMeta:()=>({}),relOrderPendingSet:()=>new Set(),scheduleCloudPushV1860:()=>{},ensureCloudSession:async()=>({id:'test-user'}),fetchCloudRowAuthoritative:async()=>({revision:1}),operationalCloudSnapshotV139:()=>({}),operationalCloudRowSnapshotV1858:()=>({}),stableStringify:JSON.stringify,
 getDeviceId:()=> 'test-device',relUuid:o=>o._rid||'05c76413-1afc-4bc8-82ec-000000000101',todayISO:()=> '2026-11-29',productionPendingV1926:()=>null,
 resumeProductionV1926:async()=>{calls.push({kind:'commit',pending:JSON.parse(w.localStorage.getItem('pending'))});w.localStorage.removeItem('pending');return true;},
 cloudClient:{rpc:async(name,args)=>{calls.push({kind:'quote',name,args});if(rejectQuote)return {error:{message:'CODE_UNAVAILABLE'}};const sub=args.p_draft.subtotal;return {data:{ok:true,application:{code:args.p_code,prize:{kind:custom?'custom':'percent',label:custom?'SACO PERSONALIZADO':'10% DESCONTO'},total:custom?sub:sub*.9}}};}}
 });w.eval(fs.readFileSync('direct-sale-pos.js','utf8'));w.openDirectSalePOS();return {dom,w,calls,messages,get:id=>w.document.getElementById(id)};
}
test('POS requires validated quote, shows net total and persists one recoverable request without creating client',async()=>{const f=setup();try{f.w.document.querySelector('#posProducts button').click();f.get('posPromoCode').value='NAT26-123456789ABC';f.get('posPromoCode').dispatchEvent(new f.w.Event('input'));f.get('posFinish').click();await tick();assert.equal(f.calls.length,0);assert.match(f.messages.at(-1),/Valida/);f.get('posPromoValidate').click();await tick();assert.equal(f.get('posTotal').textContent,'9.00 €');f.get('posFinish').click();await tick();await tick();const req=f.calls.find(c=>c.kind==='commit').pending;assert.equal(req.args.p_order.promoExpectedTotal,9);assert.equal(req.args.p_order.clientId,null);assert.equal(req.args.p_order.promoCode,'NAT26-123456789ABC');assert.equal(f.w.db.orders.length,0,'Only canonical RPC response can add order/stock/cash');}finally{f.dom.window.close();}});
test('custom benefit cannot be handed out without explicit owner preparation acknowledgement',async()=>{const f=setup({custom:true});try{f.w.document.querySelector('#posProducts button').click();f.get('posPromoCode').value='ART26-123456789ABC';f.get('posPromoValidate').click();await tick();assert.equal(f.get('posCustomPreparedLabel').hidden,false);f.get('posFinish').click();await tick();assert.equal(f.calls.filter(c=>c.kind==='commit').length,0);f.get('posCustomPrepared').checked=true;f.get('posFinish').click();await tick();await tick();assert.equal(f.calls.find(c=>c.kind==='commit').pending.args.p_order.promoCustomPrepared,true);}finally{f.dom.window.close();}});
test('invalid quote leaves gross total visible and cannot reach payment transaction',async()=>{const f=setup({rejectQuote:true});try{f.w.document.querySelector('#posProducts button').click();f.get('posPromoCode').value='NAT26-123456789ABC';f.get('posPromoValidate').click();await tick();assert.equal(f.get('posTotal').textContent,'10.00 €');assert.match(f.get('posPromoStatus').textContent,/reservado, utilizado/);f.get('posFinish').click();await tick();assert.equal(f.calls.filter(c=>c.kind==='commit').length,0);}finally{f.dom.window.close();}});

function refusedFixture(){
 return {userId:'test-user',args:{p_order:{status:'Entregue',_rid:'teste',payment:'MB Way',
  items:[{code:'V1',name:'Vela de teste',qty:1,price:10,readyStockTracked:true}],
  readyLocationV1:[{code:'V1',id:'B',name:'Estúdio',qty:1}]}}};
}
test('a loja esgotada não muda sozinha mesmo que exista só uma alternativa',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  w.cloudUser={id:'test-user'};w.db.settings={readyShopsV1:[{id:'A',name:'Atelier'}]};
  w.readySaleLocationsV1=()=>[{code:'V1',name:'Vela de teste',qty:1,options:[{id:'A',name:'Atelier',available:5}],error:''}];
  assert(w.recoverRefusedSaleV1(refusedFixture(),'Stock alterado.'));
  assert.equal(get('posLocation0').value,'');assert.equal(get('posFinish').disabled,true);
  assert.match(get('posLocations').textContent,/Estúdio já não tem/);
  get('posLocation0').value='A';get('posLocation0').dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(get('posFinish').disabled,false);assert.equal(calls.length,0);
  w.db.settings.readyShopsV1=[];w.cloudPullNow=async()=>true;
  get('posRefreshReview').click();await tick();
  assert.equal(get('posFinish').disabled,true);
  assert.match(get('posLocations').textContent,/origem anterior/);assert.equal(calls.length,0);
 }finally{dom.window.close()}
});
test('a conta diferente não vê a seleção recuperada em sessão bloqueada',()=>{
 const {w,get,dom,calls}=setup();
 try{
  const draft=refusedFixture();draft.args.p_order.contact='contacto de ensaio';draft.args.p_order.promoCode='TESTE';
  w.unlocked=false;w.closeDirectSalePOSOnLock();w.cloudUser={id:'test-user'};
  assert(w.recoverRefusedSaleV1(draft,'Stock alterado.'));
  assert.equal(get('directSalePOS').open,false);
  w.unlocked=true;w.cloudUser={id:'outra'};w.openDirectSalePOS();
  assert.equal(get('posPromoContact').value,'');assert.equal(get('posLines').querySelectorAll('.pos-line').length,0);
  w.cloudUser={id:'test-user'};w.openDirectSalePOS();assert.equal(get('posPromoContact').value,'contacto de ensaio');
  w.cloudUser=null;w.closeDirectSalePOSOnLock();w.cloudUser={id:'outra'};w.openDirectSalePOS();
  assert.equal(get('posPromoContact').value,'');assert.equal(get('posLines').querySelectorAll('.pos-line').length,0);
  assert.equal(calls.length,0);
 }finally{dom.window.close()}
});
test('uma edição recusada continua em memória quando o separador não consegue guardar',()=>{
 const {w,get,dom,calls}=setup();
 try{
  w.cloudUser={id:'test-user'};w.Storage.prototype.setItem=()=>{throw new Error('Sem espaço')};
  assert(w.recoverRefusedSaleV1(refusedFixture(),'Stock alterado.'));
  assert.match(get('posSaveError').textContent,/apenas em memória/);
  assert.equal(get('posMethod').value,'MB Way');assert.equal(get('posLines').querySelectorAll('.pos-line').length,1);
  assert.equal(calls.length,0);
 }finally{dom.window.close()}
});
test('a recusa de uma devolução aparece no histórico, sem criar uma nova venda',()=>{
 const {w,get,dom,calls}=setup();
 try{
  w.cloudUser={id:'test-user'};
  w.db.orders=[{id:'D-1',source:'direct_sale',status:'Entregue',items:[{name:'Vela',qty:1}],paid:10}];
  w.calcOrder=()=>({total:10});
  const pending={userId:'test-user',args:{p_order:{id:'D-1',status:'Cancelado'}}};
  assert(w.recoverRefusedSaleV1(pending,'A disponibilidade mudou.'));
  const alert=get('posRefundError');
  assert.match(alert.textContent,/Devolução não registada.*disponibilidade/);
  assert(!alert.closest('[hidden]'));
  assert.equal(alert.closest('[data-pos-list]').querySelectorAll('article').length,1);
  assert.equal(get('posLines').querySelectorAll('.pos-line').length,0);
  assert.equal(calls.length,0);
 }finally{dom.window.close()}
});

function writePosField(w,id,value){
 const field=w.document.getElementById(id);
 field.value=value;
 field.dispatchEvent(new w.Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}));
}
function changePosAccount(w,id){
 w.unlocked=false;w.cloudUser=null;w.closeDirectSalePOSOnLock();
 w.cloudUser={id};w.unlocked=true;w.openDirectSalePOS();
}
function delayedPosAnswer(){
 let send;
 const result=new Promise(resolve=>{send=resolve});
 return {result,send};
}
function posQuoteAnswer(code,total){
 return {data:{ok:true,application:{code,total,prize:{kind:'percent',label:'Desconto de ensaio'}}}};
}

test('na troca A → B → A cada conta conserva a sua edição e a promoção de A precisa de nova validação',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  w.ensureCloudSession=async()=>w.cloudUser;
  get('posProducts').querySelector('button').click();
  writePosField(w,'posMethod','MB Way');
  writePosField(w,'posPromoCode','TESTE-A');writePosField(w,'posPromoContact','900000001');
  get('posPromoValidate').click();await tick();
  assert.equal(get('posTotal').textContent,'9.00 €');
  changePosAccount(w,'outra');
  assert.equal(get('posLines').querySelectorAll('.pos-line').length,0);
  assert.equal(get('posPromoCode').value,'');assert.equal(get('posPromoContact').value,'');
  assert.notEqual(get('posMethod').value,'MB Way');assert.equal(get('posFinish').disabled,true);
  get('posProducts').querySelector('button').click();
  writePosField(w,'posPromoContact','900000002');
  changePosAccount(w,'test-user');
  assert.equal(get('posLines').querySelectorAll('.pos-line').length,1);
  assert.equal(get('posPromoCode').value,'TESTE-A');assert.equal(get('posPromoContact').value,'900000001');
  assert.equal(get('posMethod').value,'MB Way');assert.equal(get('posTotal').textContent,'10.00 €');
  get('posFinish').click();await tick();
  assert.deepEqual(calls.map(c=>c.kind),['quote']);
  changePosAccount(w,'outra');
  assert.equal(get('posPromoContact').value,'900000002');
 }finally{dom.window.close()}
});

test('se a conta muda durante a leitura da sessão não envia o contacto para validar o código',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  get('posProducts').querySelector('button').click();
  writePosField(w,'posPromoCode','TESTE-A');writePosField(w,'posPromoContact','900000001');
  const session=delayedPosAnswer();w.ensureCloudSession=()=>session.result;
  get('posPromoValidate').click();await tick();
  w.cloudUser={id:'outra'};session.send(w.cloudUser);await tick();
  assert.equal(calls.length,0);
  w.openDirectSalePOS();assert.equal(get('posPromoContact').value,'');
 }finally{dom.window.close()}
});

test('uma resposta promocional tardia da conta anterior não concede desconto à nova conta',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  get('posProducts').querySelector('button').click();writePosField(w,'posPromoCode','TESTE');
  const quote=delayedPosAnswer();let requests=0;
  w.cloudClient.rpc=()=>{requests++;return quote.result};
  get('posPromoValidate').click();await tick();assert.equal(requests,1);
  changePosAccount(w,'outra');
  get('posProducts').querySelector('button').click();writePosField(w,'posPromoCode','TESTE');
  quote.send(posQuoteAnswer('TESTE',7));await tick();
  assert.equal(get('posTotal').textContent,'10.00 €');
  changePosAccount(w,'test-user');
  assert.equal(get('posTotal').textContent,'10.00 €');
  get('posFinish').click();await tick();assert.equal(calls.length,0);
 }finally{dom.window.close()}
});

test('mudar de conta durante a verificação do stock impede a criação do pagamento',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  get('posProducts').querySelector('button').click();
  const stock=delayedPosAnswer();let reads=0;
  w.fetchCloudRowAuthoritative=()=>{reads++;return stock.result};
  get('posFinish').click();await tick();assert.equal(reads,1);
  w.cloudUser={id:'outra'};stock.send({revision:1});await tick();await tick();
  assert.equal(calls.length,0);
  assert.equal(w.localStorage.getItem('pending'),null);
 }finally{dom.window.close()}
});

test('ao trocar o código enquanto a sessão está a ser verificada só o código visível pode ser aplicado',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  get('posProducts').querySelector('button').click();writePosField(w,'posPromoCode','PRIMEIRO');
  const session=delayedPosAnswer();w.ensureCloudSession=()=>session.result;
  get('posPromoValidate').click();await tick();
  writePosField(w,'posPromoCode','SEGUNDO');session.send(w.cloudUser);await tick();
  assert.equal(get('posPromoCode').value,'SEGUNDO');assert.equal(get('posTotal').textContent,'10.00 €');
  get('posFinish').click();await tick();assert.equal(calls.length,0);
  get('posPromoValidate').click();await tick();assert.equal(calls[0].args.p_code,'SEGUNDO');
  get('posFinish').click();await tick();await tick();
  assert.equal(calls[1].pending.args.p_order.promoCode,'SEGUNDO');
 }finally{dom.window.close()}
});

test('um toque repetido em Validar código não deixa uma resposta antiga substituir a mais recente',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  get('posProducts').querySelector('button').click();writePosField(w,'posPromoCode','TESTE');
  const requests=[];
  w.cloudClient.rpc=()=>{const req=delayedPosAnswer();requests.push(req);return req.result};
  get('posPromoValidate').click();await tick();get('posPromoValidate').click();await tick();
  assert.ok([1,2].includes(requests.length));
  requests.at(-1).send(posQuoteAnswer('TESTE',8));await tick();
  assert.equal(get('posTotal').textContent,'8.00 €');
  if(requests.length===2){requests[0].send(posQuoteAnswer('TESTE',9));await tick()}
  assert.equal(get('posTotal').textContent,'8.00 €');
  get('posFinish').click();await tick();await tick();
  assert.equal(calls.length,1);assert.equal(calls[0].pending.args.p_order.promoExpectedTotal,8);
 }finally{dom.window.close()}
});

test('após falha na atualização conserva a seleção e só permite confirmar depois de uma leitura bem-sucedida',async()=>{
 const {w,get,dom,calls}=setup();
 try{
  w.db.settings={readyShopsV1:[{id:'B',name:'Estúdio'}]};
  w.readySaleLocationsV1=()=>[{code:'V1',name:'Vela de teste',qty:1,options:[{id:'B',name:'Estúdio',available:5}],error:''}];
  assert(w.recoverRefusedSaleV1(refusedFixture(),'Stock alterado.'));
  const reads=[];let available=false;
  w.cloudPullNow=async force=>{reads.push(force);return available};
  get('posRefreshReview').click();await tick();
  assert.equal(get('posFinish').disabled,true);assert.equal(get('posLocation0'),null);assert.match(get('posLocations').textContent,/Stock por confirmar/);
  assert.equal(get('posMethod').value,'MB Way');
  writePosField(w,'posMethod','Multibanco');
  assert.equal(get('posFinish').disabled,true);
  get('posFinish').dispatchEvent(new w.Event('click'));await tick();assert.equal(calls.length,0);
  available=true;get('posRefreshReview').click();await tick();
  assert.deepEqual(reads,[false,false]);assert.equal(get('posLocation0').value,'B');assert.equal(get('posFinish').disabled,false);
  assert.equal(calls.length,0);assert.equal(get('posMethod').value,'Multibanco');
  get('posFinish').click();await tick();await tick();
  assert.equal(calls.length,1);assert.equal(calls[0].pending.args.p_order.payment,'Multibanco');
 }finally{dom.window.close()}
});

test('retirar um aroma da venda recuperada mantém a nova distribuição ao recarregar',async()=>{
 const first=setup(),next=setup();
 try{
  for(const {w} of [first,next]){
   w.db.settings={manualFragranceLibraryV1:['Lavanda','Verbena'].map((name,i)=>({
    id:'fr'+(i+1),name,capacityUnits:100000,movements:[{type:'refill',delta:100000}]
   }))};
   w.db.stock=[{name:'Fragrância',qty:50,unit:'ml',unitCost:.11}];
   w.db.productRecipes={V1:[{item:'Fragrância',qty:5}]};
  }
  const pending=refusedFixture();
  delete pending.args.p_order.readyLocationV1;
  Object.assign(pending.args.p_order.items[0],{qty:2,fragranceSelectionV1:[{id:'fr1',qty:1},{id:'fr2',qty:1}],fragranceLibraryPolicyV1:'already_accounted'});
  assert(first.w.recoverRefusedSaleV1(pending,'Stock alterado.'));
  const remove=[...first.get('posLines').querySelectorAll('fieldset button')].find(b=>b.textContent==='Retirar aroma');
  remove.click();await tick();
  assert.match(first.get('posLines').textContent,/Verbena: 10 ml/);
  const storage=first.w.sessionStorage;
  for(let i=0;i<storage.length;i++)next.w.sessionStorage.setItem(storage.key(i),storage.getItem(storage.key(i)));
  next.w.openDirectSalePOS();
  assert.match(next.get('posLines').textContent,/Verbena: 10 ml/);
  assert.equal(next.get('posLines').querySelectorAll('fieldset select').length,1);
  assert.equal(next.calls.length,0);
 }finally{first.dom.window.close();next.dom.window.close()}
});
test('uma venda nova aguarda a contagem completa mesmo sem uma venda recusada',async()=>{
 const {dom,w,get,calls}=setup();
 try{
  let pending=true,reads=0;
  w.aeStockReadPendingV1=()=>pending;
  const refresh=()=>w.dispatchEvent(new w.Event('ae-stock-read-change'));
  refresh();
  assert.equal(get('posFinish').disabled,true);
  assert.match(get('posProducts').textContent,/Disponibilidade por confirmar/);
  assert.equal(get('posRefreshReview').hidden,false);
  w.cloudPullNow=async(force,options)=>{if(force===false&&options.verifyStock===true)reads++;pending=false;return true};
  get('posRefreshReview').click();await tick();
  assert.equal(reads,1);
  get('posProducts').querySelector('button').click();
  assert.equal(get('posFinish').disabled,false);
  pending=true;refresh();
  assert.equal(get('posFinish').disabled,true);
  get('posFinish').dispatchEvent(new w.Event('click'));await tick();
  assert.deepEqual(calls,[]);
 }finally{dom.window.close()}
});
