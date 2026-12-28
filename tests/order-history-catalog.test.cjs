'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
// Carregar só as funções do Backoffice, sem arrancar a aplicação nem ligar à Cloud.
function declaration(name) {
  const found = html.match(new RegExp('^(?:async )?function ' + name + '\\([^\\n]*?\\{(?:[^\\n]*\\}$|[\\s\\S]*?^\\})', 'm'));
  assert.ok(found, 'Falta a função ' + name);
  return found[0];
}
const functions = [
  'parseLocal', 'relOrderPendingSet', 'relIsOrderPending', 'relClone',
  'orderNumberConflictV1', 'requireDistinctOrderRowsV1', 'requireOrderDetailsV1', 'ensureOnlineOrderCostSnapshotV12644',
  'pullOnlineOrders', 'knownLineCostV20261202', 'calcOrder', 'orderPaymentPositionV19164',
  'isOrderHistoryV1882', 'isOrderProduced', 'orderDeliveryStateV2', 'orderOverviewV1',
  'escapeHtml', 'orderDatesV1', 'orderDatesBlockV1', 'orderSummaryHtmlV1',
  'onlineApprovalProductionMode', 'onlineOrderFullyPaid', 'onlineOrderPaymentGuard',
  'canDeleteTestOrder', 'onlineRequestedPaymentLabel', 'addOrderPaymentCash',
  'artessenciaGatewaySettingsV12621', 'artessenciaGatewayMethodKeyV12621',
  'artessenciaGatewayFeeV12621', 'addGatewayFeeCashV12621', 'orderGatewaySummaryV12621',
  'receiveOnlinePaymentPartial', 'receiveOnlinePaymentFull'
];
const code = new vm.Script([
  html.match(/^const ORDER_TERMINAL_STATUSES_V1882=.*$/m)[0],
  ...functions.map(declaration)
].join('\n'));

function order(id, fields = {}) {
  return {id, source:'online_store', created:'2026-01-02', delivery:'2026-01-07',
    status:'Pedido', paid:0, total:24, paymentRequested:'mbway_manual',
    items:[{code:'DEMO', qty:2, price:14, cost:5}], discountTotal:4, ...fields};
}
function fixture(orders, reply, pending = []) {
  const calls = [], writes = [], db = {orders, cash:[]};
  let serial = 0;
  const ctx = {
    db, calls, writes, AbortController, setTimeout, clearTimeout,
    cloudUser:{id:'ensaio'}, cloudApplying:false,
    cloudClient:{rpc(name,args,options) {
      calls.push(name);
      return {abortSignal:async () => {
        const response=await reply(ctx);
        return {count:options?.count==='exact'?response.data?.length:null,...response};
      }};
    }},
    fetch(url) {calls.push(String(url)); throw Error('Sem acesso externo');},
    KEY:'db', REL_ORDER_PENDING:'pending',
    localStorage:{
      getItem:key => key === 'pending' ? JSON.stringify(pending) : null,
      setItem:(key, value) => writes.push([key, JSON.parse(value)])
    },
    productionBlockedV1926:() => false, shopDeliverySettings:() => ({orderApprovalMode:'production'}),
    document:{getElementById:() => null}, uid:type => type + ++serial,
    euro:amount => amount + ' €', prompt:() => '8,50', confirm:() => true,
    cloudLogMsg() {}, cloudErrText:e => e.message, ensureClientsFromOrders() {}, relShadowRememberOrders() {},
    renderAll() {}, toast() {}, showOrder() {}, save() {return true;}
  };
  ctx.window = ctx;
  code.runInNewContext(ctx);
  return ctx;
}

test('a sincronização mantém os pedidos manuais e os pagamentos locais pendentes', async () => {
  const manual = order('MAN-1', {source:'manual'});
  const local = order('WEB-1', {_rid:'r1', paid:8, paymentHistory:[{id:'p1',amount:8}]});
  const catalog = order('WEB-2', {sourceCatalogRequestId:'pedido-2', status:'Entregue', paid:24});
  const ctx = fixture([manual, local], () => ({data:[
    {id:'r1', data:order('WEB-1')}, {id:'r2', data:catalog}
  ]}), ['rid:r1']);
  for (let n=0; n<2; n++) assert.equal(await ctx.pullOnlineOrders(), true);
  assert.deepEqual(ctx.calls, ['artessencia_get_online_orders_v1','artessencia_get_online_orders_v1']);
  const [key, saved] = ctx.writes.at(-1);
  assert.equal(key, 'db');
  assert.equal(saved.orders.length, 3);
  assert.deepEqual(saved.orders.find(o => o.id === manual.id), manual);
  assert.equal(saved.orders.find(o => o.id === 'WEB-1').paid, 8);
  assert.deepEqual(saved.orders.find(o => o.id === 'WEB-1').paymentHistory, [{id:'p1',amount:8}]);
  const received = saved.orders.find(o => o.id === catalog.id);
  assert.equal(received.sourceCatalogRequestId, catalog.sourceCatalogRequestId);
  assert.equal(received.paid, 24);
  assert.equal(ctx.isOrderHistoryV1882(received), true);
  assert.equal(ctx.isOrderHistoryV1882(local), false);
  assert.equal(ctx.canDeleteTestOrder(received), false);
});

test('lista e detalhe distinguem o Catálogo, a encomenda anterior e a manual', () => {
  const ctx = fixture([]);
  for (const detail of [false,true]) {
    const render = o => ctx.orderSummaryHtmlV1(o, ctx.calcOrder(o), detail);
    const catalog = render(order('WEB-2', {sourceCatalogRequestId:'pedido-2'}));
    assert.match(catalog, /Catálogo Digital/);
    assert.match(catalog, /Combinada/);
    assert.doesNotMatch(catalog, /Encomenda anterior|Entrega prevista/);
    const previous = render(order('WEB-1'));
    assert.match(previous, /Encomenda anterior/);
    assert.match(previous, /Entrega prevista/);
    assert.doesNotMatch(previous, /Catálogo Digital/);
    assert.doesNotMatch(render(order('MAN-1', {source:'manual'})), /Catálogo Digital|Encomenda anterior/);
  }
});

test('pagamento parcial, saldo e comissões ficam associados à encomenda, sem duplicação', () => {
  const o = order('WEB-1'), ctx = fixture([o]);
  ctx.receiveOnlinePaymentPartial(o.id);
  assert.equal(o.paid, 8.5);
  assert.equal(ctx.orderPaymentPositionV19164(o).due, 15.5);
  assert.equal(ctx.onlineOrderPaymentGuard(o, 'Confirmada'), false);
  assert.equal(o.status, 'Pedido');
  ctx.receiveOnlinePaymentFull(o.id);
  ctx.receiveOnlinePaymentFull(o.id);
  assert.equal(o.paid, 24);
  assert.equal(o.status, 'Confirmada');
  assert.equal(ctx.onlineOrderPaymentGuard(o, 'Em produção'), true);
  assert.equal(o.statusHistory.length, 1);
  assert.deepEqual(Array.from(o.paymentHistory, p => p.amount), [8.5, 15.5]);
  assert.equal(ctx.orderGatewaySummaryV12621(o).gross, 24);
  assert.equal(ctx.db.cash.length, 4);
  for (const payment of o.paymentHistory) {
    const entries = ctx.db.cash.filter(x => x.paymentId === payment.id && x.orderId === o.id);
    assert.equal(entries.find(x => x.source === 'order_payment').value, payment.amount);
    assert.ok(entries.find(x => x.source === 'gateway_fee').value > 0);
  }
  assert.deepEqual(ctx.calls, []);
});

for (const [scenario, reply] of [
  ['resposta sem dados', () => ({data:null,error:null})],
  ['linha sem conteúdo', () => ({data:[{id:'r2'}]})],
  ['linha sem identificador', () => ({data:[{data:order('WEB-2')}]})],
  ['linha sem origem', () => ({data:[{id:'r2',data:{}}]})],
  ['origem inesperada', () => ({data:[{id:'r2',data:order('WEB-2',{source:'manual'})}]})],
  ['resposta incompleta', () => ({data:{}})],
  ['erro da Cloud', () => ({error:Error('Serviço indisponível')})],
  ['interrupção de ligação', () => {throw Error('Ligação interrompida');}],
  ['mudança de sessão', ctx => {ctx.cloudUser = {id:'outra'}; return {data:[]};}],
  ['troca de ligação na mesma sessão', ctx => {ctx.cloudClient = {}; return {data:[]};}],
  ['conteúdo nulo entre registos válidos', () => ({data:[{id:'r2',data:order('WEB-2')},{id:'r3',data:null}]})],
  ['identificador remoto em branco', () => ({data:[{id:'  ',data:order('WEB-2')}]})],
  ['colisão com pedido manual', () => ({data:[{id:'r2',data:order('MAN-1')}]})],
  ['referência duplicada', () => ({data:['r1','r2'].map(id => ({id,data:order('WEB-1')}))})]
]) {
  test(scenario + ' preserva o histórico e não tenta outro serviço', async () => {
    const ctx = fixture([order('MAN-1', {source:'manual'}), order('WEB-1', {paid:24,status:'Entregue'})], reply);
    const before = structuredClone(ctx.db);
    assert.equal(await ctx.pullOnlineOrders(), false);
    assert.deepEqual(ctx.db, before);
    assert.deepEqual(ctx.writes, []);
    assert.deepEqual(ctx.calls, ['artessencia_get_online_orders_v1']);
  });
}

test('um pedido anterior com origem válida conserva a referência gerada a partir do identificador quando falta o número', async () => {
  const ctx=fixture([], () => ({data:[{id:'abc-123',data:order(null)}]}));
  assert.equal(await ctx.pullOnlineOrders(), true);
  assert.equal(ctx.db.orders[0].id, 'WEB-ABC123');
  assert.equal(ctx.db.orders[0]._rid, 'abc-123');
  assert.equal(ctx.db.orders[0].source, 'online_store');
});

test('a impressão mantém a substituição da caixa por extras e a identificação dos pedidos anteriores', () => {
  const print=declaration('printOrderCompleteV12634');
  assert.match(print,/catalogReplacesBoxV1\(o\).*Substituída pelos extras/);
  assert.match(print,/catalogOrderExtrasHtmlV1\(o\)/);
  assert.match(print,/sourceCatalogRequestId\?'Catálogo Digital'.*'Encomenda anterior'/);
  assert.doesNotMatch(print,/Loja Online/);
});

for(const [scenario,reply] of [
  ['lista vazia sem erro', {data:[],count:0}],
  ['resposta filtrada', {data:[{id:'r1',data:order('WEB-1',{paid:0})}],count:1}],
  ['resposta truncada', {data:[{id:'r1',data:order('WEB-1')},{id:'r2',data:order('WEB-2')}],count:3}],
  ['contagem desconhecida', {data:[{id:'r1',data:order('WEB-1')},{id:'r2',data:order('WEB-2')}],count:null}]
]){
  test(scenario+' não remove vendas nem reescreve pagamentos já recebidos',async()=>{
    const ctx=fixture([order('WEB-1',{_rid:'r1',paid:24}),order('WEB-2',{paid:8})],()=>reply);
    const before=structuredClone(ctx.db);
    assert.equal(await ctx.pullOnlineOrders(),false);
    assert.deepEqual(ctx.db,before);
    assert.deepEqual(ctx.writes,[]);
  });
}
test('uma lista vazia confirmada é válida sem vendas anteriores ou só com uma edição pendente',async()=>{
  for(const rows of [[],[order('WEB-3',{_rid:'r3',paid:8})]]){
    const ctx=fixture(rows,()=>({data:[],count:0}),['rid:r3']);
    const before=structuredClone(rows);
    assert.equal(await ctx.pullOnlineOrders(),true);
    assert.deepEqual(ctx.writes[0][1].orders,before);
  }
});
test('a leitura é retomada quando a venda em falta volta a estar visível',async()=>{
  const existing=order('WEB-1',{_rid:'r1',paid:8});
  let data=[];
  const ctx=fixture([existing],()=>({data,count:data.length}));
  assert.equal(await ctx.pullOnlineOrders(),false);
  data=[{id:'r1',data:order('WEB-1',{paid:24})},{id:'r2',data:order('WEB-2')}];
  assert.equal(await ctx.pullOnlineOrders(),true);
  assert.equal(ctx.writes.length,1);
  assert.equal(ctx.db.orders.length,2);
  assert.equal(ctx.db.orders[0].paid,24);
});
