'use strict';
// Correr na raiz do Backoffice. A gravação é simulada, com dados fictícios apenas.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require(require.resolve('jsdom',{paths:[process.cwd()]}));
const html=fs.readFileSync('index.html','utf8');
function part(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+1);
 assert.ok(i>=0&&j>i,a);
 return html.slice(i,j);
}
const line=name=>part('function '+name+'(','\n');
const code=[line('escapeHtml'),line('euro'),line('syncQuotePaymentFields'),line('quoteCountedQtyV1279'),line('quoteCountedQtyForSavedV1282'),
 part('function syncPackagingSelect(','function refreshCatalogItemAmountsV1('),
 part('function quoteCalc(','function quoteStatusOptions('),
 part('function editQuoteV1279(','function setQuoteStatus(')].join('\n');
const kraft='Caixa de ensaio',premium='Caixa premium';
function fixture({saveOK=true}={}){
 const noop=()=>{},messages=[],field={};
 const dom=new JSDOM(part('<label for="quotePaymentTerms"','<label for="quoteProduct"'));
 for(const id of ['quoteEditorTitle','quoteClient','quoteContact','quoteEmail','quoteEventDate','quoteValidUntil',
  'quoteNotes','quotePaymentTerms','quoteDepositPct','quoteBalanceDays','quotePaymentMethod','quoteBoxes',
  'quoteBox','quoteDiscountType','quoteDiscount','quoteCart','quoteSubtotal','quoteDiscountView','quoteSavingView','quoteTotal','quoteDepositView']){
  field[id]=dom.window.document.getElementById(id)||{value:''};
 }
 const db={quotes:[],settings:{},orders:[],clients:[],packaging:[{name:kraft,cost:.75,capacity:5},{name:premium,cost:2,capacity:6}]};
 const c=vm.createContext({...field,db,messages,Option:dom.window.Option,document:{getElementById:id=>field[id]},saves:0,clients:0,
  operationWarning:v=>messages.push(v),toast:v=>messages.push(v),go:noop,validCustomerEmail:()=>true,
  validCustomerPhone:()=>true,save(){c.saves++;return saveOK},upsertClientFromOrder:()=>{c.clients++;return 'C'},
  focusQuoteEditor:noop,quoteRequestedQtyV1280:()=>0,
  renderQuoteEventQtyGuardV1279:noop,quoteDiscountSuggestionV1277:()=>0,closeQuoteQtyDifferenceV1282:noop,
  todayISO:()=>'2026-12-30'});
 vm.runInContext(code,c);c.clearQuoteForm();
 const fill=()=>{
  field.quoteClient.value='Exemplo';field.quoteEmail.value='teste@example.invalid';
  field.quoteEventDate.value='2027-01-03';field.quoteValidUntil.value='2027-01-01';
  c.quoteCart=[{name:'Peça de teste',type:'free',price:2,cost:.5,qty:5}];
 };
 const box=(name,n)=>{field.quoteBox.value=name;field.quoteBoxes.value=String(n)};
 const save=()=>c.saveQuote();
 fill();return {field,db,c,box,save,fill,messages};
}
test('Orçamentos · um orçamento novo começa sem embalagem adicional',()=>{
 const s=fixture();
 assert.equal(s.field.quoteBox.value,'');
 s.save();
 const q=s.db.quotes[0];
 assert.deepEqual([q.box,q.boxes,q.boxCostSnapshot],['',0,0]);
});
test('Orçamentos · limpar um orçamento não transfere a última caixa para o seguinte',()=>{
 const s=fixture();s.box(premium,2);s.save();s.fill();s.save();
 assert.deepEqual(Array.from(s.db.quotes,q=>[q.box,q.boxes,q.boxCostSnapshot]),[[premium,2,2],['',0,0]]);
});
for(const qty of ['1.5','0','','-1','9007199254740992'])test('Orçamentos · invalidar quantidade de embalagens '+JSON.stringify(qty)+' antes de tocar no cliente',()=>{
 const s=fixture();s.box(kraft,qty);s.save();
 assert.deepEqual([s.c.saves,s.c.clients,s.db.quotes.length],[0,0,0]);
 assert.equal(s.field.quoteBox.value,kraft);
 assert.equal(s.field.quoteBoxes.value,qty);
});
test('Orçamentos · uma caixa escolhida sem custo confirmado não pode receber 0 € automaticamente',()=>{
 const s=fixture();s.db.packaging[0].cost='';s.box(kraft,1);s.save();
 assert.deepEqual([s.c.saves,s.c.clients,s.db.quotes.length],[0,0,0]);
});
test('Orçamentos · manter custo zero definido expressamente',()=>{
 const s=fixture();s.db.packaging[0].cost=0;s.box(kraft,2);s.save();
 const q=s.db.quotes[0];assert.deepEqual([q.box,q.boxes,q.boxCostSnapshot],[kraft,2,0]);
});
test('Orçamentos · manter seleção válida ao atualizar o seletor e o custo original numa edição',()=>{
 const s=fixture();s.box(kraft,2);s.c.syncPackagingSelect();s.save();
 const q=s.db.quotes[0];
 s.db.packaging[0].cost=2;s.c.editQuoteV1279(q.id);s.field.quoteNotes.value='Nota';s.save();
 assert.equal(s.db.quotes.length,1);assert.deepEqual([q.box,q.boxes,q.boxCostSnapshot],[kraft,2,.75]);
});
test('Orçamentos · conservar uma referência histórica ausente da lista e o custo do orçamento',()=>{
 const s=fixture();s.box(kraft,2);s.save();const q=s.db.quotes[0];s.db.packaging.shift();s.c.editQuoteV1279(q.id);s.save();
 assert.deepEqual([q.box,q.boxes,q.boxCostSnapshot],[kraft,2,.75]);
});
test('Orçamentos · uma gravação recusada não comunica sucesso nem limpa o editor',()=>{
 const s=fixture({saveOK:false});s.box(premium,2);s.save();
 assert.equal(s.c.saves,1);
 assert.doesNotMatch(s.messages.join(' '),/Orçamento guardado|com sucesso/i);
 assert.equal(s.field.quoteBox.value,premium);assert.equal(s.field.quoteBoxes.value,'2');
 assert.equal(s.c.quoteCart.length,1);
});
test('Orçamentos · o campo da quantidade acompanha a seleção e mantém o rascunho',()=>{
 const s=fixture();
 assert.equal(s.field.quoteBoxes.disabled,true);
 s.field.quoteBox.value=kraft;s.c.syncQuoteBoxesV1();
 assert.equal(s.field.quoteBoxes.disabled,false);
 assert.equal(s.field.quoteBoxes.value,'1');
 s.box(premium,3);s.c.syncQuoteBoxesV1();
 assert.equal(s.field.quoteBoxes.value,'3');
 s.field.quoteBoxes.value='';s.c.syncPackagingSelect();
 assert.equal(s.field.quoteBoxes.value,'');
 s.field.quoteBox.value='';s.c.syncQuoteBoxesV1();s.save();
 assert.deepEqual([s.db.quotes[0].box,s.db.quotes[0].boxes],['',0]);
});
test('Orçamentos · a remoção da referência durante a edição de um novo pedido exige confirmação',()=>{
 const s=fixture();s.box(kraft,1);
 s.db.packaging.shift();s.c.syncPackagingSelect();
 assert.equal(s.field.quoteBox.value,kraft);
 s.save();assert.equal(s.c.saves,0);assert.equal(s.c.clients,0);
});
test('Orçamentos · falha de escrita não cria o cliente ou uma cópia do orçamento',()=>{
 const s=fixture({saveOK:false});s.box(premium,2);
 s.c.upsertClientFromOrder=()=>{s.db.clients.push({id:'c'});return 'c'};
 s.save();
 assert.equal(s.db.clients.length,0);assert.equal(s.db.quotes.length,0);
 s.c.save=()=>true;s.save();
 assert.equal(s.db.clients.length,1);assert.equal(s.db.quotes.length,1);
 const q=s.db.quotes[0],before=structuredClone(q);s.c.editQuoteV1279(q.id);s.box(kraft,3);
 s.c.upsertClientFromOrder=()=>{s.db.clients[0].phone='teste';return 'c'};
 s.c.save=()=>false;s.save();
 assert.deepEqual(structuredClone(s.db.quotes[0]),before);
 assert.equal(s.db.clients[0].phone,undefined);assert.equal(s.field.quoteBoxes.value,'3');
});
test('Orçamentos · uma falha depois da escrita local não permite duplicar o pedido ao repetir',()=>{
 const s=fixture();s.box(kraft,2);
 s.c.save=(_scope,_intent,result)=>{result.persisted=true;return false};
 s.save();assert.equal(s.db.quotes.length,1);
 const id=s.db.quotes[0].id;
 assert.match(s.messages.at(-1),/sincroniza/);
 s.c.save=()=>true;s.save();
 assert.deepEqual(Array.from(s.db.quotes,q=>q.id),[id]);
});

const eventId='event-001';
function device({store=new Map(),event={request_id:eventId,customer_name:'Exemplo',event_date:'2027-07-12',email:'exemplo@example.invalid',unidade_qty:0,status:'new'}}={}){
 const s=fixture(),{db,c,field}=s;
 vm.runInContext([part('function save(scope=', 'function saveFromCloud('),
  part('function eventPersonalizationTextV1276(', 'function renderEventRequestsV1276('),
  part('async function setEventRequestStatusV1276(', 'function openQuoteOrder(')].join('\n'),c);
 const noop=()=>{},statusCalls=[];
 const failure={key:'',status:false};
 if(store.has('app'))Object.assign(db,JSON.parse(store.get('app')));
 Object.assign(c,{
   KEY:'app',REL_DIRTY:'pending',CLOUD_META:'meta',cloudApplying:false,
   localSaveFailedV1926:false,historyCopyV1:()=>null,stableStringify:JSON.stringify,
   planProductSaveV1:()=>db,relDetectChangedOrders:noop,renderAfterSaveV1800:noop,
   cloudMeta:()=>JSON.parse(store.get('meta')||'{}'),setCloudMeta:v=>store.set('meta',JSON.stringify(v)),showLocalSaveRecoveryV1926:noop,scheduleCloudPushV1860:noop,
   localStorage:{
    getItem:key=>store.get(key)??null,
    setItem(key,value){if(key===failure.key)throw Error('Falha simulada de escrita');store.set(key,value)},
    removeItem:key=>store.delete(key)
   },
   upsertClientFromOrder(name,contact,email){
    let client=db.clients.find(x=>x.email===email);
    if(!client)db.clients.push(client={id:'C',name,email});
    if(!client.phone&&contact)client.phone=contact;
    return client.id;
   },
   eventRequestsV1276:event.status==='converted'?[]:[structuredClone(event)],
   eventLeadRuleV1283:()=>({meets:true,available:20,required:10}),
   eventLeadSavedActionV1283:()=>null,
   cloudClient:{from(table){assert.equal(table,'artessencia_shop_event_requests');return {
    update({status}){return {eq(field,id){
     assert.equal(field,'request_id');assert.equal(id,eventId);statusCalls.push(status);
     return {in(col,states){
      assert.equal(col,'status');
      if(status==='converted'&&failure.status)return {error:new Error('Ensaio')};
      if(states.includes(event.status))event.status=status;
      return {error:null};
     }};
    }}}
   }}},
   loadEventRequestsV1276:async()=>{c.eventRequestsV1276=event.status==='converted'?[]:[structuredClone(event)]},
   renderEventRequestsV1276:noop,
 });
 const fromEvent=async()=>{
  c.eventRequestToQuoteV1276(eventId);await tick();
  if(!c.quoteCart.length&&c.currentEventRequestV1277===eventId){
   c.quoteCart=[{name:'Peça de teste',type:'free',price:2,cost:.5,qty:5}];
   s.box(kraft,1);
  }
 };
 return {...s,store,event,statusCalls,failure,fromEvent,local:()=>JSON.parse(store.get('app')||'{}')};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Controlo · pedido de evento e gravação sem falhas',async()=>{
 const d=device();await d.fromEvent();d.save();await tick();
 assert.equal(d.local().quotes[0].eventRequestId,eventId);
 assert.equal(d.local().quotes.length,1);assert.equal(d.event.status,'converted');
 assert.deepEqual(d.statusCalls,['reviewing','converted']);
});
test('Controlo · falha antes da escrita e repetição no mesmo dispositivo',async()=>{
 const d=device();await d.fromEvent();d.failure.key='app';d.save();await tick();
 assert.equal(d.db.quotes.length,0);assert.equal(d.db.clients.length,0);
 assert.equal(d.local().quotes,undefined);
 assert.equal(d.field.quoteBox.value,kraft);assert.equal(d.c.quoteCart.length,1);
 assert.equal(d.event.status,'reviewing');
 d.failure.key='';d.save();await tick();assert.equal(d.local().quotes.length,1);
 assert.equal(d.event.status,'converted');
});
test('Controlo · editar um orçamento com sinal antigo após uma escrita recusada',async()=>{
 const d=device();d.box(kraft,1);d.save();
 const q=d.db.quotes[0];Object.assign(q,{depositPaid:5,paymentHistory:[{id:'P1',amount:5}],notes:'Nota original'});
 d.c.save();const original=d.local();d.c.editQuoteV1279(q.id);d.field.quoteNotes.value='Nota editada';d.field.quoteContact.value='contacto-ficticio';
 d.failure.key='app';d.save();await tick();
 assert.deepEqual(d.local(),original);assert.deepEqual(JSON.parse(JSON.stringify(d.db)),original);
 d.failure.key='';d.save();await tick();const saved=d.local();
 assert.equal(saved.quotes.length,1);assert.equal(saved.quotes[0].id,q.id);
 assert.equal(saved.quotes[0].notes,'Nota editada');assert.equal(saved.quotes[0].depositPaid,5);
 assert.deepEqual(saved.quotes[0].paymentHistory,[{id:'P1',amount:5}]);
 assert.equal(saved.clients[0].phone,'contacto-ficticio');
});
test('Retoma · falha após escrita local e repetição devem concluir o pedido de evento',async()=>{
 const d=device();await d.fromEvent();d.failure.key='pending';d.save();await tick();
 assert.equal(d.local().quotes.length,1);const id=d.local().quotes[0].id;
 assert.equal(d.event.status,'reviewing');
 d.failure.key='';d.save();await tick();
 assert.equal(d.local().quotes.length,1);assert.equal(d.local().quotes[0].id,id);
 assert.equal(d.event.status,'converted');
});
for(const fault of ['pending','status']){
 test('Retoma · após falha em '+fault+', reabrir o pedido no mesmo dispositivo não cria uma cópia',async()=>{
  const d=device();await d.fromEvent();if(fault==='pending')d.failure.key='pending';else d.failure.status=true;
  d.save();await tick();assert.equal(d.local().quotes.length,1);assert.equal(d.event.status,'reviewing');
  const id=d.local().quotes[0].id;
  const second=device({store:d.store,event:d.event});await second.fromEvent();
  assert.equal(second.c.editingQuoteIdV1279,id);
  assert.equal(second.field.quoteBox.value,kraft);
  second.save();await tick();assert.equal(second.event.status,'converted');
  assert.deepEqual(second.local().quotes.map(q=>[q.id,q.eventRequestId]),[[id,eventId]]);
 });
}
test('Recuperação · o botão genérico de retoma tem de deixar a alteração pendente se falhou REL_DIRTY',async()=>{
 const d=device();const c=d.c;
 let scheduled;
 const noop=()=>{};
 Object.assign(c,{cloudStartupDone:true,cloudHydrating:false,stockReadActiveV1:()=>false,cloudBusy:false,cloudPushRunning:false,cloudPushPending:false,cloudPushTimer:null,
  cloudConflict:false,hasPendingProductEditsV19102:()=>false,hasRestorePendingV12645:()=>false,
  setTimeout:cb=>(scheduled=cb,1),clearTimeout:noop,renderCloudUI:noop,
  productionBusyV1926:false,productionPendingV1926:()=>false,localSaveFailedV1926:false,
  cloudPushNow:async()=>{if(c.productionBlockedV1926())return false;throw Error('Não deve enviar enquanto existir falha local.')}
 });
 vm.runInContext([part('function cloudMeta(){','function cloudLogMsg('),line('productionBlockedV1926'),
  part('function operationalLocalPendingV1949(','function applyOperationalCloudRowSafelyV1949('),
  part('function scheduleCloudPushV1860(','function scheduleRelationalSync(')].join('\n'),c);
 d.failure.key='pending';d.save();
 assert.equal(d.local().quotes.length,1);assert.equal(c.localSaveFailedV1926,true);
 assert.equal(c.cloudPushPending,true);await scheduled();assert.equal(c.cloudPushPending,false);
 d.failure.key='';
 assert.equal(c.save(),true);
 assert.equal(c.operationalLocalPendingV1949(),true);
});
test('Recuperação · o botão do aviso deve guardar o orçamento após a escrita principal falhar',async()=>{
 const d=device();const c=d.c;
 const dom=new JSDOM('<body></body>');
 const doc=dom.window.document;
 const byId=doc.getElementById.bind(doc);
 doc.getElementById=id=>d.field[id]||byId(id);
 c.document=doc;
 vm.runInContext(part('function showLocalSaveRecoveryV1926(', "window.addEventListener('beforeunload'"),c);
 d.failure.key='app';d.save();await tick();
 assert.equal(d.db.quotes.length,0);
 assert.equal(d.c.quoteCart.length,1);
 d.failure.key='';
 const retry=doc.querySelector('#localSaveRecoveryV1926 button:last-child');assert.ok(retry);
 retry.click();await tick();
 assert.equal(d.local().quotes.length,1);
});
test('Retoma · a atualização tardia para «em análise» deve respeitar uma conversão concluída',async()=>{
 const d=device();const c=d.c;
 let complete;
 const before=c.cloudClient.from;
 c.cloudClient.from=table=>({update:payload=>({eq:(field,id)=>({in:(...args)=>{
  const finish=()=>before(table).update(payload).eq(field,id).in(...args);
  return payload.status==='reviewing'?new Promise(resolve=>{complete=()=>resolve(finish())}):finish();
 }})})});
 await d.fromEvent();
 d.save();await tick();assert.equal(d.event.status,'converted');
 complete();await tick();
 assert.equal(d.event.status,'converted');
});
test('Retoma · um formulário antigo não duplica o pedido nem altera o cliente',async()=>{
 const d=device();await d.fromEvent();
 d.db.quotes.push({id:'anterior',eventRequestId:eventId});d.save();
 assert.equal(d.db.quotes.length,1);assert.equal(d.db.clients.length,0);assert.equal(d.local().quotes,undefined);
});
test('Retoma · bloquear associações ambíguas e pedidos já convertidos em encomenda',async()=>{
 for(const duplicate of [true,false]){
  const d=device();d.db.quotes.push({id:'original',eventRequestId:eventId});
  if(duplicate)d.db.quotes.push({id:'outro',eventRequestId:eventId});
  else d.db.orders.push({sourceQuoteId:'original'});
  await d.fromEvent();assert.equal(d.c.editingQuoteIdV1279,null);
  assert.equal(d.c.currentEventRequestV1277,null);assert.deepEqual(d.statusCalls,[]);
 }
});
test('Retoma · não transferir um orçamento entre pedidos se o vínculo mudou',async()=>{
 const d=device();await d.fromEvent();d.save();await tick();
 d.c.editQuoteV1279(d.db.quotes[0].id);d.db.quotes[0].eventRequestId='outro';
 d.save();assert.equal(d.db.quotes[0].eventRequestId,'outro');
 assert.equal(d.db.quotes[0].statusHistory.length,1);
});
test('Retoma · a gravação de um orçamento não reativa um pedido arquivado',async()=>{
 const d=device();await d.fromEvent();d.event.status='dismissed';d.save();await tick();
 assert.equal(d.event.status,'dismissed');
});

test('Orçamentos · o editor não altera um pedido com a conversão pendente',()=>{
 const s=fixture();s.save();const id=s.db.quotes[0].id;
 s.c.editQuoteV1279(id);s.field.quoteNotes.value='Edição concorrente';
 const before=structuredClone(s.db),writes=s.c.saves;
 vm.runInContext('pendingQuoteWritesV1.add(db.quotes[0].id)',s.c);
 s.save();assert.deepEqual(structuredClone(s.db),before);assert.equal(s.c.saves,writes);
 assert.equal(s.field.quoteNotes.value,'Edição concorrente');
 vm.runInContext('pendingQuoteWritesV1.delete(db.quotes[0].id)',s.c);
 s.save();assert.equal(s.db.quotes[0].notes,'Edição concorrente');
});
