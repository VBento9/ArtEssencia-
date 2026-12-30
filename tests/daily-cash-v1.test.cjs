'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {summary,filter,money,methods}=require('../daily-cash-v1.js');
const day='2026-12-30';
const move=(id,value,extra={})=>({id,date:day,type:'Entrada',method:'Dinheiro',value,...extra});
const report=rows=>summary(rows,day,true);

test('Caixa · cêntimos exatos e validação de montantes',()=>{
 for(const [input,n] of [[' 0,00 ',0],[0,0],[0.29,29],['1.1',110],['2,01',201],['215',21500]])assert.equal(money(input),n);
 for(const input of [null,undefined,true,false,[],{},-2,NaN,Infinity,'','22,','22,112','2.3.4','-0,10','1e2','€ 5','1 234,00',Number.MAX_SAFE_INTEGER])
  assert.equal(money(input),null);
});

test('Caixa · a variação física inclui apenas Dinheiro e preserva o livro de movimentos',()=>{
 const rows=Object.freeze([
  move('A',20.5,{source:'order_payment',orderId:'E-1',paymentId:'P1'}),
  move('B','10,50',{method:'MB Way',source:'quote_payment',paymentId:'P2'}),
  move('C',1.25,{type:'Saída',source:'order_payment_correction',paymentId:'P3'}),
  move('D',0.15,{type:'Despesa',method:'Gateway',source:'gateway_fee',paymentId:'P2'}),
  move('E',4.70,{type:'Despesa',source:'purchase',purchaseId:'PUR-1',method:'Transferência'}),
  move('F',3,{type:'Despesa',method:'Dinheiro'}),
  move('G',7,{method:'Outro'}),
  move('H',800,{date:'2026-12-29'})
 ].map(Object.freeze));
 const before=JSON.stringify(rows),r=report(rows);
 assert.ok(r.ok);assert.equal(r.error,'');assert.equal(r.day,day);
 assert.deepEqual(r.rows.map(x=>x.id),['G','F','E','D','C','B','A']);
 assert.equal(r.inflow,3800);assert.equal(r.outflow,910);assert.equal(r.net,2890);assert.equal(r.physical,1625);
 assert.equal(r.groups.reduce((sum,g)=>sum+g.net,0),r.net);
 assert.deepEqual(r.groups[0],{method:'Dinheiro',count:3,inflow:2050,outflow:425,net:1625});
 assert.deepEqual(r.groups.map(x=>x.method),['Dinheiro','MB Way','Transferência','Outro']);
 assert.equal(r.rows[4].amount,125);assert.equal(r.rows[4].signed,-125);
 assert.equal(JSON.stringify(rows),before);
});

test('Caixa · data civil de Lisboa respeita hora de verão e mudança de ano',()=>{
 const r=summary([
  move('A',1,{date:'2026-06-30T23:15:00Z'}),
  move('B',2,{date:'2026-07-01T22:59:59.899Z'}),
  move('C',3,{date:'2026-07-01T23:00:00Z'}),
  move('D',4,{date:'2026-07-01T00:01:00+02:00'}),
  move('E',5,{date:'2026-07-01'}),
  move('F',6,{date:'2026-07-02 00:01:00+0200'})
 ],'2026-07-01',true);
 assert.equal(r.ok,true);assert.equal(r.physical,1400);
 assert.equal(report([move('A',1,{date:'2026-12-30T23:59:59Z'})]).inflow,100);
 assert.equal(summary([move('A',1,{date:'2026-12-31T23:30:00Z'})],'2027-01-01',true).inflow,0);
 for(const date of ['2026-02-29','2026-12-30T27:44:00Z','2026-12-30texto',null]){
  assert.ok(!report([move('A',2,{date})]).ok);
  assert.ok(!summary([],date,true).ok);
 }
});

test('Caixa · confirmação obrigatória e dados inválidos impedem totais parciais',()=>{
 assert.ok(report([]).ok);
 assert.equal(report([]).physical,0);
 for(const x of [undefined,0,false,'true']){
  const r=summary([move('A',2)],day,x);assert.ok(!r.ok);assert.deepEqual(r.rows,[]);
 }
 assert.ok(!report(null).ok);
 const rows=[move('ok',3),null,move('a',1,{method:''}),move('b',2,{method:'indefinido'}),move('c',1,{type:'anulado'}),
  move('',10),move('f',0),move('g',-2),move('h',1.234),move('i',NaN)];
 const r=report(rows);
 assert.ok(!r.ok&&r.error);assert.equal(r.issues.length,rows.length-1);assert.equal(r.physical,null);
 assert.ok(!report([move('A','90071992547409,91'),move('B',1)]).ok);
});

test('Caixa · referências e pagamentos repetidos não entram duas vezes',()=>{
 const duplicate=report([move('A',5),move('A',5),move('B',2)]);
 assert.ok(!duplicate.ok);assert.equal(duplicate.net,null);
 const converted=report([move('A',20,{source:'order_payment',paymentId:'P'}),move('B',20,{source:'quote_payment',paymentId:'P'})]);
 assert.ok(!converted.ok);assert.equal(converted.net,null);
 assert.ok(!report([move('X',7),move('X',7,{date:'2026-12-28'})]).ok);
 assert.equal(report([move('A',7),move('B',7)]).inflow,1400);
});

test('Caixa · pesquisa por descrição, código e meio sem alterar os totais do dia',()=>{
 const input=methods.map((method,i)=>move('M-'+i,1,{method,desc:'Descrição '+i}));
 const r=report([...input,move('ZZ',0.25,{type:'Saída',method:'MBWAY',orderId:'ENC-422'}),
  move('YY',1.5,{type:'Despesa',method:'Transferencia',description:'Óleo de amêndoas'})]);
 assert.ok(r.ok);assert.deepEqual(r.groups.map(g=>g.method),methods);
 const before=JSON.stringify(r);
 assert.deepEqual(filter(r.rows,{search:'amendoas oleo'}).map(x=>x.id),['YY']);
 assert.deepEqual(filter(r.rows,{method:'MB Way',search:'enc-422',type:'out'}).map(x=>x.id),['ZZ']);
 assert.equal(filter(r.rows,{type:'out'}).length,2);
 assert.equal(filter(r.rows,{search:'Descricao',type:'Entrada'}).length,methods.length);
 assert.equal(filter(r.rows,{method:'Cartão'}).length,1);
 assert.equal(filter(r.rows,{method:'all',type:'all'}).length,r.rows.length);
 assert.equal(JSON.stringify(r),before);
});

test('Caixa · pagamentos, comissões, correções e recebimentos com a mesma descrição',()=>{
 const rows=[
  move('CASH-P1',10,{source:'order_payment',orderId:'VD-1',paymentId:'P1',method:'MB WAY'}),
  move('CASH-P2',2,{source:'order_payment_correction',type:'Saída',orderId:'VD-1',paymentId:'P2',method:'MB Way'}),
  move('CASH-P3',1,{source:'order_payment_correction',orderId:'VD-1',paymentId:'P3',method:'Dinheiro'}),
  move('CASH-P4',0.15,{source:'gateway_fee',orderId:'VD-1',paymentId:'P1',method:'Gateway',type:'Despesa'}),
  move('CASH-Q',5,{source:'quote_payment',orderId:'E-7',quoteId:'ORC-1',paymentId:'Q',method:'Multibanco'}),
  move('CASH-C',4,{source:'purchase',purchaseId:'PUR-1',method:'Cartão',type:'Despesa'})
 ];
 const r=report(rows);
 assert.equal(r.ok,true);
 assert.deepEqual([r.inflow,r.outflow,r.net,r.physical],[1600,615,985,100]);
 assert.deepEqual(filter(r.rows,{search:'ORC-1 E-7 Q'}).map(x=>x.id),['CASH-Q']);
 assert.deepEqual(filter(r.rows,{search:'PUR-1'}).map(x=>x.id),['CASH-C']);
 assert.deepEqual(filter(r.rows,{type:'Despesa'}).map(x=>x.id),['CASH-C','CASH-P4']);
 for(const row of rows){
  const copy={...row,id:'outro'};
  const r=report([...rows,copy]);
  assert.ok(!r.ok);assert.deepEqual(r.rows,[]);assert.equal(r.net,null);
 }
});

test('Caixa · cada comissão automática com IVA é arredondada como no Mapa de Fundos',()=>{
 const fee=(id,value)=>move(id,value,{source:'gateway_fee',orderId:'E',paymentId:id,method:'Gateway',type:'Despesa'});
 const r=report([fee('X',0.1722),fee('Y',0.1722),fee('Z',0.1722)]);
 assert.equal(r.ok,true);assert.equal(r.outflow,51);assert.equal(r.physical,0);
 for(const raw of [Infinity,NaN,-1,Number.MAX_SAFE_INTEGER]){
  assert.equal(report([fee('F',raw)]).net,null);
 }
 assert.equal(report([move('M',0.1722)]).net,null);
});

test('Caixa · a origem e o tipo têm de ser compatíveis e as referências inequívocas',()=>{
 const invalid=[
  move('T',10,{source:'order_payment',type:'Saída',paymentId:'P'}),
  move('T',10,{source:'order_payment',paymentId:123}),
  move('T',10,{source:'gateway_fee',type:'Despesa',paymentId:'P'}),
  move('T',10,{source:'purchase',type:'Despesa'}),
  move('T',10,{source:'purchase',purchaseId:'P'}),
  move('T',10,{date:'2026-12-30T01:00+15:01'}),
  move('T',10,{source:'indefinido'}),move(42,1),move(' ',1)
 ];
 for(const item of invalid){
  const r=report([move('A',1),item]);
  assert.equal(r.ok,false);assert.deepEqual(r.rows,[]);assert.deepEqual(r.groups,[]);
  for(const field of ['inflow','outflow','net','physical'])assert.equal(r[field],null);
 }
 assert.equal(report([move('A',1,{_rid:'X'}),move('B',2,{_rid:'X'})]).ok,false);
 assert.equal(report([move('A',1),move(' A ',2)]).ok,false);
 assert.equal(report([move('A',0.1+0.2)]).net,30);
 assert.equal(report([move('A',1.001)]).net,null);
});
