'use strict';
// Ensaio sem rede. A única mutação admitida em memória é a resposta do servidor simulado.
const test=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom'),fs=require('node:fs'),path=require('node:path');
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const uuid='00000000-0000-4000-8000-000000000001';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const standard=[{code:'LT',name:'Lavanda',id:'lav',physical:3,reserved:1,free:2},
 {code:'AN',name:'',id:'',physical:2,reserved:1,free:1}];
async function setup(t,open=true){
 const dom=new JSDOM('<section id="orders"><div class="orders-new-wrap-v1728"></div></section>',
  {runScripts:'outside-only',url:'https://ensaio.invalid'});
 const w=dom.window,$=s=>w.document.querySelector(s),all=s=>[...w.document.querySelectorAll(s)];
 t.after(()=>dom.window.close());
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 const calls=[],updates=[],notices=[];
 Object.assign(w,{unlocked:true,cloudStartupDone:true,cloudHydrating:false,cloudBusy:false,cloudApplying:false,
  cloudForegroundRunningV19231:false,cloudValidationFailureV19131:false,orderWritesV1:false,productSyncBusyV19104:false,
  localAccountMismatchV1:()=>false,productionBlockedV1926:()=>false,operationalLocalPendingV1949:()=>false,relOrderPendingSet:()=>new Set(),
  cloudMeta:()=>({verified:true}),aeStockReadPendingV1:()=>false,stockReadActiveV1:()=>false,cloudUser:{id:'ensaio'},
  toast:msg=>notices.push(msg),confirm:()=>true,euro:n=>n.toFixed(2)+' €',todayISO:()=> '2098-01-01',deliveryClosureIsClosed:day=>day==='2098-01-03',
  productUsableV1803:p=>!p.archivedV1803,isQuarantinedProductClient:c=>c.bad,nextManualOrderId:async()=>'AS-2098-0123',
  ensureLineCostSnapshotV134:x=>({...x,cost:4}),ensureLineDetailedCostSnapshotV1769:x=>x,
  captureOrderTechnicalSnapshotV1757:o=>{o.technicalSnapshotV1757={version:1}},
  refreshReadyOrdersV1:async result=>{updates.push(result);return true},
  db:{orders:[],products:[{code:'LT',name:'Lata',price:12.5},{code:'AN',name:'Anjo',price:3}],
    clients:[{_rid:uuid,name:'Cliente de ensaio',phone:'123456789'}, {_rid:uuid,name:'Não é cliente',bad:true},{name:'Sem sincronizar'}],
    settings:{manualFragranceLibraryV1:[{id:'lav',name:'Lavanda',catalogMinimumUnitsV1:1,movements:[{type:'refill',delta:0}]},
     {id:'fig',name:'Figo',catalogMinimumUnitsV1:1,movements:[{type:'refill',delta:6000}]}]},
    productRecipes:{LT:[{item:'Fragrância',qty:5,unit:'ml'}],AN:[{item:'Pó de cerâmica',qty:80,unit:'g'}]},stock:[]}
 });
 w.cloudClient={auth:{getUser:async()=>({data:{user:w.cloudUser}})},rpc:async(name,args)=>{
  calls.push({name,args});
  if(name==='artessencia_ready_options_v1')return {data:standard};
  if(name==='artessencia_ready_order_result_v1')return {data:w.saved||null};
  if(name!=='artessencia_reserve_ready_v1')throw Error('Chamada inesperada');
  if(w.reject)return {error:{message:w.reject}};
  w.saved={order:{...args.p_order,readyTokenV1:args.p_token}};
  if(w.lost)throw Error('offline');return {data:w.saved};
 }};
 w.eval(source('fragrance-ledger.js'));w.eval(source('ready-orders-v1.js'));
 const set=(sel,value,i=0)=>{const s=all(sel)[i];s.value=value;s.dispatchEvent(new w.Event('change',{bubbles:true}))};
 const form=async()=>{$('#readyOrderOpenV1').click();await tick()};
 if(open)await form();
 const fill=()=>{set('#roClient',uuid);set('#roDate','2098-01-02');set('#roMethod','MB Way');set('[data-ro=code]','LT')};
 const send=async()=>{$('#roSubmit').click();await tick()};
 return {w,$,all,calls,updates,notices,set,fill,send,form};
}
test('Peça pronta com a biblioteca a zero, pagamento pendente e duplo toque',async t=>{
 const {w,$,fill,updates,calls}=await setup(t);const db=JSON.stringify(w.db);
 assert.equal($('#roClient').length,2);fill();
 assert.match($('[data-ro=balance]').textContent,/Físico 3 · Reservado 1 · Livre 2/);
 $('#roSubmit').click();$('#roSubmit').click();await tick();
 assert.equal(updates.length,1);assert.equal(calls.length,2);
 const order=updates[0].order;
 assert.equal(order.client_id,uuid);assert.equal(order.paid,0);
 assert.equal(order.items[0].fragranceLibraryPolicyV1,'already_accounted');
 assert.equal(order.items[0].fragranceSelectionV1[0].id,'lav');
 assert.equal(order.items[0].cost,undefined);
 assert.equal(JSON.stringify(w.db),db);assert.equal(w.localStorage.length,0);
});
test('Reserva mista, pagamento parcial, produção sem substituir o aroma e ficha congelada',async t=>{
 const {$,all,updates,set,fill,send}=await setup(t);fill();
 $('#roMake').click();set('[data-ro=code]','LT',1);
 const aromas=all('[data-ro=aroma]')[1];
 assert.doesNotMatch(aromas.textContent,/Lavanda/);assert.match(aromas.textContent,/Figo/);
 set('#roPaid','part');set('#roPaidValue','5.25');
 assert.match($('#roSummary').textContent,/Total 25.00 .*Falta 19.75/);
 await send();const {order}=updates[0];assert.equal(order.paid,5.25);
 assert.equal(order.items[1].fulfillment,'make');assert.equal(order.items[1].fragranceSelectionV1[0].quantityPerUnit,5);
 assert.equal(order.technicalSnapshotV1757.version,1);assert.equal(order.items[1].cost,4);
});
test('Não permite exceder a mesma unidade, a matéria-prima ou o valor devido',async t=>{
 const {$,updates,calls,set,fill,send}=await setup(t);fill();
 $('#roMore').click();set('[data-ro=code]','LT',1);set('[data-ro=qty]','2',1);await send();
 assert.match($('#roMessage').textContent,/excede/);set('[data-ro=qty]','1',1);
 $('#roMake').click();set('[data-ro=code]','LT',2);set('[data-ro=qty]','2',2);await send();
 assert.match($('#roMessage').textContent,/não chega/);set('[data-ro=qty]','1',2);
 set('#roPaid','part');set('#roPaidValue','44.00');await send();assert.equal(calls.length,1);
 set('#roPaid','full');await send();assert.equal(updates[0].order.paid,37.5);
});
test('Sem fragrância, erro de stock na Cloud e repetição após revisão',async t=>{
 const {w,$,set,fill,updates,send}=await setup(t);fill();set('[data-ro=code]','AN');
 set('#roDate','2098-01-03');await send();assert.match($('#roMessage').textContent,/levantamento/);
 set('#roDate','2098-01-02');w.reject='READY_STOCK_UNAVAILABLE';await send();
 assert.equal(updates.length,0);assert.equal(w.localStorage.length,0);assert.match($('#roMessage').textContent,/stock livre/);
 w.reject='';$('#roRefresh').click();await tick();await send();
 assert.equal(updates[0].order.items[0].fragranceSelectionV1.length,0);
});
test('Uma resposta perdida guarda apenas o token e consulta a reserva sem repetir o recebimento',async t=>{
 const {w,$,calls,set,fill,updates,send,form}=await setup(t);fill();set('#roPaid','full');w.lost=true;await send();
 assert.equal(updates.length,0);assert.equal(w.localStorage.length,1);
 assert.equal(w.localStorage.getItem(w.localStorage.key(0)),calls[1].args.p_token);
 $('#roClose').click();await form();
 assert.equal(updates.length,1);assert.equal(updates[0].order.paid,12.5);
 assert.equal(calls.filter(x=>x.name==='artessencia_reserve_ready_v1').length,1);
 assert.equal(w.localStorage.length,0);
});
test('Falha de sincronização local mantém comprovativo, sem criar segunda reserva',async t=>{
 const {w,$,calls,fill,send}=await setup(t);fill();
 w.refreshReadyOrdersV1=async()=>false;await send();assert.equal(w.localStorage.length,1);
 assert.match($('#roMessage').textContent,/guardada na Cloud/);
 w.refreshReadyOrdersV1=async()=>true;$('#roCheck').click();await tick();assert.equal(w.localStorage.length,0);
 assert.equal(calls.filter(x=>x.name==='artessencia_reserve_ready_v1').length,1);
});
test('Bloqueios de sessão, alterações locais e stock por confirmar impedem gravar',async t=>{
 const {w,calls,form,fill,send}=await setup(t,false);
 w.cloudBusy=true;await form();w.cloudBusy=false;w.aeStockReadPendingV1=()=>true;await form();
 w.aeStockReadPendingV1=()=>false;w.operationalLocalPendingV1949=()=>true;await form();assert.equal(calls.length,0);
 w.operationalLocalPendingV1949=()=>false;await form();fill();w.cloudUser={id:'outra'};await send();assert.equal(calls.length,1);
});
