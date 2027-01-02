'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const {aeOrderReportCostV1,periodOrders}=require('../order-profitability-v1.js');
const aeDailyCashV1=require('../daily-cash-v1.js');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
function part(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+1);
 assert.ok(i>=0&&j>i,a);
 return html.slice(i,j);
}
const line=name=>part('function '+name+'(','\n');
const code=[line('escapeHtml'),line('escapeAttr'),line('euro'),line('exportOrdersCSV'),line('normalizeOrderSearchV1928'),
 part('function completed(o){','function renderDashboardProfitabilityV1769('),
 part('function materialQueryV1(','function dash(){'),
 part('function calcOrder(o){','function saleProductFilterOptionsV1754('),
 part('function catalogReplacesBoxV1(','\n}')+'\n}',
 part('function reportOrderFinanceV20261202(','function reportDiscountLines('),
 part('function buildReportPeriodV1927(','function readReportPeriodFieldsV1927('),
 part('async function exportReportCSVV1927(','const costPagesV1927='),
 part('function reportPeriodData(){','\n}')+'\n}',
 part('function renderCash(){','function mergeDuplicateClients('),
 part('function orderDeliverySortKeyV1940(','function showReadyDueOrdersV19164(')
].join('\n');

const sample=()=>({id:'ENS-01',status:'Entregue',delivery:'2027-06-30',deliveredAt:'2027-06-30T23:15:00Z',
 client:'Cliente de ensaio',paid:15,box:'Caixa',boxes:1,boxCostSnapshot:.75,
 items:[{name:'Peça',qty:2,price:8,cost:5.5,costBreakdownSnapshotV1769:{materials:2,labor:1,fixed:1,other:1,total:5.5}}]});
function setup(orders=[sample()]){
 const db={orders,products:[],cash:[],purchases:[],productionRuns:[],stockMoves:[]};
 const elements={dashYear:{value:'2027'},dashMonth:{value:'7'},accountCashMonth:{value:'2027-07'},cashMethodFilter:{},cashSearch:{},cashResultCount:{}};
 const c=vm.createContext({db,aeDailyCashV1,ArtEssenciaOrderPickupNotice:require('../order-pickup-notice-v1.js'),aeOrderReportCostV1,businessAccountMode:true,ensureOrderPaymentCashLedger(){},
  ensureRecordIds(){},cashBody:{},cashKpis:{},reportPaymentGroups:()=>[],normText:String,
  document:{getElementById:id=>elements[id],documentElement:{classList:{contains:()=>true}}},
  reportPeriodV1927:()=>c.period,downloadCSV:(name,headers,rows)=>{c.csv=rows}});
 vm.runInContext(code,c);
 c.period=c.buildReportPeriodV1927('month','2027-07');
 return {c,db,elements};
}
test('Entrega efetiva na hora de Lisboa determina o mês no painel, relatório, rentabilidade e CSV',async()=>{
 const order=sample(),{c,db}=setup([order,{...order,id:'ENC-2',deliveredAt:'2027-06-29T21:15:00Z',delivery:'2027-07-04'}]);
 const before=structuredClone(db);
 assert.equal(c.period.orderDay(order),'2027-07-01');
 assert.equal(c.period.orderDay({...order,deliveredAt:'2027-02-31'}),'2027-06-30');
 assert.equal(c.period.orderDay({...order,status:'Confirmada'}),'2027-06-30');
 for(const list of [c.filteredOrders(),c.reportPeriodData().orders,periodOrders(db.orders,c.period,false)])
  assert.deepEqual(Array.from(list,o=>o.id),['ENS-01']);
 await c.exportReportCSVV1927('orders');
 assert.equal(c.csv.length,1);assert.equal(c.csv[0][2],'2027-07-01');
 assert.deepEqual(db,before);
});
test('Desagregação incompleta não subtrai custos ao relatório, painel e exportações',async()=>{
 const {c}=setup();
 assert.equal(c.reportPeriodData().d.cost,11.75);
 assert.equal(c.dashboardProfitabilityV1769().costTotal,11.75);
 assert.equal(c.dashboardProfitabilityV1769().partialBreakdown,true);
 c.exportOrdersCSV();assert.deepEqual(Array.from(c.csv[0].slice(10,12)),[11.75,4.25]);
 await c.exportReportCSVV1927('orders');
 assert.deepEqual(Array.from(c.csv[0].slice(10,12)),[11.75,4.25]);
});
test('Embalagem sem custo, anulação e promoção pendente não aparecem com lucro apurado',async()=>{
 const o=sample(),{c}=setup([{...o,boxCostSnapshot:null},{...o,id:'A',voidedAt:'2027-07-01'},
  {...o,id:'P',promoReconciliationPending:{newOrder:true}},{...o,id:'C',status:'Cancelada',delivery:'2027-07-01'}]);
 assert.equal(c.reportPeriodData().d.profit,null);
 assert.equal(c.reportPeriodData().validOrders.length,1);
 assert.ok(c.dashboardProfitabilityV1769().missingOrders>0);
 c.exportOrdersCSV();assert.equal(c.csv.length,4);
 for(const row of c.csv)assert.deepEqual(Array.from(row.slice(10,13)),['','','']);
 await c.exportReportCSVV1927('orders');
 assert.equal(c.csv[0][13],'Custo em falta');
 for(const row of c.csv.slice(1))assert.equal(row[13],'Excluída');
});
for(const withReview of [true,false]){
 test(`Embalagem em branco e custo zero confirmado no mesmo período e nos dois CSV, ${withReview?'com':'sem'} módulo de rentabilidade`,async()=>{
  const missing={...sample(),boxCostSnapshot:'  '},free={...sample(),id:'ENS-02',boxCostSnapshot:0};
  const {c,db}=setup([missing,free]);
  if(!withReview)delete c.aeOrderReportCostV1;
  db.packaging=[{name:'Caixa',cost:2}];
  const before=structuredClone(db);
  const report=c.reportPeriodData();
  for(const summary of [report.d,report.booked]){
   assert.deepEqual([summary.total,summary.paid,summary.due,summary.missingOrders],[32,30,2,1]);
   assert.deepEqual([summary.cost,summary.profit,summary.margin],[null,null,null]);
  }
  const dashboard=c.dashboardProfitabilityV1769();
  assert.deepEqual([dashboard.sales,dashboard.paid,dashboard.due,dashboard.missingOrders],[32,30,2,1]);
  assert.deepEqual([dashboard.costTotal,dashboard.profit,dashboard.margin],[null,null,null]);
  function checkRows(rows){
   assert.equal(rows.length,2);
   const byId=new Map(rows.map(row=>[row[0],row]));
   assert.deepEqual(Array.from(byId.get(missing.id).slice(8,13)),[16,15,'','','']);
   assert.deepEqual(Array.from(byId.get(free.id).slice(8,13)),[16,15,11,5,5/16]);
   return byId;
  }
  c.exportOrdersCSV();
  checkRows(c.csv);
  await c.exportReportCSVV1927('orders');
  const byId=checkRows(c.csv);
  assert.equal(byId.get(missing.id)[13],'Custo em falta');
  assert.equal(byId.get(free.id)[13],'Estimado');
  assert.deepEqual(db,before);
 });
 test(`Extras por confirmar e saco de custo zero no relatório e nos dois CSV, ${withReview?'com':'sem'} módulo de rentabilidade`,async()=>{
  const bag={id:'S',name:'Saco',qty:1,price_cents:100,cost_cents:25,replaces_box:true};
  const extras={revision:3,standard:{name:'Normal'},items:[bag],total_cents:100,cost_cents:25};
  const sale=(id,change)=>({...sample(),id,catalogExtrasV1:{...extras,...change}});
  const orders=[
   sale('CUSTO',{cost_cents:undefined}),
   sale('PRECO',{items:[{...bag,price_cents:99}]}),
   sale('DUPLO',{items:[bag,{...bag}],total_cents:200,cost_cents:50}),
   sale('ZERO',{items:[{...bag,cost_cents:0}],cost_cents:0})
  ];
  const {c,db}=setup(orders);
  if(!withReview)delete c.aeOrderReportCostV1;
  const before=structuredClone(db),report=c.reportPeriodData(),dashboard=c.dashboardProfitabilityV1769();
  for(const s of [report.d,report.booked]){
   assert.deepEqual([s.total,s.paid,s.due,s.missingOrders],[69,60,9,3]);
   assert.deepEqual([s.cost,s.profit,s.margin],[null,null,null]);
  }
  assert.deepEqual([dashboard.sales,dashboard.paid,dashboard.due,dashboard.missingOrders],[69,60,9,3]);
  assert.deepEqual([dashboard.costTotal,dashboard.profit,dashboard.margin],[null,null,null]);
  for(const o of orders.slice(0,3)){
   const f=c.calcOrder(o);
   assert.deepEqual([f.cost,f.profit,f.margin],[null,null,null]);
  }
  function checkRows(rows){
   assert.equal(rows.length,4);
   const byId=new Map(rows.map(row=>[row[0],row]));
   for(const [id,total] of [['CUSTO',17],['PRECO',17],['DUPLO',18]])
    assert.deepEqual(Array.from(byId.get(id).slice(8,13)),[total,15,'','','']);
   assert.deepEqual(Array.from(byId.get('ZERO').slice(8,13)),[17,15,11,6,6/17]);
   return byId;
  }
  c.exportOrdersCSV();checkRows(c.csv);
  await c.exportReportCSVV1927('orders');
  const byId=checkRows(c.csv);
  for(const id of ['CUSTO','PRECO','DUPLO'])assert.equal(byId.get(id)[13],'Custo em falta');
  assert.equal(byId.get('ZERO')[13],'Estimado');
  assert.deepEqual(db,before);
 });
}
test('Caixa · procura por origem e referência, sinónimos de pagamento, comissão e data local',()=>{
 const {c,db,elements:e}=setup();
 const row={type:'Entrada',method:'mbway',value:8,date:'2027-06-30T23:15:00Z',id:'M-1',source:'quote_payment',quoteId:'ORC-1',paymentId:'PG-1'};
 db.cash=[row,{...row,source:'gateway_fee',type:'Despesa',id:'M-2',method:'Gateway'},
  {...row,source:'purchase',type:'Saída',method:'Transferência bancária',id:'M-3',purchaseId:'CMP-12'},
  {...row,id:'M-4',date:'2027-06-30T22:59:59Z'}];
 const before=structuredClone(db);
 for(const [method,query] of [['MB Way','MBWAY PG-1 sinal M-1'],['Outro','comissao gateway'],['Transferência','cmp-12 compra']]){
  e.cashSearch.value=query;e.cashMethodFilter.value=method;c.renderCash();
  assert.equal(e.cashResultCount.textContent,'1 movimento');assert.match(c.cashBody.innerHTML,/2027-07-01/);
 }
 assert.deepEqual(db,before);
});
test('Encomendas · levantamento marcado, pesquisa por orçamento e pagamento por verificar',()=>{
 const {c}=setup(),o={...sample(),status:'Pronta',deliveredAt:null,sourceQuoteId:'ORC-02',paid:null,
  pickupNoticeV1:{state:'agendado',date:'2027-07-05',time:'09:45'}};
 assert.equal(c.orderDeliverySortKeyV1940(o),'2027-07-05T09:45');
 assert.equal(c.orderQueryV1('orc-02 peca')(o),true);
 assert.match(c.orderAttentionLabelV1915(o),/verificar pagamento/);
 o.paid=16;assert.match(c.orderAttentionLabelV1915(o),/Pronta para entrega/);
});
test('Caixa · painel, relatório e CSV usam o dia de Lisboa e o mesmo valor por movimento',async()=>{
 const {c,db}=setup([]);c.reportFundLabel=()=> 'Extras';
 const payment={id:'A',date:'2027-06-30T23:15:00Z',type:'Entrada',source:'order_payment',method:'mbway',value:'3,01'};
 const fee={...payment,type:'Despesa',method:'Gateway',source:'gateway_fee',value:0.1771};
 db.cash=[payment,{...payment,id:'B',type:'Saída',method:'MB Way',source:'order_payment_correction',value:'0,11'},
  {...fee,id:'C'},{...fee,id:'D'},{...payment,id:'E',type:'Despesa',source:'manual',value:'1,10'},
  {...payment,id:'F',date:'2027-06-30T22:59:59Z'}];
 const before=structuredClone(db);
 const r=c.reportPeriodData(),d=c.dashboardCashPeriodV1769();
 assert.deepEqual([r.customerIn,r.correctionsOut,r.byMethod['MB Way'],r.gatewayFees,r.manualOut],[3.01,.11,2.9,.36,1.10]);
 assert.deepEqual([r.cashIn,r.cashOut,r.cashNet],[3.01,1.57,1.44]);
 assert.deepEqual([d.incoming,d.outgoing,d.balance],[r.cashIn,r.cashOut,r.cashNet]);
 assert.deepEqual(r.cash.map(x=>x.value),[3.01,.11,.18,.18,1.10]);
 await c.exportReportCSVV1927('cash');
 assert.deepEqual(c.csv.map(x=>x[4]),[3.01,-.11,-.18,-.18,-1.10]);
 assert.ok(c.csv.every(row=>row[0]==='2027-07-01'));
 assert.deepEqual(db,before);
});
