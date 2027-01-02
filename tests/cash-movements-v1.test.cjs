'use strict';
// Ensaios de interface com DOM em memória. Sem dados reais nem pedidos de rede.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const {JSDOM}=require('jsdom');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=read('index.html');
function extract(start,end){
 const a=html.indexOf(start),b=html.indexOf(end,a+1);
 assert.ok(a>=0&&b>a,start);return html.slice(a,b);
}
function getLine(start){return extract('function '+start+'(', '\n')}
const accountHTML=extract('<section id="cash"', '<section id="funds"');
const cashFns=[getLine('euro'),getLine('escapeHtml'),extract('function materialQueryV1(', 'function orderQueryV1('),
  extract('function addCash(){','function mergeDuplicateClients(')].join('\n');
const demo=(id,change={})=>({id,desc:'Ensaio '+id,date:'2027-06-30T23:15:00Z',type:'Entrada',method:'Dinheiro',source:'manual',value:'3,01',...change});
function run(rows,fn){
 const {window:w}=new JSDOM('<!doctype html><html class="business-account"><body>'+accountHTML+'</body></html>',{runScripts:'outside-only',url:'https://example.invalid/conta/'});
 try{
  Object.assign(w,{
   db:{cash:rows,purchases:[],orders:[]},businessAccountMode:true,editingCashId:null,
   todayISO:()=> '2027-11-18',toast:()=>{},operationWarning:msg=>assert.fail(msg),scrollTo:()=>{},
   ensureOrderPaymentCashLedger:()=>{},ensureRecordIds:()=>{},destructiveDeleteAllowedV1420:()=>true,
   save:()=>assert.fail('Gravação inesperada'),confirm:msg=>{w.promptObserved=msg;return false},
   requestAnimationFrame:cb=>cb()
  });
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
  w.eval(read('daily-cash-v1.js'));w.eval(cashFns);w.eval(read('cash-compact-ui.js'));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));w.renderCash();
  return fn(w);
 }finally{w.close()}
}
const norm=value=>value.replace(/\s+/gu,' ').trim();
const totals=w=>[...w.cashKpis.querySelectorAll('.value')].map(e=>norm(e.textContent));
const money=(w,cents)=>norm(w.euro(cents/100));
const lines=w=>[...w.cashBody.rows].filter(r=>r.cells.length>1).map(r=>[...r.cells].map(c=>norm(c.textContent)));
const day='2027-07-01';
test('Três movimentos da mesma data local têm o mesmo líquido nas duas consultas',()=>{
 const rows=[demo('v',{source:'order_payment',orderId:'E',paymentId:'P'}),demo('d',{type:'Saída',value:0.11,source:'order_payment_correction',orderId:'E',paymentId:'Q'}),demo('a',{source:'order_payment_correction',orderId:'E',paymentId:'R',value:0.03})];
 const before=structuredClone(rows);run(rows,w=>{
  const report=w.aeDailyCashV1.summary(rows,day,true);
  assert.equal(report.ok,true);assert.equal(report.net,293);
  assert.deepEqual(totals(w),[293,0,11,293].map(v=>money(w,v)));
  assert.deepEqual(rows,before);
 });
});
test('Mês, pesquisa, meio e tipo combinam segundo Lisboa, sem filtrar o saldo global',()=>{
 const rows=[demo('A',{value:3.01,method:'mbway',desc:'Cera de ensaio'}),demo('B',{date:'2027-06-30',value:5,type:'Saída'}),demo('C',{type:'Despesa',value:0.25})];
 run(rows,w=>{
  w.accountCashMonth.value='2027-07';w.cashTypeFilter.value='Entrada';w.cashMethodFilter.value='MB Way';w.cashSearch.value='cera MBWAY';w.renderCash();
  assert.equal(lines(w).length,1);assert.equal(lines(w)[0][0],day);assert.equal(w.cashResultCount.textContent,'1 movimento');
  assert.equal(totals(w).at(-1),money(w,-224));
  w.accountCashMonth.value='2027-06';w.renderCash();assert.equal(lines(w).length,0);
  assert.equal(totals(w).at(-1),money(w,-224));
 });
});
test('Uma quantia com vírgula continua visível e com sinal na linha filtrada',()=>{
 run([demo('A',{method:'mbway'}),demo('B',{date:'2027-06-30',type:'Saída',value:'1,02'})],w=>{
  w.accountCashMonth.value='2027-07';w.cashMethodFilter.value='MB Way';w.renderCash();
  assert.equal(lines(w).length,1);assert.equal(lines(w)[0][0],day);
  assert.equal(lines(w)[0][4],'+ '+money(w,301));assert.equal(totals(w).at(-1),money(w,199));
 });
});
test('Duas comissões com IVA são arredondadas por movimento e não no fim da soma',()=>{
 const rows=['A','B'].map(id=>demo(id,{type:'Despesa',value:0.1771,source:'gateway_fee',method:'Gateway',paymentId:'P-'+id}));
 run(rows,w=>{
  const report=w.aeDailyCashV1.summary(rows,day,true);assert.equal(report.outflow,36);
  assert.equal(totals(w)[2],money(w,36));assert.equal(totals(w)[3],money(w,-36));
 });
});
test('A data de Lisboa, a quantia e o meio são preservados ao abrir a edição manual',()=>{
 run([demo('A',{method:'mbway'})],w=>{
  w.editCash('A');
  assert.deepEqual([w.cashDate.value,w.cashValue.value,w.cashMethod.value],[day,'3.01','MB Way']);
 });
});
test('Meios existentes aceites na Caixa diária não desaparecem ao editar',()=>{
 run([demo('A',{method:'Cartão',value:2,date:day}),demo('B',{method:'Multibanco',value:1,date:day})],w=>{
  w.editCash('A');const card=w.cashMethod.value;w.cancelCashEdit();w.editCash('B');
  assert.deepEqual([card,w.cashMethod.value],['Cartão','Multibanco']);
 });
});
test('Revisão sem gravação calcula corretamente a diferença para o registo com vírgula',()=>{
 const rows=[demo('A')],before=structuredClone(rows);
 run(rows,w=>{
  w.editCash('A');w.cashValue.value='4.01';w.cashSaveBtn.click();
  const review=w.document.getElementById('cashReviewDialog');
  assert.ok(review?.open);const label=norm(review.textContent);
  assert.match(label,/Antes · Entrada · 3,01/);assert.match(label,/aumenta em 1,00/);assert.match(label,/01\/07\/2027/);
  assert.deepEqual(rows,before);
 });
});
test('A confirmação para apagar um movimento manual indica o impacto exato antes de cancelar',()=>{
 const rows=[demo('A')],before=structuredClone(rows);
 run(rows,w=>{
  w.deleteCash('A');assert.match(norm(w.promptObserved),/diminui em 3,01/);assert.deepEqual(rows,before);
 });
});
test('A lista geral protege movimentos das compras, sinais, pagamentos e correções',()=>{
 const rows=[
  demo('O',{source:'order_payment',orderId:'E',paymentId:'P',value:8}),
  demo('S',{source:'quote_payment',quoteId:'ORC',paymentId:'Q',value:5}),
  demo('C',{source:'order_payment_correction',type:'Saída',orderId:'E',paymentId:'R',value:1.55}),
  demo('F',{source:'gateway_fee',type:'Despesa',method:'Gateway',paymentId:'P',value:0.1771}),
  demo('M',{source:'purchase',type:'Despesa',purchaseId:'PUR',value:2.99})
 ];
 const before=structuredClone(rows);run(rows,w=>{
  assert.equal(w.cashBody.querySelectorAll('button').length,0);
  assert.deepEqual(totals(w),[1145,0,472,828].map(x=>money(w,x)));
  for(const item of rows){w.editCash(item.id);assert.equal(w.editingCashId,null);w.deleteCash(item.id)}
  assert.equal(w.promptObserved,undefined);assert.deepEqual(rows,before);
 });
});
test('Recebimentos líquidos, outras entradas e saídas respeitam também a vista geral do Backoffice',()=>{
 const rows=[
  demo('O',{source:'order_payment',orderId:'E',paymentId:'P',value:'10,05'}),
  demo('S',{source:'quote_payment',quoteId:'ORC',paymentId:'Q',value:'1,10'}),
  demo('C',{source:'order_payment_correction',type:'Saída',orderId:'E',paymentId:'R',value:'1,55'}),
  demo('P',{source:'order_payment_correction',orderId:'E',paymentId:'X',value:'0,40'}),
  demo('D',{type:'Despesa',value:'2,15'}),demo('A',{value:'0,12'})];
 const before=structuredClone(rows);run(rows,w=>{
  w.businessAccountMode=false;w.document.documentElement.classList.remove('business-account');
  w.renderReceivablesOverviewV19223=()=>{};
  w.accountCashMonth.value='2027-01';w.cashTypeFilter.value='Despesa';w.renderCash();
  assert.equal(lines(w).length,1);assert.equal(lines(w)[0][0],day);
  assert.deepEqual(totals(w),[1000,12,370,797].map(x=>money(w,x)));
  assert.equal(lines(w)[0][4],'− '+money(w,215));assert.deepEqual(rows,before);
 });
});
test('A fronteira UTC da primavera e o regresso à hora de inverno dão o mesmo dia na lista e no painel',()=>{
 const rows=[
  demo('V',{date:'2027-03-31T23:15:00Z',value:1}),
  demo('I',{date:'2027-10-31T23:15:00Z',value:2}),
  demo('M',{date:'2027-10-31T00:15:00Z',value:3}),
  demo('N',{date:'2027-10-31T01:15:00Z',value:4})
 ];
 run(rows,w=>{
  for(const [month,expected,amount] of [['2027-04',['2027-04-01'],100],['2027-10',['2027-10-31','2027-10-31','2027-10-31'],900]]){
   w.accountCashMonth.value=month;w.renderCash();
   assert.deepEqual(lines(w).map(row=>row[0]),expected);
   assert.equal(w.aeDailyCashV1.summary(rows,expected[0],true).net,amount);
   assert.equal(totals(w).at(-1),money(w,1000));
  }
  w.accountCashMonth.value='2027-11';w.renderCash();assert.equal(lines(w).length,0);
 });
});
test('Rever uma descida da despesa mostra o aumento do saldo e respeita os cêntimos',()=>{
 const rows=[demo('D',{type:'Despesa',date:'2027-07-01',value:'2,75'})];
 run(rows,w=>{
  w.editCash('D');w.cashValue.value='2.20';w.cashSaveBtn.click();
  const review=w.document.getElementById('cashReviewDialog');
  assert.ok(review?.open);assert.match(norm(review.textContent),/aumenta em 0,55/);
 });
});
test('A correção confirmada mantém a hora original, sem alterar a linha anterior',()=>{
 const rows=[demo('A',{method:'mbway'})],before=structuredClone(rows);
 run(rows,w=>{
  let stored=0;w.save=()=>{stored++;return true};
  w.editCash('A');w.cashValue.value='4.01';w.cashSaveBtn.click();
  w.document.getElementById('cashReviewSave').click();
  assert.equal(stored,1);assert.equal(w.db.cash.length,1);
  assert.deepEqual([w.db.cash[0].date,w.db.cash[0].value,w.db.cash[0].method],[rows[0].date,4.01,'MB Way']);
  assert.deepEqual(rows,before);
 });
});
test('A edição com data apagada não muda o dia silenciosamente e aceita um dia escolhido',()=>{
 run([demo('A')],w=>{
  w.editCash('A');w.cashDate.value='';w.cashSaveBtn.click();
  assert.equal(w.document.getElementById('cashReviewDialog'),null);
  assert.match(w.cashSaveIssueV1.textContent,/data/);
  w.save=()=>true;w.cashDate.value='2027-07-04';w.cashSaveBtn.click();
  w.document.getElementById('cashReviewSave').click();
  assert.equal(w.db.cash[0].date,'2027-07-04');
 });
});
test('Um valor ambíguo não é zero e não permite confirmar uma diferença inventada',()=>{
 run([demo('A',{value:'1,2.3'})],w=>{
  assert.equal(totals(w).at(-1),'Por confirmar');
  assert.equal(lines(w)[0][4],'Por confirmar');
  w.editCash('A');w.cashValue.value='5.00';w.cashSaveBtn.click();
  assert.equal(w.document.getElementById('cashReviewDialog'),null);
  assert.match(w.cashSaveIssueV1.textContent,/original/);
  w.operationWarning=message=>{w.notice=message};w.deleteCash('A');
  assert.match(w.notice,/cancela a edição/);w.cancelCashEdit();w.deleteCash('A');
  assert.match(w.notice,/valor/);assert.equal(w.promptObserved,undefined);
 });
});
