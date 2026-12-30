'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const api=require('../order-pickup-notice-v1.js');
const read=name=>fs.readFileSync(require.resolve('../'+name),'utf8');
const today='2026-07-01';
const ready=(id,date=today,time='08:30')=>({id,status:'Pronta',delivery:'2026-06-29',deliveryTime:'11:00',
 items:[{qty:1,price:8}],pickupNoticeV1:{state:'agendado',date,time}});
const ids=rows=>Array.from(rows,x=>x.id);

function element(tag){
 return {tag,style:{},dataset:{},children:[],classList:{toggle(){}},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
  addEventListener(name,fn){this[name]=fn},setAttribute(){},removeAttribute(){},querySelector(){return null}};
}
function agenda(rows){
 const opened=[],root=element('section'),window={ArtEssenciaOrderPickupNotice:api};
 vm.runInNewContext(read('order-pickup-notice-ui-v1.js'),{window,document:{createElement:element}});
 window.ArtEssenciaOrderPickupNoticeUI.renderAgenda(root,rows,today,(id,o)=>opened.push([id,o]));
 const buttons=root.children.filter(x=>x.tag==='details').flatMap(x=>x.children.filter(c=>c.tag==='button'));
 return {buttons,opened};
}

test('Levantamentos · mantém horários antigos sem local e omite datas fictícias ou já desmarcadas',()=>{
 const rows=[ready('A'),ready('B','2026-02-29'),ready('C',today,'24:10'),ready('D'),ready('E')];
 rows[3].pickupNoticeV1.state='aguardar_resposta';
 rows[4].pickupNoticeV1.state='por_combinar';
 const before=structuredClone(rows),groups=api.agenda(rows,today);
 assert.deepEqual(ids(groups.today),['A']);
 assert.deepEqual(ids(groups.awaiting),['D']);
 assert.deepEqual(ids(groups.unplanned),['B','C','E']);
 const {buttons}=agenda(rows);
 assert.match(buttons[0].textContent,/01\/07\/2026 · 08:30 · Local por combinar/);
 for(const button of buttons.slice(1))assert.doesNotMatch(button.textContent,/2026|:/);
 assert.deepEqual(rows,before);
});

test('Levantamentos · uma referência repetida até numa encomenda encerrada bloqueia a abertura',()=>{
 const a=ready('A'),b={...ready('A'),status:'Entregue'};
 const {buttons,opened}=agenda([b,a]);
 assert.equal(buttons.length,1);assert.equal(buttons[0].disabled,true);
 assert.match(buttons[0].textContent,/Referência repetida/);
 buttons[0].click?.();assert.deepEqual(opened,[]);
 assert.deepEqual(agenda([ready(' ')]).buttons,[]);
});

test('Levantamentos · revalida a ficha antes de navegar e mantém o identificador original',()=>{
 for(const change of [r=>r.push(ready(7)),r=>r[0]=ready(7),r=>r[0].status='Entregue',r=>r[0].deliveryMethod='local_delivery']){
  const rows=[ready(7)],{buttons,opened}=agenda(rows);
  change(rows);buttons[0].click();assert.deepEqual(opened,[]);
 }
 const item=ready(7),{buttons,opened}=agenda([item]);
 buttons[0].click();assert.deepEqual(opened,[[7,item]]);
});

test('Levantamentos · as duas agendas usam o dia de Lisboa e recusam uma cópia entretanto substituída',()=>{
 const html=read('index.html');
 const extract=name=>{
  const start=html.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  return html.slice(start,html.indexOf('\n}',start)+2);
 };
 class Clock extends Date{constructor(...v){super(...(v.length?v:['2026-06-30T23:15:00Z']))}}
 const db={orders:[ready('A')]},opened=[],alerts=[],window={ArtEssenciaOrderPickupNotice:api};
 const nodes={pickupAgendaDashboardV1:element(),pickupAgendaOrdersV1:element()};
 const document={createElement:element,getElementById:id=>nodes[id]};
 const ctx={window,document,Date:Clock,db,showOrder:id=>opened.push(id),toast:t=>alerts.push(t),todayISO:()=>'2026-06-30'};
 vm.runInNewContext([read('order-pickup-notice-ui-v1.js'),extract('dashboardUniqueOrderV1'),
  extract('productionLisbonTodayV1'),extract('renderPickupAgendaV1'),'renderPickupAgendaV1()'].join('\n'),ctx);
 const sections=Object.values(nodes).map(n=>n.children.find(x=>x.tag==='details'));
 for(const details of sections)assert.match(details.children[0].textContent,/Levantamentos de hoje/);
 sections[0].children[1].click();assert.deepEqual(opened,['A']);
 db.orders=[ready('A')];
 sections[1].children[1].click();
 assert.deepEqual(opened,['A']);assert.equal(alerts.length,1);
});

function dashboard(orders,instant='2026-06-30T23:15:00Z'){
 let source,day;
 class Clock extends Date{constructor(...v){super(...(v.length?v:[instant]))}}
 const card=element(),list=element(),box=element(),tag=element(),open=element();
 list.closest=()=>card;card.querySelector=()=>element();
 box.querySelector=key=>key==='button'?open:key==='.ae-next-tag'?tag:element();
 const document={createElement:element,getElementById:id=>({dashboardTodayList:list,aeNextDeadline:box})[id]};
 const window={ArtEssenciaOrderPickupNotice:api,aeMountWeekV1(anchor,read,date){source=read;day=date()}};
 vm.runInNewContext(read('dashboard-delivery-focus-v19165.js'),{
  db:{orders},document,Date:Clock,window,calcOrder:()=>({total:8}),
  dashboardProductionPendingV1:o=>o.status==='Confirmada'&&o.items.some(x=>x.qty),
  dashboardPaymentV1:()=>({label:'Pagamento OK',due:0})});
 return {rows:source(true),day,html:list.innerHTML,open,tag};
}

test('Hoje · em Lisboa, o levantamento válido prevalece e a hora desempata sem mover a data de produção',()=>{
 const orders=[{...ready('A'),pickupNoticeV1:null,delivery:today,deliveryTime:'16:00'},
  ready('Z'),{...ready('B',today,'09:00'),delivery:''},ready('N','2026-07-02'),
  {...ready('C'),pickupNoticeV1:null,delivery:today,deliveryTime:'inválida'}];
 const before=structuredClone(orders),{rows,day,html,open,tag}=dashboard(orders);
 assert.equal(day,today);assert.equal(open.dataset.dashboardOrder,'Z');
 assert.match(tag.textContent,/08:30/);assert.match(html,/01\/07\/2026 · 08:30/);
 assert.deepEqual(Array.from(rows,r=>r.o.id),['Z','B','A','C','N']);
 assert.deepEqual(Array.from(rows,r=>r.bucket),['today','today','today','today','tomorrow']);
 assert.equal(rows[0].o,orders[1]);assert.equal(rows[0].scheduled,true);
 assert.deepEqual(orders,before);
});

test('Hoje · preserva o prazo original em entregas locais e descarta datas ou horas impossíveis',()=>{
 const rows=[{...ready('A'),deliveryMethod:'local_delivery'},ready('B','2026-02-31'),
  ready('C',today,'25:00'),{...ready('D','2026-02-31'),delivery:'2026-02-30'}];
 const ui=dashboard(rows);
 assert.equal(ui.rows.find(x=>x.o.id==='D').bucket,'missing');
 assert.doesNotMatch(ui.html,/data-dashboard-order="D"/);
 for(const row of ui.rows.filter(x=>x.o.id!=='D')){
  assert.equal(row.date,'2026-06-29');assert.equal(row.time,'11:00');assert.equal(row.scheduled,false);
 }
});

test('Hoje · exclui vendas diretas e entregas concluídas e impede produção com referência ou voucher pendente',()=>{
 const rows=[{...ready('VD'),source:'direct_sale'},{...ready('E'),deliveredAt:'2026-06-30'},
  {...ready('V'),status:'Confirmada',promoReconciliationPending:{newOrder:true}},
  {...ready('D'),status:'Confirmada'},{...ready('D'),status:'Cancelada'},
  {...ready('F'),status:'Confirmada',items:{}}];
 const ui=dashboard(rows);
 assert.deepEqual(Array.from(ui.rows,r=>r.o.id),['D','F','V']);
 assert.ok(ui.rows.every(r=>!r.productionAllowed));
 assert.match(ui.html,/Saldo por confirmar/);assert.match(ui.html,/Voucher por confirmar/);
 assert.doesNotMatch(ui.html,/data-dashboard-order="D"|data-dashboard-production/);
 assert.equal(agenda(rows).buttons.length,0);
});
