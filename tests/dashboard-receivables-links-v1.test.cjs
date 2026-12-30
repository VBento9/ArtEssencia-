'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>{
 const local=path.resolve(__dirname,'..',file);
 return fs.readFileSync(fs.existsSync(local)?local:path.resolve(file),'utf8');
};
const html=read('index.html');
const helpers=[
 'calcOrder','catalogReplacesBoxV1','knownLineCostV20261202','receivablesPositionV19223',
 'quoteCalc','quoteDepositRequired','quoteDepositPct','quoteBalanceDueDate',
 'normalizePhone','validCustomerEmail','customerPhoneKey','validCustomerPhone','euro','escapeHtml'
].map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start)).trimEnd();
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const ctx=vm.createContext({module:{exports:{}}});
ctx.window=ctx;
vm.runInContext(helpers,ctx,{filename:'index.html'});
function load(file){
 vm.runInContext(read(file),ctx,{filename:file});
 return ctx.module.exports;
}
load('client-links-v1.js');
load('client-history-v1.js');
load('quote-tracking-v1.js');
const clients=load('dashboard-clients-v1.js'),quotes=load('dashboard-quotes-v1.js');
const client={id:'CLI-1',name:'Cliente A'},line={name:'Vela',price:10,qty:1};
const order=(id,change={})=>({id,clientId:client.id,client:client.name,status:'Pronta',paid:3,items:[line],...change});
function profile(orders){
 const data={clients:[client],orders},before=structuredClone(data);
 const result=clients.snapshot(data);
 assert.deepEqual(data,before);
 assert.equal(result.unlinked.length,0);
 return result.rows[0];
}

test('Clientes · o saldo com estado por confirmar não é apresentado como liquidado',()=>{
 for(const status of ['Produção','Por rever','',undefined]){
  const o=order('E-1',{status}),r=profile([o]);
  assert.equal(ctx.receivablesPositionV19223([o],ctx.calcOrder).invalid,1);
  assert.equal(r.partial,true);
  assert.match(clients.card(r,0),/Por receber<\/small>A confirmar/);
  const payments=clients.payments(r);
  assert.match(payments,/E-1/);assert.match(payments,/Por confirmar/);
  assert.doesNotMatch(payments,/Sem encomendas|>Pago<|class="done"|€|undefined/);
  assert.equal(clients.select([r],'due','').length,0);
 }
});

test('Clientes · o filtro inclui apenas a dívida conhecida e assinala o saldo parcial',()=>{
 const orders=[order('E-1'),order('E-2',{status:'Confirmada',paid:10}),
  order('E-3',{status:'Entregue',paid:1.75}),order('E-4',{status:'Em produção',paid:2}),
  order('E-5',{status:'Por rever'}),order('E-6',{paid:null})];
 const r=profile(orders),cash=ctx.receivablesPositionV19223(orders,ctx.calcOrder);
 assert.equal(r.due,2325);assert.equal(r.due,cash.total);
 assert.equal(r.partial,true);
 assert.equal(clients.select([r],'due','').length,1);
 assert.ok(clients.card(r,0).includes(ctx.euro(23.25)+' *'));
 assert.equal((clients.payments(r).match(/>Pago</g)||[]).length,1);
});

test('Clientes · pedidos, anulações e avisos de fragrância não tornam o saldo parcial',()=>{
 const orders=['Pedido','Cancelado','Cancelada'].map(status=>order(status,{status}));
 orders.push(order('IGN',{voidedAt:'2026-12-29'}),order('PAGA',{
  status:'Entregue',paid:10,delivery:'2026-12-29',items:[{...line,fragranceSelectionV1:[{name:'Rosa',qty:2}]}]
 }));
 const r=profile(orders);
 assert.ok(r.issues.some(v=>v.includes('fragrâncias')));
 assert.equal(r.partial,false);assert.equal(r.due,0);
 assert.doesNotMatch(clients.payments(r),/Pedido|Cancelad|IGN|confirmar/);
 assert.match(clients.payments(r),/>Pago</);
});

function converted(clientId){
 const q={id:'ORC-1',client:client.name,clientId:client.id,items:[line],depositPaid:5,
  status:'Convertido',orderId:'ENC-45',paymentTerms:'50_50',eventDate:'2027-01-20',validUntil:'2026-12-30'};
 const o=order(q.orderId,{clientId,sourceQuoteId:q.id,paid:10,items:[{...line,price:50}]});
 const data={quotes:[q],orders:[o]},before=structuredClone(data);
 const [r]=ctx.aeQuoteTrackingV1(data,'2026-12-30');
 assert.deepEqual(data,before);
 return {r,o};
}
test('Orçamentos · um vínculo contraditório não mostra montantes ou referências de outro cliente',()=>{
 const {r}=converted('CLI-2');
 assert.equal(r.stage,'review');assert.equal(r.linked,true);assert.equal(r.ready,false);
 assert.ok(r.issues.some(s=>s.includes('outro cliente')));
 assert.equal(r.order,null);assert.equal(r.balance,null);assert.equal(r.total,null);assert.equal(r.paid,null);
 assert.equal(r.quoteTotal,1000);assert.equal(r.quotePaid,500);
 assert.equal(quotes.select([r],'all','ENC-45').length,0);
 assert.equal(quotes.canAct(r),'');
 for(const view of [quotes.card(r,0),quotes.summary(r),quotes.payments(r),quotes.history(r)]){
  assert.doesNotMatch(view,/ENC-45|50,00|40,00/);
 }
 assert.ok(quotes.summary(r).includes(ctx.euro(10)));
 assert.ok(quotes.payments(r).includes(ctx.euro(5)));
});
test('Orçamentos · uma conversão coerente usa o saldo da encomenda e conta o sinal uma única vez',()=>{
 const {r,o}=converted('CLI-1');
 assert.equal(r.stage,'converted');assert.equal(r.order,o);
 assert.deepEqual([r.total,r.paid,r.balance],[5000,1000,4000]);
 assert.equal(r.balance,ctx.receivablesPositionV19223([o],ctx.calcOrder).total);
 assert.equal(r.balance,profile([o]).due);
 assert.ok(quotes.card(r,0).includes(ctx.euro(40)));
});
