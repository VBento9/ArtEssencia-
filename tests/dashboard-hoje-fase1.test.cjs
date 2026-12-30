'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

const today='2026-07-15';
const order=(id,delivery=today,status='Confirmada')=>({id,delivery,status,paid:0,items:[{qty:1,price:10}]});
class FixedDate extends Date {
 static now(){return Date.parse('2026-07-14T23:30:00Z')} // 00h30 em Lisboa
 constructor(...args){super(...(args.length?args:[FixedDate.now()]))}
}

// Carregar as funções reais da aplicação sem o arranque da sessão nem a Cloud.
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const functions=`euro completed escapeAttr escapeHtml calcOrder knownLineCostV20261202
 orderAlreadyProducedIds catalogReplacesBoxV1 catalogBagNeedsV1 orderPackagingStockNeedV1757
 productionLineIgnoredV148 productionReadyOnlyV1 dashboardProductionPendingV1 productionLisbonTodayV1
 orderDeliverySortKeyV1940 dashboardTomorrowV1 dashboardPaymentV1 receivablesPositionV19223 renderReceivables
 renderDashboardDaily smartAlertsDataV1810 dashboardUniqueOrderV1 dashboardGoProduction viewOrderProductionV1915
 productionOriginDeliveryDay showOrderDeliveryDay productionSelectionV2`.split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');

// Só os elementos usados pela lista e pelo clique delegado.
function screen(orders){
 const element=()=>({
  dataset:{},children:[],
  addEventListener(event,fn){this[event]=fn},
  append(child){this.children.push(child)},
  replaceChildren(){this.children=[]},
  setAttribute(name,value){this[name]=value},
  removeAttribute(name){
   if(name==='data-dashboard-order')delete this.dataset.dashboardOrder;
   delete this[name];
  },
  querySelector(){return null}
 });
 const controls=element(),footer=element(),open=element(),dashboard=element(),opened=[];
 const card={querySelector:s=>({'#aeDeliveryFocusControlsV19165':controls,'#aeDeliveryFocusFooterV19165':footer})[s]};
 const list={closest:()=>card},label={},box=element();
 box.querySelector=s=>s==='button'?open:element();
 open.closest=s=>s.split(/,\s*/).some(key=>key==='#aeNextDeadline'||(key==='[data-dashboard-order]'&&open.dataset.dashboardOrder))?open:null;
 dashboard.contains=node=>node===open;
 const nodes={dashboard,dashboardTodayList:list,dashboardTodayLabel:label,aeNextDeadline:box,
  dashboardDaily:{},receivablesBody:{closest:()=>null},orderProductionContextV1915:{hidden:true}};
 const document={head:element(),getElementById:id=>nodes[id]||null,createElement:element,querySelector:()=>null};
 const db={orders},window={ArtEssenciaOrderPickupNotice:require('../order-pickup-notice-v1.js')};
 const context=vm.createContext({document,window,...window,db,Date:FixedDate,productionListOriginV1915:null,
  prodDate:{},go(){},renderProduction(){},renderPickupAgendaV1(){},filteredOrders:()=>db.orders,
  productUsableV1803:()=>true,productBelowMarginV1:()=>false,dashboardDailyOpen:id=>opened.push(id)});
 vm.runInContext(functions,context,{filename:'index.html'});
 window.renderDashboardDaily=context.renderDashboardDaily;
 for(const name of ['dashboard-compact-ui.js','dashboard-delivery-focus-v19165.js']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..',name),'utf8'),context,{filename:name});
 }
 return {db,box,open,label,opened,context,nodes,list,refresh:window.renderDashboardDaily,
  click:()=>dashboard.click({target:open,stopPropagation(){}}),
  filter:key=>controls.children.find(b=>b.dataset.filter===key).click(),
  ids:()=>Array.from(list.innerHTML.matchAll(/data-dashboard-order="([^"]+)"/g),m=>m[1])};
}

test('Hoje · destaque pelo atraso mais antigo, com desempate por referência',()=>{
 const ui=screen([order('B','2026-07-12'),order('C','2026-07-14'),order('A','2026-07-12'),
  order('DATA','2026-02-30'),order('SEM',''),order('ENT','2026-01-02','Entregue'),
  order('CAN','2026-01-03','Cancelado'),{...order('ANU','2026-01-04'),voidedAt:today}]);
 assert.deepEqual(ui.ids(),['A','B','C']);
 assert.equal(ui.box.dataset.bucket,'late');
 assert.equal(ui.open.dataset.dashboardOrder,'A');
});

test('Hoje · filtrar a lista mantém a prioridade global e a encomenda exata',()=>{
 const ui=screen([order('HOJE'),order('AMANHÃ','2026-07-16'),order('FUTURA','2026-08-03'),order('ANTERIOR','2026-07-14')]);
 ui.filter('late');assert.deepEqual(ui.ids(),['ANTERIOR']);
 ui.filter('today');assert.deepEqual(ui.ids(),['HOJE']);
 ui.filter('next');assert.deepEqual(ui.ids(),['AMANHÃ','FUTURA']);
 ui.click();
 ui.db.orders=[order('NOVA "A" & B')];ui.refresh();ui.click();
 assert.deepEqual(ui.opened,['ANTERIOR','NOVA "A" & B']);
 assert.equal(ui.box.dataset.bucket,'today');
});

test('Hoje · a lista limita o resultado a seis e uma agenda vazia limpa a ação anterior',()=>{
 const ui=screen(Array.from({length:8},(_,i)=>order('E'+i,'2026-07-16')));
 ui.filter('next');
 assert.equal(ui.ids().length,6);
 assert.match(ui.label.textContent,/6 de 8/);
 assert.equal(ui.open.hidden,false);
 ui.db.orders=[];ui.refresh();
 assert.deepEqual(ui.ids(),[]);
 assert.equal(ui.open.hidden,true);
 assert.equal(ui.open.dataset.dashboardOrder,undefined);
 assert.equal(ui.open['aria-label'],undefined);
 ui.click();assert.deepEqual(ui.opened,[]);
});

test('Hoje · pedidos por confirmar e pagamentos inválidos não aumentam o valor em Caixa',()=>{
 const ui=screen([order('P',today,'Pedido'),{...order('I'),paid:'inválido'},{...order('A'),paid:3.25}]);
 ui.refresh();
 const c=ui.context,position=c.receivablesPositionV19223(ui.db.orders,c.calcOrder);
 assert.equal(position.total,675);
 assert.equal(position.unconfirmed,1);
 assert.equal(position.invalid,1);
 assert.match(ui.list.innerHTML,/Pedido por confirmar/);
 assert.match(ui.list.innerHTML,/Pagamento por confirmar/);
 assert.match(ui.nodes.dashboardDaily.innerHTML,/6,75.*total por confirmar/);
 c.renderReceivables();
 assert.deepEqual(Array.from(ui.nodes.receivablesBody.innerHTML.matchAll(/data-dashboard-order="(.*?)"/g),m=>m[1]),['A']);
});

test('Hoje · só contam peças a produzir e encomendas ainda por concluir',()=>{
 const ready={qty:2,fulfillment:'ready'},job=id=>order(id,today,'Em produção');
 const ui=screen([{...job('M'),items:[ready,{qty:1},{qty:3,type:'quote_extra'}]},
  {...job('R'),items:[ready]},job('F'),order('P',today,'Pedido')]);
 ui.db.productionRuns=[{orders:['F']}];ui.refresh();
 assert.match(ui.nodes.dashboardDaily.innerHTML,/1 unidade por terminar/);
 assert.deepEqual(ui.context.smartAlertsDataV1810().productionDue.map(o=>o.id),['M']);
 assert.deepEqual(Array.from(ui.list.innerHTML.matchAll(/data-dashboard-production="(.*?)"/g),m=>m[1]),['M']);
});

test('Hoje · amanhã usa a data civil de Lisboa, incluindo as mudanças de hora',()=>{
 const ui=screen([order('AMANHÃ','2026-07-16'),order('DEPOIS','2026-07-17')]);
 const c=ui.context;
 assert.equal(c.productionLisbonTodayV1(),today);
 assert.deepEqual(c.smartAlertsDataV1810().productionDue.map(o=>o.id),['AMANHÃ']);
 for(const [instant,next] of [['2026-03-29T22:30Z','2026-03-30'],['2026-10-24T23:30Z','2026-10-26']]){
  assert.equal(c.dashboardTomorrowV1(c.productionLisbonTodayV1(new Date(instant))),next);
 }
});

test('Hoje · abrir Produção para B deixa A fora da confirmação no mesmo dia',()=>{
 const {context:c}=screen([order('A',today,'Em produção'),order('B',today,'Produção')]);
 assert.equal(c.productionSelectionV2(today).orders.length,2);
 c.dashboardGoProduction('B');
 assert.equal(c.prodDate.value,today);
 assert.deepEqual(Array.from(c.productionSelectionV2(today).orders,o=>o.id),['B']);
 assert.equal(c.productionSelectionV2('2026-07-16').orders.length,0);
});

test('Hoje · referências em falta ou repetidas não permitem abrir a ficha ou a produção',()=>{
 const ui=screen([order('A'),order('A',today,'Cancelada'),order('B'),order(' ','2026-07-16')]);
 assert.deepEqual(ui.ids(),['B']);
 assert.equal(ui.open.hidden,true);
 assert.match(ui.list.innerHTML,/Referência repetida/);
 assert.match(ui.list.innerHTML,/Sem referência/);
 assert.doesNotMatch(ui.list.innerHTML,/data-dashboard-production="A"/);
 ui.db.orders.splice(1,1);ui.refresh();
 assert.equal(ui.open.dataset.dashboardOrder,'A');
});

test('Hoje e Agenda · revalidar a referência no clique e após a navegação',()=>{
 const ui=screen([order('A')]),c=ui.context,steps=[],alerts=[];
 const start=html.indexOf('function dashboardDailyOpen(');
 vm.runInContext(html.slice(start,html.indexOf('\n}',start)+2),c);
 let finish;
 Object.assign(c,{go:id=>steps.push(id),toast:t=>alerts.push(t),setTimeout:fn=>{finish=fn},
  showOrder:id=>steps.push(id),viewOrderProductionV1915:id=>steps.push('produção '+id)});
 const duplicate=order('A',today,'Entregue');
 ui.db.orders.push(duplicate);
 ui.click();c.dashboardGoProduction('A');
 assert.deepEqual(steps,[]);
 assert.equal(alerts.length,2);
 ui.db.orders.pop();ui.click();ui.db.orders.push(duplicate);finish();
 assert.deepEqual(steps,['orders']);
 assert.equal(alerts.length,3);
 ui.db.orders.pop();ui.click();ui.db.orders[0]=order('A');finish();
 assert.deepEqual(steps,['orders','orders']);
 assert.equal(alerts.length,4);
 ui.click();finish();c.dashboardGoProduction('A');
 assert.deepEqual(steps,['orders','orders','orders','A','produção A']);
});
