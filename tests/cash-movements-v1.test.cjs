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

// A passagem da ficha para o livro usa os cálculos da aplicação em memória.
{
 const vm=require('node:vm'),api=require('../daily-cash-v1.js');
 function section(first,next){
  const i=html.indexOf('function '+first+'('),j=html.indexOf('function '+next+'(',i+1);
  assert.ok(i>=0&&j>i,first);
  return html.slice(i,j);
 }
 const code=[
  section('productionLisbonTodayV1','validProductionActualDateV1'),
  section('directSaleCashRecordV19190','settleOrderAndDeliver'),
  section('artessenciaGatewaySettingsV12621','orderGatewaySummaryV12621')
 ].join('\n');
 const stamp='2027-06-30T23:15:00Z',day='2027-07-01';
 const payment=(changes={})=>({id:'ENS-A',amount:3.01,method:'MB Way',type:'payment',date:stamp,...changes});
 const correction=()=>payment({id:'ENS-B',type:'correction',amount:-0.11});
 function setup(){
  let n=0;
  const db={cash:[],orders:[]};
  const c=vm.createContext({db,aeDailyCashV1:api,uid:()=>String(++n),todayISO:()=> '2027-07-14'});
  vm.runInContext(code,c);
  return c;
 }
 function net(c,date){
  const result=api.summary(c.db.cash,date,true);
  assert.equal(result.ok,true,result.issues.join(' '));
  return result.net;
 }
 for(const [title,fn] of [['Encomenda','addOrderPaymentCash'],['Orçamento','addQuotePaymentCash']]){
  test(title+' · o recebimento às 00h15 em Lisboa entra no novo mês uma única vez',()=>{
   const c=setup(),p=payment(),before=structuredClone(p);
   c[fn]({id:'T'},p);c[fn]({id:'T'},p);
   assert.deepEqual(p,before);
   assert.equal(c.db.cash.length,1);
   assert.equal(c.db.cash[0].date,day);
   assert.equal(net(c,day),301);
   assert.equal(net(c,'2027-06-30'),0);
  });
 }
 test('Caixa · datas civis e instantes com desfasamento explícito têm interpretações distintas',()=>{
  const rows=[
   ['2027-07-01','2027-07-01'],
   ['2027-07-01T00:30:00+02:00','2027-06-30'],
   ['2027-06-30T20:30:00-03:00','2027-07-01'],
   ['2027-01-31T23:15:00Z','2027-01-31']
  ];
  for(const [date,expected] of rows){
   const c=setup();c.addOrderPaymentCash({id:'T'},payment({date}));
   assert.equal(c.db.cash[0].date,expected,date);
  }
 });
 test('Caixa · os limites de verão e inverno seguem a mudança de hora em Lisboa',()=>{
  const rows=[
   ['2027-03-27T23:30:00Z','2027-03-27'],
   ['2027-03-28T23:30:00Z','2027-03-29'],
   ['2027-10-30T23:30:00Z','2027-10-31'],
   ['2027-10-31T23:30:00Z','2027-10-31']
  ];
  for(const [date,expected] of rows){
   const c=setup();c.addQuotePaymentCash({id:'Q'},payment({date}));
   assert.equal(c.db.cash[0].date,expected,date);
  }
 });
 test('Caixa · a comissão e a respetiva entrada ficam no mesmo dia local',()=>{
  const c=setup(),order={id:'T',source:'online_store'},p=payment();
  c.addOrderPaymentCash(order,p);c.addGatewayFeeCashV12621(order,p);
  assert.equal(c.db.cash.length,2);
  const fee=c.db.cash.find(row=>row.source==='gateway_fee');
  assert.equal(fee.paymentId,p.id);
  assert.equal(fee.date,day);
  assert.equal(net(c,day),301-api.amountCents(fee));
  assert.equal(net(c,'2027-06-30'),0);
 });
 for(const startup of [false,true]){
  test('Caixa · a recuperação respeita o dia do recebimento e da correção'+(startup?' antes de carregar a Caixa diária':''),()=>{
   const c=setup(),history=[payment(),correction()],before=structuredClone(history);
   c.db.orders.push({id:'T',paid:2.90,paymentHistory:history});
   if(startup)delete c.aeDailyCashV1;
   assert.equal(c.ensureOrderPaymentCashLedger(c.db),2);
   c.aeDailyCashV1=api;
   assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
   assert.deepEqual(history,before);
   assert.deepEqual(c.db.cash.map(x=>[x.type,x.date,x.value]),[['Entrada',day,3.01],['Saída',day,.11]]);
   assert.equal(net(c,day),290);
   assert.equal(net(c,'2027-06-30'),0);
  });
 }
 test('Caixa · uma data histórica registada não é substituída ao consultar ou reconstruir',()=>{
  const c=setup(),p=payment(),o={id:'T',paid:3.01,paymentHistory:[p]};
  c.db.orders.push(o);
  c.db.cash.push({id:'EXISTENTE',date:'2027-06-30',type:'Entrada',method:p.method,source:'order_payment',orderId:o.id,paymentId:p.id,value:3.01});
  const before=structuredClone(c.db);
  c.addOrderPaymentCash(o,p);
  assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
  assert.deepEqual(c.db,before);
 });
 test('Venda direta · preserva a data escolhida e as referências do pagamento e da devolução',()=>{
  const c=setup(),localDate='2027-06-28';
  c.db.orders.push({id:'T',source:'direct_sale',paid:2.90,paymentHistory:[payment({localDate}),{...correction(),localDate}]});
  assert.equal(c.ensureOrderPaymentCashLedger(c.db),2);
  assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
  assert.deepEqual(c.db.cash.map(x=>[x.id,x.date]),[['CASH-ENS-A',localDate],['CASH-ENS-B',localDate]]);
  assert.equal(net(c,localDate),290);
  assert.equal(net(c,day),0);
 });
}

{
 const vm=require('node:vm'),api=require('../daily-cash-v1.js');
 function section(start,end){
  const i=html.indexOf(start),j=html.indexOf(end,i+1); assert.ok(i>=0&&j>i,start);return html.slice(i,j);
 }
 const code=[section('function quoteCalc(','function quoteStatusOptions('),section('async function convertQuoteToOrder(','function showQuoteHistory('),
  section('function calcOrder(','function catalogReplacesBoxV1('),section('function orderReceiptDisplayV1(','function nextOrderControlV2('),
  section('function directSaleCashRecordV19190(','function deliverWithBalance('),
  section('function renderCash(){','function mergeDuplicateClients(')].join('\n');
 async function extract(price){
  let n=0;
  const quote={id:'Q',paymentMethod:'MB Way',eventDate:'2027-07-12',status:'Aceite',paymentTerms:'50_50',
   depositPaid:5,paymentHistory:[{id:'P',date:'2027-07-01',type:'payment',amount:5,method:'MB Way'}],
   items:[{type:'free',name:'Ensaio',qty:1,price,cost:2}],discountType:'percent',discountValue:10};
  const db={cash:[],orders:[],quotes:[quote]},messages=[];
  const c=vm.createContext({db,aeDailyCashV1:api,uid:()=>String(++n),todayISO:()=> '2027-07-14',
   knownLineCostV20261202:()=>true,pendingQuoteConversions:new Set(),euro:n=>n.toFixed(2),toast:m=>messages.push(m),
   confirm:()=>true,navigator:{onLine:true},cloudUser:{id:'local'},nextManualOrderId:()=> 'E',
   cloudClient:{rpc:(_,{p_quote,p_order})=>({data:{quote:{...p_quote,orderId:p_order.id},order:p_order}})},
   captureOrderTechnicalSnapshotV1757(){},save:()=>true,showOrder(){},go(){},queueOrderBusinessSyncV1757(){},
   document:{getElementById:()=>({value:''}),documentElement:{classList:{contains:()=>true}}},
   isOrderProduced:()=>true,setOrderStatus:()=>true,businessAccountMode:true,ensureRecordIds(){},cashBody:{},cashKpis:{},
   materialQueryV1:()=>()=>true,escapeHtml:String
  });
  vm.runInContext(code,c);await c.convertQuoteToOrder('Q');
  const o=db.orders[0];assert.ok(o,messages.join(' '));o.status='Pronta';
  const shown=c.orderReceiptDisplayV1(o,c.calcOrder(o).total).remaining;
  c.settleOrderAndDeliver('E');
  c.renderCash();
  const receipt=db.cash.at(-1),month=api.summary(db.cash,receipt.date,true);
  assert.equal(receipt.value,o.paymentHistory.at(-1).amount);assert.equal(o.paid,5+shown);
  return [shown,receipt.value,month.ok,c.cashKpis.innerHTML.includes('Por confirmar')];
 }
 test('Desconto de 10% em 10,00 € · controlo',async()=>assert.deepEqual(await extract(10),[4,4,true,false]));
 test('Desconto de 10% em 10,01 € · receber e entregar deve guardar o valor apresentado',async()=>assert.deepEqual(await extract(10.01),[4.01,4.01,true,false]));
}

test('Receber o saldo com desconto usa os cêntimos da ficha e uma confirmação única',()=>{
 const {window:w}=new JSDOM('<input id="detailNewPaid" type="number" step="0.01"><select id="deliveryPayMethod"><option>MB Way</option></select>',{runScripts:'outside-only'});
 try{
  const o={id:'O',paid:5,status:'Pronta',paymentHistory:[],client:'Ensaio'};
  let saves=0;
  Object.assign(w,{db:{cash:[],orders:[o]},orderDialog:{open:true},calcOrder:()=>({total:9.009}),
   uid:k=>k+'-E',save:()=>{saves++;return true},showOrder(){},toast(){},queueOrderBusinessSyncV1757(){},
   orderFieldErrorV2:(_,message)=>assert.fail(message),euro:v=>v.toFixed(2).replace('.',',')});
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
  w.HTMLDialogElement.prototype.close=function(){this.open=false};
  w.eval(read('daily-cash-v1.js'));w.eval(extract('function directSaleCashRecordV19190(','function correctOrderPaid('));
  w.registerOrderPayment(o.id,true);
  const dialog=w.document.querySelector('#orderReceiptReview');
  assert.match(dialog.textContent,/4,01/);assert.equal(w.db.cash.length,0);
  for(let i=0;i<2;i++)dialog.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  assert.deepEqual([o.paid,o.paymentHistory[0].amount,w.db.cash[0].value,saves,w.db.cash.length],[9.01,4.01,4.01,1,1]);
 }finally{w.close()}
});
