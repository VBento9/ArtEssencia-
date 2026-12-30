'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
const helpers=['calcOrder','catalogReplacesBoxV1','knownLineCostV20261202','quoteCalc','quoteDepositRequired','quoteDepositPct','quoteBalanceDueDate'].map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const ctx=vm.createContext({module:{exports:{}}});
ctx.window=ctx;
vm.runInContext(helpers,ctx);
vm.runInContext(source('quote-tracking-v1.js'),ctx);
const track=ctx.aeQuoteTrackingV1;
const today='2026-12-29';
const article={code:'TEST',name:'Vela',qty:5,price:8};
const q={id:'Q1',client:'Cliente fictício',clientId:'C1',status:'Aceite',eventDate:'2027-01-05',
 validUntil:'2026-12-30',items:[article],paymentTerms:'50_50',balanceDays:3,depositPaid:20};
const order={id:'E1',sourceQuoteId:'Q1',status:'Confirmada',items:[article],paid:30};
function row(extra={},orders=[],products=[{code:'TEST'}]){
 const data={quotes:[{...q,...extra}],orders,products};
 const before=structuredClone(data);
 const result=track(data,today);
 assert.deepEqual(data,before);
 assert.equal(result.length,1);
 return result[0];
}
test('Os cálculos nativos determinam o desconto e o mínimo para converter',()=>{
 const r=row({discountType:'percent',discountValue:15,depositPaid:12.45});
 assert.equal(r.stage,'deposit');
 assert.deepEqual([r.sub,r.discount,r.total,r.required,r.paid,r.missing,r.balance],[4000,600,3400,1700,1245,455,2155]);
 assert.equal(r.ready,false);
 assert.equal(r.dueDate,'2027-01-02');
 assert.equal(r.nextLabel,'Saldo até');
 const ready=row({discountType:'fixed',discountValue:6,depositPaid:17});
 assert.equal(ready.ready,true);assert.equal(ready.stage,'ready');
});
test('Sinal a 100% ou personalizado e passagem do ano',()=>{
 const full=row({paymentTerms:'100_upfront',depositPaid:40});
 assert.equal(full.required,4000);assert.equal(full.stage,'ready');assert.equal(full.dueDate,'');
 assert.equal(full.nextDate,q.eventDate);
 const custom=row({paymentTerms:'custom',depositPct:30,balanceDays:10,depositPaid:12});
 assert.equal(custom.required,1200);assert.equal(custom.nextDate,'2026-12-26');
 assert.equal(custom.overdue,true);assert.equal(custom.stage,'ready');
 const dueToday=row({balanceDays:7});
 assert.equal(dueToday.nextDate,today);assert.equal(dueToday.overdue,false);
});
test('Sinal com fração de cêntimo respeita o mesmo limite da conversão nativa',()=>{
 const item={...article,qty:1,price:10.01};
 for(const pct of [5,10,20,25,50,73,100]){
  const r=row({items:[item],paymentTerms:'custom',depositPct:pct,depositPaid:0});
  const required=ctx.quoteDepositRequired(r.q);
  assert.ok(r.required/100+.001+1e-12>=required);
  assert.ok((r.required-1)/100+.001<required);
  assert.equal(row({...r.q,depositPaid:r.required/100}).ready,true);
 }
});
test('Validade inclusive, rascunhos e enviados expirados, aceitação já registada',()=>{
 for(const status of ['Rascunho','Enviado']){
  const live=row({status,validUntil:today});
  assert.equal(live.stage,status==='Rascunho'?'draft':'sent');
  assert.equal(live.nextDate,today);assert.equal(live.overdue,false);
  const old=row({status,validUntil:'2026-12-28'});
  assert.equal(old.expired,true);assert.equal(old.stage,'review');assert.equal(old.overdue,true);
  assert.equal(old.q.status,status);
 }
 assert.equal(row({validUntil:'2026-12-28'}).stage,'ready');
 for(const status of ['Recusado','Expirado','Cancelado']){
  const r=row({status});assert.equal(r.stage,'closed');assert.equal(r.balance,null);assert.equal(r.nextDate,'');
 }
});
test('Dados incompletos, anómalos ou incoerentes nunca ficam prontos',()=>{
 for(const bad of [{id:''},{client:''},{status:'Desconhecido'},{eventDate:''},{eventDate:'2026-12-28'},
  {validUntil:'2026-02-29'},{eventDate:'2027-02-29'},{balanceDays:-2},{depositPaid:null},{depositPaid:40.01},
  {paymentTerms:'custom',depositPct:-1},{paymentTerms:'custom',depositPct:105},{discountType:'percent',discountValue:150},
  {items:[]},{items:[null]},{items:[{...article,price:null}]},{items:[{...article,qty:0}]},{items:[{...article,price:'abc'}]},
  {items:[{type:'free',name:'',price:5,qty:7}]},{paymentHistory:[{id:'P1',amount:21}]},
  {paymentHistory:[{id:'P1',amount:10},{id:'P1',amount:10}]}]){
  const r=row(bad);assert.equal(r.stage,'review',JSON.stringify(bad));assert.ok(r.issues.length);assert.equal(r.ready,false);
 }
});
test('Referência de produto única e ativa, sem impedir linhas livres',()=>{
 for(const products of [[],[{code:'test'}],[{code:'TEST',archivedV1803:true}],[{code:'TEST',active:false}],[article,article]]){
  assert.equal(row({},[],products).stage,'review');
 }
 assert.equal(row({items:[{...article,type:'free',code:'FREE'}]},[],[]).stage,'ready');
});
test('A encomenda substitui o orçamento nos saldos, mesmo sem produto atual',()=>{
 const r=row({orderId:'E1',paymentHistory:[{id:'S1',amount:20}]},[order],[]);
 assert.equal(r.stage,'converted');assert.equal(r.order,order);assert.equal(r.ready,false);
 assert.deepEqual([r.quoteTotal,r.quotePaid,r.total,r.paid,r.balance,r.missing],[4000,2000,4000,3000,1000,0]);
 const paid=row({orderId:'E1',status:'Convertido'},[{...order,status:'Entregue',paid:40}]);
 assert.equal(paid.balance,0);assert.equal(paid.nextDate,'');
});
test('Conversões implícitas, órfãs, repetidas ou contraditórias impedem nova conversão',()=>{
 for(const [extra,orders] of [[{},[order]],[{orderId:'E1'},[]],[{status:'Convertido'},[]],[{statusHistory:[{to:'Convertido'}]},[]],
  [{orderId:'E1'},[order,{...order,id:'E2'}]],[{orderId:'E1'},[order,{...order,sourceQuoteId:'Q2'}]],
  [{orderId:'E1'},[{...order,sourceQuoteId:'Q2'}]],[{orderId:'E1'},[{...order,paid:3}]],
  [{orderId:'E1'},[{...order,voidedAt:today}]],[{orderId:'E1'},[{...order,status:'Cancelado'}]],
  [{orderId:'E1'},[{...order,clientId:'C2'}]]]){
  const r=row(extra,orders);assert.equal(r.stage,'review');assert.equal(r.ready,false);assert.equal(r.linked,true);
 }
 const dup=track({quotes:[q,{...q}],orders:[],products:[article]},today);
 assert.ok(dup.every(r=>r.stage==='review'));
 const shared=track({quotes:[{...q,orderId:'E1'},{...q,id:'Q2',orderId:'E1'}],orders:[order],products:[article]},today);
 assert.ok(shared.every(r=>r.stage==='review'&&r.order===null));
});
test('Sem dados ou sem data de referência não é possível converter',()=>{
 assert.equal(track({},today).length,0);
 assert.equal(track({quotes:[q],products:[article]},'')[0].stage,'review');
});
