'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
function extract(name){
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}
const helpers=('normalizePhone customerPhoneKey validCustomerPhone validCustomerEmail calcOrder catalogReplacesBoxV1 '+
 'knownLineCostV20261202 receivablesPositionV19223 orderPaymentPositionV19164 orderPaymentMatchesV19164 orderDeliverySortKeyV1940').split(' ').map(extract).join('\n');
const person={id:'CLI-A',name:'Ana Exemplo',phone:'900000001'};
const other={id:'CLI-B',name:'Eva Exemplo',phone:'900000002'};
const order=(id,change={})=>({id,clientId:person.id,client:person.name,contact:person.phone,status:'Entregue',
 created:'2027-01-03',delivery:'2027-01-25',paid:2,items:[{name:'Peça fictícia',qty:1,price:8,fragrance:'Figo'}],...change});
function init(orders){
 const db={clients:[person,other],orders},before=structuredClone(db),drawn=[];
 const ctx=vm.createContext({db,escapeHtml:v=>String(v),euro:v=>v.toFixed(2)+' €',todayISO:()=>'2027-01-03',
  isQuarantinedProductClient:()=>false,document:{createElement:()=>({
   getContext:()=>({fillText:t=>drawn.push(t),fillRect(){}}),toBlob:done=>done({})})},
  drawArtEssenciaHeader:()=>{},jpegBlobsToPDF:pages=>pages.length});
 ctx.window=ctx;
 vm.runInContext([helpers,source('daily-cash-v1.js'),source('order-pickup-notice-v1.js'),source('client-links-v1.js'),source('client-history-v1.js')].join('\n'),ctx);
 ctx.module={exports:{}};
 vm.runInContext(source('dashboard-clients-v1.js'),ctx);
 const panel=ctx.module.exports;
 // Isolar as funções de consulta e geração do documento, sem abrir nem enviar um extrato.
 const js=source('client-statement.js'),end=js.indexOf(" document.addEventListener('click',event=>{");
 assert.ok(end>0);
 vm.runInContext(js.slice(0,end)+'globalThis.statement={snapshot,lines,pdf};})();',ctx);
 const history=()=>ctx.aeClientHistoryV1(orders);
 const row=()=>panel.snapshot(db).rows[0];
 return {ctx,panel,drawn,history,row,statement:ctx.statement,unchanged:()=>assert.deepEqual(db,before)};
}

test('Ficha e extrato coincidem com a Caixa nos cêntimos e não somam o sinal de um pedido',()=>{
 const rows=[order('ENT-1',{paid:3.244}),order('PR-2',{status:'Pronta',paid:5.125}),
  order('PED',{status:'Pedido',paid:3}),order('CAN',{status:'Cancelada'}),order('AN',{voidedAt:'2027-01-10'}),
  order('PG',{status:'Confirmada',paid:8}),order('PRO',{status:'Em produção',paid:0})];
 const {ctx,row,statement,unchanged}=init(rows);
 const report=ctx.receivablesPositionV19223(rows,ctx.calcOrder);
 const expected=rows.filter(o=>ctx.orderPaymentMatchesV19164(o,'due')).map(o=>o.id);
 assert.deepEqual(expected,['ENT-1','PR-2','PRO']);
 assert.equal(ctx.orderPaymentPositionV19164(rows[2]).kind,'partial');
 const snapshot=statement.snapshot(person.id,null,false),profile=row();
 assert.deepEqual(Array.from(snapshot.rows,r=>r.ref),expected);
 assert.equal(report.total,1563);assert.equal(profile.due,report.total);
 assert.equal(snapshot.totals.due,report.total);assert.equal(profile.paid,1637);
 assert.equal(statement.snapshot(null,'PR-2',true).totals.due,476);
 unchanged();
});

test('Uma promoção por confirmar conserva a linha sem inflacionar entregas, compras, saldos ou fragrâncias',()=>{
 const orders=[order('ENT'),order('PRV',{delivery:'2027-02-01',promoReconciliationPending:{newOrder:true}}),
  order('PRV-2',{status:'Pronta',promoReconciliationPending:{newOrder:true}})];
 const {panel,row,statement,unchanged}=init(orders);
 const profile=row();
 assert.deepEqual([profile.delivered,profile.active,profile.recurring,profile.spent,profile.paid,profile.due,profile.partial],
  [1,0,false,800,200,600,true]);
 assert.equal(profile.last,'2027-01-25');assert.equal(profile.scents[0].qty,1);
 assert.equal(profile.items.length,3);assert.match(panel.payments(profile),/Por confirmar/);
 assert.throws(()=>statement.snapshot(person.id,null,false),/por validar/);
 unchanged();
});

test('Uma oferta sem cobrança mantém os totais nulos em euros sem se apresentar como pagamento recebido',()=>{
 const gift=order('OFERTA',{paid:0,items:[{qty:1,price:0}]});
 const {ctx,row,panel,statement,unchanged}=init([gift]);
 assert.equal(ctx.orderPaymentPositionV19164(gift).kind,'unknown');
 const r=row();
 assert.equal(r.due,0);assert.equal(r.partial,false);
 assert.equal(r.items[0].total,0);
 assert.match(panel.payments(r),/Sem valor a pagar/);assert.doesNotMatch(panel.payments(r),/>Pago</);
 assert.equal(statement.snapshot(person.id,null,false).rows.length,0);
 unchanged();
});

test('Referência duplicada já paga, anulada ou noutro cliente também bloqueia o extrato',()=>{
 for(const second of [order('E',{paid:8}),order(' E ',{status:'Cancelada'}),
  order('E',{clientId:other.id,client:other.name,contact:other.phone}),order('OUTRA',{_rid:'origem'})]){
  const {history,statement,unchanged}=init([order('E',{_rid:'origem'}),second]);
  assert.throws(()=>statement.snapshot(person.id,null,false),/referências/);
  assert.throws(()=>statement.snapshot(null,'E',false),/referências|único titular/);
  const r=history();
  assert.equal(r.due,0);assert.equal(r.paid,0);assert.equal(r.delivered,0);
  assert.ok(r.issues.some(x=>x.includes('repetida')));
  unchanged();
 }
});

test('O extrato não confunde uma anulação em nome de terceiro com uma dívida ao titular',()=>{
 const {statement,unchanged}=init([order('E'),order('A',{status:'Cancelada',contact:other.phone})]);
 const snapshot=statement.snapshot(person.id,null,false);
 assert.equal(snapshot.conflict,false);assert.equal(snapshot.totals.due,600);
 unchanged();
});

test('Texto, PDF e histórico apresentam entrega efetiva em Lisboa e levantamento agendado, sem reordenar pagamentos',async()=>{
 const pickupNoticeV1={state:'agendado',date:'2027-08-03',time:'10:00',place:'Loja de teste'};
 const orders=[order('ENT',{deliveredAt:'2027-07-31T23:15:00Z',pickupNoticeV1}),
  order('PR',{status:'Pronta',pickupNoticeV1}),order('SEM',{delivery:'2027-02-30'})];
 const {history,statement,drawn,unchanged}=init(orders);
 const r=history(),snapshot=statement.snapshot(person.id,null,false);
 assert.equal(r.last,'2027-08-01');
 assert.deepEqual(Array.from(r.items,x=>x.date),['2027-08-03','2027-08-01','2027-01-03']);
 assert.equal(snapshot.rows[0].day,'25/01/2027');
 const text=statement.lines(snapshot,[]);
 assert.match(text,/ENT · 01\/08\/2027/);assert.match(text,/PR · 03\/08\/2027/);
 assert.match(text,/SEM · 03\/01\/2027/);assert.doesNotMatch(text,/30\/02\/2027|25\/01\/2027/);
 assert.equal(await statement.pdf(snapshot,[]),1);
 for(const d of ['01/08/2027','03/08/2027','03/01/2027'])assert.ok(drawn.includes(d));
 assert.ok(!drawn.includes('30/02/2027'));
 unchanged();
});

test('Sem preço válido a consulta não apresenta uma compra de zero nem permite um extrato parcial',()=>{
 for(const change of [{items:[{qty:1,price:''}]},{source:'online_store',total:null},{items:[{qty:1,price:-2}]}]){
  const {row,panel,statement,unchanged}=init([order('INC',change)]);
  const r=row();
  assert.equal(r.items[0].total,null);
  assert.equal(r.partial,true);
  assert.match(panel.card(r,0),/Compras<\/small>A confirmar/);
  assert.throws(()=>statement.snapshot(person.id,null,false),/por validar/);
  unchanged();
 }
});

test('A janela do extrato abre pelas duas entradas sem marcação, calendário ou painel auxiliar',()=>{
 for(const id of ['statementOrder','statementClient']){
  const rows=[order('ENT'),order('PR',{status:'Pronta',paid:3}),order('PED',{status:'Pedido'})];
  const {ctx,unchanged}=init(rows);
  vm.runInContext('delete globalThis.ArtEssenciaOrderPickupNotice;delete globalThis.aeClientHistoryV1;delete globalThis.aeDailyCashV1',ctx);
  let click,dialog;
  const elements=[];
  ctx.document={
   getElementById:()=>null,
   addEventListener:(event,fn)=>{if(event==='click')click=fn},
   body:{append:node=>{dialog=node}},
   createElement:tag=>{
    const node={tag,style:{},textContent:'',classList:{add(){}},addEventListener(){},setAttribute(){},
     showModal(){this.open=true},append(){},replaceChildren(){}};
    elements.push(node);return node;
   }
  };
  ctx.navigator={};ctx.toast=text=>assert.fail(text);
  vm.runInContext(source('client-statement.js'),ctx);
  click({target:{closest:()=>({dataset:{[id]:id==='statementOrder'?'ENT':person.id}})}});
  assert.equal(dialog.open,true);
  const preview=elements.find(node=>node.textContent.includes('Saldo pendente 11.00 €'));
  assert.ok(preview);assert.match(preview.textContent,/PR · 25\/01\/2027/);
  assert.doesNotMatch(preview.textContent,/PED/);
  const only=elements.find(node=>node.type==='checkbox');
  only.checked=true;only.onchange();
  assert.match(preview.textContent,/Saldo pendente 6.00 €/);
  assert.doesNotMatch(preview.textContent,/PR ·/);
  unchanged();
 }
});

test('Só um levantamento elegível e com data e hora válidas substitui a entrega prevista',()=>{
 const pickupNoticeV1={state:'agendado',date:'2027-01-28',time:'15:45'};
 for(const change of [{},{deliveryMethod:'local_delivery'},{voidedAt:'2027-01-21'},
  {pickupNoticeV1:{...pickupNoticeV1,date:'2027-02-31'}},{pickupNoticeV1:{...pickupNoticeV1,time:'24:00'}}]){
  const o=order('P',{status:'Pronta',pickupNoticeV1,...change});
  const {ctx,history,unchanged}=init([o]);
  assert.equal(history().items[0].date,ctx.orderDeliverySortKeyV1940(o).slice(0,10));
  vm.runInContext('delete globalThis.ArtEssenciaOrderPickupNotice',ctx);
  assert.equal(history().items[0].date,'2027-01-25');
  unchanged();
 }
});
