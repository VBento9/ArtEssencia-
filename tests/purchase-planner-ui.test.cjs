'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html');
const wait=()=>new Promise(resolve=>setTimeout(resolve,12));
async function setup(t){
 const start=html.indexOf('<section id="purchases"'),end=html.indexOf('<section id="visualCatalogs"',start);
 assert.ok(start>0&&end>start);
 const dom=new JSDOM('<div id="authGateV1880" class="hidden"></div>'+html.slice(start,end),
  {runScripts:'outside-only',url:'https://ensaio.invalid/'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 t.after(()=>w.close());
 const db={stock:[
  {name:'Cera',min:100,qty:200,unit:'g',unitCost:.01,preferredSupplier:'Ateliê <b>Ensaio</b>'},
  {name:'Caixa',min:0,qty:0,unit:'un'}],
  purchases:[{id:'ENS-A',date:'2090-04-01',item:'Cera',qty:50,status:'ordered',baseUnit:'g'}],orders:[],productionRuns:[]};
 let calls=0;
 Object.assign(w,{db,unlocked:true,cloudUser:{id:'ensaio'},localAccountMismatchV1:()=>false,
  orderEditorAvailableV2:()=>get('#authGateV1880').classList.contains('hidden'),
  cloudMeta:()=>({verified:true}),aeStockReadPendingV1:()=>false,
  orderAlreadyProducedIds:()=>new Set(),productionCommittedNeedsV136:()=>{calls++;return {Cera:300,Caixa:2}},
  productionOrderNeedsV12632:()=>({}),productionMissingRecipesV1757:()=>[],productionUnresolvedLinesV148:()=>[],
  purchaseIsTestVoidedV1770:p=>!!p.testVoidedV1770,purchaseStatusV135:p=>p.status,
  stockTargetValueV135:s=>s.target||2*s.min});
 get('#purchases').classList.add('active');
 get('#purchaseSupplier').value='Rascunho';
 for(const name of ['purchases-compact-ui.js','purchase-planner-v1.js'])w.eval(read(name));
 await wait();
 const change=(field,value,event='input')=>{field.value=value;field.dispatchEvent(new w.Event(event))};
 const toggle=get('#aePurchasesToolbar [aria-controls="purchasePlannerV1"]');
 return {w,get,all,db,calls:()=>calls,change,toggle,host:get('#purchasePlannerV1')};
}
test('Simular em Compras preserva o formulário e os dados. Preço incompleto, filtros e campos inválidos ficam explícitos',async t=>{
 const {w,get,all,db,calls,change,toggle,host}=await setup(t),before=JSON.stringify(db);
 assert.ok(host.hidden);assert.equal(calls(),0);
 toggle.click();assert.equal(calls(),1);assert.equal(toggle.getAttribute('aria-expanded'),'true');
 assert.equal(all('.rp-supplier').length,2);
 assert.equal(get('.rp-supplier h4').textContent,'Ateliê <b>Ensaio</b>');
 assert.equal(get('.rp-supplier h4 b'),null);
 const total=get('.rp-total'),search=get('.rp-controls input[type=search]');
 assert.match(total.textContent,/Subtotal conhecido 2,50/);
 assert.match(total.textContent,/Sem custo confirmado em 1/);
 assert.equal(get('.rp-edit input').value,'250');
 change(get('.rp-edit input'),'125,5');assert.match(total.textContent,/1,26/);
 change(search,'ATELIE');assert.equal(all('.rp-supplier').length,1);assert.match(total.textContent,/Estimativa 1,26/);
 change(search,'');assert.equal(get('.rp-edit input').value,'125,5');
 const units=all('.rp-edit input')[1];change(units,'1,1');
 assert.equal(units.getAttribute('aria-invalid'),'true');assert.match(total.textContent,/inválidas/);
 get('.rp-controls button').click();assert.equal(get('.rp-edit input').value,'250');
 get('.rp-check input').click();assert.equal(get('.rp-edit input').value,'300');
 change(all('.rp-controls select')[2],'orders','change');assert.equal(get('.rp-edit input').value,'100');
 toggle.click();assert.equal(host.textContent,'');assert.equal(get('#purchaseSupplier').value,'Rascunho');
 assert.equal(JSON.stringify(db),before);assert.equal(w.localStorage.length,0);
});
test('Atualização de saldos, mudança de ecrã e bloqueio descartam estimativas anteriores',async t=>{
 const {w,get,db,change,toggle,host}=await setup(t);
 toggle.click();change(get('.rp-edit input'),'800');
 get('#purchasesBody').replaceChildren(w.document.createElement('tr'));await wait();
 assert.equal(get('.rp-edit input').value,'800');
 db.stock[0].qty+=10;
 get('#purchasePlannerV1 .rp-heading button').click();
 assert.equal(get('.rp-edit input').value,'240');assert.match(host.textContent,/Recalculámos/);
 get('#purchases').classList.remove('active');await wait();
 assert.ok(host.hidden);assert.equal(host.textContent,'');
 get('#purchases').classList.add('active');toggle.click();assert.equal(host.hidden,false);
 get('#authGateV1880').classList.remove('hidden');await wait();
 assert.ok(host.hidden);assert.equal(host.textContent,'');toggle.click();assert.ok(host.hidden);
});
test('Distingue a receção no próprio dia da quantidade a comprar e identifica a encomenda sem expor o cliente',async t=>{
 const {w,get,all,db,change,toggle,host}=await setup(t);
 db.purchases[0].expectedReceiptV1='2090-05-01';db.purchases[0].qty=400;
 db.orders=[{id:'P-123',items:[],client:'Pessoa fictícia',status:'Confirmada',delivery:'2090-05-01'}];
 w.productionOrderNeedsV12632=()=>({Cera:300});
 w.productionLisbonTodayV1=()=>'2090-04-15';
 toggle.click();
 change(all('.rp-controls select')[1],'deadline','change');
 assert.equal(all('.rp-item').length,1);assert.equal(get('.rp-edit input').value,'0');
 assert.match(host.textContent,/próprio dia/);assert.match(host.textContent,/P-123/);
 assert.doesNotMatch(host.textContent,/Pessoa fictícia/);
 assert.match(host.textContent,/100 g/);assert.match(host.textContent,/01\/05\/2090/);
 db.purchases[0].expectedReceiptV1='2090-04-25';
 get('#purchasePlannerV1 .rp-heading button').click();
 assert.equal(get('.rp-receipts details'),null);
 assert.match(host.textContent,/25\/04\/2090/);
 w.productionLisbonTodayV1=()=>'2090-04-26';
 get('#purchasePlannerV1 .rp-heading button').click();
 assert.match(host.textContent,/Em atraso/);assert.match(host.textContent,/P-123/);
});

function installPurchaseForm(w){
 // Exercitar o formulário existente e a cópia integral de purchases nos dois sentidos da Cloud.
 const keys=html.match(/const CLOUD_OPERATIONAL_KEYS_V139=\[[^\n]+/)[0];
 const use=['displayUnitV1','displayQuantityV1','materialQueryV1','purchaseForecastDayV1','purchaseForecastFormV1','purchaseForecastNoteV1','validProductionActualDateV1',
  'purchaseStatusV135','purchaseIsTestVoidedV1770','stockByName','normalizeBaseUnitV120','purchaseUnitsForBaseV120',
  'convertToBaseV120','fillPurchaseUnitSelectV120','syncPurchaseUnitV120','updatePurchasePreview','refreshStockSelectors',
  'purchaseCleanQtyV1','purchaseNumberV1','purchaseCentsV1','purchaseStockV1','purchaseUniqueV1','purchasePriorV1',
  'stockGoPurchase','stockRecommendedBuyV135','purchaseProjectionV1','purchaseDraftV1','formatUnitCostV145','purchaseCanReverse','reversePurchaseEffects','editPurchase','cancelPurchaseEdit','applyPurchaseEffectsV135',
  'savePurchase','purchaseProofV1','receiptManualCashV1','receiptAmountsV1','receiptChangesV1',
  'receivePurchaseV135','recordDateLabelPT','renderPurchases','escapeHtml','relClone','operationalCloudSnapshotV139','operationalCloudRowSnapshotV1858'];
 const source=use.map(name=>{
  const start=html.indexOf('function '+name+'('),first=html.indexOf('\n',start);
  assert.ok(start>=0,name);
  return html.slice(start,html[first-1]==='}'?first:html.indexOf('\n}',first)+2);
 }).join('\n');
 Object.assign(w.db,{purchases:[],cash:[],stockMoves:[],costMeta:{}});
 const messages=[];let id=0;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 Object.assign(w,{KEY:'ensaio',lockRevisionV1:0,cloudApplying:false,productionBlockedV1926:()=>false,
  persistManualMovementV1:changes=>{Object.assign(w.db,changes);w.renderPurchases();return true},
  editingPurchaseId:null,uid:prefix=>prefix+'-'+(++id),
  todayISO:()=>'2090-04-24',productionLisbonTodayV1:()=>'2090-04-24',
  ensureBaseUnitsV120:()=>{},ensureRecordIds:()=>{},materialMarginImpactCaptureV20261202:()=>[],
  euro:v=>v+' €',scrollTo:()=>{},confirm:()=>true,
  save:()=>w.renderPurchases(),toast:m=>messages.push(m)});
 w.eval(keys+'\n'+source);
 w.renderPurchases();return messages;
}
function confirmReceipt(w,get){
 const form=get('#purchaseReceiptV1 form'),method=get('#receiptMoneyV1');
 assert.ok(form&&form.closest('dialog').open);
 assert.equal(w.document.querySelectorAll('#purchaseReceiptV1').length,1);
 assert.equal(w.db.cash.length,0);
 method.value='new';method.dispatchEvent(new w.Event('change'));
 form.dispatchEvent(new w.Event('submit',{cancelable:true}));
 assert.ok(!get('#purchaseReceiptV1'),get('#purchaseReceiptV1 [role=status]')?.textContent);
}
test('Previsão facultativa em Compras, validação antes de substituir, cópia Cloud e receção real única',async t=>{
 const {w,get,db}=await setup(t),messages=installPurchaseForm(w);
 const forecast=get('#purchaseForecastV1'),field=get('#purchaseForecastFieldV1');
 assert.ok(field.hidden&&forecast.disabled);
 get('#aePurchasesToolbar button:nth-child(2)').click();
 get('#purchaseItem').value='Cera';w.syncPurchaseUnitV120('kg');
 get('#purchaseStatus').value='ordered';get('#purchaseDate').value='2090-04-20';
 get('#purchaseQty').value='0.5';get('#purchaseTotal').value='5';w.updatePurchasePreview();
 assert.ok(!field.hidden&&!forecast.disabled);assert.equal(forecast.min,'2090-04-20');
 forecast.value='2090-04-23';w.savePurchase();await wait();
 const original=db.purchases[0];assert.equal(original.expectedReceiptV1,'2090-04-23');
 assert.equal(db.stock[0].qty,200);assert.equal(db.cash.length,0);
 assert.equal(forecast.value,'');assert.ok(field.hidden);
 assert.match(get('#purchasesBody').textContent,/Em atraso desde 23\/04\/2090/);
 get('#purchasesBody button[onclick*="editPurchase"]').click();
 w.editPurchase(original.id);
 assert.ok(!field.hidden);assert.equal(forecast.value,'2090-04-23');
 forecast.value='2090-04-19';w.savePurchase();
 assert.match(messages.at(-1),/data válida/);assert.equal(db.purchases[0],original);
 forecast.value='2090-04-30';w.savePurchase();
 const data=w.operationalCloudSnapshotV139(),cloud=w.operationalCloudRowSnapshotV1858({data});
 assert.equal(cloud.purchases[0].expectedReceiptV1,'2090-04-30');
 assert.equal(cloud.purchases[0].orderedAt,original.orderedAt);
 assert.notEqual(cloud.purchases[0],db.purchases[0]);
 w.receivePurchaseV135(original.id);w.receivePurchaseV135(original.id);
 confirmReceipt(w,get);w.receivePurchaseV135(original.id);
 assert.equal(db.purchases[0].receivedDate,'2090-04-24');assert.equal(db.purchases[0].expectedReceiptV1,'2090-04-30');
 assert.equal(db.stock[0].qty,700);assert.equal(db.cash.length,1);assert.equal(db.cash[0].date,'2090-04-24');
 w.editPurchase(original.id);assert.ok(field.hidden);w.savePurchase();
 assert.equal(db.purchases[0].expectedReceiptV1,'2090-04-30');assert.equal(db.purchases[0].receivedDate,'2090-04-24');
 assert.equal(db.stock[0].qty,700);assert.equal(db.cash.length,1);
 assert.match(get('#purchasesBody').textContent,/Recebida em 24\/04\/2090/);
 assert.match(get('#purchasesBody').textContent,/Data prevista · 30\/04\/2090/);
});
test('Editar compra antiga sem data, limpar a previsão e receber pelo seletor de estado',async t=>{
 const {w,get,db}=await setup(t);installPurchaseForm(w);
 db.purchases.push({id:'ANT-1',item:'Cera',qty:25,total:1,baseUnit:'g',date:'2090-04-05',status:'ordered'});
 w.renderPurchases();assert.match(get('#purchasesBody').textContent,/Sem previsão/);
 assert.match(get('#purchasesBody').textContent,/05\/04\/2090/);
 w.editPurchase('ANT-1');get('#purchaseForecastV1').value='2090-04-18';w.savePurchase();
 w.editPurchase('ANT-1');get('#purchaseForecastV1').value='';w.savePurchase();
 assert.equal(db.purchases[0].expectedReceiptV1,undefined);
 w.editPurchase('ANT-1');get('#purchaseForecastV1').value='2090-04-26';w.savePurchase();
 w.editPurchase('ANT-1');get('#purchaseStatus').value='received';w.updatePurchasePreview();w.savePurchase();
 confirmReceipt(w,get);
 assert.equal(db.purchases[0].expectedReceiptV1,'2090-04-26');assert.equal(db.purchases[0].receivedDate,'2090-04-24');
 assert.equal(db.stock[0].qty,225);assert.equal(db.cash.length,1);
});
test('Compras · o stock só aumenta na previsão de receção, sem perder casas decimais',async t=>{
 const {w,get,db}=await setup(t);installPurchaseForm(w);
 db.stock[0].qty=19.9996;
 const before=JSON.stringify(db);
 get('#purchaseItem').value='Cera';w.syncPurchaseUnitV120('kg');
 get('#purchaseQty').value='0.0000004';get('#purchaseTotal').value='1';
 get('#purchaseStatus').value='ordered';w.updatePurchasePreview();
 assert.equal(get('#purchasePreviewCurrent').textContent,'19,9996 g');
 assert.equal(get('#purchasePreviewAfter').textContent,'19,9996 g (aguarda receção)');
 assert.equal(get('#purchasePreviewConvertedV120').textContent,'0,0004 g');
 get('#purchaseStatus').value='received';w.updatePurchasePreview();
 assert.equal(get('#purchasePreviewAfter').textContent,'20 g');
 db.stock[0].qty=.1;w.syncPurchaseUnitV120('g');get('#purchaseQty').value='0.2';w.updatePurchasePreview();
 assert.equal(get('#purchasePreviewAfter').textContent,'0,3 g');
 db.stock[0].qty=19.9996;
 assert.equal(JSON.stringify(db),before);
});
test('Reposição · uma falta inferior a um milionésimo mantém o valor real e a sugestão de compra',async t=>{
 const {w,get,db,toggle,host,change}=await setup(t);
 db.purchases=[];db.stock=[{name:'Cera',unit:'g',qty:19.99999996,unitCost:.01,min:0}];
 w.productionCommittedNeedsV136=()=>({Cera:20});
 const before=JSON.stringify(db);
 toggle.click();
 assert.match(host.textContent,/19,99999996 g/);
 assert.match(host.textContent,/Faltam hoje 0,00000004 g/);
 assert.equal(get('.rp-edit input').value,'0,001');
 assert.match(get('.rp-after').textContent,/0,00099996 g/);
 change(get('.rp-edit input'),'0');
 assert.match(get('.rp-after').textContent,/Ainda faltam 0,00000004 g/);
 assert.equal(JSON.stringify(db),before);
});
test('Receção · a quantidade residual e a lista mantêm as nove casas sem alterar a Caixa',async t=>{
 const {w,get,db,change}=await setup(t);installPurchaseForm(w);
 db.purchases.push({id:'ENS-1',item:'Cera',baseUnit:'g',qty:20.000000004,total:2.5,status:'ordered',date:'2090-04-20'});
 const before=JSON.stringify(db);
 w.renderPurchases();
 assert.match(get('#purchasesBody').textContent,/20,000000004 g/);
 w.receivePurchaseV135('ENS-1');
 change(get('#receiptQtyV1'),'20');
 assert.match(get('#purchaseReceiptV1 [role=status]').textContent,/Fica por receber 0,000000004 g/);
 get('#purchaseReceiptV1 [type=button]').click();
 assert.equal(JSON.stringify(db),before);assert.equal(db.cash.length,0);
});
test('Histórico · a equivalência de uma compra encomendada não é stock disponível',async t=>{
 const {w,get,db}=await setup(t);installPurchaseForm(w);
 const purchase={id:'ENS-2',item:'Cera',qty:20,purchaseQtyEntered:.02,purchaseUnit:'kg',
   baseUnit:'g',total:1,date:'2090-04-20',status:'ordered'};
 db.purchases.push(purchase);
 const cell=()=>{w.renderPurchases();return get('#purchasesBody tr').cells[3]};
 assert.equal(cell().querySelector('small').textContent,'Por receber · 20 g');
 assert.doesNotMatch(cell().textContent,/no stock/i);
 purchase.status='received';
 assert.equal(cell().querySelector('small').textContent,'Equivalente · 20 g');
 purchase.purchaseUnit='g';purchase.purchaseQtyEntered=20;
 assert.equal(cell().textContent,'20 g');
 purchase.status='ordered';
 assert.equal(cell().querySelector('small').textContent,'Por receber');
 assert.equal(cell().textContent.match(/20 g/g).length,1);
 purchase.testVoidedV1770=true;assert.doesNotMatch(cell().textContent,/Por receber/);
 assert.equal(db.stock[0].qty,200);assert.equal(db.cash.length,0);
});
test('Plano · uma leitura ativa avisa sem apagar a simulação se os saldos não mudarem',async t=>{
 const {w,get,db,change,toggle,host}=await setup(t);
 const active=()=>w.dispatchEvent(new w.Event('ae-stock-read-change'));
 toggle.click();change(get('.rp-controls input[type=search]'),'Cera');change(get('.rp-edit input'),'42');
 w.stockReadActiveV1=()=>true;active();
 assert.match(host.textContent,/sincronização por confirmar/);
 w.stockReadActiveV1=()=>false;w.aeStockReadPendingV1=()=>true;active();
 assert.match(host.textContent,/sincronização por confirmar/);
 w.aeStockReadPendingV1=()=>false;active();
 assert.doesNotMatch(host.textContent,/sincronização por confirmar/);
 assert.equal(get('.rp-edit input').value,'42');assert.equal(get('.rp-controls input[type=search]').value,'Cera');
 db.stock[0].qty+=10;active();assert.equal(get('.rp-edit input').value,'240');
 assert.equal(get('#purchaseSupplier').value,'Rascunho');
});
test('Plano · as frações positivas inferiores a nove casas não aparecem como zero',async t=>{
 const {w,db,toggle,host}=await setup(t);
 db.purchases[0].qty=4e-10;db.stock[0].qty=4e-10;
 w.productionCommittedNeedsV136=()=>({Cera:4e-10});
 toggle.click();
 assert.ok((host.textContent.match(/menos de 0,000000001 g/g)||[]).length>=4);
});
test('Histórico · a previsão não confirma prazos sem uma data de compra válida',async t=>{
 const {w}=await setup(t);installPurchaseForm(w);
 const purchase={status:'ordered',expectedReceiptV1:'2090-04-24'};
 for(const date of ['',undefined,'2090-02-29','2090-04-25'])
  assert.equal(w.purchaseForecastNoteV1({...purchase,date},'2090-04-24'),'Sem previsão válida');
 assert.match(w.purchaseForecastNoteV1({...purchase,date:'2090-04-20'},'2090-04-24'),/Prevista hoje/);
});
test('Plano · reservar espaço para saldos longos sem perder algarismos',async t=>{
 const {db,get,toggle}=await setup(t);
 db.stock[0].qty=1234.999999999;
 toggle.click();
 assert.match(get('.rp-balances.rp-long b').textContent,/1234,999999999 g/);
 db.stock[0].qty=200;get('#purchasePlannerV1 .rp-heading button').click();
 assert.equal(get('.rp-balances.rp-long'),null);
});
async function purchaseForm(t){
 const ui=await setup(t),{w,get,db}=ui,messages=installPurchaseForm(w);
 const set=(name,unit,qty,total,status='received')=>{
  get('#purchaseItem').value=name;w.syncPurchaseUnitV120(unit);
  get('#purchaseQty').value=qty;get('#purchaseTotal').value=total;
  get('#purchaseDate').value='2090-04-20';get('#purchaseStatus').value=status;w.updatePurchasePreview();
 };
 const preview=key=>get('#purchasePreview'+key).textContent;
 db.stock[0].unitCost=.045;
 return {...ui,set,preview,messages};
}
test('Compras · corrigir uma receção substitui a quantidade e o custo apenas uma vez',async t=>{
 const {w,get,db,set,preview}=await purchaseForm(t);
 set('Cera','kg','.5','5');w.savePurchase();
 assert.equal(db.stock[0].qty,700);assert.equal(db.stock[0].unitCost,.02);
 w.editPurchase(db.purchases[0].id);
 assert.equal(preview('After'),'700 g');assert.equal(preview('AvgCost'),'0,02 €/g');
 get('#purchaseQty').value='0.6';w.updatePurchasePreview();
 assert.equal(preview('Current'),'700 g');assert.equal(preview('After'),'800 g');
 assert.equal(preview('AvgCost'),'0,0175 €/g');assert.equal(preview('UnitCost'),'0,008333 €/g');
 w.savePurchase();
 assert.equal(db.stock[0].qty,800);assert.equal(db.stock[0].unitCost,.0175);
 assert.equal(db.purchases.length,1);assert.deepEqual(db.cash.map(c=>c.value),[5]);
 assert.match(get('#purchasesBody').textContent,/0,0175 €\/g/);
 for(const key of ['Current','After','AvgCost','UnitCost','ConvertedV120'])assert.equal(preview(key),'—');
});
test('Compras · voltar a Encomendada retira a entrada anterior da previsão e repõe o saldo ao guardar',async t=>{
 const {w,db,set,preview}=await purchaseForm(t);
 set('Cera','kg','.5','5');w.savePurchase();w.editPurchase(db.purchases[0].id);
 set('Cera','g','600','5','ordered');
 assert.equal(preview('Current'),'700 g');assert.equal(preview('After'),'200 g (aguarda receção)');
 assert.equal(preview('AvgCost'),'0,0175 €/g (previsto)');
 w.savePurchase();assert.equal(db.stock[0].qty,200);assert.equal(db.stock[0].unitCost,.045);
 assert.equal(db.cash.length,0);assert.equal(db.purchases[0].qty,600);
});
test('Compras · uma correção para outro material desconta a entrada apenas no artigo original',async t=>{
 const {w,db,set,preview}=await purchaseForm(t);
 set('Cera','kg','.5','5');w.savePurchase();w.editPurchase(db.purchases[0].id);
 set('Caixa','un','3','1.50');assert.equal(preview('After'),'3 un.');
 w.savePurchase();
 assert.equal(db.stock[0].qty,200);assert.equal(db.stock[1].qty,3);
 assert.deepEqual(db.cash.map(c=>c.value),[1.5]);assert.equal(db.purchases.length,1);
});
test('Compras · valores omissos, negativos ou com frações de cêntimo não são gratuitos',async t=>{
 const {w,db,set,get,preview,messages}=await purchaseForm(t);
 const before=JSON.stringify(db);
 for(const status of ['received','ordered'])for(const total of ['',-1,'1.005','3e-3','999999999999999']){
  set('Cera','g','5',total,status);
  assert.equal(preview('UnitCost'),'—');assert.equal(preview('AvgCost'),'—');
  w.savePurchase();assert.equal(JSON.stringify(db),before);
  assert.match(messages.at(-1),/valor total/);assert.equal(get('#purchaseQty').value,'5');
 }
 set('Cera','g','5','0');w.savePurchase();
 assert.equal(db.stock[0].qty,205);assert.equal(db.purchases[0].total,0);assert.equal(db.cash.length,0);
});
test('Compras · permitir frações de peso e volume e exigir peças inteiras em ambos os estados',async t=>{
 const {w,db,set,preview,messages}=await purchaseForm(t);
 for(const status of ['received','ordered']){
  set('Caixa','un','1.5','1',status);w.savePurchase();
  assert.equal(preview('After'),'—');assert.match(messages.at(-1),/inteiro/);
  assert.equal(db.stock[1].qty,0);assert.equal(db.purchases.length,0);assert.equal(db.cash.length,0);
 }
 set('Cera','kg','0.0000004','19.99');w.savePurchase();
 assert.equal(db.purchases[0].qty,.0004);assert.deepEqual(db.cash.map(c=>c.value),[19.99]);
 db.stock[1].unit='ml';set('Caixa','l','.00025','1');w.savePurchase();
 assert.equal(db.stock[1].qty,.25);
});
test('Compras · valores inválidos durante a edição não revertem a receção nem apagam a saída de Caixa',async t=>{
 const {w,db,set,get}=await purchaseForm(t);
 set('Cera','g','25','12');w.savePurchase();w.editPurchase(db.purchases[0].id);
 const saved=JSON.stringify(db);
 get('#purchaseTotal').value='';w.savePurchase();assert.equal(JSON.stringify(db),saved);
 get('#purchaseTotal').value='12.01';db.stock[0].qty=20;
 const before=JSON.stringify(db);w.savePurchase();assert.equal(JSON.stringify(db),before);
 assert.equal(get('#purchaseNote').value,'');assert.equal(w.editingPurchaseId,db.purchases[0].id);
});
test('Compras · uma falha ao gravar conserva o rascunho e o saldo anterior para repetir sem duplicar',async t=>{
 const {w,get,db,set,messages}=await purchaseForm(t);
 set('Cera','g','25','12');w.savePurchase();w.editPurchase(db.purchases[0].id);
 set('Cera','g','30','13');
 const before=JSON.stringify(db),save=w.save;
 w.save=()=>false;w.savePurchase();
 assert.equal(JSON.stringify(db),before);assert.equal(get('#purchaseQty').value,'30');
 assert.match(messages.at(-1),/Não foi possível guardar/);assert.equal(w.editingPurchaseId,db.purchases[0].id);
 w.save=save;w.savePurchase();
 assert.equal(db.stock[0].qty,230);assert.equal(db.purchases.length,1);assert.deepEqual(db.cash.map(c=>c.value),[13]);
});
test('Compras · identificação ambígua, saldo inválido ou conversão impossível impedem a gravação',async t=>{
 const {db,w,set,preview}=await purchaseForm(t);
 for(const qty of ['',null,'abc',-1,Infinity]){
  db.stock[0].qty=qty;set('Cera','g','5','2');w.savePurchase();assert.equal(preview('Current'),'—');
 }
 db.stock[0].qty=200;set('Cera','kg','1e308','2');w.savePurchase();
 db.stock.push({...db.stock[0],name:' CERA '});set('Cera','g','5','2');w.savePurchase();
 assert.equal(db.stock[0].qty,200);assert.equal(db.purchases.length,0);assert.equal(db.cash.length,0);
});
test('Compras · atualizar o histórico preserva o artigo e a unidade do fornecedor até cancelar',async t=>{
 const {db,w,get,set,preview}=await purchaseForm(t);
 set('Cera','kg','.5','5');w.savePurchase();w.editPurchase(db.purchases[0].id);
 get('#purchaseSearch').value='teste';w.renderPurchases();
 assert.equal(get('#purchaseItem').value,'Cera');assert.equal(get('#purchaseUnitV120').value,'kg');
 assert.equal(preview('After'),'700 g');
 w.cancelPurchaseEdit();assert.equal(get('#purchaseItem').value,'');
 for(const key of ['Current','After','AvgCost','UnitCost','ConvertedV120'])assert.equal(preview(key),'—');
});
test('Stock → Compras · uma nova preparação não herda o total nem substitui uma correção em curso',async t=>{
 const {w,get,db,set,messages}=await purchaseForm(t);
 set('Cera','kg','.5','5');w.savePurchase();w.editPurchase(db.purchases[0].id);
 get('#purchases .purchase-form-card').hidden=true;
 w.stockGoPurchase(1);await new Promise(r=>setTimeout(r,110));
 assert.match(messages.at(-1),/rascunho/);assert.equal(get('#purchaseItem').value,'Cera');
 assert.equal(get('#purchaseUnitV120').value,'kg');assert.equal(get('#purchaseTotal').value,'5');
 w.cancelPurchaseEdit();db.stock[1].min=2;w.stockGoPurchase(1);await new Promise(r=>setTimeout(r,110));
 assert.equal(get('#purchaseItem').value,'Caixa');assert.equal(get('#purchaseQty').value,'4');
 assert.equal(get('#purchaseTotal').value,'');assert.equal(w.editingPurchaseId,null);
});
test('Compras · falha de sincronização depois da escrita local não permite repetir a saída',async t=>{
 const {db,w,get,set,messages}=await purchaseForm(t);
 set('Cera','g','25','12');
 let writes=0;
 w.save=(scope,intent,result)=>{
  w.localStorage.setItem(w.KEY,JSON.stringify(db));
  writes++;result.persisted=true;return false;
 };
 w.savePurchase();
 assert.match(messages.at(-1),/Não repitas/);
 assert.equal(get('#purchaseQty').value,'');
 w.savePurchase();
 assert.equal(writes,1);assert.equal(db.stock[0].qty,225);
 assert.equal(db.purchases.length,1);assert.deepEqual(db.cash.map(c=>c.value),[12]);
 assert.equal(JSON.stringify(db),w.localStorage.getItem(w.KEY));
});
