'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
function section(start,end){
 const a=html.indexOf(start),b=html.indexOf(end,a);
 assert.ok(a>=0&&b>a);return html.slice(a,b);
}
function caixa(t){
 const {window:w}=new JSDOM(section('<section id="cash"','<section id="funds"'),{url:'https://example.test/',runScripts:'outside-only'});
 t.after(()=>w.close());
 const doc=w.document;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 Object.assign(w,{
  db:{cash:[]},cloudUser:{id:'A'},editingCashId:null,uid:()=>'C1',todayISO:()=>'2026-12-20',
  operationWarning:m=>w.notice=m,toast:m=>w.message=m,euro:n=>n.toFixed(2).replace('.',',')+' €',
  scrollTo(){},confirm:()=>true,unlocked:true,orderEditorAvailableV2:()=>w.unlocked,
  localAccountMismatchV1:()=>false,destructiveDeleteAllowedV1420:()=>true,cloudApplying:false,
  productionBlockedV1926:()=>false,KEY:'local',REL_DIRTY:'fila',CLOUD_META:'meta',
  cloudMeta:()=>JSON.parse(w.localStorage.getItem('meta')||'{}'),pushes:0,scheduleCloudPushV1860:()=>w.pushes++,
  renderAfterSaveV1800(){}
 });
 w.eval(section('function persistManualMovementV1(', '\n}\n')+'\n}');
 w.eval(section('function addCash(){','function receivablesPositionV19223('));
 w.eval(fs.readFileSync('cash-compact-ui.js','utf8'));doc.dispatchEvent(new w.Event('DOMContentLoaded'));
 doc.querySelectorAll('#aeCashToolbar button')[1].click();
 w.cashDesc.value='Feira de ensaio';w.cashValue.value='12.50';w.cashMethod.value='MB Way';
 w.cashValue.dispatchEvent(new w.Event('input',{bubbles:true}));
 const review=()=>{w.cashSaveBtn.click();return doc.getElementById('cashReviewSave')};
 const state=()=>JSON.parse(w.localStorage.getItem(w.KEY)||'{"cash":[]}');
 return {w,doc,review,state};
}
test('Caixa manual mantém o formulário e a fila anterior se faltar espaço para os índices ou o movimento',t=>{
 const {w,review,state}=caixa(t);
 const set=w.Storage.prototype.setItem;
 w.localStorage.setItem('fila','1');const prior='{"other":true,"dirty":true}';w.localStorage.setItem('meta',prior);
 for(const key of ['fila','meta','local']){
  w.Storage.prototype.setItem=function(k,v){if(k===key)throw new w.DOMException('Ensaio','QuotaExceededError');return set.call(this,k,v)};
  const btn=review();btn.click();btn.click();
  assert.equal(w.pushes,0);assert.equal(w.db.cash.length,0);assert.equal(state().cash.length,0);
  assert.equal(w.localStorage.getItem('meta'),prior);assert.equal(w.localStorage.getItem('fila'),'1');
  assert.equal(w.cashValue.value,'12.50');assert.match(w.cashSaveIssueV1.textContent,/12,50 € por guardar/);
 }
 w.Storage.prototype.setItem=set;
 const btn=review();btn.click();btn.click();
 assert.equal(w.pushes,1);assert.equal(w.db.cash.length,1);assert.equal(state().cash[0].value,12.5);
 assert.equal(w.cloudMeta().other,true);assert.equal(w.cloudMeta().pendingOwnerV1,'A');
 assert.equal(w.cashValue.value,'');assert.equal(w.cashSaveIssueV1.hidden,true);
});
test('Caixa manual cancela no bloqueio, retoma na conta certa e exige nova confirmação',t=>{
 const {w,doc,review}=caixa(t);
 const btn=review();w.suspendCashEditorV1();w.unlocked=false;
 assert.equal(doc.querySelector('dialog'),null);assert.equal(w.cashDesc.value,'');
 btn.click();assert.equal(w.addCash(),false);assert.equal(w.pushes,0);
 w.cloudUser={id:'B'};w.unlocked=true;w.resumeCashEditorV1();
 assert.equal(w.cashValue.value,'');assert.equal(w.cashDesc.value,'');
 w.suspendCashEditorV1();w.cloudUser={id:'A'};w.resumeCashEditorV1();
 assert.equal(w.cashValue.value,'12.50');btn.click();assert.equal(w.pushes,0);
 const fresh=review();w.cloudUser={id:'B'};fresh.click();assert.equal(w.pushes,0);
});
test('A correção revalida o movimento aberto, mantém o valor anterior em falha e impede eliminar durante a edição',t=>{
 const {w,doc,review,state}=caixa(t);
 review().click();w.editCash('C1');w.cashValue.value='10';w.deleteCash('C1');
 assert.equal(w.db.cash.length,1);assert.match(w.notice,/cancela/);
 const first=review();assert.match(doc.getElementById('cashReviewDialog').textContent,/diminui em 2,50/);
 w.cashType.value='Despesa';first.click();assert.equal(w.pushes,1);
 w.cashType.value='Entrada';const second=review();w.db.cash[0].value=16;second.click();
 assert.equal(w.db.cash[0].value,16);assert.equal(w.pushes,1);assert.equal(review(),null);
 w.db.cash[0].value=12.5;w.editCash('C1');w.cashValue.value='10';
 const write=w.Storage.prototype.setItem;
 w.Storage.prototype.setItem=function(k,v){if(k==='local')throw new Error('Ensaio');return write.call(this,k,v)};
 review().click();assert.equal(w.editingCashId,'C1');assert.equal(w.db.cash[0].value,12.5);
 assert.equal(w.cashValue.value,'10');assert.equal(state().cash[0].value,12.5);assert.equal(w.pushes,1);
 w.Storage.prototype.setItem=write;review().click();
 assert.equal(w.db.cash.length,1);assert.equal(state().cash[0].id,'C1');assert.equal(state().cash[0].value,10);
 assert.equal(w.pushes,2);assert.equal(w.editingCashId,null);
});
test('As compras, encomendas e orçamentos mantêm a proteção original e o modo real não permite apagar',t=>{
 const {w,review}=caixa(t);
 review().click();
 for(const source of ['purchase','quote_payment','order_payment','order_payment_correction','gateway_fee']){
  w.db.cash[0].source=source;
  w.editCash('C1');assert.equal(w.editingCashId,null);
  w.deleteCash('C1');assert.equal(w.db.cash.length,1);
 }
 w.db.cash[0].source='manual';w.destructiveDeleteAllowedV1420=()=>false;
 w.deleteCash('C1');assert.equal(w.db.cash.length,1);assert.equal(w.pushes,1);
});
