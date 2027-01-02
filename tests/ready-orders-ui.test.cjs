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
 assert.ok($('#roSubmit').disabled);assert.ok(!$('#roCheck').hidden);
 w.reject='';$('#roCheck').click();await tick();await send();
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

async function inventoryExample(t,options){
 const ctx=await setup(t,false),{w,calls}=ctx;
 w.visualProductImageV192=()=>'';
 w.productionOtherCommitmentsV20261021=()=>({});
 w.db.productionRuns=[{id:'exemplo',date:'2098-01-01',kind:'ready_stock',mode:'correct_up',products:[{code:'LT',qty:3}]}];
 w.eval(source('ready-stock.js'));
 w.cloudClient.rpc=async(name,args)=>{
  calls.push({name,args});
  assert.equal(name,'artessencia_ready_options_v1');
  return typeof options==='function'?options():{data:options};
 };
 return ctx;
}
test('O inventário identifica o saldo livre e preserva o bloqueio de stock por confirmar',async t=>{
 const {w,$,calls}=await inventoryExample(t,[]);
 w.db.orders=[{status:'Pedido',items:[{code:'LT',fulfillment:'ready',readyStockTracked:true,qty:1}]}];
 const before=JSON.stringify(w.db);
 w.openReadyStock(true);
 assert.match($('#readyList summary').textContent,/Físico 3 · Reservado 1 · Livre 2 no inventário/);
 assert.match($('#readyInventory').textContent,/Reservar peças/);
 assert.match($('#readyAvailability').textContent,/Sem saldo livre/);
 w.aeStockReadPendingV1=()=>true;
 w.dispatchEvent(new w.Event('ae-stock-read-change'));
 assert.ok($('#readyStockDialog .ready-body').hidden);assert.ok(!$('#readySyncNotice').hidden);
 assert.equal(JSON.stringify(w.db),before);assert.equal(calls.length,0);
});
test('Três livres por ajuste sem opção elegível não dão origem a uma reserva',async t=>{
 const {w,$,calls,form,set}=await inventoryExample(t,[]);
 const before=JSON.stringify(w.db);
 await form();set('#roClient',uuid);
 assert.match($('#roEligibility').textContent,/Sem peças elegíveis/);
 assert.ok(!$('#roComparison').hidden);
 const line=$('#roComparison li').textContent;
 assert.match(line,/Lata · LT/);assert.match(line,/Físico 3 · Reservado 0 · Livre 3/);
 assert.match(line,/Sem opção confirmada/);assert.doesNotMatch(line,/falta de|sem aroma|sem fragrância/i);
 assert.ok($('#roSubmit').disabled);$('#roSubmit').click();
 assert.equal(JSON.stringify(w.db),before);assert.equal(calls.length,1);assert.equal(w.localStorage.length,0);
});
test('O saldo elegível vem da consulta por aroma, mesmo se for menor que o saldo físico',async t=>{
 const {w,$,form,fill,set,send,calls}=await inventoryExample(t,[{...standard[0],free:1}]);
 w.db.orders=[{status:'Pedido',items:[{code:'LT',fulfillment:'ready',readyStockTracked:true,qty:1}]}];
 await form();fill();set('[data-ro=qty]','2');await send();
 assert.match($('#roComparison li').textContent,/Livre 2 no inventário/);
 assert.match($('#roComparison li').textContent,/Lavanda · 1/);
 assert.match($('[data-ro=balance]').textContent,/Livre 1 para reserva/);
 assert.match($('#roMessage').textContent,/excede/);assert.equal(calls.length,1);
});
test('Uma opção esgotada, uma ficha arquivada e um erro de leitura têm mensagens distintas',async t=>{
 let response={data:[{...standard[0],reserved:0,free:0}]};
 const {w,$,calls,form}=await inventoryExample(t,()=>response);
 await form();
 assert.match($('#roEligibility').textContent,/Sem peças elegíveis/);
 assert.match($('#roComparison li').textContent,/Lavanda · 0/);
 assert.ok($('#roSubmit').disabled);
 w.db.products[0].archivedV1803=true;response={data:[standard[0]]};
 $('#roRefresh').click();await tick();
 assert.match($('#roEligibility').textContent,/fichas/i);
 assert.match($('#roComparison li').textContent,/Ficha indisponível/);
 assert.ok($('#roSubmit').disabled);
 response={error:{message:'ERRO FICTÍCIO'}};
 $('#roRefresh').click();await tick();
 assert.match($('#roMessage').textContent,/Não foi possível confirmar/);
 assert.ok($('#roComparison').hidden);assert.equal($('#roEligibility').textContent,'');
 w.db.products[0].archivedV1803=false;response={data:[standard[0]]};
 $('#roCheck').click();await tick();
 assert.ok(!$('#roSubmit').disabled);
 assert.ok(!$('#roComparison').hidden);assert.match($('#roComparison li').textContent,/Lavanda · 2/);
 assert.equal(calls.length,4);
});
test('O comparador usa texto simples e conserva as opções sem aroma e por fragrância',async t=>{
 const options=[...standard,{...standard[0],physical:1,reserved:0,free:1,name:'<img src=x>',id:'outro'}];
 const {w,form,$}=await inventoryExample(t,options);
 w.db.productionRuns.push({id:'extra',date:'2098-01-01',kind:'ready_stock',mode:'already',products:[{code:'AN',qty:2}]});
 await form();
 assert.match($('#roComparison').textContent,/Sem fragrância · 1/);
 assert.match($('#roComparison').textContent,/<img src=x> · 1/);
 assert.equal($('#roComparison img'),null);
});
test('Stock por confirmar oculta quantidades sem apagar o pedido ou repetir a consulta',async t=>{
 const {w,form,$,calls,fill}=await inventoryExample(t,standard);
 await form();fill();
 assert.match($('[data-ro=balance]').textContent,/Livre 2/);
 w.aeStockReadPendingV1=()=>true;
 w.dispatchEvent(new w.Event('ae-stock-read-change'));
 assert.ok($('#roComparison').hidden);assert.equal($('[data-ro=balance]').textContent,'');
 assert.ok($('#roSubmit').disabled);assert.match($('#roMessage').textContent,/Stock por confirmar/);
 assert.equal(calls.length,1);assert.equal($('#roClient').value,uuid);
 w.aeStockReadPendingV1=()=>false;
 w.dispatchEvent(new w.Event('ae-stock-read-change'));
 assert.equal(calls.length,1);
 $('#roCheck').click();await tick();
 assert.equal(calls.length,2);assert.equal($('#roClient').value,uuid);
 assert.equal($('[data-ro=code]').value,'LT');assert.match($('[data-ro=balance]').textContent,/Livre 2/);
 assert.ok(!$('#roComparison').hidden);
});
test('O comparador opcional não interfere com opções confirmadas pela Cloud',async t=>{
 const {w,form,$,calls,fill}=await inventoryExample(t,standard);
 w.readyStockInventory=()=>{throw Error('Inventário local indisponível')};
 await form();fill();
 assert.ok($('#roComparison').hidden);assert.match($('[data-ro=balance]').textContent,/Livre 2 para reserva/);
 assert.equal(calls.length,1);assert.ok(!$('#roSubmit').disabled);
});

function changeStock(w){
 w.aeStockReadPendingV1=()=>true;
 w.dispatchEvent(new w.Event('ae-stock-read-change'));
 w.aeStockReadPendingV1=()=>false;
 w.dispatchEvent(new w.Event('ae-stock-read-change'));
}
test('Uma resposta anterior à mudança de stock fica inválida mesmo que a confirmação já tenha terminado',async t=>{
 let response={data:standard},resolve;
 const {w,$,form,fill,set,calls}=await inventoryExample(t,()=>response);
 await form();fill();set('#roNotes','Em preparação');
 response=new Promise(r=>{resolve=r});
 $('#roRefresh').click();await tick();
 changeStock(w);resolve({data:standard});await tick();
 assert.ok($('#roComparison').hidden);assert.ok($('#roSubmit').disabled);
 assert.ok(!$('#roCheck').hidden);assert.match($('#roMessage').textContent,/stock/i);
 assert.equal($('[data-ro=balance]').textContent,'');assert.equal(calls.length,2);
 response={data:[{...standard[0],free:1}]};
 $('#roCheck').click();await tick();
 assert.equal($('#roNotes').value,'Em preparação');assert.equal($('#roClient').value,uuid);
 assert.match($('[data-ro=balance]').textContent,/Livre 1 para reserva/);
 assert.equal(calls.length,3);assert.equal(w.localStorage.length,0);
});
test('Uma alteração tardia de um campo não volta a mostrar o saldo depois do bloqueio',async t=>{
 const {w,$,form,fill,set,calls}=await inventoryExample(t,standard);
 await form();fill();changeStock(w);set('#roNotes','Manter esta nota');
 assert.equal($('[data-ro=balance]').textContent,'');assert.ok($('#roComparison').hidden);
 assert.ok($('#roSubmit').disabled);assert.match($('#roMessage').textContent,/Stock por confirmar/);
 assert.equal(calls.length,1);
});
test('Recusa por indisponibilidade invalida o saldo, sem perder o rascunho nem repetir o pagamento',async t=>{
 const {w,$,calls,set,fill,send}=await setup(t);
 fill();set('#roNotes','Nota de ensaio');set('#roPaid','part');set('#roPaidValue','2.50');
 w.reject='READY_STOCK_UNAVAILABLE';await send();await send();
 assert.equal(calls.filter(x=>x.name==='artessencia_reserve_ready_v1').length,1);
 assert.ok($('#roSubmit').disabled);assert.ok(!$('#roCheck').hidden);
 assert.equal($('[data-ro=balance]').textContent,'');assert.equal(w.localStorage.length,0);
 $('#roCheck').click();await tick();
 assert.equal($('#roNotes').value,'Nota de ensaio');assert.equal($('#roPaidValue').valueAsNumber,2.5);
 assert.equal($('[data-ro=code]').value,'LT');assert.equal($('[data-ro=aroma]').selectedOptions[0].row.id,'lav');
 assert.equal(calls.filter(x=>x.name==='artessencia_reserve_ready_v1').length,1);
});
test('Uma alteração de stock enquanto se obtém o número impede enviar uma reserva ultrapassada',async t=>{
 const {w,$,calls,fill,send}=await setup(t);fill();
 w.nextManualOrderId=async()=>{changeStock(w);return 'AS-2098-0124'};
 await send();
 assert.ok($('#roSubmit').disabled);assert.equal(calls.length,1);
 assert.equal($('#roClient').value,uuid);assert.equal(w.localStorage.length,0);
});

function assertNotSent({w,$,calls,updates}){
 assert.deepEqual(calls.map(x=>x.name),['artessencia_ready_options_v1']);
 assert.equal(updates.length,0);
 assert.equal(w.localStorage.length,0);
 assert.ok($('#readyOrderV1').open);
 assert.ok($('#roMessage').textContent.trim());
}

test('Um dia encerrado durante a reserva manual permite corrigir a data sem perder o sinal nem duplicar a gravação',async t=>{
 const ctx=await setup(t),{w,$,calls,fill,set,send,updates}=ctx;
 fill();set('#roNotes','Guardar até ao levantamento');set('#roPaid','part');set('#roPaidValue','2.50');
 w.nextManualOrderId=async()=>{
  w.deliveryClosureIsClosed=day=>day==='2098-01-02';
  return 'AS-2098-0124';
 };
 await send();
 assertNotSent(ctx);
 assert.equal($('#roClient').value,uuid);
 assert.equal($('#roNotes').value,'Guardar até ao levantamento');
 assert.equal($('#roPaidValue').valueAsNumber,2.5);
 assert.equal($('[data-ro=aroma]').selectedOptions[0].row.id,'lav');
 await send();assertNotSent(ctx);
 set('#roDate','2098-01-04');await send();
 assert.deepEqual(calls.map(x=>x.name),['artessencia_ready_options_v1','artessencia_reserve_ready_v1']);
 assert.equal(updates.length,1);
 assert.equal(updates[0].order.delivery,'2098-01-04');
 assert.equal(updates[0].order.paid,2.5);
 assert.equal(updates[0].order.notes,'Guardar até ao levantamento');
 assert.equal(w.localStorage.length,0);
});

for(const [field,change] of [
 ['nome alterado na própria ficha',({w})=>{w.db.clients[0].name='Outro nome'}],
 ['telefone alterado na própria ficha',({w})=>{w.db.clients[0].phone='000000000'}],
 ['cliente selecionado',({set})=>set('#roClient','00000000-0000-4000-8000-000000000013')],
 ['data de levantamento',({set})=>set('#roDate','2098-01-04')],
 ['meio de pagamento',({set})=>set('#roMethod','Dinheiro')],
 ['notas',({set})=>set('#roNotes','Outra indicação')]
])test('Reserva manual interrompida durante a atribuição do número · '+field,async t=>{
 const ctx=await setup(t,false),{w,fill,set,form,send}=ctx;
 w.db.clients.push({_rid:'00000000-0000-4000-8000-000000000013',name:'Segundo cliente',phone:'111111111'});
 await form();fill();set('#roPaid','full');set('#roNotes','Nota confirmada');
 w.nextManualOrderId=async()=>{change(ctx);return 'AS-2098-0124'};
 await send();
 assertNotSent(ctx);
});

for(const request of [false,true])test('A data de hoje fica no passado durante a espera · '+(request?'pedido confirmado':'reserva manual'),async t=>{
 const ctx=request?await requestFixture(t):await setup(t,false);
 const {w,set,send}=ctx;
 w.todayISO=()=> '2098-01-02';
 if(request){await ctx.openRequest();set('#roMethod','Dinheiro')}
 else{await ctx.form();ctx.fill()}
 w.nextManualOrderId=async()=>{w.todayISO=()=> '2098-01-03';return 'AS-2098-0124'};
 await send();
 assertNotSent(ctx);
});

test('A mudança de cliente antes de confirmar obriga a rever a ficha apresentada, preservando o formulário',async t=>{
 const ctx=await setup(t),{w,$,fill,send,set,updates}=ctx;
 fill();set('#roNotes','Nota de ensaio');
 w.db.clients[0].name='Nome revisto';
 await send();
 assertNotSent(ctx);
 assert.equal($('#roClient').value,'');
 assert.match($('#roClient').options[1].text,/Nome revisto/);
 assert.equal($('#roNotes').value,'Nota de ensaio');
 set('#roClient',uuid);await send();
 assert.equal(updates.length,1);
 assert.equal(updates[0].order.client,'Nome revisto');
});

test('Um contacto alterado na validação da sessão interrompe a reserva antes de pedir o número',async t=>{
 const ctx=await setup(t),{w,fill,send}=ctx;fill();
 let numbers=0;
 w.nextManualOrderId=async()=>{numbers++;return 'AS-2098-0125'};
 w.cloudClient.auth.getUser=async()=>{
  w.db.clients[0].email='novo@example.invalid';
  return {data:{user:w.cloudUser}};
 };
 await send();assertNotSent(ctx);
 assert.equal(numbers,0);
});

test('Uma identificação duplicada durante o envio impede escolher a ficha errada',async t=>{
 const ctx=await setup(t),{w,$,fill,send}=ctx;fill();
 w.nextManualOrderId=async()=>{
  w.db.clients.push({...w.db.clients[0],name:'Outra ficha'});
  return 'AS-2098-0126';
 };
 await send();assertNotSent(ctx);
 assert.match($('#roMessage').textContent,/mesma identificação/);
 assert.equal($('#roClient').value,'');
});

test('O fecho tardio do dia de levantamento de um pedido impede a conversão e a reserva manual',async t=>{
 const ctx=await requestFixture(t),{w,openRequest,set,send}=ctx;
 await openRequest();set('#roMethod','Dinheiro');
 w.nextManualOrderId=async()=>{w.deliveryClosureIsClosed=()=>true;return 'AS-2098-0124'};
 await send();await send();
 assertNotSent(ctx);
});
test('A comparação distingue inventário em falta, ajustes e distribuição, sem inventar quantidades ou causas',async t=>{
 const {w,$,all,calls,form}=await inventoryExample(t,[standard[1]]);
 w.db.settings.readyShopsV1=[{id:'loja',name:'Local de ensaio',items:[{code:'LT',qty:1,signature:'0/3/0'}]}];
 const before=JSON.stringify(w.db);
 await form();
 const lines=all('#roComparison li');
 const lt=lines.find(n=>n.textContent.includes('Lata · LT'));
 const an=lines.find(n=>n.textContent.includes('Anjo · AN'));
 assert.match(lt.textContent,/Sem opção confirmada/);assert.match(lt.textContent,/ajuste/i);
 assert.match(lt.textContent,/lojas · 1/i);assert.match(lt.textContent,/Livre 3 no inventário/);
 assert.match(an.textContent,/Sem registo no inventário local/);assert.doesNotMatch(an.textContent,/Físico 0/);
 assert.match(an.textContent,/Sem fragrância · 1/);assert.match($('#roComparison').textContent,/Cloud/);
 assert.equal(calls.length,1);assert.equal(JSON.stringify(w.db),before);
});
test('Uma opção esgotada não pode ser escolhida por existir outra opção elegível',async t=>{
 const {w,$,form,fill}=await inventoryExample(t,[{...standard[0],free:0},{...standard[0],name:'Figo',id:'fig',free:1}]);
 await form();fill();
 const aroma=$('[data-ro=aroma]');
 assert.ok(![...aroma.options].some(o=>o.row?.id==='lav'&&!o.disabled));
 assert.match($('#roComparison').textContent,/Lavanda · 0/);
 assert.match($('#roComparison').textContent,/Figo · 1/);
 assert.equal(w.localStorage.length,0);
});
test('Duas consultas sem a fragrância escolhida nunca selecionam outra automaticamente',async t=>{
 let options=standard;
 const {w,$,form,fill,set,calls}=await inventoryExample(t,()=>({data:options}));
 await form();fill();set('#roNotes','Só Lavanda');
 options=[{...standard[0],name:'Figo',id:'fig'}];
 for(let i=0;i<2;i++){
  $('#roRefresh').click();await tick();assert.equal($('[data-ro=aroma]').value,'');
  assert.equal($('#roNotes').value,'Só Lavanda');assert.equal($('[data-ro=code]').value,'LT');
  assert.equal(w.document.activeElement.id,'roEligibility');
 }
 $('#roSubmit').click();await tick();
 assert.equal(calls.length,3);assert.equal(w.localStorage.length,0);
});

async function requestFixture(t){
 const ctx=await setup(t,false),{w,calls}=ctx;
 const row={id:'00000000-0000-4000-8000-000000000022',revision:4,user_id:w.cloudUser.id,
  data:{status:'ready',client:'Cliente de ensaio',contact:'+351 123 456 789',desiredDate:'2098-01-02',
   items:[{code:'LT',name:'Lata',qty:'2'}],personalization:'Texto fictício',notes:'Tampa clara',nextAction:'Ação interna'}};
 Object.assign(w,{normText:value=>String(value||'').trim().toLowerCase(),
  customerPhoneKey:value=>String(value||'').replace(/\D/g,'').replace(/^351(\d{9})$/,'$1'),
  productionLisbonTodayV1:w.todayISO,validEventDateV1284:()=>true,validCustomerPhone:()=>true,validCustomerEmail:()=>true});
 w.eval(source('pending-conversion-v1.js'));
 const rpc=w.cloudClient.rpc;
 w.cloudClient.rpc=async(name,args)=>{
  if(name!=='artessencia_reserve_request_v1')return rpc(name,args);
  calls.push({name,args});
  if(w.reject)return {error:{message:w.reject}};
  w.saved={order:{...args.p_order,readyTokenV1:args.p_token}};
  if(w.lost)throw Error('offline');
  return {data:w.saved};
 };
 return {...ctx,row,openRequest:async()=>{w.ReadyOrdersV1.openForRequest(row);await tick()}};
}

test('Pedido confirmado pré-preenche a reserva, pede confirmação e só grava na operação associada',async t=>{
 const {w,$,row,openRequest,calls,updates,send,set}=await requestFixture(t);
 const original=JSON.stringify({db:w.db,row});
 await openRequest();
 assert.equal($('#roClient').value,uuid);
 assert.equal($('#roDate').value,row.data.desiredDate);
 assert.equal($('#roDate').readOnly,true);
 assert.equal($('#roNotes').value,'Personalização: Texto fictício\nTampa clara');
 assert.equal($('[data-ro=code]').value,'LT');
 assert.equal($('[data-ro=qty]').value,'2');
 assert.equal($('#roPaid').value,'none');
 set('#roMethod','MB Way');
 let prompt;
 w.confirm=value=>{prompt=value;return false};
 await send();
 assert.match(prompt,/02\/01\/2098/);
 assert.match(prompt,/2 × Lata · Lavanda · pronta · 12.50 €\/un./);
 assert.match(prompt,/25.00 €/);
 assert.equal(calls.length,1);assert.equal(w.localStorage.length,0);
 assert.equal(JSON.stringify({db:w.db,row}),original);
 w.confirm=()=>true;
 $('#roSubmit').click();$('#roSubmit').click();await tick();
 assert.equal(updates.length,1);assert.equal(calls.length,2);
 const {name,args}=calls[1];
 assert.equal(name,'artessencia_reserve_request_v1');
 assert.equal(args.p_account,row.user_id);
 assert.equal(args.p_id,row.id);
 assert.equal(args.p_revision,row.revision);
 assert.equal(args.p_order.client_id,uuid);
 assert.equal(args.p_order.paid,0);
 assert.doesNotMatch(JSON.stringify(args),/Ação interna/);
 assert.equal(w.localStorage.length,0);
});

test('O pedido permite repartir uma referência, mas não aceita mais unidades nem outra data',async t=>{
 const {openRequest,set,$,calls,send,updates}=await requestFixture(t);
 await openRequest();set('#roMethod','MB Way');
 set('[data-ro=qty]','1');await send();
 assert.match($('#roMessage').textContent,/quantidades/);
 $('#roMake').click();set('[data-ro=code]','LT',1);
 set('#roDate','2098-01-04');await send();
 assert.equal(calls.length,1);assert.match($('#roMessage').textContent,/data/);
 set('#roDate','2098-01-02');
 await send();
 assert.equal(updates.length,1);
 assert.equal(updates[0].order.items[0].fulfillment,'ready');
 assert.equal(updates[0].order.items[1].fulfillment,'make');
});

test('Não associa clientes ambíguos por iniciativa própria e não abre pedidos de outra conta ou já convertidos',async t=>{
 const {w,openRequest,$,row,calls}=await requestFixture(t);
 row.user_id='outra';await openRequest();
 row.user_id=w.cloudUser.id;row.data.status='converted';await openRequest();
 assert.equal(calls.length,0);
 assert.equal($('#readyOrderV1'),null);
 row.data.status='ready';
 w.db.clients.push({...w.db.clients[0],_rid:'00000000-0000-4000-8000-000000000012'});
 await openRequest();
 assert.equal($('#roClient').value,'');
 assert.equal($('#roClient').options.length,3);
 $('#roClose').click();
 row.data.contact='000000000';
 await openRequest();
 assert.equal($('#roClient').options.length,1);
 assert.ok($('#roSubmit').disabled);
 assert.match($('#roMessage').textContent,/mesmo nome e telefone/);
});

test('Um conflito de revisão do pedido nunca repete a criação como uma reserva normal',async t=>{
 const {w,openRequest,$,calls,send,set,updates}=await requestFixture(t);
 await openRequest();set('#roMethod','Dinheiro');
 w.reject='REQUEST_CONFLICT';
 await send();await send();
 assert.match($('#roMessage').textContent,/outro dispositivo/);
 assert.ok($('#roSubmit').disabled);
 assert.equal(calls.length,2);assert.equal(calls[1].name,'artessencia_reserve_request_v1');
 assert.equal(w.localStorage.length,0);assert.equal(updates.length,0);
});

test('Reserva de pedido com recebimento e resposta perdida recupera pelo token sem nova conversão',async t=>{
 const {w,openRequest,$,calls,send,set,updates}=await requestFixture(t);
 await openRequest();set('#roMethod','MB Way');set('#roPaid','part');set('#roPaidValue','5.25');
 w.lost=true;await send();
 assert.equal(w.localStorage.length,1);
 assert.equal(w.localStorage.getItem(w.localStorage.key(0)),calls[1].args.p_token);
 assert.equal(updates.length,0);
 $('#roCheck').click();await tick();
 assert.equal(updates[0].order.paid,5.25);
 assert.deepEqual(calls.map(x=>x.name),['artessencia_ready_options_v1','artessencia_reserve_request_v1','artessencia_ready_order_result_v1']);
 assert.equal(w.localStorage.length,0);
});
