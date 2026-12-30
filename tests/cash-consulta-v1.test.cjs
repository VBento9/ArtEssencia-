'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const cash=require('../daily-cash-v1.js');
const {detailHTML}=require('../dashboard-cash-v1.js');
const view=fs.readFileSync(require.resolve('../dashboard-cash-v1.js'),'utf8');
const move=(id,date,changes={})=>({id,date,type:'Entrada',method:'Dinheiro',value:8,desc:'Ensaio',...changes});

test('Caixa · pesquisa pelo meio, referência e origem que aparecem na ficha do movimento',()=>{
 const day='2027-01-19';
 const rows=[
  move('M-01',day,{method:'mbway',source:'quote_payment',quoteId:'ORC-04',paymentId:'P-1'}),
  move('M-02',day,{method:'MB Way',source:'order_payment_correction',type:'Saída',orderId:'E-4',paymentId:'P-2'}),
  move('M-03',day,{method:'Gateway',source:'gateway_fee',type:'Despesa',paymentId:'P-1',value:0.1722}),
  move('M-04',day,{method:'Transferência bancária',source:'purchase',type:'Despesa',purchaseId:'PUR-07'})
 ];
 const before=structuredClone(rows),report=cash.summary(rows,day,true);
 assert.equal(report.ok,true);
 const lookup=(search,type='all')=>cash.filter(report.rows,{search,type}).map(x=>x.id);
 assert.deepEqual(lookup('mbway P-1 sinal ORC-04'),['M-01']);
 assert.deepEqual(lookup('MBWAY correcao E-4','out'),['M-02']);
 assert.deepEqual(lookup('P-1 comissao','Despesa'),['M-03']);
 assert.deepEqual(lookup('compra transferencia PUR-07'),['M-04']);
 assert.deepEqual(lookup('mbway','Despesa'),[]);
 assert.deepEqual(lookup('P-1 correcao'),[]);
 for(const row of report.rows)assert.ok(detailHTML(row).includes(cash.sourceOf(row)));
 assert.deepEqual(rows,before);
});

test('Caixa · datas, meios e comissões consultados com os mesmos critérios usados no resumo diário',()=>{
 assert.equal(cash.dayOf('2026-03-29T23:05:00Z'),'2026-03-30');
 assert.equal(cash.dayOf('2026-10-25T23:05:00Z'),'2026-10-25');
 assert.equal(cash.dayOf('2027-02-29'),'');
 assert.equal(cash.methodOf({method:'MBWAY'}),'MB Way');
 assert.equal(cash.methodOf({method:'Transferencia bancaria'}),'Transferência');
 assert.equal(cash.methodOf({method:'Gateway',source:'gateway_fee'}),'Outro');
 assert.equal(cash.methodOf({method:'Gateway'}),'');
});

function desk(start,rows){
 let now=Date.parse(start),nextId=0;
 const timers=new Map(),nodes=new Map(),get=k=>{if(!nodes.has(k))nodes.set(k,node());return nodes.get(k)};
 const node=()=>({dataset:{},events:{},value:'',open:false,hidden:false,innerHTML:'',
  querySelector:get,querySelectorAll:()=>[],append(){},setAttribute(){},focus(){},
  addEventListener(k,f){this.events[k]=f},replaceChildren(){this.innerHTML=''},
  close(){this.open=false},showModal(){this.open=true}});
 class Clock extends Date{constructor(...args){super(...(args.length?args:[now]))}}
 const window={aeDailyCashV1:cash,setTimeout(cb,delay){timers.set(++nextId,{cb,delay});return nextId},
  clearTimeout:id=>timers.delete(id)};
 const document={...node(),getElementById:k=>nodes.get(k),createElement:node};
 get('dashboardReadV1').dataset.confirmed='true';
 get('[data-k-type]').value=get('[data-k-filter]').value='all';
 vm.runInNewContext(view,{window,document,Date:Clock,db:{cash:rows},MutationObserver:class{observe(){}}});
 const ui=window.aeMountCashDayV1({after(){}},node());
 ui.panel.hidden=false;ui.refresh();
 function advance(){
  assert.equal(timers.size,1);
  const [[id,{cb,delay}]]=timers;
  timers.delete(id);now+=delay;cb();
 }
 return {get,ui,window,document,timers,advance};
}

test('Caixa · muda o dia com o painel aberto, mesmo em dias de 23 e 25 horas, e fecha a ficha anterior',()=>{
 for(const [start,day,tomorrow,hours] of [
  ['2026-03-29T00:00:00Z','2026-03-29','2026-03-30',23],
  ['2026-10-24T23:00:00Z','2026-10-25','2026-10-26',25],
  ['2026-12-31T00:00:00Z','2026-12-31','2027-01-01',24]
 ]){
  const rows=[move('A',day,{desc:'Ontem'}),move('B',tomorrow,{desc:'Hoje',value:13})];
  const {get,ui,window,document,timers,advance}=desk(start,rows);
  assert.equal(get('time').dateTime,day);
  ui.refresh();
  assert.equal(timers.size,1);
  assert.equal([...timers.values()][0].delay,hours*3600000);
  get('[data-k-search]').value='Ontem';
  get('[data-k-search]').events.input();
  ui.panel.events.click({target:{closest:()=>({dataset:{kRow:'0'}})}});
  assert.equal(get('dialog').open,true);
  advance();
  assert.equal(get('time').dateTime,tomorrow);
  assert.equal(get('dialog').open,false);
  assert.equal(get('[data-k-search]').value,'');
  assert.match(get('.kd-rows').innerHTML,/Hoje/);
  assert.doesNotMatch(get('.kd-rows').innerHTML,/Ontem/);
  assert.match(get('.kd-totals').innerHTML,/13,00/);
  document.hidden=true;document.events.visibilitychange();assert.equal(timers.size,0);
  document.hidden=false;document.events.visibilitychange();assert.equal(timers.size,1);
  window.aeClearCashV1();assert.equal(timers.size,0);
 }
});
