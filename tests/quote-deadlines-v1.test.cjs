'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
const helpers=['calcOrder','catalogReplacesBoxV1','knownLineCostV20261202','quoteCalc','quoteDepositRequired',
 'quoteDepositPct','quoteBalanceDueDate','receivablesPositionV19223','escapeHtml','euro'].map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const ctx=vm.createContext({module:{exports:{}}});
ctx.window=ctx;
vm.runInContext(helpers+'\n'+source('quote-tracking-v1.js')+'\n'+source('dashboard-quotes-v1.js'),ctx);
const view=ctx.module.exports;
const item={code:'T',name:'Vela',qty:1,price:10};
const base={id:'Q',status:'Aceite',client:'Exemplo',clientId:'C',items:[item],paymentTerms:'50_50',
 depositPaid:5,validUntil:'2027-07-14',eventDate:'2027-07-24',balanceDays:3};
const order={id:'E',sourceQuoteId:'Q',clientId:'C',status:'Confirmada',items:[item],paid:5,delivery:'2027-07-25'};
function row(q={},o){
 const data={quotes:[{...base,...(o?{orderId:'E',status:'Convertido'}:{}),...q}],
  orders:o?[{...order,...o}]:[],products:[item]};
 const before=structuredClone(data);
 const result=ctx.aeQuoteTrackingV1(data,'2027-07-16')[0];
 assert.deepEqual(data,before);
 return result;
}
test('Orçamentos · o prazo guardado prevalece e distingue-se a entrega remarcada da proposta',()=>{
 const r=row({},{quoteBalanceDue:'2027-07-15'});
 assert.equal(r.stage,'converted');assert.equal(r.dueDate,'2027-07-15');
 assert.equal(r.nextDate,r.dueDate);assert.equal(r.overdue,true);
 assert.match(view.payments(r),/15\/07\/2027/);
 const detail=view.summary(r);
 assert.match(detail,/25\/07\/2027/);assert.match(detail,/24\/07\/2027/);
 const earlier=row({},{delivery:'2027-07-17',quoteBalanceDue:'2027-07-21'});
 assert.equal(earlier.nextDate,'2027-07-17');assert.equal(earlier.nextLabel,'Entrega');
 const delivered=row({},{status:'Entregue',delivery:'2027-07-14',quoteBalanceDue:'2027-07-21'});
 assert.equal(delivered.nextDate,'2027-07-21');
 assert.equal(row({balanceDays:0},{}).dueDate,base.eventDate);
 assert.equal(row({},{quoteBalanceDue:'2027-02-29'}).stage,'review');
});
test('Orçamentos · marcador de conversão sem encomenda e voucher por confirmar exigem revisão',()=>{
 const orphan=row({convertedAt:'2027-07-15T00:00:00Z'});
 assert.equal(orphan.stage,'review');assert.equal(orphan.ready,false);assert.equal(orphan.linked,true);
 const r=row({},{promoReconciliationPending:{newOrder:true}});
 assert.equal(ctx.receivablesPositionV19223([r.order],ctx.calcOrder).invalid,1);
 assert.equal(r.stage,'review');assert.equal(r.balance,null);assert.equal(r.total,null);assert.equal(r.paid,null);
});
test('Orçamentos · arredondar 4,996 € para 5 € não permite anunciar o sinal como completo',()=>{
 const r=row({depositPaid:4.996});
 assert.ok(r.q.depositPaid+.001<ctx.quoteDepositRequired(r.q));
 assert.equal(r.ready,false);assert.equal(r.stage,'review');assert.equal(view.canAct(r),'');
 assert.equal(row({depositPaid:4.99}).stage,'deposit');
 assert.equal(row({depositPaid:5}).stage,'ready');
});
test('Orçamentos · histórico usa datas civis de Lisboa e assinala uma única conversão',()=>{
 const convertedAt='2027-07-15T01:00:00+01:00';
 const q={convertedAt,paymentHistory:[{id:'P',amount:5,date:'2027-07-14T23:45:00Z'}],
  statusHistory:[{status:'Aceite',date:'2027-07-14'}]};
 const r=row(q,{}),log=view.history(r);
 assert.match(view.payments(r),/15\/07\/2027/);
 assert.equal(log.match(/15\/07\/2027/g)?.length,2);
 assert.equal(log.match(/Convertido/g)?.length,1);
 assert.match(log,/14\/07\/2027/);
 const withEvent=row({...q,statusHistory:[...q.statusHistory,{to:'Convertido',date:convertedAt}]},{});
 assert.equal(view.history(withEvent).match(/Convertido/g)?.length,1);
 assert.doesNotMatch(view.history(row({created:'2027-02-29'})),/29\/02\/2027/);
});
