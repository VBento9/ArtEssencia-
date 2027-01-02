'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const funds=fs.readFileSync(path.join(root,'funds-ledger-v1.js'),'utf8');
function extract(name){
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const end=html.indexOf('\nfunction ',start+1);
 assert.ok(end>start,name);
 return html.slice(start,end);
}
function setup(cost=null,marker='unknown',qty=1,source='direct_sale'){
 const line={code:'TEST',name:'Produto fictício',qty,price:12,cost,type:'product',readyCostStatusV20261202:marker};
 const order={id:'VD-TEST',source,status:'Entregue',items:[line],paid:12*qty,boxes:0};
 const cash={id:'CASH-TEST',orderId:order.id,date:'2026-12-06',value:12*qty,type:'Entrada',source:'order_payment'};
 const db={orders:[order],cash:[cash],stock:[{id:'TEST',qty:5}],products:[],costMeta:{},productionRuns:[]};
 const note={};let saves=0,fail=false;
 const context=vm.createContext({db,window:{},document:{readyState:'loading',addEventListener(){},getElementById(id){return id==='fundsHistoryErrorV1'?note:null}},save(){saves++;return !fail},toast(){},normText:String,escapeHtml:String,escapeAttr:String});
 vm.runInContext(['knownLineCostV20261202','calcOrder','dashboardLineCostComponentsV1769','dashboardProductionMaterialCostV1769','dashboardOrderCostComponentsV1769','reportOrderFinanceV20261202'].map(extract).join('\n'),context);
 const anchor='window.renderFundsV1929=render;';
 assert.ok(funds.includes(anchor));
 vm.runInContext(funds.replace(anchor,'window.testFunds={saveHistoricalReview,paymentBreakdown,historicEditor,verifiedHistoricalOrders};'+anchor),context);
 const t=context.window.testFunds,calc=o=>context.calcOrder(o),report=o=>context.reportOrderFinanceV20261202(o);
 function submit(values=['3,11','1,62','0,24','0,10'],reason='Ficha histórica comprovada',confirmed=true,mode='pending'){
  note.textContent='';note.hidden=true;
  const fields=['materials','labor','fixed','other'];
  t.saveHistoricalReview({dataset:{fundsOrder:order.id,fundsMode:mode},querySelector(q){
   if(q.includes('correctionReason'))return {value:reason};
   if(q.includes('confirmed'))return {checked:confirmed};
   const k=fields.find(k=>q.includes('data-funds-field="'+k+'"'));
   return k?{value:values[fields.indexOf(k)]}:null;
  }});
 }
 return {db,line,order,cash,note,t,calc,report,submit,failSave(){fail=true},saves:()=>saves};
}
const plain=x=>JSON.parse(JSON.stringify(x));
test('unknown cost: recovery reconciles 5.07 EUR with untouched sale, cash and stock',()=>{
 const x=setup(),before=JSON.stringify([x.db.orders,x.db.cash,x.db.stock]);
 assert.equal(x.calc(x.order).missingCost,true);
 assert.equal(x.report(x.order).profit,null);
 assert.equal(x.t.paymentBreakdown(x.cash).amounts.unclassified,1200);
 assert.match(x.t.historicEditor(x.order),/Desconhecido/);
 x.submit();
 assert.equal(x.note.textContent,'');
 assert.equal(JSON.stringify([x.db.orders,x.db.cash,x.db.stock]),before);
 assert.equal(x.calc(x.order).cost,5.07);
 assert.equal(x.calc(x.order).missingCost,false);
 assert.equal(Math.round(x.report(x.order).profit*100),693);
 assert.deepEqual(plain(x.t.paymentBreakdown(x.cash).amounts),{materials:311,expenses:10,fixed:24,labor:162,profit:693});
 assert.equal(x.t.verifiedHistoricalOrders().length,1);
});
test('explicit unknown zero is recoverable; known zero is not overwritten',()=>{
 const x=setup(0,'unknown');x.submit();assert.equal(x.calc(x.order).cost,5.07);
 const y=setup(0,'known');y.submit();assert.match(y.note.textContent,/custo histórico/);assert.equal(y.saves(),0);
});
test('known historical cost must match to the cent',()=>{
 const x=setup(5.08,'known');x.submit();assert.match(x.note.textContent,/custo histórico/);assert.equal(x.saves(),0);
 const y=setup(5.07,'known');y.submit();assert.equal(y.note.textContent,'');assert.equal(y.calc(y.order).cost,5.07);
});
test('unknown recovery requires confirmation and evidence',()=>{
 const x=setup();x.submit(undefined,'',true);assert.match(x.note.textContent,/origem comprovada/);
 x.submit(undefined,'Ficha histórica comprovada',false);assert.match(x.note.textContent,/Confirma/);assert.equal(x.saves(),0);
});
test('line totals for multiple units are not multiplied twice',()=>{
 const x=setup(null,'unknown',2);x.submit(['6,22','3,24','0,48','0,20']);
 assert.equal(x.calc(x.order).cost,10.14);
 assert.equal(x.t.paymentBreakdown(x.cash).amounts.materials,622);
});
test('failed save rolls back costMeta and leaves cash untouched',()=>{
 const x=setup();x.failSave();x.submit();assert.match(x.note.textContent,/não ficou guardada/);assert.deepEqual(x.db.costMeta,{});
 assert.equal(x.t.paymentBreakdown(x.cash).amounts.unclassified,1200);
});
test('amendment preserves audit history and changes only the verified cost',()=>{
 const x=setup();x.submit();x.submit(['3,21','1,62','0,24','0,10'],'Comprovativo revisto',true,'amend');
 const record=x.db.costMeta.__fundsHistoricalLineCostsV1[x.order.id]['0'];
 assert.equal(record.revision,2);assert.equal(record.history[0].previous.materials,311);
 assert.equal(x.calc(x.order).cost,5.17);
});
test('non-direct unknown remains blocked and changed quantity invalidates reconciliation',()=>{
 const x=setup(null,'unknown',1,'manual');x.submit();assert.equal(x.saves(),0);
 const y=setup();y.submit();y.line.qty=2;assert.equal(y.calc(y.order).missingCost,true);
});

const {sheetEstimate,materialNeeds}=require('../direct-sale-pos');
const {allocateSaleCost,fifoValuation}=require('../ready-stock');
function estimated(x,partial){
 return sheetEstimate(x.line,[{item:'Cera',qty:100}],[{name:'Cera',unitCost:.025}],x.line.qty,
  ()=>({materials:2.5,labor:1.2,editionLabor:.3,fixed:.5,other:.2,waste:.2,energy:.1,total:5}),partial);
}
test('Venda 17,60 € conserva custo 5 €, margem e repartição após alteração da ficha',()=>{
 const x=setup();x.line.price=x.order.paid=x.cash.value=17.6;
 x.line.saleEstimateV1=estimated(x);
 x.db.products.push({code:'TEST',cost:900});x.db.stock[0].unitCost=99;
 const f=x.report(x.order);
 assert.equal(f.cost,5);assert.equal(f.estimated,true);
 assert.equal(f.profit.toFixed(2),'12.60');assert.equal((100*f.margin).toFixed(2),'71.59');
 const parts=x.t.paymentBreakdown(x.cash);
 assert.match(parts.why,/estimada/);
 assert.deepEqual(plain(parts.amounts),{materials:250,expenses:50,fixed:50,labor:150,profit:1260});
 x.line.saleEstimateV1.total=2;assert.equal(x.calc(x.order).missingCost,true);
});
test('Receita com custo em falta, zero ou material ambíguo nunca gera margem artificial',()=>{
 for(const prices of [[],[0],[null],[undefined],[-2],[Infinity],[1,1]]){
  assert.equal(sheetEstimate({code:'A'},[{item:'Cera',qty:1}],prices.map(unitCost=>({name:'Cera',unitCost})),1,()=>assert.fail()),null);
 }
});
test('Lote misto mantém o custo de produção conhecido e estima apenas a unidade sem valor',()=>{
 const x=setup(null,'unknown',2);
 const runs=['consume','already'].map((mode,i)=>({kind:'ready_stock',mode,id:String(i),createdAt:'2026-12-0'+(i+1)+'T10:00:00Z',
 products:[{code:'TEST',qty:1}],readyCostSnapshotV20261202:{version:1,materials:1,labor:1,fixed:0,other:0,energy:0,waste:0,unitCost:2}}));
 const v=fifoValuation(runs,[],'TEST');
 assert.equal(allocateSaleCost(v,1).cost,2);
 const mixed=allocateSaleCost(v,2);
 x.line.saleEstimateV1=estimated(x,mixed.partialFifo);
 assert.equal(x.line.saleEstimateV1.sheetQty,1);
 assert.equal(x.calc(x.order).cost,7);
 assert.equal(x.t.paymentBreakdown(x.cash).amounts.materials,350);
});
test('Materiais opcionais agregam linhas e preservam reservas e peças já contabilizadas',()=>{
 const a={code:'A',qty:2,consumeMaterialsV1:true},b={code:'B',qty:1},recipes={A:[{item:'Cera',qty:10}],B:[{item:'Cera',qty:5}]};
 const stock=[{name:'Cera',qty:30}];
 assert.equal(materialNeeds([a,b],recipes,stock,{Cera:10}).Cera,20);
 b.consumeMaterialsV1=true;
 assert.throws(()=>materialNeeds([a,b],recipes,stock,{Cera:10}),/comprometido/);
 assert.throws(()=>materialNeeds([{...a,readyStockTracked:true}],recipes,stock,{}),/ficha/);
 assert.equal(stock[0].qty,30);
});

test('Conciliação · uma referência duplicada depois de abrir o formulário impede a gravação',()=>{
 const x=setup();
 assert.match(x.t.historicEditor(x.order),/<form/);
 x.db.orders.push(structuredClone(x.order));
 const before=plain(x.db);
 x.submit();
 assert.equal(x.saves(),0);
 assert.ok(x.note.textContent);
 assert.deepEqual(plain(x.db),before);
});
test('Conciliação · a correção histórica não passa para outra venda com a mesma referência nem pode ser retificada',()=>{
 const x=setup();
 x.submit();
 assert.equal(x.saves(),1);
 assert.equal(x.calc(x.order).cost,5.07);
 assert.match(x.t.historicEditor(x.order,'amend'),/<form/);
 const duplicate=structuredClone(x.order);
 x.db.orders.unshift(duplicate);
 const before=plain(x.db);
 for(const order of x.db.orders){
  assert.equal(x.calc(order).missingCost,true);
  assert.equal(x.report(order).profit,null);
 }
 assert.equal(x.t.verifiedHistoricalOrders().length,0);
 assert.deepEqual(plain(x.t.paymentBreakdown(x.cash).amounts),{unclassified:1200});
 x.submit(['3,21','1,62','0,24','0,10'],'Comprovativo revisto',true,'amend');
 assert.equal(x.saves(),1);
 assert.ok(x.note.textContent);
 assert.deepEqual(plain(x.db),before);
 x.db.orders.shift();
 assert.equal(x.calc(x.order).cost,5.07);
});
test('Conciliação · se o recebimento perder a ligação à venda antes de guardar, os custos ficam por confirmar',()=>{
 const x=setup();
 assert.match(x.t.historicEditor(x.order),/<form/);
 x.cash.orderId='OUTRA-VENDA';
 const before=plain(x.db);
 x.submit();
 assert.equal(x.saves(),0);
 assert.ok(x.note.textContent);
 assert.deepEqual(plain(x.db),before);
 assert.equal(x.calc(x.order).missingCost,true);
});
