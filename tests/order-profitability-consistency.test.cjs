'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const {calculate,periodOrders,aeOrderReportCostV1}=require('../order-profitability-v1.js');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=read('index.html'),funds=read('funds-ledger-v1.js');
function part(start,end,source=html){
 const a=source.indexOf(start),b=source.indexOf(end,a+1);
 assert.ok(a>=0&&b>a,start);
 return source.slice(a,b);
}
const native=[
 part('function knownLineCostV20261202(','function dashboardCashPeriodV1769('),
 part('function calcOrder(o){','function saleProductFilterOptionsV1754('),
 part('function productionNeedsSnapshotV148(','function adjustProductionMoveForRunV148('),
 part('function orderGatewaySummaryV12621(','function orderGatewayFinanceHtmlV12623('),
 part('function reportOrderFinanceV20261202(','function reportDiscountLines('),
 part('const DEPTS=','function matchedOrder(',funds),
 part('window.aeFundsVerifiedLineCostV20261206=','window.renderFundsV1929=',funds),
 '({order:calcOrder,components:dashboardOrderCostComponentsV1769,discounts:reportDiscounts,gateway:orderGatewaySummaryV12621,'+
 'verified:window.aeFundsVerifiedLineCostV20261206,applyPromo:(o,x)=>reportPromoCache.set(reportPromoKey(o),x)})'
].join('\n');
function init(){
 const line={code:'TESTE-1',name:'Vela de teste',qty:2,price:10,cost:5,
  costBreakdownSnapshotV1769:{materials:2,labor:1,fixed:1,other:1,total:5,estimated:false}};
 const order={id:'ENS-1',status:'Entregue',items:[line],box:'Caixa',boxes:1,boxCostSnapshot:.75};
 const db={orders:[order],products:[],costMeta:{},productionRuns:[]};
 const api=vm.runInNewContext(native,{db,window:{},normText:x=>String(x).toLowerCase(),euro:n=>n});
 api.orders=()=>db.orders;
 function check(){
  const before=structuredClone(db),c=api.order(order),b=api.components(order);
  const report=aeOrderReportCostV1(order,c,b),detail=calculate(order,api);
  assert.deepEqual(db,before);
  if(detail.cost!==null){
   assert.equal(detail.cost,detail.costs.reduce((n,x)=>n+x[1],0));
   assert.equal(detail.sale,detail.sales.reduce((n,x)=>n+x[1],0));
   assert.equal(detail.profit,detail.sale-detail.cost);
  }
  return {report,detail};
 }
 function missing(){
  const {report,detail}=check();
  assert.equal(report,null);
  assert.equal(detail.cost,null);assert.equal(detail.profit,null);assert.equal(detail.margin,null);
 }
 return {order,line,db,api,check,missing};
}

test('O relatório conserva o valor unitário guardado sem o arredondar nem perder parcelas',()=>{
 const {order,line,check}=init();
 order.gatewayFees=[{paymentId:'P1',total:.35,calculated:true}];
 line.cost=line.costBreakdownSnapshotV1769.total=5.5034;
 const {report,detail}=check();
 assert.equal(report.cost,5.5034*2+.75);
 assert.equal(report.estimated,true);
 assert.equal(detail.cost,1211);
 assert.equal(new Map(detail.costs).get('Custo guardado sem discriminação'),101);
 assert.equal(new Map(detail.costs).get('Comissões de pagamento'),35);
});

test('O custo guardado do lote já inclui embalagem e desperdício, com apenas o desvio de produção aceite',()=>{
 const {order,line,db,check}=init();
 line.quantityPricingSnapshot={units:10,materialsCost:20,laborCost:10,fixedCost:10,otherCost:10,
  packagingCost:6,wasteCost:4,costTotal:60};
 line.cost=line.costBreakdownSnapshotV1769.total=6;
 const run={id:'R1',orders:[order.id],materials:{Cera:4,Caixa:1},materialUnitCosts:{Cera:1.025,Caixa:.75}};
 db.productionRuns.push(run);
 const {report,detail}=check();
 assert.ok(Math.abs(report.cost-12.85)<1e-8);
 assert.ok(Math.abs(report.materialVariance-.1)<1e-8);
 assert.equal(report.estimated,true);
 assert.equal(detail.cost,1285);
 run.materialUnitCosts.Cera=3;
 assert.deepEqual(check().report,{cost:12.75,estimated:true,materialVariance:8});
 delete run.materialUnitCosts.Cera;
 assert.deepEqual(check().report,{cost:12.75,estimated:true,materialVariance:null});
});

test('Uma caixa sem custo, um artigo sem valor histórico e uma encomenda anulada não apresentam lucro',()=>{
 const {order,line,check,missing}=init();
 delete order.boxCostSnapshot;missing();
 order.boxCostSnapshot=0;
 assert.equal(check().report.cost,10);
 line.cost=null;missing();
 line.cost=0;order.source='direct_sale';line.readyCostStatusV20261202='unknown';missing();
 line.saleEstimateV1={version:1,source:'technical_sheet',estimated:true,code:line.code,qty:2,sheetQty:2,
  capturedAt:'2090-10-12',materials:2,labor:3,fixed:1,other:2,total:8};
 assert.equal(check().report.cost,8);
 order.status='Cancelada';missing();
 order.status='Pedido';order.promoReconciliationPending={newOrder:true};missing();
});

test('A loja pode enviar zero explícito, mas uma importação sem custo ou com total nulo precisa de confirmação',()=>{
 const {order,line,missing,check}=init();
 order.source='online_store';order.total=null;missing();
 order.total=0;order.subtotal=null;missing();
 order.subtotal=20;order.discountTotal=20;
 assert.equal(check().detail.margin,null);assert.equal(check().detail.sale,0);
 delete line.costBreakdownSnapshotV1769;
 line.cost=0;line.costSnapshotSource='online_order';missing();
 delete line.costSnapshotSource;
 assert.equal(check().report.cost,.75);
});

test('O preço dos artigos não contém o acerto de orçamento e os descontos só entram uma vez',()=>{
 const {order,api,check,missing}=init();
 order.campaignPromo={code:'ENSAIO'};order.discountTotal=1;
 api.applyPromo(order,{amount:1,kind:'voucher',state:'reserved'});
 const discount={type:'quote_discount',qty:1,price:-2},adjustment={type:'quote_adjustment',qty:1,price:.5};
 order.items.push(discount,adjustment);
 for(const price of [.5,-.5]){
  adjustment.price=price;
  const {detail,report}=check(),rows=new Map(detail.sales);
  assert.equal(rows.get('Artigos antes dos descontos'),2000);
  assert.equal(rows.get('Ajuste do orçamento'),price*100);
  assert.equal(rows.get('Outros descontos'),-200);
  assert.equal(rows.get('Vouchers reservados'),-100);
  assert.equal(detail.sale,1700+price*100);
  assert.equal(report.cost,10.75);
 }
 discount.price=2;missing();
});

test('Os extras repetidos são inválidos mesmo se a soma bater certo. As linhas de produto podem repetir-se',()=>{
 const {order,line,check,missing}=init();
 order.items.push({...line,fragrance:'Outra'});
 const bag={id:'S1',qty:1,name:'Saco',cost_cents:25,price_cents:50};
 order.catalogExtrasV1={revision:3,items:[bag,{...bag}],cost_cents:50,total_cents:100};
 missing();
 order.catalogExtrasV1.items[1].id='S2';
 const {report,detail}=check();
 assert.equal(report.cost,21.25);assert.equal(detail.sale,4100);
 delete order.boxCostSnapshot;
 bag.replaces_box=true;
 assert.equal(check().report.cost,20.5);
});

test('As comissões dos pagamentos têm de coincidir com a encomenda. O relatório separa a Caixa',()=>{
 const {order,check}=init();
 order.paymentHistory=[{id:'P1',gatewayFee:{total:.35}}];
 order.gatewayFees=[{paymentId:'P1',total:.35}];
 assert.equal(check().detail.cost,1110);
 for(const fees of [[],{},[{total:.35}],[{paymentId:'P1',total:.20}],[{paymentId:'P1',total:.35},{paymentId:' P1 ',total:.35}]]){
  order.gatewayFees=fees;
  const {detail,report}=check();
  assert.equal(detail.profit,null);
  assert.equal(report.cost,10.75);
 }
});

test('Uma referência ambígua não pode herdar custos históricos de outra encomenda',()=>{
 const {order,db,check}=init();
 order._rid='identidade-1';
 const other={...order,id:'ENS-2'};
 db.orders.push(other);
 assert.equal(check().detail.profit,null);
 other._rid='identidade-2';other.id=' ENS-1 ';
 assert.equal(check().detail.profit,null);
 other.id='ENS-2';
 assert.equal(check().detail.profit,925);
});

test('A mesma revisão está disponível no navegador antes de montar o relatório',()=>{
 const window={},document={readyState:'loading',addEventListener(){}};
 vm.runInNewContext(read('order-profitability-v1.js'),{window,document});
 const {order,api}=init(),c=api.order(order),b=api.components(order);
 assert.deepEqual(structuredClone(window.aeOrderReportCostV1(order,c,b)),aeOrderReportCostV1(order,c,b));
});

test('A seleção e a ordenação seguem a data do período, sem substituir datas recusadas por esse período',()=>{
 const rows=[
  {id:'A',status:'Entregue',delivery:'2090-10-30',deliveredAt:'2090-11-06'},
  {id:'B',status:'Entregue',delivery:'2090-11-10',deliveredAt:'2090-11-04'},
  {id:'C',status:'Entregue',delivery:'2090-11-11',deliveredAt:'2090-12-01'},
  {id:'D',status:'Entregue',delivery:'2090-11-12',deliveredAt:''},
  {id:'E',status:'Pedido',created:'2090-11-13'}
 ];
 const matchDate=v=>String(v).startsWith('2090-11-');
 const orderDay=o=>o.status==='Entregue'?o.deliveredAt:o.delivery||o.created;
 assert.deepEqual(periodOrders(rows,{matchDate,orderDay},false).map(o=>o.id),['A','B']);
 assert.deepEqual(periodOrders(rows,{matchDate,orderDay},true).map(o=>o.id),['E']);
 assert.deepEqual(periodOrders(rows,{matchDate},false).map(o=>o.id),['D','C','B']);
});

test('O relatório no navegador reconhece a mesma estimativa congelada que a ficha',()=>{
 const {order,line,db,api,check}=init();
 order.source='direct_sale';line.cost=null;line.readyCostStatusV20261202='unknown';
 delete line.costBreakdownSnapshotV1769;
 line.saleEstimateV1={version:1,source:'technical_sheet',estimated:true,code:line.code,qty:2,sheetQty:2,
  capturedAt:'2090-10-12',materials:2,labor:3,fixed:1,other:2,total:8};
 db.productionRuns.push({id:'EX',orders:[order.id],materials:{Cera:2,Caixa:1},materialUnitCosts:{Cera:1.04,Caixa:.75}});
 const window={aeFundsVerifiedLineCostV20261206:api.verified},document={readyState:'loading',addEventListener(){}};
 vm.runInNewContext(read('order-profitability-v1.js'),{window,document});
 const result=window.aeOrderReportCostV1(order,api.order(order),api.components(order));
 assert.equal(result.estimated,true);
 assert.equal(Math.round(result.cost*100),883);
 assert.equal(check().detail.cost,883);
});

test('A produção e o preço atual não completam o custo em falta da embalagem',()=>{
 const {order,db,api,check}=init();
 db.packaging=[{name:'Caixa',cost:3}];
 db.productionRuns.push({id:'R1',orders:[order.id],materials:{Cera:4,Caixa:1},materialUnitCosts:{Cera:1,Caixa:.1}});
 for(const [boxes,unit] of [[1,undefined],[1,null],[1,false],[1,' '],[1,-.01],[1,Infinity],[2,Number.MAX_VALUE],
  [undefined,.5],[null,.5],[0,.5],[.5,.5],[-1,.5],[' ',.5],[true,.5],[[],.5],[Number.MAX_SAFE_INTEGER+1,.5]]){
  Object.assign(order,{boxes,boxCostSnapshot:unit});
  const c=api.order(order),b=api.components(order);
  assert.deepEqual([c.total,c.itemCost,c.boxCost,c.cost,c.profit,c.margin],[20,10,null,null,null,null]);
  assert.equal(c.missingCost,true);
  assert.deepEqual([b.missing,b.productionMaterials,b.materialVariance],[true,false,null]);
  const {report,detail}=check();
  assert.equal(report,null);
  assert.equal(detail.margin,null);
  assert.match(detail.notes[0],/embalagem/);
 }
});

test('Custo unitário em euros, sem embalagem e substituição por extra dão a mesma margem na ficha e no relatório',()=>{
 const {order,api,check}=init();
 const verify=cost=>{
  const c=api.order(order),{report,detail}=check();
  assert.deepEqual([c.missingCost,c.cost,c.profit,c.margin],[false,cost,20-cost,(20-cost)/20]);
  assert.equal(report.cost,cost);
  assert.equal(detail.cost,Math.round(cost*100));
 };
 for(const value of [0,'0','0,00','0.00']){order.boxCostSnapshot=value;verify(10)}
 order.boxes='2';order.boxCostSnapshot='0,75';verify(11.5);
 order.boxCostSnapshot=.03026;verify(10+.03026*2);
 delete order.boxCostSnapshot;delete order.box;delete order.boxes;verify(10);
 order.boxes=0;verify(10);
 order.box='Caixa';order.boxes=1;
 const bag={id:'S',name:'Saco',qty:1,price_cents:0,cost_cents:25,stock_ref:'Saco'};
 order.catalogExtrasV1={revision:3,items:[bag],total_cents:0,cost_cents:25};
 assert.equal(check().report,null);
 bag.replaces_box=true;verify(10.25);
 bag.replaces_box=false;bag.stock_ref=order.box;verify(10.25);
});
