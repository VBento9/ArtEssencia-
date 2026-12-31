'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
for(const id of ['orderSearch','orderFilter','orderDateFromV1882','orderDateToV1882','ordersClearFiltersV1915','ordersResultsV1915'])assert.ok(html.includes('id="'+id+'"'), 'Missing '+id);
assert.match(html,/function clearOrderFiltersV1915\(\)\{/);
assert.match(html,/if\(clearBtn\)clearBtn.disabled=!filtersActive/);
assert.match(html,/function renderOrders\(\)/);
assert.match(html,/function setStatus\(/);
assert.match(html,/function showOrder\(/);
assert.match(html,/function orderAttentionLabelV1915\(o\)/);
assert.match(html,/Pronta · pagamento pendente/);
assert.match(html,/order-attention-v1915/);

const vm=require('node:vm');
function part(first,next='\nfunction '){
 const start=html.indexOf(first),end=html.indexOf(next,start+first.length);
 assert.ok(start>=0&&end>start,'Missing source for '+first);
 return html.slice(start,end);
}
// Use the deployed query, date, payment and rendering code. Only the DOM is simulated.
const fields={
 orderSearch:{value:''},orderFilter:{value:'',options:[]},ordersSortV1916:{value:'recent'},
 orderDateFromV1882:{value:''},orderDateToV1882:{value:''},ordersResultsV1915:{},
 ordersClearFiltersV1915:{},ordersCards:{style:{}}
};
const context={
 document:{getElementById:id=>fields[id]||null,querySelectorAll:()=>[]},
 window:{matchMedia:()=>({matches:false})},
 db:{orders:[
  {id:'A"1',status:'Pedido',created:'2028-02-29',delivery:'2028-03-05',client:'Mónica'},
  {id:'B',status:'Pronta',created:'2028-03-04',delivery:'2028-03-06',paid:10,items:[{qty:1,price:30,cost:8}]},
  {id:'C',status:'Entregue',created:'2028-02-29'},
  {id:'D',status:'Pedido',source:'direct_sale',created:'2028-02-29'}
 ]}
};
vm.runInNewContext([
 part('function euro('),part('function escapeHtml('),part('function escapeAttr('),
 part('function orderQueryV1('),part('function knownLineCostV20261202('),
 part('function calcOrder('),part('function isOrderProduced('),
 part('function canDeleteOrder('),part('function canDeleteTestOrder('),
 part('let ordersView=window.matchMedia(', "\ndocument.addEventListener('catalogInboxUpdated'")
].join('\n'),context);
function checkResult(expected,disabled){
 context.renderOrders();
 assert.equal(fields.ordersResultsV1915.textContent,expected);
 assert.equal(fields.ordersClearFiltersV1915.disabled,disabled);
}
checkResult('2 de 2 encomendas',true);
// A quote in the reference must remain escaped and outside the inline handler.
assert.ok(fields.ordersCards.innerHTML.includes('data-ref="A&quot;1" onclick="viewOrderProductionV1915(this.dataset.ref)">Ver produção</button>'));
fields.orderDateFromV1882.value='2028-03-01';
fields.orderDateToV1882.value='2028-02-29';
checkResult('A data inicial é posterior à data final.',false);
assert.match(fields.ordersCards.innerHTML,/Sem resultados para estes filtros/);
fields.orderDateFromV1882.value='2028-02-29';
checkResult('1 de 2 encomendas · filtros ativos · data do pedido',false);
fields.ordersSortV1916.value='due';
checkResult('0 de 2 encomendas · filtros ativos · entrega \/ levantamento',false);
fields.orderDateToV1882.value='2028-03-05';
checkResult('1 de 2 encomendas · filtros ativos · entrega \/ levantamento',false);
context.clearOrderFiltersV1915();
assert.equal(fields.ordersResultsV1915.textContent,'2 de 2 encomendas');
assert.equal(fields.ordersClearFiltersV1915.disabled,true);
fields.orderSearch.value='monica';
checkResult('1 de 2 encomendas · filtros ativos',false);

assert.equal(context.orderAttentionLabelV1915({status:'Pedido'}),'Por confirmar');
assert.equal(context.orderAttentionLabelV1915({status:'Em produção'}),'Em produção');
assert.equal(context.orderAttentionLabelV1915({status:'Pronta',items:[{qty:1,price:30,cost:8}],total:30,paid:10}),'Pronta · pagamento pendente');
assert.equal(context.orderAttentionLabelV1915({status:'Pronta',items:[{qty:1,price:30,cost:8}],total:30,paid:30}),'Pronta para entrega');
assert.equal(context.orderAttentionLabelV1915({status:'Entregue'}),'');
assert.match(html,/function viewOrderProductionV1915\(id\)/);
assert.match(html,/go\('production'\)/);
assert.match(html,/Ver produção/);
assert.match(html,/id="orderProductionContextV1915"/);
assert.match(html,/id="orderProductionMessageV1915"/);
assert.match(html,/Voltar às encomendas/);
assert.match(html,/A agenda pode incluir outras encomendas da mesma data/);
// Exercise the real navigation functions: invalid deliveries must leave the agenda on its current day.
const agendaSource=html.slice(html.indexOf('function viewOrderProductionV1915('),html.indexOf('function clearOrderFiltersV1915('));
const order={id:'A',delivery:''};
const prodDate={value:''};
const agendaContext={hidden:true};
let renders=0;
const agenda={db:{orders:[order]},prodDate,productionListOriginV1915:null,window:{scrollY:0},
 document:{getElementById:id=>id==='orderProductionContextV1915'?agendaContext:null,querySelector:()=>null},
 go:page=>assert.equal(page,'production'),renderProduction:()=>{renders++}};
vm.runInNewContext(part('function dashboardUniqueOrderV1(')+'\n'+agendaSource,agenda);
for(const [delivery,expected] of [['2028-02-29','2028-02-29'],['2026-02-29','2026-10-01'],['','2026-10-01']]){
 order.delivery=delivery;prodDate.value='2026-10-01';renders=0;agendaContext.hidden=true;
 agenda.viewOrderProductionV1915(order.id);
 assert.equal(prodDate.value,expected);
 assert.equal(renders,1);
 assert.equal(agendaContext.hidden,false);
}
console.log('Orders filters and read-only attention labels structural checks passed');
