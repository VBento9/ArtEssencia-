'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const funds=fs.readFileSync('funds-ledger-v1.js','utf8');
function part(source,start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a+1);
 assert.ok(a>=0&&b>a,start);
 return source.slice(a,b);
}
const functions=[
 part(html,'function knownLineCostV20261202(','function dashboardCashPeriodV1769('),
 part(html,'function calcOrder(o){','function saleProductFilterOptionsV1754('),
 part(html,'function productionNeedsSnapshotV148(','function adjustProductionMoveForRunV148('),
 part(funds,'const DEPTS=','function movements('),
 '({calcOrder,catalogReplacesBoxV1,orderReserveCosts,paymentBreakdown,dashboardOrderCostComponentsV1769})'
].join('\n');
function fixture(){
 const order={id:'ENS-1',box:'Caixa',boxes:1,boxCostSnapshot:1,items:[{
  name:'Artigo fictício',qty:1,price:160,cost:100,
  costBreakdownSnapshotV1769:{materials:100,labor:0,fixed:0,other:0,total:100}
 }],catalogExtrasV1:{
  items:[{name:'Saco',qty:2,price_cents:100,cost_cents:50,stock_ref:'Kraft'}],
  total_cents:200,cost_cents:100
 }};
 const run={orders:['ENS-1','ENS-2'],materialUnitCosts:{Cera:100,Kraft:.2,Caixa:1},
  orderMaterials:{'ENS-1':{Cera:1,Kraft:2},'ENS-2':{Kraft:3}},
  orderExtraMaterialsV1:{'ENS-1':{Kraft:2},'ENS-2':{Kraft:3}}};
 const db={productionRuns:[run],orders:[order]};
 const ui=vm.runInNewContext(functions,{db});
 return {order,run,ui};
}
function checkCost(ui,o,expected){
 const calculated=ui.calcOrder(o),before=JSON.stringify(o);
 assert.equal(calculated.cost,expected);
 assert.equal(calculated.total,162);
 assert.equal(calculated.profit,162-expected);
 assert.equal(ui.orderReserveCosts(o).materials,expected);
 assert.equal(ui.paymentBreakdown({orderId:o.id,type:'Entrada',value:162}).amounts.materials,expected*100);
 const dashboard=ui.dashboardOrderCostComponentsV1769(o);
 assert.equal(dashboard.materials,expected);
 assert.equal(dashboard.materialVariance,0);
 assert.equal(dashboard.productionMaterials,true);
 assert.equal(JSON.stringify(o),before);
}
test('A substituição explícita ou a mesma referência exclui a caixa e mantém o custo interno dos sacos',()=>{
 for(const ref of ['Caixa','Kraft']){
  const {order,ui}=fixture();
  order.box=ref;
  order.catalogExtrasV1.items[0].replaces_box=ref==='Caixa';
  assert.equal(ui.catalogReplacesBoxV1(order),true);
  assert.equal(ui.calcOrder(order).boxCost,0);
  checkCost(ui,order,101);
  delete order.boxCostSnapshot;
  checkCost(ui,order,101);
 }
});
test('Uma opção adicional mantém a caixa e não usa o custo de stock para valorizar os sacos',()=>{
 const {order,run,ui}=fixture();
 run.orderMaterials[order.id].Caixa=1;
 assert.equal(ui.catalogReplacesBoxV1(order),false);
 checkCost(ui,order,102);
 delete run.materialUnitCosts.Kraft;
 checkCost(ui,order,102);
 delete order.boxCostSnapshot;
 assert.equal(ui.orderReserveCosts(order),null);
});
test('A mesma referência na ficha e no saco mantém o consumo e o custo da ficha',()=>{
 const {order,run,ui}=fixture();
 order.box='Kraft';
 run.orderMaterials[order.id]={Cera:1,Kraft:3};
 run.materialUnitCosts.Cera=99.8;
 checkCost(ui,order,101);
 // Uma sessão antiga só registava a ficha, mesmo havendo uma referência no extra.
 delete run.orderExtraMaterialsV1;
 run.orderMaterials[order.id].Kraft=1;
 checkCost(ui,order,101);
});
test('Extras sem ligação e apresentação incluída não anulam a caixa por engano',()=>{
 const {order,run,ui}=fixture();
 order.catalogExtrasV1.items[0].stock_ref='';
 run.orderMaterials[order.id]={Cera:1,Caixa:1};
 run.orderExtraMaterialsV1[order.id]={};
 checkCost(ui,order,102);
 order.catalogExtrasV1={items:[],total_cents:0,cost_cents:0};
 assert.equal(ui.catalogReplacesBoxV1(order),false);
 assert.equal(ui.calcOrder(order).cost,101);
 assert.equal(ui.orderReserveCosts(order).materials,101);
 assert.equal(ui.dashboardOrderCostComponentsV1769(order).materials,101);
 delete order.catalogExtrasV1;
 assert.equal(ui.calcOrder(order).cost,101);
 assert.equal(ui.orderReserveCosts(order).materials,101);
});
