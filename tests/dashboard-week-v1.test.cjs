'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {period,add}=require('../dashboard-week-v1.js');
const focus=fs.readFileSync(require.resolve('../dashboard-delivery-focus-v19165.js'),'utf8');
const order=(id,delivery,status='Confirmada')=>({id,delivery,status,items:[{name:'Vela',qty:1}]});
const ids=rows=>rows.map(r=>r.o.id);

// Capturar os mesmos prazos que o painel entrega à agenda, sem iniciar a aplicação.
function agenda(orders,instant='2026-12-29T11:00:00Z'){
 let source,dateISO;
 class Clock extends Date { constructor(...args){super(...(args.length?args:[instant]))} }
 vm.runInNewContext(focus,{
  Date:Clock,db:{orders},calcOrder:()=>({total:0}),
  dashboardProductionPendingV1:o=>o.status==='Confirmada',
  document:{getElementById:()=>({closest:()=>null})},
  window:{aeMountWeekV1(_card,read,date){source=read;dateISO=date}}
 });
 const ignored=line=>line.fulfillment==='ready'||line.type==='quote_extra';
 return (filter='all',offset=0)=>period(source(true),dateISO(),offset,filter,ignored);
}

test('Agenda · os sete dias incluem o último prazo e não repetem o seguinte',()=>{
 const view=agenda([order('C','2027-01-05'),order('B','2027-01-04'),order('A','2026-12-29')]);
 assert.equal(view().days.length,7);
 assert.deepEqual(ids(view().all),['A','B']);
 assert.deepEqual(ids(view('all',1).all),['C']);
 assert.deepEqual(ids(view('2027-01-04').active),['B']);
 assert.equal(add('2027-01-05',-7),'2026-12-29');
 assert.equal(add('2028-02-28',1),'2028-02-29');
});

test('Agenda · a meia-noite de Lisboa mantém os dias contíguos nas mudanças de hora',()=>{
 for(const [instant,first,last] of [
  ['2026-03-28T23:30:00Z','2026-03-28','2026-04-03'],
  ['2026-03-29T23:30:00Z','2026-03-30','2026-04-05'],
  ['2026-10-24T23:30:00Z','2026-10-25','2026-10-31'],
  ['2026-10-25T23:30:00Z','2026-10-25','2026-10-31']
 ]){
  const {days}=agenda([],instant)();
  assert.equal(days[0].date,first);
  assert.equal(days[6].date,last);
  assert.equal(new Set(days.map(d=>d.date)).size,7);
 }
});

test('Agenda · atraso e prazo inválido ficam separados, mesmo ao avançar uma semana',()=>{
 const view=agenda([order('ONTEM','2026-12-28'),order('HOJE','2026-12-29'),
  order('SEM',''),order('INV','2027-02-29'),order('C','','Cancelada'),
  order('D','','Cancelado'),order('E','2026-12-28','Entregue'),{...order('X',''),voidedAt:'2026-12-25'}]);
 assert.deepEqual(ids(view().active),['HOJE']);
 assert.deepEqual(ids(view('late',1).active),['ONTEM']);
 assert.deepEqual(ids(view('missing').active),['SEM','INV']);
 assert.equal(view('missing').units,0);
});

test('Agenda · produção parcial mantém as referências e não altera as encomendas',()=>{
 const date='2026-12-29',id='A "1" & B';
 const rows=[{...order(id,date),items:[{qty:3,fulfillment:'ready'},{qty:'2',code:'V-01'},
  {qty:5,type:'quote_extra'},{qty:0},{qty:-3},{qty:'inválida'}]},order('B',date),
  order('C',date,'Pronta'),order('D',date,'Pedido'),order('E','2026-12-30')];
 const original=structuredClone(rows);
 const view=agenda(rows),selected=view(date);
 assert.equal(selected.units,3);
 assert.deepEqual(selected.jobs,[{qty:2,name:'V-01',id,date},{qty:1,name:'Vela',id:'B',date}]);
 assert.equal(view().units,4);
 assert.equal(view('2026-12-31').units,0);
 assert.deepEqual(rows,original);
});

test('Agenda · impedir ações de referências ambíguas mesmo se a segunda ficha estiver fora da semana',()=>{
 const date='2026-12-29';
 const view=agenda([order('A',date),order('A','2027-01-15'),order('B',date),order('','')]);
 const week=view();
 assert.deepEqual(ids(week.active),['A','B']);
 assert.equal(week.units,1);
 const script=fs.readFileSync(require.resolve('../dashboard-week-v1.js'),'utf8');
 const render=vm.runInNewContext(script.replace('root.aeMountWeekV1=function','root.rowCard=rowCard;root.aeMountWeekV1=function')+'\nrowCard',
  {escapeHtml:s=>s});
 assert.match(render(week.active[0]),/Referência repetida/);
 assert.doesNotMatch(render(week.active[0]),/data-dashboard-(order|production)/);
 assert.match(render(week.active[1]),/data-dashboard-order="B"/);
 assert.match(render(week.active[1]),/data-dashboard-production="B"/);
 assert.doesNotMatch(render(view('missing').active[0]),/data-dashboard-(order|production)/);
});
