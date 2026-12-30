'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const read=f=>fs.readFileSync(require.resolve('../'+f),'utf8');
const html=read('index.html');
const helpers=(`euro escapeHtml calcOrder knownLineCostV20261202 catalogReplacesBoxV1
 productionLisbonTodayV1 normalizeOrderSearchV1928 orderQueryV1 dashboardPaymentV1 receivablesPositionV19223
 orderAlreadyProducedIds dashboardProductionPendingV1 productionReadyOnlyV1
 productionLineIgnoredV148 orderPackagingStockNeedV1757 catalogBagNeedsV1 stockByName
 productionProductForLineV130 productManufacturedV130`).split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const today='2027-03-01',before='2027-02-28',later='2027-03-02';
class Clock extends Date{constructor(...a){super(...(a.length?a:[today+'T10:00:00Z']))}}
const piece={qty:2,code:'V',name:'Vela',price:8};
const order=(id,change={})=>({id,delivery:today,status:'Confirmada',items:[piece],paid:0,...change});
const pickup=(date=today,time='09:00')=>({state:'agendado',date,time});
const ids=rows=>Array.from(rows,r=>r.o.id);
function plan(orders,done=[]){
 let source;
 const db={orders,products:[{code:'V',name:'Vela'},{code:'E',name:'Estojo',manufactured:false}],
  stock:[],productionRuns:[{orders:done}]};
 const before=structuredClone(db),context=vm.createContext({db,Date:Clock,
  document:{getElementById:()=>({closest:()=>null})},
  window:{ArtEssenciaOrderPickupNotice:require('../order-pickup-notice-v1.js'),aeMountWeekV1(_card,fn){source=fn}}});
 vm.runInContext(helpers+'\n'+read('dashboard-delivery-focus-v19165.js'),context);
 // A grelha e a agenda são lidas sem iniciar diálogos nem contactar a Cloud.
 const expose=(file,hook,fields)=>vm.runInContext(read(file).replace(hook,'root.test={'+fields+'};'+hook)+'\nwindow.test',context);
 const board=expose('dashboard-board-v1.js','root.aeMountOrderBoardV1=function','project,select,card');
 const week=expose('dashboard-week-v1.js','root.aeMountWeekV1=function','period,rowCard,groups');
 const projected=board.project(orders,today,context.orderAlreadyProducedIds());
 const by=filter=>board.select(projected,'',filter).selected;
 const period=filter=>week.period(source(true),today,0,filter,context.productionLineIgnoredV148);
 const now=period('all'),rows=by('all');
 const cards=Array.from(rows,board.card).join(''),agenda=week.groups(now,today,'all');
 assert.deepEqual(db,before);
 return {by,period,now,cards,agenda,rows};
}

test('Agenda e Quadro · levantamento confirmado de uma peça pronta passa para o dia e a hora combinados',()=>{
 const orders=[order('L',{status:'Pronta',delivery:before,deliveryTime:'19:30',pickupNoticeV1:pickup()}),
  order('R',{status:'Pronta',delivery:today,pickupNoticeV1:pickup(later,'11:00')}),
  order('S',{status:'Pronta',delivery:'',pickupNoticeV1:pickup(today,'12:00')}),
  order('D',{deliveryTime:'09:45'}),order('E10'),order('E2')];
 const {by,period,agenda,cards}=plan(orders);
 for(const rows of [by('today'),period(today).active])assert.deepEqual(ids(rows),['L','D','S','E2','E10']);
 for(const rows of [by('late'),by('missing'),period('late').active,period('missing').active])assert.deepEqual(ids(rows),[]);
 assert.deepEqual(ids(period(later).active),['R']);
 for(const text of [cards,agenda]){
  assert.match(text,/Levantamento/);assert.match(text,/09:00/);assert.match(text,/09:45/);
  assert.doesNotMatch(text,/Em atraso/);
 }
});

test('Agenda e Quadro · um aviso desatualizado ou inválido não desloca a produção ou a entrega',()=>{
 const changes=[{pickupNoticeV1:pickup('2027-02-29')},{pickupNoticeV1:pickup(today,'24:10')},
  {pickupNoticeV1:pickup(),deliveryMethod:'local_delivery'},{pickupNoticeV1:{...pickup(),state:'aguardar_resposta'}},
  {pickupNoticeV1:pickup(),status:'Em produção'}];
 const {by,period,agenda,cards}=plan(changes.map((extra,i)=>order(String(i),{status:'Pronta',delivery:later,deliveryTime:'08:15',...extra})));
 assert.deepEqual(ids(by('today')),[]);assert.deepEqual(ids(period(today).active),[]);
 const next=period(later);
 assert.deepEqual(ids(next.active),['0','1','2','3','4']);
 assert.deepEqual(Array.from(next.jobs,j=>[j.id,j.date,j.qty]),[['4',later,2]]);
 for(const text of [cards,agenda]){
  assert.doesNotMatch(text,/09:00|24:10|29\/02\/2027/);
  assert.match(text,/08:15/);
 }
});

test('Agenda e Quadro · referências repetidas e vouchers pendentes não contam para saldo nem produção',()=>{
 const {by,now,agenda,cards}=plan([order('P',{promoReconciliationPending:{newOrder:true}}),
  order('D'),order('D',{status:'Cancelado',delivery:later}),order('VENDE',{source:'direct_sale'}),
  order('A',{paid:10.15}),order('B',{paid:16}),order('C',{status:'Pedido'})],['B']);
 assert.deepEqual(ids(by('due')),['A']);
 assert.equal(by('due')[0].payment.due,5.85);
 assert.equal(now.units,2);
 for(const text of [cards,agenda]){
  assert.match(text,/Voucher por confirmar/);assert.match(text,/Saldo por confirmar/);
  assert.doesNotMatch(text,/VENDE|data-dashboard-production="[PD]"|data-dashboard-order="D"/);
 }
});

test('Agenda e Quadro · uma entrega efetiva com estado pendente pede verificação e não cria trabalho',()=>{
 const {by,now,cards}=plan([order('X',{status:'Em produção',deliveredAt:before+'T10:00:00Z'})]);
 assert.equal(now.units,0);assert.deepEqual(ids(now.active),[]);
 assert.deepEqual(ids(by('today')),[]);
 assert.deepEqual(ids(by('due')),['X']);
 assert.match(cards,/Verificar entrega/);
 assert.doesNotMatch(cards,/data-dashboard-production/);
});

test('Agenda · as peças de revenda, já prontas e extras não são peças por produzir',()=>{
 const {now}=plan([order('A',{items:[piece,{...piece,name:'Estojo',code:'E',qty:5},
  {...piece,qty:3,fulfillment:'ready'},{...piece,type:'quote_extra'}]})]);
 assert.equal(now.units,2);
});

test('Quadro · entregas mais recentes primeiro mesmo no mesmo dia de Lisboa',()=>{
 const deliveries=['2027-07-14T23:45:00Z','2027-07-15T11:00:00+01:00','2027-07-15T10:30:00Z','2027-07-15','2027-07-14'];
 const {by}=plan(deliveries.map((deliveredAt,i)=>order(String(i),{status:'Entregue',deliveredAt})));
 assert.deepEqual(ids(by('delivered')),['2','1','0','3','4']);
});

test('Agenda e Quadro · uma lista de artigos inválida não bloqueia a consulta das outras fichas',()=>{
 const {by,now,agenda,cards}=plan([order('A',{items:{}}),order('B',{items:[]}),order('C')]);
 assert.deepEqual(ids(by('today')),['A','B','C']);
 assert.deepEqual(ids(now.active),['A','B','C']);
 assert.deepEqual(Array.from(now.jobs,j=>j.id),['C']);
 for(const text of [cards,agenda]){
  assert.doesNotMatch(text,/data-dashboard-production="[AB]"/);
  assert.match(text,/data-dashboard-production="C"/);
 }
});

test('Agenda e Quadro · um agendamento impossível sem prazo original fica por definir',()=>{
 const {by,period,cards}=plan([order('A',{status:'Pronta',delivery:'',pickupNoticeV1:pickup('2027-02-29')}),
  order('B',{status:'Pronta',delivery:'0000-01-01',pickupNoticeV1:pickup(today,'12:90')})]);
 assert.deepEqual(ids(by('missing')),['A','B']);
 assert.deepEqual(ids(period('missing').active),['A','B']);
 assert.deepEqual(ids(by('late')),[]);
 assert.deepEqual(ids(period('late').active),[]);
 assert.doesNotMatch(cards,/Levantamento|Em atraso|12:90/);
});

test('Agenda e Quadro · um artigo gratuito é distinto de um preço em falta',()=>{
 const {by,cards,agenda}=plan([order('A',{items:[{...piece,price:0}]}),order('B',{items:[{...piece,price:''}]})]);
 assert.deepEqual(ids(by('due')),[]);
 for(const text of [cards,agenda]){
  assert.match(text,/Sem valor a pagar/);assert.match(text,/Pagamento por confirmar/);
  assert.doesNotMatch(text,/Pagamento OK/);
 }
});
