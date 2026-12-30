'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

// Usar as regras de Caixa e Produção da aplicação, sem iniciar uma sessão.
const html=source('index.html');
const helpers=`euro calcOrder knownLineCostV20261202 catalogReplacesBoxV1
 productionLisbonTodayV1 normalizeOrderSearchV1928 orderQueryV1 dashboardPaymentV1 receivablesPositionV19223
 orderAlreadyProducedIds dashboardProductionPendingV1 productionReadyOnlyV1
 productionLineIgnoredV148 orderPackagingStockNeedV1757 catalogBagNeedsV1 stockByName`
 .split(/\s+/).map(name=>{
  const start=html.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  const first=html.slice(start,html.indexOf('\n',start));
  return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
 }).join('\n');
const code=helpers+'\n'+source('dashboard-board-v1.js');
const today='2026-12-29';
const piece={qty:2,price:8,name:'Vela de maçã',code:'V-27'};
const order=(id,status='Confirmada',other={})=>({id,status,delivery:today,paid:0,items:[{...piece}],...other});
function board(orders=[],done=[]){
 const db={orders,productionRuns:[{orders:done}],stock:[]};
 const context=vm.createContext({db,module:{exports:{}}});
 vm.runInContext(code,context);
 const {project,select,stamp}=context.module.exports;
 const rows=project(orders,today,context.orderAlreadyProducedIds());
 const query=(filter='all',text='',lane='')=>select(rows,text,filter,lane);
 const ids=(...args)=>Array.from(query(...args).selected,r=>r.id);
 return {stamp,rows,query,ids,byId:id=>rows.find(r=>r.id===id)};
}

test('Quadro · estados atuais e anteriores, exceções e separação do histórico',()=>{
 const orders=['Pedido','Confirmada','Confirmado','Em produção','Produção','Pronta','Entregue',
  'Cancelado','Cancelada','Outro'].map(status=>order(status,status));
 orders.push(order('POS','Entregue',{source:'direct_sale'}),order('X','Pronta',{voidedAt:today}));
 const {rows,query,ids}=board(orders);
 assert.equal(rows.length,8);
 assert.deepEqual({...query().laneCounts},{request:1,confirmed:2,making:2,ready:1,delivered:0,review:1});
 assert.deepEqual(ids('delivered'),['Entregue']);
 assert.deepEqual(ids('all','','review'),['Outro']);
 assert.deepEqual(ids('all','','making'),['Em produção','Produção']);
});

test('Quadro · prazos válidos ordenados por dia, hora e referência',()=>{
 const {stamp,ids,rows}=board([
  order('A10'),order('A2'),order('B','Pronta',{deliveryTime:'10:00'}),
  order('Z','Pronta',{deliveryTime:'09:59'}),order('A','Pedido',{delivery:'2026-12-28'}),
  order('SEM','Confirmada',{delivery:''}),order('INV','Em produção',{delivery:'2027-02-29'})]);
 assert.ok(stamp('2028-02-29'));
 for(const v of ['2026-02-29','2026-04-31','2026-2-1','2026-12-29T00:00Z',null])assert.equal(stamp(v),false);
 assert.deepEqual(ids('late'),['A']);
 assert.deepEqual(ids('today'),['Z','B','A2','A10']);
 assert.deepEqual(ids('missing'),['INV','SEM']);
 assert.ok(rows.filter(r=>r.bucket==='missing').every(r=>!r.canProduce));
});

test('Quadro · um saldo após a entrega mantém-se por receber, sem contar pedidos e valores incertos',()=>{
 const {ids,byId}=board([
  order('A','Entregue',{paid:10.15,deliveredAt:'2026-12-24T11:00:00Z'}),
  order('B','Entregue',{paid:16,deliveredAt:'2026-12-28T15:00:00Z'}),
  order('C','Pedido'),order('D','Confirmada',{paid:'inválido'}),
  order('E','Pronta',{paid:9}),order('F','Confirmada',{promoReconciliationPending:{newOrder:true}})]);
 assert.deepEqual(ids('delivered'),['B','A']);
 assert.deepEqual(ids('due'),['E','A']);
 assert.equal(byId('A').payment.due,5.85);
 assert.equal(byId('E').payment.due,7);
 assert.equal(byId('C').payment.label,'Pedido por confirmar');
 assert.equal(byId('D').payment.label,'Pagamento por confirmar');
 assert.match(byId('F').payment.label,/voucher/i);
 assert.ok(!byId('F').canProduce);
});

test('Quadro · produção respeita as peças prontas, os lotes mistos e as conclusões registadas',()=>{
 const ready={...piece,fulfillment:'ready'};
 const {rows}=board([
  order('A','Confirmada',{items:[ready,{type:'quote_extra',qty:1,price:1}]}),
  order('B','Em produção',{items:[ready,{...piece}]}),order('C','Produção'),
  order('D','Pedido'),order('E','Pronta'),order('F','Confirmado')],['C']);
 assert.deepEqual(Array.from(rows.filter(r=>r.canProduce),r=>r.id),['B','F']);
});

test('Quadro · referências ambíguas ficam para revisão',()=>{
 const {rows}=board([order(''),order('D'),order('D'),order('  ')]);
 assert.equal(rows.length,4);
 assert.ok(rows.every(r=>!r.payment.due));
 assert.ok(rows.every(r=>!r.unique&&r.lane==='review'&&!r.canProduce));
});

test('Quadro · pesquisa sem acentos e filtros combinados preservam os dados',()=>{
 const orders=[order('AS-02','Em produção',{client:'Inês A.'}),order('AS-01','Pronta',{client:'José'})];
 const original=structuredClone(orders);
 const {query,ids}=board(orders);
 assert.deepEqual(ids('all','INeS  maca V-27'),['AS-02']);
 assert.deepEqual(ids('today','as-01','ready'),['AS-01']);
 assert.deepEqual(ids('today','as-01','making'),[]);
 assert.equal(query('all','jose').counts.due,1);
 assert.deepEqual(orders,original);
 assert.deepEqual(board().ids(),[]);
});

test('Quadro · hora de verão em Lisboa e datas de entrega sem hora',()=>{
 const {byId}=board(['2026-07-14T23:30:00Z','2026-12-14T23:30:00Z','2026-07-14','2026-02-29T12:00:00Z'].map(
  (deliveredAt,i)=>order(String(i),'Entregue',{deliveredAt})));
 assert.equal(byId('0').completedDate,'2026-07-15');
 assert.equal(byId('1').completedDate,'2026-12-14');
 assert.equal(byId('2').completedDate,'2026-07-14');
 assert.equal(byId('3').completedDate,'');
});
