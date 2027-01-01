'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const read=f=>fs.readFileSync(require.resolve('../'+f),'utf8'),html=read('index.html');
const range=(start,end)=>{
 const i=html.indexOf(start),j=html.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i,start);return html.slice(i,j);
};
const extract=name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
};
const declarations=('euro escapeHtml escapeAttr calcOrder catalogReplacesBoxV1 knownLineCostV20261202 quoteCalc '+
 'normalizePhone customerPhoneKey validCustomerPhone validCustomerEmail normText orderQueryV1 materialQueryV1 normalizeOrderSearchV1928 '+
 'receivablesPositionV19223 renderReceivablesOverviewV19223 orderFilterDateV1882 orderPageRowsV1928 setOrdersView orderStatusClass '+
 'orderDeliverySortKeyV1940 isOrderHistoryV1882 isOrderProduced renderOrders detailHistoryTableV1 showClientDetail clientCommunicationHistoryV171 '+
 'clientOrdersForCommunicationV172 clientRecordsV1 clientAmountV1 recordDateLabelPT renderClients').split(/\s+/).map(extract);
const shared=[...declarations,range('const clientLinksBeforeAutoV1=', 'function ensureClientsFromOrders()'),
 range('function orderPaymentPositionV19164(', 'function renderOrders(){'),
 range('const ORDER_TERMINAL_STATUSES_V1882=', 'function isOrderHistoryV1882('),
 read('client-links-v1.js'),read('client-history-v1.js')].join('\n');
const person={id:'CLI-01',name:'Inês Exemplo',phone:'900000001'};
const order=(id,change={})=>({id,clientId:person.id,client:person.name,contact:person.phone,status:'Pronta',
 paid:0,delivery:'2027-01-03',items:[{name:'Pinheiro',code:'P-1',price:12,qty:1,fragrance:'Lavanda'}],...change});
function setup(orders,quotes=[]){
 const db={clients:[person,{...person,id:'CLI-02',phone:'900000002'}],orders,quotes};
 const before=structuredClone(db);
 const el=Object.fromEntries(('ordersCards ordersBody orderSearch orderPaymentFilterV19164 ordersReadyDueShortcutV19164 '+
  'clientsSummary clientsSummaryNote clientsCards clientSearch clientOrderFilter clientsResultCount clientDetailBody clientDetailTitle '+
  'clientDetailDialog receivablesRowsV19223 receivablesTotalsV19223 receivablesNoteV19223 receivablesSearchV19223 receivablesGroupV19223')
  .split(' ').map(k=>[k,{value:'',options:[],style:{},setAttribute(){},querySelector(){},showModal(){this.open=true}}]));
 const ctx=vm.createContext({db,document:{getElementById:k=>el[k],querySelectorAll:()=>[]},
  ordersModeV1882:'active',ordersView:'cards',ordersFilterKeyV1928:'',ordersPageV1928:1,
  canDeleteTestOrder:()=>false,canDeleteOrder:()=>false,isQuarantinedProductClient:()=>false,productionReadyOnlyV1:()=>false});
 ctx.window=ctx;
 vm.runInContext(shared,ctx);
 return {ctx,el,unchanged:()=>assert.deepEqual(db,before)};
}
test('Encomendas e Quadro · procurar artigo e fragrância na mesma linha, incluindo uma seleção por unidades',()=>{
 const o=order('ENC-01',{contact:'+351 900 000 001',items:[
  {name:'Coração',qty:1,price:8,code:'C-1',directSaleOptionsV19158:{fragrance:'Limão'}},
  {name:'Pinheiro',qty:2,price:10,code:'P-2',fragrance:'descrição anterior',fragranceSelectionV1:[{name:'Maçã',qty:1},{name:'Figo & Lótus',qty:1}]},
  {type:'quote_extra',qty:1,price:3,name:'Extra fictício'}]});
 const {ctx,el,unchanged}=setup([o]);
 for(const q of ['ines  MACA P-2','limao coracao ENC-01','900000001','figo p-2 lotus']){
  assert.ok(ctx.orderQueryV1(q)(o));el.orderSearch.value=q;ctx.renderOrders();
  assert.match(el.ordersBody.innerHTML,/ENC-01/);assert.match(el.ordersCards.innerHTML,/ENC-01/);
 }
 for(const q of ['C-1 maçã','figo limao','pinheiro limao','figo maçã','anterior','ficticio','.*']){
  assert.equal(ctx.orderQueryV1(q)(o),false,q);
 }
 el.orderPaymentFilterV19164.value='paid';ctx.renderOrders();
 assert.doesNotMatch(el.ordersBody.innerHTML,/ENC-01/);
 unchanged();
});
test('Encomendas · manter o sinal de um pedido sem o adicionar às dívidas confirmadas',()=>{
 const o=order('WEB-01',{status:'Pedido',source:'online_store',total:24,paid:8.5});
 const {ctx,unchanged}=setup([o]);
 assert.equal(ctx.orderPaymentPositionV19164(o).due,15.5);
 assert.equal(ctx.orderPaymentMatchesV19164(o,'partial'),true);
 assert.equal(ctx.orderPaymentMatchesV19164(o,'due'),false);
 assert.equal(ctx.receivablesPositionV19223([o],ctx.calcOrder).total,0);
 assert.equal(ctx.clientRecordsV1().stats[0].due,0);unchanged();
});
test('Caixa, filtros e ficha · montantes duvidosos, cancelamentos e pedidos não aumentam o valor em falta',()=>{
 const rows=[order('ENT-1',{status:'Entregue',paid:3.244}),order('PR-2',{paid:5.125}),
  order('PED',{status:'Pedido'}),order('EX',{status:'Cancelada'}),order('AN',{voidedAt:'2026-12-30'}),
  order('VOU',{promoReconciliationPending:{newOrder:true}}),...[' ',null,undefined,-1,false,'erro'].map((paid,i)=>order('INV-'+i,{paid}))];
 const {ctx,el,unchanged}=setup(rows);
 const totals=ctx.receivablesPositionV19223(rows,ctx.calcOrder);
 assert.equal(totals.total,1563);assert.equal(totals.invalid,7);
 assert.deepEqual(rows.filter(o=>ctx.orderPaymentMatchesV19164(o,'due')).map(o=>o.id),['ENT-1','PR-2']);
 assert.equal(ctx.orderOverviewV1(rows[6]).action,'Verificar pagamento');
 el.orderPaymentFilterV19164.value='ready-due';ctx.renderOrders();
 assert.match(el.ordersReadyDueShortcutV19164.textContent,/1 · 6,87/);
 assert.doesNotMatch(el.ordersCards.innerHTML,/INV-|VOU/);
 el.receivablesSearchV19223.value='ines ENT-1';ctx.renderReceivablesOverviewV19223();
 assert.match(el.receivablesRowsV19223.innerHTML,/ENT-1/);assert.doesNotMatch(el.receivablesRowsV19223.innerHTML,/PR-2/);
 assert.match(el.receivablesNoteV19223.textContent,/8,76/);
 ctx.renderClients();ctx.showClientDetail(person.id);
 for(const id of ['clientsCards','clientDetailBody','clientsSummary'])assert.match(el[id].innerHTML,/15,63.*parcial/);
 assert.equal(el.clientsSummaryNote.hidden,false);unchanged();
});
test('Clientes · homónimos, contactos e referências antigas não misturam compras, saldos ou sinais',()=>{
 const unknown=order('SEM-REF',{contact:''}),linked=order('ENC-01',{paid:3,sourceQuoteId:'O-01'});
 const other=order('ENC-02',{clientId:'CLI-02',contact:'900000002',paid:10});
 const q={id:'O-01',client:person.name,clientId:person.id,contact:person.phone,depositPaid:3,status:'Convertido',items:linked.items};
 const {ctx,el,unchanged}=setup([unknown,linked,other],[q,{...q,id:'O-02',status:'Aceite',depositPaid:2}]);
 vm.runInContext("clientLinksBeforeAutoV1.set(db.orders[0],{previous:undefined,automatic:'CLI-01'})",ctx);
 const r=ctx.clientRecordsV1();assert.equal(r.unlinked,1);
 assert.equal(r.stats[0].paid,500);assert.equal(r.stats[0].due,900);assert.equal(r.stats[1].due,200);
 assert.equal(ctx.clientOrdersForCommunicationV172(person).length,1);
 el.clientSearch.value='ENC-01 ines';ctx.renderClients();ctx.showClientDetail(person.id);
 assert.equal(el.clientsResultCount.textContent,'1 cliente');
 assert.equal(el.clientDetailDialog.open,true);
 assert.match(el.clientDetailBody.innerHTML,/ENC-01/);
 assert.doesNotMatch(el.clientDetailBody.innerHTML,/ENC-02|SEM-REF/);unchanged();
});
test('Clientes · distinguir a entrega no cartão da data da encomenda na ficha',()=>{
 const {ctx,el,unchanged}=setup([order('DATAS',{created:'2026-12-29'})]);
 ctx.renderClients();ctx.showClientDetail(person.id);
 assert.match(el.clientsCards.innerHTML,/Entrega da última encomenda · 03\/01\/2027/);
 assert.match(el.clientDetailBody.innerHTML,/Última encomenda<\/span><strong>29\/12\/2026/);
 assert.equal(ctx.recordDateLabelPT(''),'—');
 unchanged();
});
test('Clientes · sem valor confirmado o saldo não é zero',()=>{
 const {ctx,el,unchanged}=setup([order('INC',{paid:null})]);
 ctx.renderClients();ctx.showClientDetail(person.id);
 assert.match(el.clientDetailBody.innerHTML,/Por receber<\/span><strong>A confirmar/);
 assert.match(el.clientsSummary.innerHTML,/Por receber<\/span><strong>A confirmar/);
 unchanged();
});
test('Extratos · uma referência atribuída automaticamente pelo nome não autoriza incluir a encomenda',()=>{
 const row=order('SEM-REF',{contact:''}),linked=order('SEGURA',{paid:3});
 const {ctx,unchanged}=setup([row,linked]);
 vm.runInContext("clientLinksBeforeAutoV1.set(db.orders[0],{previous:undefined,automatic:'CLI-01'})",ctx);
 const code=read('client-statement.js');
 const dir=vm.runInContext(code.slice(code.indexOf(' const clean='),code.indexOf(' function snapshot('))+'\ndirectory()',ctx);
 assert.equal(dir.resolve(row),null);assert.equal(dir.resolve(linked),person);unchanged();
});
test('Fichas · cada valor mantém a coluna correspondente e o estado vazio ocupa a tabela',()=>{
 const {ctx}=setup([]);
 const columns=['Data','Nota "extra"'];
 const row=ctx.detailHistoryTableV1('Ensaios & notas',columns,[[0,'<teste> & "texto"']]);
 assert.match(row,/aria-label="Ensaios &amp; notas"/);
 assert.match(row,/<th scope="col" role="columnheader">Nota &quot;extra&quot;<\/th>/);
 assert.match(row,/data-label="Data"><span>0<\/span>/);
 assert.match(row,/data-label="Nota &quot;extra&quot;"><span>&lt;teste&gt; &amp; &quot;texto&quot;<\/span>/);
 const empty=ctx.detailHistoryTableV1('Histórico',columns,[],'Sem <registos>');
 assert.match(empty,/colspan="2" class="empty">Sem &lt;registos&gt;<\/td>/);
 assert.doesNotMatch(empty,/data-label/);
});
test('Comunicações · a ficha conserva a ordem dos 30 contactos mais recentes e o texto original',()=>{
 const {ctx}=setup([]);
 const communications=Array.from({length:31},(_,i)=>({message:'Nota <'+i+'> & resposta'}));
 const before=structuredClone(communications);
 const result=ctx.clientCommunicationHistoryV171({communications});
 assert.equal((result.match(/data-label="Registo"/g)||[]).length,30);
 assert.match(result,/Nota &lt;0&gt; &amp; resposta.*Nota &lt;29&gt; &amp; resposta/);
 assert.doesNotMatch(result,/Nota &lt;30&gt;/);
 assert.deepEqual(communications,before);
});
