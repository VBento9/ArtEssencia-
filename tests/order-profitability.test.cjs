'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const {calculate,periodOrders,aeOrderReportCostV1}=require('../order-profitability-v1.js');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html'),funds=read('funds-ledger-v1.js');
function part(start,end,source=html){
 const a=source.indexOf(start),b=source.indexOf(end,a+1);assert.ok(a>=0&&b>a,start);return source.slice(a,b);
}
const source=[
 part('function knownLineCostV20261202(','function dashboardCashPeriodV1769('),
 part('function calcOrder(o){','function saleProductFilterOptionsV1754('),
 part('function productionNeedsSnapshotV148(','function adjustProductionMoveForRunV148('),
 part('function orderGatewaySummaryV12621(','function orderGatewayFinanceHtmlV12623('),
 part('function reportOrderFinanceV20261202(','function reportDiscountLines('),
 part('function dashboardOrderPeriodDateV1831(','function filteredOrders('),
 part('function buildReportPeriodV1927(','function readReportPeriodFieldsV1927('),
 part('const DEPTS=','function matchedOrder(',funds),
 part('window.aeFundsVerifiedLineCostV20261206=','window.renderFundsV1929=',funds),
 '({order:calcOrder,components:dashboardOrderCostComponentsV1769,discounts:reportDiscounts,gateway:orderGatewaySummaryV12621,'+
 'verified:window.aeFundsVerifiedLineCostV20261206,period:buildReportPeriodV1927,report:reportOrderFinanceV20261202,'+
 'capture:historicalFingerprint,applyPromo:(o,x)=>reportPromoCache.set(reportPromoKey(o),x)})'
].join('\n');
function init(){
 const line={code:'ART-1',name:'Artigo fictício',price:10,qty:2,cost:5,
  costBreakdownSnapshotV1769:{materials:2,labor:1,fixed:1,other:1,total:5,estimated:false}};
 const order={id:'ENS-1',created:'2090-10-12',delivery:'2090-11-02',status:'Entregue',items:[line],
  paid:4,box:'Caixa',boxes:1,boxCostSnapshot:.75,
  catalogExtrasV1:{items:[{name:'Saco',qty:2,price_cents:100,cost_cents:50,stock_ref:'Kraft'}],total_cents:200,cost_cents:100}};
 const db={orders:[order],products:[],costMeta:{},productionRuns:[],stockMoves:[]};
 const api=vm.runInNewContext(source,{db,aeOrderReportCostV1,window:{},normText:x=>String(x).toLowerCase(),euro:n=>n});
 const run={id:'L-1',orders:['ENS-1','ENS-2'],orderMaterials:{'ENS-1':{Cera:4,Caixa:1,Kraft:2},'ENS-2':{Cera:80,Kraft:99}},
  materialUnitCosts:{Cera:1,Caixa:.75,Kraft:2},orderExtraMaterialsV1:{'ENS-1':{Kraft:2},'ENS-2':{Kraft:99}}};
 const calc=()=>{
  const before=JSON.stringify(db),r=calculate(order,api);
  assert.equal(JSON.stringify(db),before);
  if(r.cost!==null){
   assert.equal(r.cost,r.costs.reduce((n,x)=>n+x[1],0));
   assert.equal(r.sale,r.sales.reduce((n,x)=>n+x[1],0));
   assert.equal(r.profit,r.sale-r.cost);
  }
  return r;
 };
 return {line,order,db,api,calc,run};
}
test('A venda usa o preço da encomenda, não o recebido. A caixa e o custo interno dos sacos entram uma vez',()=>{
 const {calc,order,api}=init();const r=calc();
 assert.equal(r.state,'estimate');assert.equal(r.sale,2200);assert.equal(r.cost,1175);assert.equal(r.profit,1025);
 assert.equal(r.margin,1025/2200);assert.equal(api.report(order).cost,r.cost/100);
 order.paid=22;assert.deepEqual(calc(),r);
 order.catalogExtrasV1.items[0].replaces_box=true;assert.equal(calc().cost,1100);
 delete order.boxCostSnapshot;assert.equal(calc().cost,1100);
 order.catalogExtrasV1.items[0].replaces_box=false;order.box='Kraft';assert.equal(calc().cost,1100);
});
test('Lote partilhado, exclusão de extras de stock e desvios dentro e fora da tolerância do Dashboard',()=>{
 const {calc,order,api,db,run}=init();db.productionRuns=[run];
 let r=calc();assert.equal(r.state,'recorded');assert.equal(r.cost,1175);assert.equal(r.applied,true);
 run.materialUnitCosts.Cera=1.025;
 r=calc();assert.equal(r.cost,1185);assert.equal(r.cost,Math.round(api.report(order).cost*100));
 assert.equal(r.comparison.at(-1)[1],10);
 run.materialUnitCosts.Cera=3;
 r=calc();assert.equal(r.state,'review');assert.equal(r.cost,1175);assert.equal(r.applied,false);
 assert.equal(r.comparison.at(-1)[1],800);
 delete run.materialUnitCosts.Cera;r=calc();assert.equal(r.state,'estimate');assert.equal(r.cost,1175);
});
test('A caixa substituída afeta apenas a embalagem global, sem retirar o mesmo material da ficha',()=>{
 const {calc,order,db,run}=init();db.productionRuns=[run];
 order.box='Kraft';run.orderMaterials[order.id]={Cera:2,Kraft:3};
 const r=calc();assert.equal(r.cost,1100);assert.equal(r.state,'recorded');
 assert.equal(r.costs.some(([k])=>k==='Embalagem da encomenda'),false);
});
test('Descontos do orçamento e vouchers conciliados ou por classificar não são deduzidos duas vezes',()=>{
 const {calc,order,api}=init();
 order.items.push({type:'quote_discount',qty:1,price:-2},{type:'quote_adjustment',qty:1,price:.50});
 order.campaignPromo={code:'FICTICIO'};order.discountTotal=1;
 let r=calc();assert.equal(r.sale,1950);
 assert.equal(new Map(r.sales).get('Códigos por classificar'),-100);
 api.applyPromo(order,{amount:1,kind:'voucher',state:'reserved'});
 r=calc();assert.equal(new Map(r.sales).get('Vouchers reservados'),-100);
 assert.equal(new Map(r.sales).get('Outros descontos'),-200);
 assert.equal(r.sale,1950);assert.equal(r.cost,1175);
});
test('Valor do servidor, portes, personalização, custo do saco e comissão de pagamento aparecem uma vez',()=>{
 const {calc,order,db}=init();
 Object.assign(order,{source:'online_store',subtotal:20,total:26,fulfillmentFee:3,thematicExtra:2,discountTotal:1,
  gatewayFees:[{paymentId:'P1',total:.35,calculated:true}]});
 db.cash=[{source:'gateway_fee',orderId:order.id,paymentId:'P1',value:.35}];
 const r=calc();assert.equal(r.sale,2600);assert.equal(r.cost,1210);assert.equal(r.profit,1390);
 assert.equal(new Map(r.sales).get('Portes cobrados'),300);
 order.gatewayFees.push({...order.gatewayFees[0]});assert.equal(calc().state,'missing');
});
test('Uma simulação por quantidade separa desperdício previsto e embalagem proporcional sem somar novamente',()=>{
 const {calc,line}=init();
 line.quantityPricingSnapshot={units:10,materialsCost:20,laborCost:10,fixedCost:10,otherCost:10,
  packagingCost:6,wasteCost:4,costTotal:60};
 line.cost=6;line.costBreakdownSnapshotV1769.total=6;
 const r=calc(),costs=new Map(r.costs);assert.equal(r.cost,1375);
 assert.equal(costs.get('Desperdício previsto no lote'),80);assert.equal(costs.get('Embalagem incluída no lote'),120);
 line.quantityPricingSnapshot.wasteCost=99;const mismatch=calc();
 assert.equal(new Map(mismatch.costs).get('Custo guardado sem discriminação'),200);
 assert.equal(mismatch.cost,1375);
});
test('A diferença entre custo gravado e parcelas não é atribuída automaticamente ao desperdício',()=>{
 const {line,calc,api,order}=init();line.cost=5.5;line.costBreakdownSnapshotV1769.total=5.5;
 const r=calc();assert.equal(r.cost,1275);assert.equal(api.report(order).cost,12.75);assert.equal(api.report(order).cost*100,r.cost);
 assert.equal(new Map(r.costs).get('Custo guardado sem discriminação'),100);
 assert.equal(r.costs.some(([k])=>/desperdício/i.test(k)),false);
 api.waste=()=>[{item:'Cera',qty:3,unit:'g'}];
 const w=calc();assert.equal(w.state,'review');assert.equal(w.cost,1275);assert.match(w.notes.join(' '),/Cera · 3 g/);
});
test('Dados incompletos não se tornam lucro fictício. O detalhe em falta não invalida um custo global conhecido',()=>{
 const {order,line,calc}=init();
 delete line.costBreakdownSnapshotV1769;assert.equal(calc().state,'estimate');assert.equal(calc().cost,1175);
 delete order.boxCostSnapshot;assert.equal(calc().profit,null);
 order.boxCostSnapshot=.75;line.cost=null;assert.equal(calc().state,'missing');
 line.cost=5;order.catalogExtrasV1.cost_cents=0;assert.equal(calc().state,'missing');
 order.catalogExtrasV1.cost_cents=100;line.price=null;assert.equal(calc().state,'missing');
});
test('Venda direta usa a conciliação histórica validada do Mapa de Fundos e rejeita a assinatura inválida',()=>{
 const {order,line,db,api,calc}=init();order.source='direct_sale';line.cost=0;line.readyCostStatusV20261202='unknown';
 assert.equal(calc().state,'missing');
 const entry={source:'manual_historical_verified',confirmedAt:'2090-11-03',fingerprint:api.capture(line),materials:400,labor:200,
  fixed:200,other:200,originalCostCents:null,recoveredUnknown:true,lastCorrectionReason:'Exemplo fictício para ensaio'};
 db.costMeta.__fundsHistoricalLineCostsV1={[order.id]:{'0':entry}};
 const r=calc();assert.equal(r.state,'reconciled');assert.equal(r.cost,1175);
 line.qty++;assert.equal(calc().profit,null);
});
test('Venda sem receita indica margem indisponível e prejuízo. Encomenda anulada não entra nos resultados',()=>{
 const {order,line,calc}=init();line.price=0;delete order.catalogExtrasV1;
 const r=calc();assert.equal(r.margin,null);assert.equal(r.profit,-1075);
 order.status='Cancelado';assert.equal(calc().profit,null);
});
test('O período aplicado separa entregues e abertas, sem incluir pendentes de promoção ou anuladas',()=>{
 const {order,api}=init(),period=api.period('month','2090-11');
 const rows=[order,{...order,id:'A',status:'Em produção'},{...order,id:'B',voidedAt:'2090-11-02'},
  {...order,id:'C',status:'Cancelada'},{...order,id:'D',delivery:'2090-10-10'},
  {...order,id:'E',promoReconciliationPending:{newOrder:true}},
  {...order,id:'F',delivery:'',created:'2090-11-30'}];
 const before=JSON.stringify(rows);
 assert.deepEqual(periodOrders(rows,period,false).map(o=>o.id),['F',order.id]);
 assert.deepEqual(periodOrders(rows,period,true).map(o=>o.id),['A']);
 assert.equal(JSON.stringify(rows),before);
});
