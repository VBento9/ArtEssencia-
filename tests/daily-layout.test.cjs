'use strict';
// Interface real e dados fictícios em memória. Não são carregados recursos externos.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html=source('index.html');
async function screen(t,id){
 const start=html.indexOf('<section id="'+id+'" class="screen');
 const end=html.indexOf('\n  </section>',start);
 assert.ok(start>=0&&end>start);
 const dom=new JSDOM('<div class="app">'+html.slice(start,end)+'</section></div>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 await new Promise(resolve=>dom.window.addEventListener('load',resolve,{once:true}));
 const w=dom.window,$=s=>w.document.querySelector(s),all=s=>[...w.document.querySelectorAll(s)];
 return {w,$,all};
}
test('Hoje, avisos e atalhos precedem os filtros mensais sem perder ações nem datas',async t=>{
 const {w,$,all}=await screen(t,'dashboard');
 const buttons=all('.dashboard-action'),month=$('#dashMonth'),year=$('#dashYear'),update=$('.dashboard-update');
 const read=$('#dashboardReadV1'),was=read?.outerHTML;
 month.value='6';year.value='2098';
 let called=0;update.addEventListener('click',()=>called++);
 w.eval(source('dashboard-compact-ui.js'));
 const before=(a,b)=>assert.ok(a.compareDocumentPosition(b)&w.Node.DOCUMENT_POSITION_FOLLOWING);
 if(read){assert.equal(read.outerHTML,was);before(read,$('#dashboardDaily'));assert.ok(!read.closest('[hidden]'))}
 before($('#dashboardDaily'),$('.dashboard-actions'));
 before($('.dashboard-actions'),month);before(month,$('#kpis'));
 assert.equal(buttons.length,10);assert.ok(buttons.every((b,i)=>b===all('.dashboard-action')[i]&&!b.closest('[hidden]')));
 assert.equal($('#dashYear').value,'2098');assert.equal($('#dashMonth').value,'6');
 assert.ok(!month.closest('[hidden]'));assert.ok(!year.closest('[hidden]'));
 $('.dashboard-update').click();assert.equal(called,1);
});
for(const id of ['orders','dashboard'])test(id+' · a agenda vazia fica numa linha e volta a mostrar tarefas e ações',async t=>{
 const {w,$}=await screen(t,id);
 w.eval(source('order-pickup-notice-v1.js'));w.eval(source('order-pickup-notice-ui-v1.js'));
 const container=$('#pickupAgenda'+(id==='orders'?'Orders':'Dashboard')+'V1'),opened=[];
 const day='2098-01-03',order=Object.freeze({id:'ENSAIO',client:'Pessoa de ensaio',status:'Pronta'});
 const render=rows=>w.ArtEssenciaOrderPickupNoticeUI.renderAgenda(container,rows,day,v=>opened.push(v),{compact:id==='dashboard'});
 render([]);assert.equal(container.childElementCount,1);assert.match(container.textContent,/Sem levantamentos/);
 const confirmed=w.ArtEssenciaOrderPickupNotice.record(order,'appointment_confirmed',{place:'Atelier',date:day,time:'14:00'},'2098-01-01T10:00:00Z');
 const rows=[{...order,pickupNoticeV1:confirmed},{...order,id:'OUTRA'}];
 const original=JSON.stringify(rows);
 render(rows);assert.equal(container.querySelectorAll('details').length,2);
 assert.ok(container.querySelector('details').open);assert.match(container.textContent,/03\/01\/2098 · 14:00/);
 container.querySelector('button').click();assert.deepEqual(opened,['ENSAIO']);
 assert.equal(JSON.stringify(rows),original);
 render([]);assert.equal(container.querySelectorAll('button').length,0);
 if(id==='orders')for(const q of ['#orderSearch','#orderDateFromV1882','#orderDateToV1882','#orderPaymentFilterV19164','#orderDeliveryFilter'])assert.ok($(q));
});
test('A data de entrega é identificada, os controlos e as seis vistas são preservados',async t=>{
 const {w,$,all}=await screen(t,'production');
 const date=$('#prodDate'),actions=all('.prod-head button'),handlers=actions.map(b=>b.getAttribute('onclick'));
 date.value='2098-01-01';w.eval(source('production-compact-ui.js'));
 assert.equal($('#prodDate'),date);assert.equal(date.value,'2098-01-01');
 assert.match($('label[for="prodDate"]').textContent,/Ver por data de entrega/);
 $('#production').classList.add('active');
 $('.app').insertAdjacentHTML('afterbegin','<div class="page-heading"></div>');
 w.eval(source('module-search-shortcut.js'));
 assert.match($('#aeModuleSearch').textContent,/data de entrega/i);
 assert.equal($('#aeModuleSearch').getAttribute('aria-controls'),date.id);
 assert.match(w.document.getElementById(date.getAttribute('aria-describedby')).textContent,/data real de produção/);
 assert.deepEqual(all('.prod-head button').map(b=>b.getAttribute('onclick')),handlers);
 assert.equal(all('#aeProductionTabs button').length,6);
 all('#aeProductionTabs button')[2].click();assert.ok(!$('#productionRecipe').closest('[hidden]'));
});
test('Os cartões de Stock abrangem a largura mínima da tabela e mantêm a linha de ações',()=>{
 const stock=source('stock-compact-ui.css'),visual=source('backoffice-visual.css');
 const width=stock.match(/\.stock-list-card \.stock-table\{width:100%;min-width:(\d+)px/)[1];
 assert.ok(stock.includes('@container (max-width: '+width+'px)'));
 assert.ok(stock.includes('@container (min-width:480px) and (max-width:'+width+'px)'));
 assert.match(stock,/\.stock-table td:last-child,[\s\S]*?grid-column:1\/-1/);
 assert.match(visual,/\.stock-table \.stock-actions \.btn\s*\{[^}]*min-height:44px/);
});

test('Dashboard · prazos primeiro, atalho do Planeamento e avisos preservados fora dos passos iniciais',async t=>{
 const {w,$,all}=await screen(t,'dashboard');
 const guide=$('.ae-ux-daily-guide'),shortcut=w.document.createElement('button');
 shortcut.id='aeTaskDashboardShortcutV19165';guide.after(shortcut);
 const setup=$('#setupNotice'),links=all('#setupNotice button');
 setup.insertAdjacentHTML('beforeend','<div class="backupwarn">Aviso antigo</div>');
 w.eval(source('dashboard-compact-ui.js'));
 const today=$('.dashboard-today-card');
 assert.equal($('#dashboardReadV1').nextElementSibling,today);
 assert.ok(today.compareDocumentPosition($('#dashboardDaily'))&w.Node.DOCUMENT_POSITION_FOLLOWING);
 assert.equal(guide.nextElementSibling,shortcut);assert.ok(!shortcut.closest('[hidden]'));
 const help=$('#setupNotice details');
 assert.ok(help&&!help.open);
 setup.insertAdjacentHTML('beforeend','<div class="backupwarn">Aviso novo</div>');
 assert.equal(all('#setupNotice > .backupwarn').length,2);
 help.open=true;assert.equal(links.length,3);assert.ok(links.every(link=>help.contains(link)));
});
test('Dashboard · os separadores funcionam com o resumo e o botão de contas a receber reais',async t=>{
 const {w,$,all}=await screen(t,'dashboard');
 const target=$('#receivablesBody').closest('.tablewrap'),button=target.previousElementSibling,note=button.previousElementSibling;
 let opened=0;button.addEventListener('click',()=>opened++);
 w.eval(source('dashboard-compact-ui.js'));
 const tabs=all('#aeDashCompact [role=tab]');
 assert.equal(tabs.length,3);assert.ok(target.hidden&&button.hidden&&note.hidden);
 tabs[0].focus();tabs[0].dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
 assert.equal(w.document.activeElement,tabs[1]);assert.ok(!target.hidden&&!button.hidden&&!note.hidden);
 button.click();assert.equal(opened,1);
 tabs[2].click();assert.ok(target.hidden&&button.hidden&&note.hidden);
 assert.ok(!$('#quotePipelineBody').closest('[hidden]'));
 const chart=$('#trendChart');assert.ok(chart.closest('[hidden]'));
 $('.ae-dash-analysis-toggle').click();assert.ok(!chart.closest('[hidden]'));
});

test('Encomendas · os filtros móveis preservam valores, ações e foco ao mudar a largura',async t=>{
 const {w,$,all}=await screen(t,'orders');
 let resize,calls=0;
 const mobile={matches:true,addEventListener:(type,fn)=>{if(type==='change')resize=fn}};
 w.matchMedia=()=>mobile;
 const delivery=$('#orderDeliveryFilter'),size=$('#ordersPageSizeV1928');
 delivery.addEventListener('change',()=>calls++);
 w.eval(source('orders-compact-ui.js'));
 const advanced=$('#aeOrdersAdvanced'),toggle=$('#aeOrdersCompact');
 assert.ok(advanced.hidden);
 assert.ok(!advanced.contains($('#orderSearch')));
 assert.ok(!advanced.contains($('#ordersReadyDueShortcutV19164')));
 assert.ok(advanced.contains(size));
 assert.equal($('#ordersSortV1916').value,'due');
 toggle.click();
 assert.ok(!advanced.hidden);
 delivery.value='pickup';size.value='20';
 delivery.dispatchEvent(new w.Event('change',{bubbles:true}));
 delivery.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(w.document.activeElement,toggle);
 assert.equal(toggle.textContent,'Filtros · 1');
 assert.equal(toggle.getAttribute('aria-expanded'),'false');
 mobile.matches=false;resize();
 assert.ok(!advanced.contains(delivery));
 assert.equal($('.ae-orders-list-nav select'),size);
 mobile.matches=true;resize();toggle.click();
 assert.equal(all('#orderDeliveryFilter').length,1);
 assert.equal($('#orderDeliveryFilter'),delivery);
 assert.equal(delivery.value,'pickup');
 assert.equal(size.value,'20');
 assert.equal(calls,1);
});
test('Encomendas · a lista precede agenda, fluxo e pedidos do Catálogo carregados mais tarde',async t=>{
 const {w,$,all}=await screen(t,'orders');
 w.eval(source('orders-compact-ui.js'));
 const list=$('.orders-list-card-v1728'),bar=$('.orders-toolbar');
 bar.insertAdjacentHTML('afterend','<section id="catalogOrderInboxSectionV1"><span class="badge">3 por tratar</span></section>');
 await Promise.resolve();
 for(const target of ['#pickupAgendaOrdersV1','#catalogOrderInboxSectionV1','.orders-flow-card-v1728']){
  assert.ok(list.compareDocumentPosition($(target))&w.Node.DOCUMENT_POSITION_FOLLOWING);
 }
 const jump=$('.ae-orders-links [aria-controls="catalogOrderInboxSectionV1"]');
 assert.equal(jump.textContent,'Catálogo · 3 por tratar');
 $('#catalogOrderInboxSectionV1 .badge').textContent='2 por tratar';
 await Promise.resolve();
 assert.equal(jump.textContent,'Catálogo · 2 por tratar');
 assert.equal(all('.ae-orders-links button').length,2);
});
test('Stock · alternar o acesso preserva a pesquisa, o filtro e o botão original dos acabados',async t=>{
 const {w,$,all}=await screen(t,'stock');
 const ready=$('button[onclick="openReadyStock(true)"]'),search=$('#stockSearch'),filter=$('#stockStateFilter');
 let opened=0,scrolled=0;
 ready.addEventListener('click',()=>opened++);
 $('.stock-list-card').scrollIntoView=()=>scrolled++;
 search.value='papel';filter.value='minimum';
 w.eval(source('stock-compact-ui.js'));w.eval(source('stock-compact-ui.js'));
 const buttons=all('.ae-stock-areas button');
 assert.equal(buttons.length,2);assert.equal(buttons[1],ready);
 assert.equal(ready.getAttribute('aria-haspopup'),'dialog');
 buttons[1].click();buttons[0].click();assert.equal(opened,1);assert.equal(scrolled,1);
 assert.equal(w.document.activeElement,$('#stockResultCount'));
 assert.equal(search.value,'papel');assert.equal(filter.value,'minimum');
});
test('Stock · Mais protege Eliminar sem perder os comandos, a posição ou as reservas',async t=>{
 const {w,$,all}=await screen(t,'stock');
 const body=$('#stockBody');
 const line='<tr><td><strong>Material de ensaio</strong></td><td>3 · Reservadas 2 · Livres 1</td>'+('<td>1</td>').repeat(7)+
   '<td><div class="stock-actions"><button>Editar</button><button>Histórico</button><button class="danger">Eliminar</button></div></td></tr>';
 body.innerHTML=line.repeat(21);
 const first=body.rows[0],last=body.rows[20],remove=first.querySelector('.danger'),actions=all('tr:first-child .stock-actions button');
 $('.stock-list-card').scrollIntoView=()=>{};
 w.eval(source('stock-compact-ui.js'));
 const more=first.querySelector('.ae-stock-more');
 assert.ok(more&&!more.open);assert.equal(more.querySelector('.danger'),remove);
 assert.equal(first.querySelectorAll('.stock-actions button').length,2);
 assert.ok(actions.every((b,i)=>first.querySelectorAll('button')[i]===b));
 assert.match(first.cells[1].textContent,/Reservadas 2 · Livres 1/);
 more.querySelector('summary').click();assert.ok(more.open);
 remove.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.ok(!more.open);assert.equal(w.document.activeElement,more.querySelector('summary'));
 more.open=true;$('#aeStockCompactControls .ae-stock-pages button:last-child').click();
 assert.ok(first.hidden&&!more.open&&!last.hidden);assert.ok(last.querySelector('.ae-stock-more'));
 body.innerHTML=line;await new Promise(resolve=>w.setTimeout(resolve,0));
 assert.equal(all('.ae-stock-more').length,1);assert.equal(all('tr .danger').length,1);
});

test('Produção · atrasos e próximas entregas usam a seleção do dia sem mexer nas encomendas',async t=>{
 const {w,$,all}=await screen(t,'production');
 $('#production').classList.add('active');
 w.eval(source('production-compact-ui.js'));
 const date=$('#prodDate'),context=$('#orderProductionContextV1915');
 const complete=$('.production-complete-action'),review=$('#aeReviewProduction');
 const today='2098-01-03';
 date.value=today;
 // Usar o mesmo predicado e as mesmas exclusões do planeamento da aplicação.
 const start=html.indexOf(' const pending=o=>',html.indexOf('function renderProduction(){'));
 const end=html.indexOf(' const grouped=',start);
 assert.ok(start>0&&end>start);
 const getFunction=name=>{
  const i=html.indexOf('function '+name+'(');
  assert.ok(i>0);return html.slice(i,html.indexOf('\n}',i)+2);
 };
 const render=w.Function('db','done','d','todayISO',
  'const orderPackagingStockNeedV1757=()=>false,catalogBagNeedsV1=()=>({});\n'+
  getFunction('productionLineIgnoredV148')+'\n'+getFunction('productionReadyOnlyV1')+'\n'+
  html.slice(start,end)+'\nreturn ords;');
 const make=(id,delivery,status='Confirmada',items=[])=>({id,delivery,status,items});
 const ready={fulfillment:'ready',qty:1};
 const orders=[
  make('SÓ-RESERVA','2097-12-01','Em produção',[ready]),
  make('ANULADA','2097-12-03','Cancelado'),make('CONCLUÍDA','2097-12-04','Produção'),
  make('AGUARDA','2097-12-05','Pedido'),make('PRONTA','2097-12-06','Pronta'),
  {...make('SEM-EFEITO','2097-12-08'),voidedAt:'2097-12-09'},
  make('DATA','2097-02-29'),make('SEM-DATA',''),make('MAIS-TARDE','2098-01-12'),
  make('MISTA','2098-01-02','Em produção',[ready,{qty:1}]),
  make('LEGADO','2098-01-05','Confirmado'),make('OUTRA','2098-01-05')
 ];
 const before=JSON.stringify(orders);
 const refresh=()=>render({orders},new Set(['CONCLUÍDA']),date.value,()=>today);
 assert.equal(refresh().length,0);
 const buttons=()=>all('#aeProductionDates button');
 assert.deepEqual(buttons().map(b=>b.textContent),['Em atraso · 02/01/2098','Próxima entrega · 05/01/2098']);
 let changes=0,confirms=0;
 complete.addEventListener('click',()=>confirms++);
 date.addEventListener('change',()=>{changes++;refresh()});
 buttons()[0].click();
 assert.equal(date.value,'2098-01-02');assert.equal(changes,1);
 assert.equal(w.document.activeElement,date);
 assert.equal(refresh()[0].id,'MISTA');
 assert.ok(review.hidden);
 complete.disabled=true;
 buttons()[0].click();
 assert.equal(date.value,'2098-01-05');assert.equal(refresh().length,2);
 assert.ok(!review.hidden);
 $('#aeProductionTabs').scrollIntoView=()=>{};
 all('#aeProductionTabs button')[4].click();review.click();
 assert.ok(!$('#productionOrders').closest('[hidden]'));
 const stale=buttons()[0];context.hidden=false;refresh();stale.click();
 assert.ok($('#aeProductionDates').hidden&&review.hidden&&complete.disabled);
 assert.equal(changes,2);assert.equal(confirms,0);
 assert.equal(JSON.stringify(orders),before);
});

test('Produção · os avisos permanecem fora dos detalhes recolhíveis',async t=>{
 const {w,$,all}=await screen(t,'production');
 w.eval(source('production-compact-ui.js'));
 for(const q of ['#orderProductionContextV1915','#productionSummary','#productionDayAlertsV12653','.production-complete-action']){
  assert.ok($(q));assert.equal($(q).closest('details'),null);
 }
 const pdf=$('.ae-production-pdf'),agenda=$('.prod-day-agenda-v12653');
 assert.ok(!pdf.open&&!agenda.open);
 pdf.querySelector('summary').click();agenda.querySelector('summary').click();
 assert.ok(pdf.open&&agenda.open&&agenda.contains($('#productionDayAgendaV12653')));
 assert.deepEqual(all('.ae-production-pdf button').map(b=>b.getAttribute('onclick')),['previewProductionPDFV12653()','downloadProductionPDFV12653()']);
});
