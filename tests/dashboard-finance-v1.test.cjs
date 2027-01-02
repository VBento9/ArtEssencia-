'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

// Exercitar os cálculos da aplicação sem arrancar a interface nem a sincronização.
const html=source('index.html');
const helpers=(
 'calcOrder catalogReplacesBoxV1 knownLineCostV20261202 reportOrderFinanceV20261202 '+
 'dashboardOrderCostComponentsV1769 dashboardLineCostComponentsV1769 dashboardProductionMaterialCostV1769 '+
 'productionRunOrderNeedsV148 productionNeedsSnapshotV148 normText receivablesPositionV19223'
).split(' ').map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const day='2026-12-15';
const line=(qty=1,price=10)=>({qty,price,cost:4,code:'V',name:'Vela',
 costBreakdownSnapshotV1769:{materials:2,labor:1,fixed:0.75,other:0.25,total:4}});
const order=(id,changes={})=>({id,status:'Entregue',delivery:day,paid:0,items:[line()],...changes});
const move=(id,type,value,source,changes={})=>({id,date:day,type,value,source,...changes});
const payment=(value,changes={})=>move('P','Entrada',value,'order_payment',{orderId:'A',...changes});
function summary(data,month='2026-12'){
 const db={orders:[],cash:[],settings:{},products:[],productionRuns:[],...data};
 const before=structuredClone(db);
 const context=vm.createContext({db,aeDailyCashV1:require('../daily-cash-v1.js'),module:{exports:{}},document:{readyState:'loading',addEventListener(){}}});
 context.window=context;
 vm.runInContext(helpers,context);
 for(const file of ['funds-ledger-v1.js','dashboard-finance-v1.js'])vm.runInContext(source(file),context,{filename:file});
 const result=context.module.exports.summary(month);
 assert.equal(context.db,db);
 assert.deepEqual(db,before,'A consulta não pode alterar os dados, criar pagamentos ou preencher custos');
 return structuredClone(result);
}

test('Finanças · usa o mês da entrega efetiva e inclui vendas diretas sem somar pedidos ou anulações',()=>{
 const orders=[
  order('A',{delivery:'2026-11-29',deliveredAt:'2026-12-01T00:00:00Z'}),
  order('B',{delivery:'2026-12-31',source:'direct_sale',items:[line(2)]}),
  order('C',{deliveredAt:'2027-01-01T00:00:00Z'}),
  order('D',{deliveredAt:'2026-11-30T23:59:59Z'}),order('E',{voidedAt:day}),
  ...['Pedido','Confirmada','Em produção','Pronta','Cancelado','Cancelada'].map(status=>order(status,{status}))
 ];
 const {delivered,sales,profit,inflow}=summary({orders});
 assert.deepEqual([delivered.length,sales,profit,inflow],[2,3000,1800,0]);
 assert.equal(summary({orders},'2027-01').sales,1000);
});

test('Finanças · usa o horário de verão de Lisboa e identifica entregas sem data válida',()=>{
 const orders=[
  order('A',{deliveredAt:'2026-06-30T23:15:00Z'}),
  order('B',{deliveredAt:'2026-07-31T23:15:00Z'}),
  order('C',{delivery:'',created:'2026-07-10'}),
  order('D',{delivery:'2026-02-29'})
 ];
 const {delivered,badDate,approx}=summary({orders},'2026-07');
 assert.deepEqual(delivered.map(x=>[x.o.id,x.day]),[['C','2026-07-10'],['A','2026-07-01']]);
 assert.deepEqual([badDate,approx],[1,1]);
 assert.throws(()=>summary({},'2026-13'),/Mês inválido/);
});

test('Finanças · respeita o total online e substitui a caixa pelos extras uma única vez',()=>{
 const bag={id:'S',name:'Saco',qty:1,replaces_box:true,price_cents:135,cost_cents:50};
 const orders=[order('A',{source:'online_store',total:11.35,paid:11.35,box:'Caixa',boxes:1,boxCostSnapshot:2,
  catalogExtrasV1:{revision:3,standard:{name:'Normal'},items:[bag],total_cents:135,cost_cents:50}})];
 const {sales,profit,r}=summary({orders,cash:[payment(11.35)]});
 assert.deepEqual([sales,profit],[1135,685]);
 assert.deepEqual([r.closing.materials,r.closing.profit,r.closing.unclassified],[250,685,0]);
});

test('Finanças · extras sem valores comprovados mantêm o saldo e deixam os movimentos por conciliar',()=>{
 const bag={id:'S',name:'Saco',qty:2,price_cents:50,cost_cents:25};
 const extras={revision:3,standard:{name:'Normal'},items:[bag],total_cents:100,cost_cents:50};
 const sale=order('A',{source:'online_store',total:11,paid:6});
 const cash=[payment(8),move('C','Saída',2,'order_payment_correction',{orderId:'A'})];
 const invalid=[
  {cost_cents:undefined},{cost_cents:null},{cost_cents:' '},{cost_cents:false},{cost_cents:49},
  {total_cents:undefined},{total_cents:101},{items:[{...bag,price_cents:undefined}]},
  {items:[{...bag,cost_cents:null}]},{items:[{...bag,price_cents:51}]},{items:[{...bag,cost_cents:20}]},
  {items:[{...bag,qty:1},{...bag,qty:1}]},
  {items:[{...bag,qty:0.5,price_cents:200,cost_cents:100}]},
  {items:[{...bag,qty:'2'}]},{items:[{...bag,replaces_box:'false'}]}
 ];
 for(const change of invalid){
  sale.catalogExtrasV1={...extras,...change};
  const x=summary({orders:[sale],cash});
  assert.deepEqual([x.sales,x.cost,x.profit,x.missing,x.receivables.total],[1100,null,null,1,500]);
  assert.deepEqual([x.inflow,x.outflow,x.net,x.coverage.pool,x.coverage.pending],[800,200,600,0,2]);
  assert.deepEqual(x.r.closing,{materials:0,expenses:0,fixed:0,labor:0,profit:0,unclassified:600});
  assert.deepEqual(x.pending.map(m=>m.amounts.unclassified),[800,-200]);
  for(const m of x.pending)assert.match(m.why,/extras|sacos/i);
 }
});

test('Finanças · apresentação incluída, sacos com custo zero e extras antigos mantêm os valores confirmados',()=>{
 const included={revision:3,standard:{name:'Normal'},items:[],total_cents:0,cost_cents:0};
 const bag={name:'Saco',qty:2,price_cents:50,cost_cents:25};
 const free={...included,items:[{...bag,id:'S',cost_cents:0}],total_cents:100};
 const legacy={items:[bag],total_cents:100,cost_cents:50};
 for(const [extras,sale,cost] of [[included,10,400],[free,11,400],[legacy,11,450]]){
  const orders=[order('A',{paid:sale,catalogExtrasV1:extras})];
  const x=summary({orders,cash:[payment(sale)]});
  assert.deepEqual([x.sales,x.cost,x.profit],[sale*100,cost,sale*100-cost]);
  assert.deepEqual([x.r.closing.materials,x.r.closing.profit,x.r.closing.unclassified],[cost-200,x.profit,0]);
  assert.deepEqual([x.coverage.pool,x.coverage.pending],[175,0]);
 }
});

test('Finanças · embalagem sem custo e venda sem artigos deixam o lucro por apurar',()=>{
 const orders=[order('A',{boxes:1}),order('B',{source:'online_store',items:[],total:5})];
 const {sales,missing,profit,cost}=summary({orders});
 assert.deepEqual([sales,missing,profit,cost],[1500,2,null,null]);
});

test('Finanças · usa a repartição de custos da produção e mantém visível um prejuízo',()=>{
 const orders=[order('A',{items:[line(1,3)]})];
 const productionRuns=[{orders:['A'],materials:{Cera:1},materialUnitCosts:{Cera:2.08}}];
 const {sales,profit}=summary({orders,productionRuns});
 assert.deepEqual([sales,profit],[300,-108]);
});

test('Finanças · separa os movimentos de caixa das vendas, sinais, devoluções e compras',()=>{
 const orders=[order('A',{paid:6,sourceQuoteId:'Q',paymentHistory:[{amount:6}]})];
 const cash=[
  payment(6,{date:'2026-12-01'}),move('Q','Entrada',2,'quote_payment',{quoteId:'Q'}),
  move('C','Saída',2,'order_payment_correction',{orderId:'A'}),move('M','Entrada',4.15,'manual'),
  move('S','Saída',7.05,'purchase'),move('T','Saída',0.15,'gateway_fee',{date:'2026-12-31'}),
  move('B','Entrada',40,'manual',{date:'2026-11-30'}),move('F','Saída',50,'manual',{date:'2027-01-01'})
 ];
 const {inflow,outflow,net,expenses,r,profit}=summary({orders,cash,purchases:[{id:'S',date:day,value:7.05}]});
 assert.deepEqual([inflow,outflow,net,expenses,profit],[1215,920,295,720,600]);
 assert.deepEqual([r.rows.length,r.opening.unclassified,r.closing.unclassified],[6,4000,4415]);
});

test('Finanças · uma venda com prejuízo não cria uma saída de caixa',()=>{
 const orders=[order('A',{items:[line(1,3)],paid:3})];
 const {inflow,outflow,net,expenses,coverage}=summary({orders,cash:[payment(3)]});
 assert.deepEqual([inflow,outflow,net,expenses,coverage.pool],[300,0,300,0,75]);
});

test('Finanças · sinaliza movimentos inválidos sem os somar ao fluxo do mês',()=>{
 const cash=[move('A','Entrada',-20),move('B','Saída',null),move('C','Devolução',10),
  move('D','Entrada',99,'manual',{date:''}),move('E','Saída',1.25,'manual')];
 const {r,inflow,outflow,expenses,net}=summary({cash});
 assert.deepEqual([r.invalid.length,inflow,outflow,expenses,net],[4,0,125,125,-125]);
});

test('Finanças · por receber inclui meses anteriores e seguintes, com valores inválidos em separado',()=>{
 const orders=[order('A',{delivery:'2026-11-30',paid:2.13}),order('B',{status:'Pronta',paid:5}),
  order('C',{status:'Confirmada',delivery:'2027-01-05'}),order('D',{status:'Em produção',paid:8}),
  order('E',{paid:15}),order('F',{status:'Pedido'}),order('G',{paid:null}),
  order('H',{voidedAt:day}),order('I',{status:'Cancelado'})];
 const {total,delivered,ready,future,rows,invalid,unconfirmed}=summary({orders}).receivables;
 assert.deepEqual([total,delivered,ready,future,rows.length,invalid,unconfirmed],[2487,787,500,1200,4,1,1]);
});

test('Finanças · custo desconhecido impede mostrar lucro e deixa a verba por conciliar',()=>{
 const unknown={...line(),cost:0,readyCostStatusV20261202:'unknown'};
 delete unknown.costBreakdownSnapshotV1769;
 const orders=[order('A',{source:'direct_sale',items:[unknown],paid:10}),order('B')];
 const {sales,profit,r,coverage}=summary({orders,cash:[payment(10)]});
 assert.deepEqual([sales,profit,r.inflow.unclassified,coverage.pending,coverage.pool],[2000,null,1000,1,0]);
});

test('Finanças · a conciliação histórica só recupera o custo da linha que foi verificada',()=>{
 const item={code:'V',name:'Vela',qty:1,price:10,cost:0,readyCostStatusV20261202:'unknown'};
 const record={source:'manual_historical_verified',confirmedAt:day,recoveredUnknown:true,
  lastCorrectionReason:'Confirmado na ficha original',originalCostCents:null,
  fingerprint:JSON.stringify(['V','Vela',1,10,0,'']),materials:200,labor:100,fixed:75,other:25};
 const costMeta={__fundsHistoricalLineCostsV1:{A:{0:record}}};
 const orders=[order('A',{source:'direct_sale',items:[item],paid:10})];
 const data={orders,cash:[payment(10)],costMeta};
 const {profit,coverage}=summary(data);
 assert.deepEqual([profit,coverage.pending,coverage.pool],[600,0,175]);
 item.qty=2;
 assert.equal(summary(data).profit,null);
});

test('Finanças · um reembolso posterior à anulação reduz o caixa sem criar despesas ou vendas',()=>{
 const orders=[order('A',{source:'direct_sale',delivery:'2026-11-30',status:'Cancelado',voidedAt:day,
  paymentHistory:[{id:'P1',type:'payment',amount:10},{id:'P2',type:'correction',amount:-10}]})];
 const cash=[payment(10,{date:'2026-11-30',paymentId:'P1'}),
  move('C','Saída',10,'order_payment_correction',{orderId:'A',paymentId:'P2'})];
 const {sales,inflow,outflow,expenses,net,coverage,receivables,r}=summary({orders,cash});
 assert.deepEqual([sales,inflow,outflow,expenses,net,receivables.total],[0,0,1000,0,-1000,0]);
 assert.deepEqual([r.opening.materials,r.closing.materials,coverage.pool,coverage.pending],[200,0,0,0]);
});

test('Finanças · objetivos mensais dão prioridade aos fixos e descontam as devoluções',()=>{
 const settings={pricingFixedCosts:[{name:'Renda',value:1}],pricingSalaryMonthly:8};
 const orders=[order('A',{paid:8})];
 const cash=[payment(10),move('C','Saída',2,'order_payment_correction',{orderId:'A'})];
 const {coverage}=summary({settings,orders,cash});
 assert.deepEqual(coverage.fixed,{goal:100,covered:100,missing:0});
 assert.deepEqual(coverage.labor,{goal:800,covered:40,missing:760});
 assert.deepEqual([coverage.months,coverage.pool,coverage.missing],[1,140,760]);
});

test('Finanças · distingue uma meta em falta de uma despesa fixa explicitamente nula',()=>{
 const settings={pricingLaborMode:'hourly',pricingHourlyRate:7.5,pricingProductiveHoursMonthly:40};
 const {coverage,sales,inflow,outflow,expenses,net}=summary({settings});
 assert.deepEqual([sales,inflow,outflow,expenses,net],[0,0,0,0,0]);
 assert.deepEqual([coverage.fixed.goal,coverage.labor.goal,coverage.labor.covered,coverage.missing],[null,30000,null,null]);
 const zero=summary({settings:{...settings,pricingFixedCosts:[{name:'Renda',value:0}]}}).coverage;
 assert.deepEqual([zero.fixed.goal,zero.labor.covered,zero.missing],[0,0,30000]);
});

test('Finanças · a origem do saldo por conciliar continua acessível no mês seguinte',()=>{
 const cash=[payment(7,{date:'2026-11-18'}),payment(2),payment(1,{date:'2027-01-03'})];
 const {r,pending,coverage}=summary({cash});
 assert.deepEqual([r.closing.unclassified,pending.length,coverage.pending],[900,2,1]);
 assert.equal(pending[0].date,'2026-11-18');
});

test('Finanças · o mesmo movimento inválido é excluído da caixa, dos fundos e dos objetivos',()=>{
 const orders=[order('A')];
 const cash=[payment(-1),payment(3,{type:'Inválido'}),payment(4,{date:'2026-11-31'}),payment(1,{value:''})];
 const {r,coverage,inflow,outflow}=summary({orders,cash});
 assert.deepEqual([inflow,outflow,r.invalid.length,r.closing.materials,coverage.pool],[0,0,4,0,0]);
});

test('Finanças · a compra registada como Despesa é uma única saída em caixa e no fundo',()=>{
 const cash=[move('A','Despesa',13.49,'purchase'),move('B','Saída',2,'manual')];
 const {r,inflow,outflow,expenses,net}=summary({cash});
 assert.deepEqual([r.invalid.length,inflow,outflow,expenses,net,r.outflow.materials],[0,0,1549,1549,-1549,1349]);
});

test('Finanças · a data local, a vírgula e a comissão são comuns ao Mapa de Fundos',()=>{
 const date='2027-06-30T23:15:00Z';
 const cash=[move('A','Entrada','3,01','manual',{date}),move('B','Saída','0,11','manual',{date}),
  move('C','Despesa',0.1771,'gateway_fee',{date}),move('D','Entrada',7,'manual',{date:'2027-06-30'})];
 const {inflow,outflow,net,r}=summary({cash},'2027-07');
 assert.deepEqual([inflow,outflow,net,r.invalid.length],[301,29,272,0]);
});

test('Embalagem por confirmar mantém o sinal e a correção na Caixa, fora do lucro e da cobertura',()=>{
 const sale=order('A',{sourceQuoteId:'ORC-A',items:[line(2)],paid:6,box:'Caixa',boxes:1});
 sale.items[0].cost=5;
 Object.assign(sale.items[0].costBreakdownSnapshotV1769,{total:5,fixed:1.5,other:.5});
 const cash=[move('S', 'Entrada',8,'quote_payment',{quoteId:'ORC-A'}),
  move('C','Saída',2,'order_payment_correction',{orderId:'A'})];
 const data={orders:[sale],cash,packaging:[{name:'Caixa',cost:.75}]};
 for(const value of [undefined,null,'','  ',false,true,[],{},-1,NaN,Infinity,'0x1','1e2','inválido']){
  sale.boxCostSnapshot=value;
  const x=summary(data);
  assert.deepEqual([x.sales,x.cost,x.profit,x.missing,x.receivables.total],[2000,null,null,1,1400]);
  assert.deepEqual([x.inflow,x.outflow,x.net,x.coverage.pool,x.coverage.pending],[800,200,600,0,2]);
  assert.deepEqual(x.r.closing,{materials:0,expenses:0,fixed:0,labor:0,profit:0,unclassified:600});
  assert.deepEqual(x.pending.map(m=>m.amounts.unclassified),[800,-200]);
  for(const m of x.pending)assert.match(m.why,/embalagem/);
 }
 sale.paid=0;
 const unpaid=summary({...data,cash:[]});
 assert.deepEqual([unpaid.net,unpaid.pending.length,unpaid.missing,unpaid.receivables.total],[0,0,1,2000]);
});

test('Embalagem confirmada conserva o custo da venda e reparte apenas os recebimentos válidos',()=>{
 const a=order('A',{box:'Caixa',boxes:'2',paid:10});
 const b=order('B',{box:'Caixa',boxes:1,boxCostSnapshot:' ',paid:10});
 const cash=[payment(10),payment(10,{id:'P2',orderId:'B'})];
 for(const [value,cost] of [[0,400],['0',400],['0,00',400],[' 0,75 ',550],[.75,550],['0.03026',406]]){
  a.boxCostSnapshot=value;
  const x=summary({orders:[a,b],cash,packaging:[{name:'Caixa',cost:3}]});
  assert.deepEqual([x.sales,x.missing,x.cost,x.profit,x.net],[2000,1,null,null,2000]);
  assert.deepEqual([x.r.closing.materials,x.r.closing.profit,x.r.closing.unclassified],[cost-200,1000-cost,1000]);
  assert.deepEqual([x.coverage.pool,x.coverage.pending],[175,1]);
  const valid=summary({orders:[a],cash:cash.slice(0,1)});
  assert.deepEqual([valid.sales,valid.cost,valid.profit,valid.pending.length],[1000,cost,1000-cost,0]);
 }
});
