'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const read=f=>fs.readFileSync(require.resolve('../'+f),'utf8');
const html=read('index.html'),detail=read('order-detail-compact-ui.js');
const take=name=>{
 const start=html.indexOf('function '+name+'(');assert.ok(start>=0,name);
 const end=html.indexOf('\n',start);
 return html.slice(start,html[end-1]==='}'?end:html.indexOf('\n}',end)+2);
};
const helpers=('euro escapeHtml escapeAttr calcOrder catalogReplacesBoxV1 knownLineCostV20261202 orderQueryV1 '+
 'normalizeOrderSearchV1928 orderPageRowsV1928 orderFilterDateV1882 setOrdersView orderStatusClass orderDeliverySortKeyV1940 '+
 'renderOrders isOrderProduced orderReceiptDisplayV1 deliveryStampV1 orderMessage dashboardPaymentV1 dashboardUniqueOrderV1 '+
 'orderPaymentPositionV19164 orderPaymentMatchesV19164 orderDeliveryStateV2 orderOverviewV1 orderDatesV1 '+
 'orderDatesBlockV1 orderSummaryHtmlV1 receivablesPositionV19223 renderReceivablesOverviewV19223 '+
 'sendReadyPaymentWhatsAppV20261013 nextOrderControlV2').split(' ').map(take).join('\n')+'\n'+
 html.slice(html.indexOf('const ORDER_TERMINAL_STATUSES_V1882='),html.indexOf('function setOrdersModeV1882('))+'\n'+
 detail.slice(detail.indexOf('async function customerOrderPdf('),detail.indexOf('function materialPreview('));
const order=(id,change={})=>({id,client:'Nome de teste',created:'2027-01-03',delivery:'2027-01-07',status:'Pronta',
 deliveryMethod:'pickup',items:[{name:'Peça',qty:2,price:8}],paid:5,payment:'Transferência',
 pickupNoticeV1:{state:'agendado',date:'2027-01-08',time:'09:45',place:'Local de ensaio'},...change});
function setup(orders){
 const el={},drawn=[],warnings=[],db={orders,products:[],settings:{iban:'IBAN-FICTÍCIO'}};
 const field=id=>el[id]??={value:'',classList:{toggle(){}},style:{},options:[],querySelector(){},setAttribute(){}};
 const before=JSON.stringify(db);
 const c=vm.createContext({db,document:{getElementById:field,querySelectorAll:()=>[]},
  ArtEssenciaOrderPickupNotice:require('../order-pickup-notice-v1.js'),aeDailyCashV1:require('../daily-cash-v1.js'),
  ordersView:'cards',ordersModeV1882:'active',ordersFilterKeyV1928:'',ordersPageV1928:1,
  canDeleteOrder:()=>false,canDeleteTestOrder:()=>false,productionReadyOnlyV1:()=>false,
  mbWayInstructionsForOrderV1800:()=>'MB-TESTE',toast:s=>warnings.push(s),
  directOrderLineInstructionsV19158:()=>[],drawArtEssenciaHeader:()=>{},wrapCanvasText:(_,t)=>[t],
  createCatalogPrintCanvas:()=>({getContext:()=>({fillText:t=>drawn.push(t),fillRect(){}}),toBlob:fn=>fn({})}),
  jpegBlobsToPDF:pages=>pages.length});
 c.window=c;vm.runInContext(helpers,c);
 return {c,el,field,drawn,warnings,unchanged:()=>assert.equal(JSON.stringify(db),before)};
}
test('o filtro de entrega segue o levantamento. A pesquisa por data do pedido mantém a data de entrada',()=>{
 const early=order('Z'),late=order('A',{pickupNoticeV1:{...early.pickupNoticeV1,time:'19:00'}});
 const {field,el,c,unchanged}=setup([early,late,order('OUTRA',{pickupNoticeV1:null})]);
 field('ordersSortV1916').value='due';
 field('orderDateFromV1882').value=field('orderDateToV1882').value='2027-01-08';
 c.renderOrders();
 for(const target of [el.ordersCards,el.ordersBody]){
  assert.match(target.innerHTML,/08\/01\/2027 · 09:45/);
  assert.ok(target.innerHTML.indexOf('data-order-open="Z"')<target.innerHTML.indexOf('data-order-open="A"'));
  assert.doesNotMatch(target.innerHTML,/OUTRA/);
 }
 assert.match(el.orderDateFromLabelV1882.textContent,/levantamento/);
 el.ordersSortV1916.value='recent';c.renderOrders();
 assert.match(el.ordersResultsV1915.textContent,/0 de 3/);
 el.orderDateFromV1882.value=el.orderDateToV1882.value='2027-01-03';
 c.renderOrders();assert.match(el.ordersResultsV1915.textContent,/3 de 3/);
 el.orderDateToV1882.value='2027-01-02';c.renderOrders();
 assert.match(el.ordersResultsV1915.textContent,/posterior/);unchanged();
});
test('a marcação só prevalece quando válida e a entrega efetiva respeita a meia-noite de Lisboa',()=>{
 const {c}=setup([]);
 for(const patch of [{date:'2027-02-29'},{time:'24:00'}]){
  const o=order('A');Object.assign(o.pickupNoticeV1,patch);
  assert.equal(c.orderDeliverySortKeyV1940(o),'2027-01-07T99:99');
  assert.doesNotMatch(c.orderDatesV1(o),/Levantamento combinado/);
 }
 const done=order('A',{status:'Entregue',deliveredAt:'2027-06-30T23:15:00Z'});
 assert.equal(c.deliveryStampV1(done.deliveredAt),'01/07/2027 · 00:15');
 assert.match(c.orderDatesV1(done),/Entregue: <b>01\/07\/2027/);
 assert.equal(c.orderDeliverySortKeyV1940(done),'2027-07-01T99:99');
 assert.doesNotMatch(c.orderDatesV1(done),/Levantamento combinado/);
});
test('mensagem, PDF do cliente e Caixa usam a mesma marcação sem mudar o dia de produção',async()=>{
 const o=order('E1'),{c,drawn,el,unchanged}=setup([o]);
 c.renderReceivablesOverviewV19223();
 assert.match(el.receivablesRowsV19223.innerHTML,/08\/01\/2027 · 09:45/);
 assert.match(c.orderMessage(o.id),/08\/01\/2027 · 09:45 · Local de ensaio/);
 assert.equal(await c.customerOrderPdf(o),1);
 assert.match(drawn.join(' '),/Levantamento combinado: 08\/01\/2027 · 09:45 Local: Local de ensaio/);
 assert.doesNotMatch(drawn.join(' '),/07\/01\/2027|Levantamento no atelier/);
 assert.match(drawn.join(' '),/Por pagar: 11,00/);unchanged();
});
test('valor incerto não produz lembretes de cobrança, instruções bancárias ou entrega automática',async()=>{
 for(const raw of [null,' ',false,-1,'abc']){
  const o=order('A',{paid:raw}),{c,drawn,el,warnings,unchanged}=setup([o]);
  assert.equal(c.orderReceiptDisplayV1(o,16).remaining,null);
  assert.equal(c.nextOrderControlV2(o,null,true),'');
  assert.doesNotMatch(c.orderMessage(o.id),/Valor a pagar|IBAN|MB WAY/);
  c.renderOrders();assert.doesNotMatch(el.ordersCards.innerHTML,/sendReadyPaymentWhatsApp/);
  c.sendReadyPaymentWhatsAppV20261013(o.id);assert.equal(warnings.length,1);
  await c.customerOrderPdf(o);
  assert.match(drawn.join(' '),/Pagamento por confirmar/);
  assert.doesNotMatch(drawn.join(' '),/MB-TESTE|IBAN-FICTÍCIO|Por pagar:/);unchanged();
 }
});
test('oferta válida não é pagamento e uma reserva sem linhas exige confirmação',()=>{
 const free=order('A',{paid:0,items:[{price:0,qty:1}]}),{c}=setup([free]);
 assert.equal(c.dashboardPaymentV1(free,0).label,'Sem valor a pagar');
 assert.equal(c.dashboardPaymentV1({...free,items:[]},0).label,'Pagamento por confirmar');
 assert.equal(c.orderReceiptDisplayV1(free,0).settled,false);
 assert.equal(c.orderReceiptDisplayV1(order('B',{paid:5.125}),16).remaining,10.87);
});
test('referência repetida não soma duas dívidas nem abre a primeira ficha',()=>{
 const rows=[order('REP'),order('REP'),order('A',{voidedAt:'2027-01-06'})],{c,el,unchanged}=setup(rows);
 c.renderOrders();
 assert.match(el.ordersCards.innerHTML,/Referência em falta ou repetida/);
 assert.doesNotMatch(el.ordersCards.innerHTML+el.ordersBody.innerHTML,/data-order-open|sendWhatsApp/);
 assert.match(el.ordersReadyDueShortcutV19164.textContent,/receber · 0/);
 const due=c.receivablesPositionV19223(rows,c.calcOrder);
 assert.equal(due.total,0);assert.equal(due.invalid,2);
 assert.equal(c.orderMessage('REP'),'');
 assert.equal(el.ordersHistoryCountV1882.textContent,'1');unchanged();
});
