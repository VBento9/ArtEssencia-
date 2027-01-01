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
test('Receção · conversões antigas de 0,29 m, 0,07 m e 1,001 kg aceitam a quantidade apresentada',()=>{
 for(const [unit,entered,factor,qty] of [['cm',.29,100,29],['cm',.07,100,7],['g',1.001,1000,1001]]){
  const s=state();s.stock[0].unit=unit;
  Object.assign(s.purchases[0],{baseUnit:unit,purchaseUnit:unit==='g'?'kg':'m',qty:entered*factor,purchaseQtyEntered:entered,total:19.99});
  receipt(s,'p',qty,'new');
  assert.equal(s.stock[0].qty,qty);assert.equal(s.purchases[0].qty,qty);
  assert.equal(s.purchases[0].status,'received');assert.deepEqual(s.cash.map(c=>c.value),[19.99]);
 }
});
test('Receção · não arredondar uma diferença real nem permitir restos de meia unidade',()=>{
 for(const [unit,due,wanted] of [['g',28.999999999,29],['un',1.5,1],['un',1.5,1.5]]){
  const s=state();s.stock[0].unit=unit;Object.assign(s.purchases[0],{baseUnit:unit,qty:due});
  const before=structuredClone(s);
  assert.throws(()=>receipt(s,'p',wanted,'new'));assert.deepEqual(s,before);
 }
});
test('Receção · impedir movimentos sobre referências ambíguas, valores incompletos ou saldos inválidos',()=>{
 for(const mutate of [s=>s.purchases.push({...s.purchases[0],id:' p '}),
  s=>s.stock.push({...s.stock[0],name:'caixas'}),s=>s.stock[0].qty=null,s=>s.stock[0].unitCost=-1,
  s=>s.purchases[0].total='',s=>s.purchases[0].total=1.005,s=>s.purchases[0].total=-.001,
  s=>s.cash.push(payment({value:20.001}))]){
  const s=state();mutate(s);const before=structuredClone(s);
  assert.throws(()=>receipt(s,'p',4,s.cash.length?'c':'new'));assert.deepEqual(s,before);
 }
});
test('Receção · o cálculo da margem usa o novo custo sem alterar o stock original antes de gravar',()=>{
 const original=state(),pending=structuredClone(original);
 const context={...f,db:original,window:{ArtEssenciaMarginImpactV20261202:{impact:({stock,costFor})=>{
  assert.equal(stock[0].unitCost,2);assert.equal(costFor(),2);return [];
 }}}};
 Object.assign(context,{productUsableV1803:()=>false,productCostBreakdownV110:()=>context.db.stock[0].unitCost,pricingSalePriceV1744:()=>0});
 vm.runInNewContext(src.slice(src.indexOf('function purchaseStatusV135('),src.indexOf('function updatePurchasePreview()')),context);
 const initial=original.stock;
 context.receiptChangesV1(pending,'p',10,'new');
 assert.equal(original.stock,initial);assert.equal(initial[0].unitCost,0);
 assert.equal(pending.stock[0].unitCost,2);
 context.window.ArtEssenciaMarginImpactV20261202.impact=()=>{throw Error('Ensaio')};
 assert.throws(()=>context.receiptChangesV1(state(),'p',10,'new'),/Ensaio/);
 assert.equal(original.stock,initial);assert.equal(initial[0].unitCost,0);
});
