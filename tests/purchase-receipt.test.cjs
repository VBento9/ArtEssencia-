'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict'),{test}=require('node:test');
const src=fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
let n=0;
const f={uid:p=>p+(++n),todayISO:()=>'2099-12-01',window:{},toast(){}};
vm.runInNewContext(src.slice(src.indexOf('function purchaseStatusV135('),src.indexOf('function updatePurchasePreview()')),f);
const receipt=f.receiptChangesV1;
const state=()=>({stock:[{name:'Caixas',qty:0,unitCost:0,unit:'un'}],cash:[],costMeta:{},purchases:[
 {id:'p',status:'ordered',item:'Caixas',qty:10,total:20,method:'Cartão',baseUnit:'un',purchaseQtyEntered:10,purchaseUnit:'un'}]});
const payment=(fields={})=>({id:'c',date:'2099-11-02',type:'Despesa',source:'purchase',purchaseId:'p',value:20,...fields});
for(const [title,qty] of [['Completa',[10]],['Parcial',[4,6]],['Três parcelas',[2,3,5]]]){
 test(title+' · o identificador existe apenas na Caixa',()=>{
  const s=state();s.cash.push(payment());
  for(const q of qty)receipt(s,'p',q,'c');
  assert.equal(s.stock[0].qty,10);assert.equal(s.stock[0].unitCost,2);assert.deepEqual(s.cash,[payment()]);
  assert.equal(s.purchases.reduce((v,r)=>v+r.total,0),20);
  assert.ok(s.purchases.every(r=>r.status==='received'&&r.cashId==='c'&&!f.purchaseCanReverse(r)));
  assert.throws(()=>receipt(s,'p',1,'c'));assert.equal(s.cash.length,1);
 });
}
test('Apenas cashId, movimento manual e compra já paga. Não alterar método, valor ou data',()=>{
 const s=state();s.cash.push(payment({source:'manual',purchaseId:null}));s.purchases[0].cashId='c';
 const before=JSON.stringify(s.cash);receipt(s,'p',4,'c');receipt(s,'p',6,'c');assert.equal(JSON.stringify(s.cash),before);
});
test('Movimento da primeira parcela e pagamento do restante na segunda receção',()=>{
 const s=state();s.cash.push(payment({source:'manual',purchaseId:null,value:8}));
 receipt(s,'p',4,'c');assert.equal(s.cash.length,1);
 assert.throws(()=>receipt(s,'p',6,'c'));
 receipt(s,'p',6,'new');assert.deepEqual(s.cash.map(c=>c.value),[8,12]);
});
test('Arredondamento por parcela e conversão de kg em g conservam a fatura',()=>{
 const s=state();s.stock[0].unit='g';Object.assign(s.purchases[0],{qty:3000,purchaseQtyEntered:3,baseUnit:'g',purchaseUnit:'kg',total:10});
 for(const q of [1000,1000,1000])receipt(s,'p',q,'new');
 assert.equal(s.stock[0].qty,3000);assert.equal(s.purchases.reduce((v,p)=>v+p.purchaseQtyEntered,0),3);
 assert.equal(s.cash.reduce((v,c)=>v+Math.round(c.value*100),0),1000);
});
test('Rejeitar saídas ambíguas, em falta, montantes divergentes ou movimentos de outra operação',()=>{
 for(const bad of [[],[payment(),payment({id:'d'})],[payment({type:'Entrada'})],[payment({value:10})],
    [payment({purchaseId:'outra'})],[payment({source:'gateway_fee'})],[payment({orderId:'x'})]]){
  const s=state();s.purchases[0].cashId='c';s.cash=bad;const before=JSON.stringify(s);
  assert.throws(()=>receipt(s,'p',4,'new'));assert.equal(JSON.stringify(s),before);
 }
});
test('Uma saída ligada não pode ser substituída nem aplicada a outra compra',()=>{
 const s=state();s.cash.push(payment());
 assert.throws(()=>receipt(s,'p',4,'new'));assert.equal(s.stock[0].qty,0);
 s.purchases.push({...s.purchases[0],id:'p2'});assert.throws(()=>receipt(s,'p2',10,'c'));
});
test('Quantidades inválidas não produzem movimentos',()=>{
 for(const qty of [NaN,0,-1,1.5,11,Infinity]){const s=state();assert.throws(()=>receipt(s,'p',qty,'new'));assert.equal(s.cash.length,0)}
});
