'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

// Executar o cálculo e a apresentação reais sem iniciar a sessão nem a Cloud.
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html=read('index.html');
const compact=read('dashboard-compact-ui.js');
const names=[
 'euro','pct','escapeHtml','escapeAttr','completed','dashboardOrderPeriodDateV1831','filteredOrders',
 'knownLineCostV20261202','dashboardLineCostComponentsV1769','dashboardProductionMaterialCostV1769',
 'dashboardOrderCostComponentsV1769','dashboardCashPeriodV1769','dashboardProfitabilityV1769',
 'calcOrder','receivablesPositionV19223','dash','renderDashboard','renderReceivables'
];
const functions=names.map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start)).trimEnd();
 if(first.includes('}'))return first.slice(0,first.lastIndexOf('}')+1);
 const end=html.indexOf('\n}',start);
 assert.ok(end>start,name);
 return html.slice(start,end+2);
}).join('\n');
const order=(id,change={})=>({
 id,status:'Confirmada',delivery:'2026-07-15',paid:0,
 items:[{price:10,qty:1,cost:2,costBreakdownSnapshotV1769:{materials:2,total:2}}],...change
});

function screen(orders,month=7){
 const db={orders,stock:[],cash:[]},before=JSON.stringify(db);
 const nodes={dashYear:{value:'2026'},dashMonth:{value:String(month)},kpis:{},pendingOrders:{},receivablesBody:{}};
 const noop=()=>{};
 const ctx=vm.createContext({
  document:{getElementById:id=>nodes[id]},db,LAST:'test',localStorage:{getItem:()=>null},
  renderSmartAlertsV1810:noop,renderDashboardProfitabilityV1769:noop,
  renderDashboardDaily:noop,renderQuotePipeline:noop,renderTrend:noop
 });
 vm.runInContext(functions,ctx,{filename:'index.html'});
 ctx.renderDashboard();
 const data=ctx.dash(),accounts=ctx.receivablesPositionV19223(ctx.filteredOrders(),ctx.calcOrder);
 assert.equal(data.due,accounts.total/100);
 assert.equal(JSON.stringify(db),before);
 const cards=Array.from(nodes.kpis.innerHTML.matchAll(/<button class="([^"]+)"[^>]*>.*?<div class="label">([^<]+)<\/div><div class="value">(.*?)<\/div>/g),
  m=>({nodeType:1,classes:m[1],label:m[2],value:m[3],querySelector:()=>({textContent:m[2]})}));
 const card=cards.find(c=>c.label==='Por receber');
 assert.ok(card);
 const rows=Array.from(nodes.receivablesBody.innerHTML.matchAll(/data-dashboard-order="([^"]+)"/g),m=>m[1]);
 return {data,card,cards,rows,euro:ctx.euro};
}

test('Resumo recolhido · o saldo confirmado coincide com as contas sem alterar vendas ou custos',()=>{
 const {data,card,cards,rows,euro}=screen([
  order('P',{status:'Pedido'}),order('I',{paid:'inválido'}),order('A',{paid:3.25})
 ]);
 const start=compact.indexOf('function update(){'),end=compact.indexOf("toggle.addEventListener",start);
 assert.ok(start>=0&&end>start);
 vm.runInNewContext(compact.slice(start,end)+'\nupdate()',{
  toggle:{getAttribute:()=>'false'},kpis:{children:cards}
 });
 assert.equal(card.hidden,false);
 assert.equal(card.value.split('<')[0],euro(6.75));
 assert.match(card.value,/total por confirmar/i);
 assert.match(card.classes,/\bwarn\b/);
 assert.deepEqual(rows,['A']);
 assert.deepEqual([data.total,data.paid,data.cost,data.profit],[30,3.25,6,24]);
});

test('Um pagamento inválido sem saldo conhecido não equivale a uma dívida liquidada',()=>{
 for(const paid of [null,'','inválido',-1]){
  const {card,rows}=screen([order('I',{paid})]);
  assert.match(card.value,/^total por confirmar$/i);
  assert.match(card.classes,/\bwarn\b/);
  assert.deepEqual(rows,[]);
 }
});

test('Os pedidos, cancelamentos e anulações ficam fora do saldo e cada encomenda é arredondada aos cêntimos',()=>{
 const {card,rows,euro}=screen([order('P',{status:'Pedido'}),order('C',{status:'Cancelado'}),
  order('V',{voidedAt:'2026-07-10'}),order('S',{paid:14}),order('A',{paid:0.124}),
  order('B',{paid:0.124,status:'Em produção'})]);
 assert.equal(card.value,euro(19.76));
 assert.deepEqual(rows,['A','B']);
 const paid=screen([order('P',{status:'Pedido'}),order('L',{paid:10})]).card;
 assert.equal(paid.value,euro(0));
 assert.match(paid.classes,/\bgood\b/);
});

test('O filtro usa a data de entrega efetiva e separa os pagamentos inválidos de outro ano',()=>{
 const orders=[order('J',{status:'Pronta',paid:4}),order('A',{status:'Entregue',deliveredAt:'2026-08-03'}),
  order('I',{delivery:'2025-07-15',paid:'inválido'})];
 for(const [month,due,ids] of [[7,6,['J']],[8,10,['A']],[0,16,['J','A']]]){
  const {card,rows,euro}=screen(orders,month);
  assert.equal(card.value,euro(due));
  assert.deepEqual(rows,ids);
 }
});

test('O indicador soma todo o período mesmo quando a lista mostra só doze encomendas',()=>{
 const {card,rows,euro}=screen(Array.from({length:13},(_,i)=>order('A'+i)));
 assert.equal(rows.length,12);
 assert.equal(card.value,euro(130));
});
