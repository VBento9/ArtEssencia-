'use strict';
const fs=require('node:fs'),test=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('index.html','utf8');
function part(first,next){
 const a=html.indexOf(first),b=html.indexOf(next,a);
 assert(a>=0&&b>a);return html.slice(a,b);
}
function exercise(t){
 const {window:w}=new JSDOM(part('<section class="card stock-form-card stock-move-section-v1721">','</section>')+'</section>',{runScripts:'outside-only'});
 t.after(()=>w.close());
 const calls=[],messages=[];
 Object.assign(w,{
  cloudUser:{id:'A'},unlocked:true,db:{stock:[{name:'Cera',qty:200,unit:'g'}],stockMoves:[]},
  orderEditorAvailableV2:()=>w.unlocked,aeFitEditorV1(){},aeEditErrorV1(){},toast(){},operationWarning:m=>messages.push(m),
  persistManualMovementV1(changes){calls.push(changes);if(w.fail)return false;Object.assign(w.db,changes);return true;}
 });
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 w.eval(part('const parkedStockMovementsV1=', 'function stockPurchaseUnitInfoV1736(')+
  part('function refreshStockSelectors(){','function formatUnitCostV145(')+
  part('function displayUnitV1(', 'function reportPromoKey(')+html.match(/^function escapeHtml\(s\).*$/m)[0]);
 w.refreshStockSelectors();w.moveStockItem.value='Cera';w.moveStockType.value='out';w.moveStockQty.value='20';w.moveStockNote.value='Ensaio';
 const review=()=>{w.moveStock(true);return w.document.querySelector('#aeReviewStockV1 button.primary')};
 return {w,calls,messages,review};
}
test('movimento rápido perde a autorização ao bloquear e conserva uma edição distinta por conta',t=>{
 const {w,calls,review}=exercise(t);
 const old=review();w.suspendStockEditorV1();w.unlocked=false;old.click();
 assert.equal(w.document.querySelector('dialog'),null);
 assert.equal(w.hasStockMovementV1(),false);
 w.unlocked=true;w.cloudUser={id:'B'};w.resumeStockEditorV1();
 assert.equal(w.moveStockNote.value,'');w.moveStockNote.value='Outro';
 w.suspendStockEditorV1();w.cloudUser={id:'A'};w.resumeStockEditorV1();old.click();
 assert.equal(calls.length,0);assert.equal(w.moveStockNote.value,'Ensaio');assert.equal(w.moveStockQty.value,'20');
 assert.equal(w.document.querySelector('label[for="moveStockQty"]').textContent,'Quantidade (g)');
 assert.equal(w.moveStockNote.required,true);
 const ok=review();ok.click();ok.click();assert.equal(calls.length,1);assert.equal(w.db.stock[0].qty,180);
 w.suspendStockEditorV1();w.cloudUser={id:'B'};w.resumeStockEditorV1();assert.equal(w.moveStockNote.value,'Outro');
});
test('uma mudança de conta, de stock ou de motivo invalida a confirmação anterior',t=>{
 const {w,calls,review,messages}=exercise(t);
 const first=review();w.cloudUser.id='B';first.click();w.cloudUser.id='A';
 const second=review();w.db.stock[0].qty=160;second.click();
 const third=review();w.moveStockNote.value='Diferente';third.click();
 assert.equal(calls.length,0);assert.equal(messages.length,2);
 assert.equal(w.db.stock[0].qty,160);assert.equal(w.moveStockNote.value,'Diferente');
});
test('a falha ao guardar preserva o saldo, a seleção e um acerto explícito para zero',t=>{
 const {w,calls,review}=exercise(t);
 w.moveStockType.value='adjust';w.moveStockQty.value='0';w.refreshStockSelectors();
 assert.equal(w.document.querySelector('label[for="moveStockQty"]').textContent,'Quantidade final (g)');
 w.fail=true;review().click();
 assert.equal(w.db.stock[0].qty,200);assert.equal(w.db.stockMoves.length,0);
 assert.equal(w.moveStockQty.value,'0');assert.equal(w.moveStockNote.value,'Ensaio');assert.equal(w.moveStockItem.value,'Cera');
 assert.match(w.moveStockSaveStateV145.textContent,/não guardado/);
 w.fail=false;review().click();
 assert.equal(calls.length,2);assert.equal(w.db.stock[0].qty,0);assert.equal(w.db.stockMoves.length,1);
 assert.equal(w.db.stockMoves[0].delta,-200);assert.equal(w.hasStockMovementV1(),false);
});
test('atualizar a lista mantém nomes com aspas e impede concluir quando o artigo desaparece',t=>{
 const {w,calls,review}=exercise(t);
 const name='Cera "Flor" & Lavanda';w.db.stock[0].name=name;w.refreshStockSelectors();w.moveStockItem.value=name;
 w.refreshStockSelectors();assert.equal(w.moveStockItem.value,name);
 const button=review();w.db.stock=[];w.refreshStockSelectors();button.click();
 assert.equal(calls.length,0);assert.equal(w.moveStockQty.value,'20');assert.equal(w.moveStockItem.value,'');
});
test('Movimento de stock · o aviso e a revisão mostram o saldo real sem autorizar uma saída excessiva',t=>{
 const {w,calls,review}=exercise(t);
 w.db.stock[0].qty=19.9996;
 assert.equal(review(),null);
 assert.match(w.moveStockSaveStateV145.textContent,/Disponível: 19,9996 g/);
 w.moveStockQty.value='19.99959996';const button=review();
 assert.match(button.closest('dialog').textContent,/Stock atual 19,9996 g → após registo 0,00000004 g/);
 assert.equal(calls.length,0);
 button.click();
 assert.equal(calls.length,1);
 assert.equal(w.db.stock[0].qty,19.9996-19.99959996);
 assert.match(w.moveStockSaveStateV145.textContent,/19,9996 → 0,00000004 g/);
});
test('Stock · a saída ou desperdício total elimina apenas o erro da aritmética decimal',t=>{
 for(const [balance,qty,kind] of [[.3-.1,.2,'out'],[.1+.2,.3,'waste'],[4e-10,4e-10,'out']]){
  const {w,calls,review}=exercise(t);
  w.db.stock[0].qty=balance;w.moveStockQty.value=qty;w.moveStockType.value=kind;
  const button=review();assert.match(button.closest('dialog').textContent,/após registo 0 g/);
  button.click();assert.equal(calls.length,1);assert.equal(w.db.stock[0].qty,0);
  assert.equal(w.db.stockMoves[0].qty,qty);assert.equal(w.db.stockMoves[0].delta,-balance);
 }
});
test('Stock · uma fração verdadeira continua disponível e uma falta verdadeira bloqueia a saída',t=>{
 const {w,calls,review}=exercise(t);
 w.moveStockQty.value='.2';w.db.stock[0].qty=.1999999996;
 assert.equal(review(),null);assert.equal(calls.length,0);
 w.db.stock[0].qty=.2000000004;review().click();
 assert.equal(w.db.stock[0].qty,.2000000004-.2);assert.equal(calls.length,1);
});
test('Stock · recusa saldos inválidos e movimentos sem resultado representável',t=>{
 const {w,calls,review}=exercise(t);
 for(const balance of [null,' ',false,true,[],NaN,Infinity,-1,1e308]){
  w.db.stock[0].qty=balance;w.moveStockType.value='in';w.moveStockQty.value='1e308';
  assert.equal(review(),null);
 }
 w.db.stock[0].qty=1e7;w.moveStockQty.value='4e-10';
 for(const kind of ['in','out','waste']){w.moveStockType.value=kind;assert.equal(review(),null)}
 assert.equal(calls.length,0);assert.equal(w.db.stockMoves.length,0);
});
test('Stock · rejeita uma identificação ambígua antes e depois de abrir o resumo',t=>{
 const {w,calls,review}=exercise(t);
 const ok=review();w.db.stock.push({name:' cERA ',qty:50,unit:'g'});ok.click();
 assert.equal(review(),null);assert.equal(calls.length,0);assert.equal(w.db.stock[0].qty,200);
});
test('Stock · a confirmação inclui a quantidade mesmo se o saldo final for idêntico',t=>{
 const {w,calls,review}=exercise(t);
 w.db.stock[0].qty=10;w.moveStockQty.value='1';
 const ok=review();w.moveStockQty.value='1.0000000000000002';ok.click();
 assert.equal(calls.length,0);assert.equal(w.db.stock[0].qty,10);
});
test('Stock · volta a avaliar as reservas quando a saída é confirmada',t=>{
 const {w,calls,review}=exercise(t);
 w.db.stock[0].unit='un';w.db.orders=[{catalogExtrasV1:{}}];w.catalogReservedBagsV1=()=>({Cera:180});
 const ok=review();w.catalogReservedBagsV1=()=>({Cera:181});ok.click();
 assert.equal(calls.length,0);assert.equal(w.db.stock[0].qty,200);
 w.moveStockQty.value='19';review().click();assert.equal(calls.length,1);assert.equal(w.db.stock[0].qty,181);
});
