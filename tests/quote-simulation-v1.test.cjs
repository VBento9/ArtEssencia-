'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
const helpers=('quoteCalc quoteDepositPct quoteDepositRequired quoteBalanceDueDate calcOrder ensureOrderPaymentCashLedger '+
 'catalogReplacesBoxV1 knownLineCostV20261202 reportOrderFinanceV20261202 dashboardOrderCostComponentsV1769 '+
 'dashboardLineCostComponentsV1769 dashboardProductionMaterialCostV1769 productionRunOrderNeedsV148 productionNeedsSnapshotV148 normText receivablesPositionV19223')
 .split(' ').map(name=>{
  const i=html.indexOf('function '+name+'(');
  assert.ok(i>=0,name);
  const line=html.slice(i,html.indexOf('\n',i));
  return line.endsWith('}')?line:html.slice(i,html.indexOf('\n}',i)+2);
 }).join('\n');
const day='2026-12-29';
function setup(extra={}){
 const q={id:'ORC-1',client:'Exemplo',clientId:'CLI-1',status:'Enviado',paymentTerms:'50_50',paymentMethod:'MB Way',
  validUntil:day,eventDate:'2027-01-06',paymentHistory:[],depositPaid:0,discountType:'percent',discountValue:10,
  items:[{qty:10,price:8,code:'FL',name:'Flores de cera',cost:3,
   costBreakdownSnapshotV1769:{materials:2,labor:0.6,fixed:0.3,other:0.1,total:3}}],...extra};
 const db={quotes:[q],orders:[],cash:[],products:[{code:'FL'}],settings:{},productionRuns:[]};
 const ctx=vm.createContext({db,structuredClone,module:{exports:{}},document:{readyState:'loading',addEventListener(){}}});
 ctx.window=ctx;
 vm.runInContext(helpers,ctx);
 for(const file of ['funds-ledger-v1.js','quote-tracking-v1.js','scripts/hoje-ensaio/simular-orcamentos.js','dashboard-finance-v1.js'])
  vm.runInContext(source(file),ctx,{filename:file});
 const run=(action,n)=>ctx.aeQuoteSimulationV1(db,q,action,day,n);
 function blocked(action,n){
  const before=structuredClone(db);
  assert.equal(run(action,n).ok,false);
  assert.deepEqual(structuredClone(db),before);
 }
 return {q,db,run,blocked,ledger:()=>ctx.ensureOrderPaymentCashLedger(db),summary:()=>ctx.module.exports.summary('2026-12'),row:()=>ctx.aeQuoteTrackingV1(db,day)[0]};
}
test('Orçamentos · aceitação válida no último dia, pagamentos parciais e conversão sem duplicação',()=>{
 const {q,db,run,blocked,ledger,summary,row}=setup();
 blocked('pay',3600);blocked('convert');
 assert.equal(run('accept').ok,true);blocked('accept');
 assert.equal(q.statusHistory[0].from,'Enviado');
 assert.equal(run('pay',1000).ok,true);blocked('convert');
 assert.equal(row().missing,2600);
 assert.equal(run('pay',2600).ok,true);
 assert.equal(summary().inflow,3600);
 assert.equal(summary().receivables.total,0);
 const result=run('convert'),o=result.order;
 assert.equal(result.ok,true);
 assert.equal(q.orderId,o.id);assert.equal(o.sourceQuoteId,q.id);
 assert.equal(o.status,'Confirmada');assert.equal(o.paid,36);
 assert.equal(o.quoteBalanceDue,'2027-01-03');
 assert.equal(o.items.at(-1).price,-8);
 assert.equal(db.cash.length,2);
 for(const [i,p] of o.paymentHistory.entries()){
  assert.equal(p.source,'quote');assert.equal(p.id,q.paymentHistory[i].id);
  assert.equal(db.cash[i].paymentId,p.id);assert.equal(db.cash[i].orderId,o.id);
 }
 assert.equal(ledger(),0);assert.equal(ledger(),0);
 assert.equal(db.cash.length,2);assert.equal(summary().inflow,3600);
 assert.equal(summary().receivables.total,3600);assert.equal(summary().sales,0);
 assert.equal(row().stage,'converted');assert.equal(row().balance,3600);
 blocked('convert');blocked('pay',3600);blocked('accept');
});
test('Orçamentos · prazo vencido, estado inadequado e ligações antigas bloqueiam alterações',()=>{
 for(const extra of [{status:'Rascunho'},{status:'Expirado'},{validUntil:'2026-12-28'},{validUntil:''},{eventDate:''},{eventDate:'2026-12-15'}]){
  const {blocked}=setup(extra);blocked('accept');blocked('pay',1);blocked('convert');
 }
 const {db,q,blocked}=setup({status:'Aceite'});
 db.orders.push({id:'DEMO-777',sourceQuoteId:q.id});
 blocked('pay',100);blocked('convert');
 db.orders=[];db.quotes.push({...q});blocked('pay',100);
});
test('Orçamentos · valores inválidos e sinais sem conciliação preservam o estado',()=>{
 const {db,q,run,blocked}=setup({status:'Aceite'});
 for(const value of [0,-1,'1',100.1,NaN,null,7201])blocked('pay',value);
 assert.ok(run('pay',3600).ok);
 db.cash.push({...db.cash[0]});blocked('convert');
 db.cash.pop();db.cash[0].value=37;blocked('convert');
 db.cash=[];blocked('convert');blocked('pay',1);
 q.paymentHistory=[];blocked('convert');
});
test('Orçamentos · pagamento integral, linha livre, IDs indisponíveis e desconto fixo',()=>{
 const {db,run,blocked,row,summary}=setup({status:'Aceite',paymentTerms:'100_upfront',
  items:[{type:'free',name:'Composição personalizada',qty:2,price:5,cost:1}],discountType:'fixed',discountValue:0.01});
 db.orders.push({id:'DEMO-901',status:'Cancelado'});
 assert.ok(run('pay',998).ok);blocked('convert');
 assert.ok(run('pay',1).ok);
 const {order}=run('convert');
 assert.equal(order.id,'DEMO-902');assert.equal(order.items[0].type,'quote_extra');
 assert.equal(row().total,999);assert.equal(row().balance,0);
 assert.equal(summary().inflow,999);assert.equal(summary().receivables.total,0);
});
test('Orçamentos · o simulador só pertence à demonstração',()=>{
 assert.doesNotMatch(html,/simular-orcamentos\.js/);
 assert.doesNotMatch(source('sw.js'),/simular-orcamentos\.js/);
 assert.doesNotMatch(source('scripts/hoje-ensaio/simular-orcamentos.js'),/fetch\(|\.rpc\(|localStorage|sessionStorage|save\(/);
});
