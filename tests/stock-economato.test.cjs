'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');

function part(first,next){
 const start=html.indexOf(first),end=html.indexOf(next,start+1);
 assert.ok(start>=0&&end>start,first);
 return html.slice(start,end);
}
function fixture(t,stock=[]){
 const {window:w}=new JSDOM(part('<section id="stock"','<section id="purchases"'),{runScripts:'outside-only'});
 t.after(()=>w.close());
 const db={stock,stockMoves:[],costMeta:{},purchases:[],cash:[]},warnings=[],saves=[];
 Object.assign(w,{
  db,editingStockIndex:null,cloudUser:{id:'ensaio'},orderEditorAvailableV2:()=>true,
  aeFitEditorV1(){},toast(){},operationWarning:message=>warnings.push(message),
  save(){saves.push(JSON.stringify(db));return true}
 });
 w.HTMLElement.prototype.scrollIntoView=function(){};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 w.eval([
  part('function displayUnitV1(','function reportPromoKey('),
  part('function normalizeBaseUnitV120(','function ensureBaseUnitsV120('),
  part('function setStockSaveStateV143(','function aeFitEditorV1('),
  part('function aeReviewStockV1(','function renameObjectKeyV1737('),
  part('function setStockImagePreviewV1771(','function initStockImagePickerV1925('),
  part('function setStockDirectCostModeV20261207(','function refreshStockSelectors('),
  part('function loadStock(','function addCash('),
  html.match(/^function formatUnitCostV145\(.*$/m)[0],
  html.match(/^function escapeHtml\(.*$/m)[0]
 ].join('\n'));
 function review(){
  const before=JSON.stringify(db);
  w.addStock(true);
  const button=w.document.querySelector('#aeReviewStockV1 button.primary');
  assert.ok(button,'Deve pedir confirmação');
  assert.equal(JSON.stringify(db),before);
  return button;
 }
 return {w,db,warnings,saves,review};
}
function fillNew(w){
 w.stockName.value='Fita de ensaio';
 w.stockPurchaseQtyV1736.value='2';
 w.stockPurchaseUnitV1736.value='m';
 w.stockPurchaseTotalV1736.value='6';
 w.stockPreferredSupplier.value='Fornecedor de ensaio';
 w.stockSupplierReference.value='  001-A/7  ';
 w.stockSupplierDimensions.value='  2,5 × 10 cm  ';
}
function material(qty=8){
 return {name:'Caixa de ensaio',qty,unit:'un',unitCost:2.12255555,min:2,target:15,
  preferredSupplier:'Fornecedor de ensaio',imageUrl:'',reference:'ANT-01',code:'INT-07'};
}

test('Economato · a criação guarda os dois campos, mantém a conversão e limpa a ficha',t=>{
 const {w,db,review,saves}=fixture(t);
 for(const field of [w.stockSupplierReference,w.stockSupplierDimensions]){
  assert.ok(field instanceof w.HTMLInputElement);
  assert.ok(field.labels.length);
  assert.equal(field.required,false);
 }
 fillNew(w);
 const accept=review(),summary=accept.closest('dialog').textContent;
 assert.match(summary,/001-A\/7/);assert.match(summary,/2,5 × 10 cm/);
 accept.click();
 assert.equal(saves.length,1);
 assert.equal(db.stock.length,1);
 const item=db.stock[0];
 assert.equal(item.supplierReference,'001-A/7');
 assert.equal(item.supplierDimensions,'2,5 × 10 cm');
 assert.equal(item.preferredSupplier,'Fornecedor de ensaio');
 assert.equal(item.qty,200);assert.equal(item.unit,'cm');assert.equal(item.unitCost,0.03);
 assert.deepEqual(db.stockMoves.map(x=>[x.type,x.qty]),[['initial',200]]);
 assert.equal(db.purchases.length,0);assert.equal(db.cash.length,0);
 assert.equal(w.stockSupplierReference.value,'');assert.equal(w.stockSupplierDimensions.value,'');
 w.loadStock(0);
 assert.equal(w.stockSupplierReference.value,'001-A/7');
 assert.equal(w.stockSupplierDimensions.value,'2,5 × 10 cm');
});

for(const qty of [0,8])test('Economato · editar e apagar os dados do fornecedor preserva a ficha antiga e o saldo '+qty,t=>{
 const original=material(qty);
 const {w,db,saves}=fixture(t,[{...original}]);
 db.stockMoves.push({item:original.name,type:'initial',qty});
 const before=structuredClone(db);
 w.loadStock(0);
 assert.equal(w.stockSupplierReference.value,original.reference);
 assert.equal(w.stockSupplierDimensions.value,'');
 const draft=w.aeStockDraftV1();
 w.stockSupplierReference.value='NOVA-01';
 assert.notEqual(w.aeStockDraftV1(),draft);
 const withReference=w.aeStockDraftV1();
 w.stockSupplierDimensions.value='20 × 10 × 5 cm';
 assert.notEqual(w.aeStockDraftV1(),withReference);
 w.addStock(true);
 assert.equal(saves.length,1);
 Object.assign(before.stock[0],{supplierReference:'NOVA-01',supplierDimensions:'20 × 10 × 5 cm'});
 assert.deepEqual(db,before);
 w.loadStock(0);
 assert.equal(w.stockSupplierReference.value,'NOVA-01');
 assert.equal(w.stockSupplierDimensions.value,'20 × 10 × 5 cm');
 w.stockSupplierReference.value='';w.stockSupplierDimensions.value='';
 w.addStock(true);
 assert.equal(saves.length,2);
 Object.assign(before.stock[0],{supplierReference:'',supplierDimensions:''});
 assert.deepEqual(db,before);
 w.loadStock(0);
 assert.equal(w.stockSupplierReference.value,'');assert.equal(w.stockSupplierDimensions.value,'');
});

test('Economato · uma ficha antiga só com código mantém esse código separado da referência',t=>{
 const item=material();
 delete item.reference;
 const {w,db,saves,warnings}=fixture(t,[item]);
 w.loadStock(0);
 assert.equal(w.stockSupplierReference.value,item.code);
 const before=structuredClone(db);
 w.stockSupplierDimensions.value='15 cm';
 w.addStock(true);
 assert.equal(saves.length,1);
 before.stock[0].supplierDimensions='15 cm';
 assert.deepEqual(db,before);
 w.loadStock(0);
 w.stockSupplierReference.value='Referência em edição';
 db.stock[0].code='INT-08';
 w.addStock(true);
 assert.equal(saves.length,1);
 assert.equal(warnings.length,1);
 before.stock[0].code='INT-08';
 assert.deepEqual(db,before);
});

test('Economato · cancelar a edição limpa os dois campos sem gravar',t=>{
 const {w,db,saves}=fixture(t,[material()]);
 const before=structuredClone(db);
 w.loadStock(0);
 w.stockSupplierReference.value='Não guardar';w.stockSupplierDimensions.value='1 cm';
 w.cancelStockEditV145();
 assert.equal(w.stockSupplierReference.value,'');assert.equal(w.stockSupplierDimensions.value,'');
 assert.equal(saves.length,0);
 assert.deepEqual(db,before);
});

for(const [field,key] of [['stockSupplierReference','supplierReference'],['stockSupplierDimensions','supplierDimensions']]){
 test('Economato · rejeita uma edição se a ficha já tiver outro valor de '+key,t=>{
  const {w,db,saves,warnings}=fixture(t,[{...material(),supplierReference:'REF-01',supplierDimensions:'10 cm'}]);
  w.loadStock(0);
  w[field].value='Edição local';
  db.stock[0][key]='Alteração entretanto gravada';
  const before=structuredClone(db);
  w.addStock(true);
  assert.equal(saves.length,0);
  assert.equal(warnings.length,1);
  assert.deepEqual(db,before);
 });
 for(const creating of [true,false])test('Economato · mudar '+key+' invalida a confirmação de '+(creating?'criação':'correção'),t=>{
  const {w,db,saves,warnings,review}=fixture(t,creating?[]:[material()]);
  if(creating)fillNew(w);
  else{
   w.loadStock(0);
   w.stockPurchaseQtyV1736.value='7';
   w.stockEditReasonV145.value='Contagem de ensaio';
  }
  const before=structuredClone(db),accept=review();
  w[field].value='Novo valor após revisão';
  accept.click();
  assert.equal(saves.length,0);
  assert.equal(warnings.length,1);
  assert.deepEqual(db,before);
 });
}
