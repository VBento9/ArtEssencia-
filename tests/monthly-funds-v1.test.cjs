'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {summary,shift,readable}=require('../monthly-funds-v1.js');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.resolve(root,f),'utf8');
const app=read('index.html');
function fn(text,name){
 const i=text.indexOf('function '+name+'(');assert.ok(i>=0,name);
 const first=text.slice(i,text.indexOf('\n',i));
 return first.endsWith('}')?first:text.slice(i,text.indexOf('\n}',i)+2);
}
const dependencies=['calcOrder','catalogReplacesBoxV1','knownLineCostV20261202'].map(name=>fn(app,name)).join('\n');
function native(data={}){
 const db={orders:[],cash:[],settings:{},...data};
 const ctx=vm.createContext({db,document:{readyState:'loading',addEventListener(){}}});
 ctx.window=ctx;
 vm.runInContext(dependencies,ctx);
 vm.runInContext(read('funds-ledger-v1.js'),ctx);
 const before=structuredClone(db);
 return (...args)=>{
  const result=ctx.aeFundsSnapshotV1(...args);
  assert.deepEqual(structuredClone(db),before);
  return result;
 };
}
const month='2026-12',day='2026-12-25';
const move=(id,value,other={})=>({id,date:day,type:'Entrada',value,...other});
const report=data=>summary(month,true,native(data));
test('Mapa · o mês mantém os saldos de abertura, a classificação e a cobertura nativas',()=>{
 const orders=[{id:'P',status:'Entregue',items:[{name:'Peça',qty:1,price:20,cost:12,
  costBreakdownSnapshotV1769:{materials:3,labor:5,fixed:3,other:1,total:12}}]}];
 const cash=[move('S',9,{date:'2026-11-18',orderId:'V',source:'order_payment'}),
  move('A',20,{source:'order_payment',orderId:'P',paymentId:'T'}),
  move('B',1,{type:'Despesa',source:'purchase',fundsDepartmentV1929:'profit'}),
  move('C',0.5,{type:'Saída',source:'gateway_fee',fundsDepartmentV1929:'labor'}),
  move('D',0.75,{type:'Despesa',fundsDepartmentV1929:'extras'})];
 const settings={pricingFixedCosts:[{name:'Espaço',value:4}],pricingSalaryMonthly:8};
 const snapshot=native({orders,cash,settings});
 const r=summary(month,true,snapshot);
 assert.equal(r.ok,true,r.error);
 assert.deepEqual([r.opening,r.inflow,r.outflow,r.net,r.balance,r.distributed,r.unclassified],
  [900,2000,225,1775,2675,1775,900]);
 assert.deepEqual(r.departments.map(d=>[d.key,d.closing,d.rows.length]),
  [['materials',200,2],['expenses',-25,3],['fixed',300,1],['labor',500,1],['profit',800,1]]);
 assert.equal(r.pending.length,1);assert.equal(r.pending[0].day,'2026-11-18');
 assert.equal(r.pending[0].orderId,'V');assert.equal(r.pending[0].amount,900);
 assert.equal(r.coverage.pool,800);assert.equal(r.coverage.fixed.covered,400);
 assert.equal(r.coverage.labor.covered,400);assert.equal(r.coverage.missing,400);
 const january=summary('2027-01',true,snapshot);
 assert.equal(january.opening,r.balance);assert.equal(january.pending.length,1);
 assert.equal(january.coverage.pool,0);assert.equal(january.coverage.missing,1200);
});
test('Mapa · a cobertura exclui prejuízos de materiais e não usa o lucro para pagar a meta',()=>{
 const orders=[{id:'P',status:'Entregue',items:[{name:'Peça',qty:1,price:1,cost:4,
  costBreakdownSnapshotV1769:{materials:2,labor:1,fixed:0.75,other:0.25,total:4}}]}];
 const entry={orderId:'P',source:'order_payment',paymentId:'T'};
 const cash=[move('A',1,entry),move('B',0.5,{...entry,type:'Saída',source:'order_payment_correction',paymentId:'R'})];
 const r=report({cash,orders});
 assert.equal(r.ok,true);assert.equal(r.coverage.pool,0);
 const profit=r.departments.find(d=>d.key==='profit');
 assert.deepEqual([r.inflow,r.outflow,r.net,r.balance],[100,50,50,50]);
 // Na devolução, o livro arredonda 37,5 e 12,5 cêntimos para 38 e 13 antes de calcular o lucro.
 assert.deepEqual([profit.inflow,profit.outflow,profit.closing],[151,300,-149]);
 assert.deepEqual(profit.rows.map(x=>[x.id,x.amount,x.signed]),[['B',151,-50],['A',-300,100]]);
});
test('Mapa · duas pendências de sinal oposto não se anulam na listagem',()=>{
 const cash=[move('p',4,{date:'2026-11-30'}),move('r',4,{type:'Saída'}),move('novo',3,{date:'2027-01-01'})];
 const r=report({cash});
 assert.equal(r.ok,true);assert.equal(r.unclassified,0);assert.equal(r.distributed,0);
 assert.deepEqual(r.pending.map(x=>[x.id,x.amount]),[['r',-400],['p',400]]);
});
test('Mapa · sem objetivo é diferente de um objetivo de custos fixos de zero',()=>{
 const settings={pricingLaborMode:'hourly',pricingHourlyRate:8,pricingProductiveHoursMonthly:120};
 const first=report({settings});
 assert.ok(first.ok);assert.equal(first.coverage.hourly,true);
 assert.equal(first.coverage.labor.goal,96000);assert.equal(first.coverage.missing,null);
 const next=report({settings:{...settings,pricingFixedCosts:[{name:'Espaço',value:0}]}});
 assert.equal(next.coverage.missing,96000);
});
test('Mapa · sem a Caixa diária rejeita valores, datas e referências incoerentes sem devolver saldos parciais',()=>{
 for(const bad of [
  move('b',null),move('b',0),move('b',-1),move('b',1.001),move('b','1,50'),move('b',1,{type:'X'}),move('b',1,{date:'2026-02-29'}),
  move('',1),move('a',1),move('b',1,{date:'2026-11-30',paymentId:'P2',source:'quote_payment'})]){
  const r=report({cash:[move('a',4,{paymentId:'P2',source:'order_payment'}),bad]});
  assert.equal(r.ok,false);assert.equal(r.balance,null);assert.equal(r.coverage,null);
  assert.deepEqual(r.departments,[]);assert.ok(r.issues.length);
 }
 const fee=report({cash:[move('a',5,{paymentId:'P2',source:'order_payment'}),
  move('b',0.5,{type:'Despesa',paymentId:'P2',source:'gateway_fee'})]});
 assert.equal(fee.balance,450);
});
test('Mapa · falha de leitura, dados sem confirmação ou valores que não reconciliam ficam indisponíveis',()=>{
 let called=false;
 assert.equal(summary(month,false,()=>{called=true}).ok,false);
 assert.equal(called,false);assert.equal(summary(month,true,()=>{throw Error()}).ok,false);
 assert.equal(summary('2026-13',true,native()).ok,false);
 const snapshot=native({cash:[move('a',15)]});
 assert.equal(summary(month,true,(...args)=>{
  const s=snapshot(...args);s.r.closing.fixed=10;return s;
 }).ok,false);
 assert.equal(summary(month,true,(...args)=>{
  const s=snapshot(...args);s.pending=[];return s;
 }).ok,false);
});
test('Mapa · meses, anos bissextos e limites',()=>{
 assert.equal(shift('2026-12',1),'2027-01');assert.equal(shift('2027-01',-1),'2026-12');
 assert.equal(shift('2000-01',-1),'2000-01');assert.equal(shift('2200-12',1),'2200-12');
 assert.equal(shift('2027-13',0),null);
 assert.equal(summary('2024-02',true,native({cash:[move('A',4,{date:'2024-02-29'})]})).balance,400);
});
test('Mapa · o vínculo do pagamento não pode apontar para várias encomendas',()=>{
 const cash=[move('A',10,{source:'quote_payment',orderId:'X',quoteId:'Q'})];
 assert.equal(readable({cash,orders:[{id:'X',sourceQuoteId:'Q'}]}),true);
 assert.equal(readable({cash,orders:[{id:'X'},{id:'X'}]}),false);
 assert.equal(readable({cash,orders:[{id:'X'},{id:'Y',sourceQuoteId:'Q'}]}),false);
 assert.equal(readable({cash,orders:[{id:'X',sourceQuoteId:'Q'},{id:'Y',sourceQuoteId:'Q'}]}),false);
 assert.equal(readable({cash,orders:[]}),true);
 assert.equal(readable({cash}),false);
 assert.equal(readable({orders:[]}),false);
});
test('Mapa · recusam-se repartições e coberturas adulteradas ou incompletas',()=>{
 const snapshot=native({cash:[move('a',13),move('b',13,{type:'Saída'})]});
 for(const change of [s=>s.r.rows[0].amounts.ficticio=0,s=>s.coverage.fixed.missing=4,
  s=>s.r.rows.length=0,s=>s.pending.length=0,s=>s.r.inflow.unclassified=3000,
  s=>s.r.opening.materials=null,s=>s.r.closing.labor=1]){
  const r=summary(month,true,(...args)=>{const s=snapshot(...args);change(s);return s});
  assert.equal(r.ok,false);assert.equal(r.balance,null);assert.equal(r.coverage,null);
 }
});
test('Mapa · comissões com IVA seguem os cêntimos do livro e da Caixa diária',()=>{
 const cash=[move('PG',15,{method:'MB Way'}),move('TX',0.1722,{type:'Despesa',source:'gateway_fee',method:'gateway',paymentId:'TX-1'})];
 const map=report({cash}),daily=require('../daily-cash-v1.js').summary(cash,day,true);
 assert.equal(map.ok,true);assert.equal(daily.ok,true);
 assert.equal(map.outflow,17);assert.equal(map.net,1483);assert.equal(map.net,daily.net);
 assert.equal(report({cash:[move('X',0.1722)]}).ok,false);
 assert.equal(report({cash:[move('Y',0.1+0.2)]}).inflow,30);
});
function withDaily(db){
 const ctx=vm.createContext({db,document:{readyState:'loading',addEventListener(){}}});
 ctx.window=ctx;
 vm.runInContext(dependencies,ctx);
 // A ordem de carregamento é a mesma do Backoffice.
 for(const file of ['funds-ledger-v1.js','daily-cash-v1.js','monthly-funds-v1.js'])vm.runInContext(read(file),ctx);
 return ctx;
}
test('Mapa · a viragem do mês em Lisboa e os cêntimos coincidem na Caixa, nas rubricas e no relatório',()=>{
 const date='2027-06-30T23:15:00Z';
 const cash=[
  move('A','2,30',{date:'2027-06-30',method:'Dinheiro'}),
  move('B','20,00',{date,method:'Cartão',source:'order_payment',orderId:'V',paymentId:'P'}),
  move('C',0.125,{date,method:'gateway',type:'Despesa',source:'gateway_fee',paymentId:'P'}),
  move('D','0,10',{date:'2027-07-01',method:'Dinheiro',type:'Saída',source:'purchase',purchaseId:'K'})
 ];
 const orders=[{id:'V',status:'Entregue',items:[{name:'Peça',qty:1,price:20,cost:12,
  costBreakdownSnapshotV1769:{materials:3,labor:5,fixed:3,other:1,total:12}}]}];
 const db={cash,orders,settings:{pricingSalaryMonthly:8}},before=structuredClone(db);
 const ctx=withDaily(db);
 const daily=ctx.aeDailyCashV1.summary(cash,'2027-07-01',true);
 const june=ctx.aeMonthlyFundsV1.summary('2027-06',true),july=ctx.aeMonthlyFundsV1.summary('2027-07',true);
 assert.ok(daily.ok,daily.error);assert.ok(june.ok,june.error);assert.ok(july.ok,july.error);
 assert.equal(june.balance,230);assert.equal(july.opening,june.balance);
 assert.deepEqual([july.inflow,july.outflow,july.net,july.balance],[2000,23,1977,2207]);
 assert.equal(july.net,daily.net);assert.equal(july.pending[0].day,'2027-06-30');
 const rows=ctx.aeReportFunds({start:'2027-07-01',end:'2027-07-31'});
 assert.deepEqual(Array.from(rows,r=>Math.round(r[4]*100)),[290,500,87,300,800,230]);
 assert.deepEqual(structuredClone(db),before);
});
test('Mapa · um valor ou uma data recusados pela Caixa não passam pela conversão antiga',()=>{
 for(const bad of [move('X',1.001),move('X',2,{date:'2026-12-25T25:00Z'})]){
  const db={cash:[bad],orders:[],settings:{}},ctx=withDaily(db);
  const r=ctx.aeMonthlyFundsV1.summary(month,true);
  assert.equal(r.ok,false);assert.equal(r.balance,null);
  assert.equal(ctx.aeFundsCalculateV1929().invalid.length,1);
 }
});

function sale(id,sourceQuoteId,cost=10){
 return {id,sourceQuoteId,status:'Entregue',paid:6,items:[{name:'Peça de ensaio',qty:1,price:20,cost,
  costBreakdownSnapshotV1769:{materials:cost-2,labor:1,fixed:1,other:0,total:cost}}]};
}
function paymentPair(link){
 return [
  move('P',8,{source:link.quoteId?'quote_payment':'order_payment',paymentId:'PG',...link}),
  move('C',2,{source:'order_payment_correction',type:'Saída',paymentId:'CR',...link})
 ];
}
function checkPending(orders,link){
 const settings={pricingFixedCosts:[{name:'Espaço',value:1}],pricingSalaryMonthly:10};
 const r=report({orders,cash:paymentPair(link),settings});
 assert.ok(r.ok,r.error);
 assert.deepEqual([r.inflow,r.outflow,r.net,r.balance,r.unclassified,r.distributed],[800,200,600,600,600,0]);
 assert.deepEqual(r.pending.map(p=>[p.id,p.amount]),[['C',-200],['P',800]]);
 assert.ok(r.departments.every(d=>!d.rows.length&&d.closing===0));
 assert.deepEqual([r.coverage.pending,r.coverage.pool,r.coverage.fixed.covered,r.coverage.labor.covered],[2,0,0,0]);
}
test('Mapa · a ordem da lista não decide qual o custo de duas encomendas com o mesmo número',()=>{
 const a=sale('A','Q1'),b=sale('A','Q2',18);
 for(const orders of [[a,b],[b,a]])checkPending(orders,{orderId:'A'});
 checkPending([a,{...b,id:' A '}],{quoteId:'Q1'});
 checkPending([{...a,_rid:'REG-1'},{...b,id:'B',_rid:'REG-1'}],{orderId:'A'});
});
test('Mapa · um sinal com orçamento partilhado, encomenda inexistente ou referências cruzadas fica em conciliação',()=>{
 const a=sale('A','Q1'),b=sale('B','Q2',18),c=sale('C','Q1',18);
 checkPending([a,c],{quoteId:'Q1'});
 checkPending([a,c],{orderId:'A',quoteId:'Q1'});
 checkPending([a],{orderId:'inexistente',quoteId:'Q1'});
 checkPending([a],{orderId:'A',quoteId:'inexistente'});
 checkPending([a,b],{orderId:'A',quoteId:'Q2'});
});
test('Mapa · encomendas anuladas ou novas por confirmar não financiam custos, salário ou lucro',()=>{
 for(const change of [{status:'Cancelada'},{status:'Cancelado'},{voidedAt:day},{promoReconciliationPending:{newOrder:true}}])
  checkPending([{...sale('A','Q1'),...change}],{orderId:'A'});
});
test('Mapa · o sinal por orçamento único e a ligação concordante mantêm a repartição líquida da venda',()=>{
 for(const link of [{quoteId:'Q1'},{orderId:'A',quoteId:'Q1'},{orderId:'A'}]){
  const r=report({orders:[sale('B','Q2',18),sale('A','Q1')],cash:paymentPair(link)});
  assert.ok(r.ok,r.error);
  assert.deepEqual([r.balance,r.distributed,r.unclassified,r.coverage.pool,r.pending.length],[600,600,0,60,0]);
  assert.deepEqual(r.departments.map(d=>d.closing),[240,0,30,30,300]);
 }
});
test('Mapa · a anulação comprovada de uma venda direta reverte o recebimento nas rubricas originais',()=>{
 const order={...sale('A'),status:'Cancelado',source:'direct_sale',voidedAt:day,paid:0,
  paymentHistory:[{id:'PG',type:'payment',amount:20},{id:'CR',type:'correction',amount:-20}]};
 const cash=paymentPair({orderId:'A'});
 for(const row of cash)row.value=20;
 const r=report({orders:[order],cash});
 assert.ok(r.ok,r.error);
 assert.deepEqual([r.inflow,r.outflow,r.balance,r.pending.length,r.coverage.pool],[2000,2000,0,0,0]);
 const profit=r.departments.find(d=>d.key==='profit');
 assert.deepEqual([profit.inflow,profit.outflow,profit.closing],[1000,1000,0]);
});
