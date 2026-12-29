'use strict';
// Demonstração desligada. As ações que sairiam de Hoje mostram uma ficha de leitura.
const db={orders:[],products:[],quotes:[],cash:[],stock:[]};
const productUsableV1803=()=>false;
const LAST='ensaio';
const $=id=>document.getElementById(id);
function todayISO(){return '2026-12-29'}
const baseDate=Date;class Clock extends baseDate{
 constructor(...args){if(args.length)super(...args);else super('2026-12-29T09:30:00Z')}
 static now(){return baseDate.parse('2026-12-29T09:30:00Z')}
}
window.Date=Clock;
function inspect(title,note,lines=[]){
 const box=$('readOnly');
 $('readTitle').textContent=title;$('readDesc').textContent=note;
 $('readRows').replaceChildren(...lines.map(text=>{const el=document.createElement('p');el.textContent=text;return el}));
 if(!box.open)box.showModal();
}
function showOrder(id){
 const o=db.orders.find(row=>row.id===id);if(!o)return;
 inspect('Encomenda '+id,o.client+' · '+o.status,[...o.items.map(t=>t.qty+' × '+t.name),
 'Prazo de entrega · '+o.delivery.split('-').reverse().join('/'),
 'Total · '+euro(calcOrder(o).total)+'   /   Por receber · '+euro(Math.max(0,calcOrder(o).total-o.paid))]);
}
function go(id){
 if(id==='dashboard'){window.scrollTo(0,0);return}
 const name=pages.find(row=>row[0]===id)?.[1]||'Atelier';
 if(id==='orders')return inspect(name,'Encomendas pendentes no exemplo',db.orders.filter(o=>completed(o)&&o.status!=='Entregue').map(o=>[o.id,o.client,o.status].join(' · ')));
 if(id==='stock')return inspect(name,'Materiais a repor no exemplo',db.stock.filter(v=>stockMatchesLevelV1(v,'minimum')).map(v=>v.name+' · '+v.qty+' de '+v.min+' '+v.unit));
 if(id==='production')return inspect(name,'Em produção no exemplo',db.orders.filter(o=>completed(o)&&o.status==='Em produção').map(o=>o.id+' · '+o.items[0].qty+' × '+o.items[0].name));
 if(id==='cash')return inspect('Valores por receber','Encomendas do exemplo',receivablesPositionV19223(db.orders,calcOrder).rows.map(r=>r.o.id+' · '+euro(r.due/100)));
 inspect(name,'Na aplicação, este atalho abre o módulo correspondente. A pré-visualização abrange apenas o ecrã Hoje.');
}
function dashboardGoProduction(id){
 const order=db.orders.find(o=>o.id===id);
 if(!order||!dashboardProductionPendingV1(order,orderAlreadyProducedIds()))return;
 inspect('Produção · '+id,'Apenas esta encomenda · '+order.delivery.split('-').reverse().join('/'),order.items.filter(item=>!productionLineIgnoredV148(item)).map(item=>item.qty+' × '+item.name));
}
function dashboardDailyOpen(id){showOrder(id)}
function toast(t){inspect('ArtEssencia',t)}
function openReceivablesOverviewV19223(){go('cash')}
function openCatalogRequestsV20261204(){inspect('Pedidos do Catálogo','Os pedidos reais estão desligados nesta demonstração.')}
function smartAlertProductsFilterV1811(){go('products')}
function smartAlertArchivedPublicV1811(){go('products')}
function sample(code,client,status,delivery,qty,name,price,paid){
 const cost=price*.4;
 return {id:'DEMO-'+code,client,status,delivery,paid,items:[{name,price,qty,cost,costBreakdownSnapshotV1769:{materials:price*.2,labor:price*.15,fixed:price*.05,total:cost}}]};
}
function scenario(mode){
 const rows=[
  sample('042','Marta A.','Em produção','2026-12-29',3,'Ritual de Aromas',12,18),
  sample('043','Leonor B.','Pronta','2026-12-29',2,'Vela de lavanda',9,18),
  sample('044','Joana C.','Confirmada','2026-12-30',4,'Margarida de cera',5,0),
  sample('045','Diana D.','Em produção','2026-12-31',2,'Vela de coco e baunilha',12,24),
  sample('046','André E.','Confirmada','2027-01-04',3,'Ceras perfumadas',4,0),
  sample('041','Eva F.','Entregue','2026-12-28',2,'Vela de frasco',12,24)
 ];
 rows[1].pickupNoticeV1={state:'agendado',date:'2026-12-29',time:'17:30',place:'Atelier'};
 if(mode==='late')rows.push(sample('040','Teresa G.','Confirmada','2026-12-28',4,'Flor de cera',6,10));
 if(mode==='mix'){
  rows[0].items[0].qty=1;
  rows[0].items.push({...rows[0].items[0],name:'Vela pronta em stock',fulfillment:'ready',qty:2});
  rows.push(sample('047','Exemplo','Pedido','2026-12-29',1,'Vela de teste',20,0));
 }
 if(mode==='volume'){
  for(let i=1;i<=5;i++)rows.push(sample('05'+i,'Cliente de demonstração com nome extenso '+i,'Confirmada','2026-12-31',1,'Vela',8,8));
 }
 db.orders=mode==='empty'?[]:rows;
 db.stock=mode==='empty'?[]:[{name:'Caixas kraft',qty:3,min:10,unit:'un.'},{name:'Lavanda',qty:18,min:30,unit:'ml'}];
 const ok=mode!=='offline';
 const read=$('dashboardReadV1');
 read.dataset.confirmed=String(ok);
 read.textContent=(ok?'':'Cópia local · Valores por confirmar. ')+'Última leitura completa neste separador · 29/12, 09:30';
 $('cloudStatus').className='pill cloud-status '+(ok?'ok':'warn');
 $('cloudStatusText').textContent=ok?'Dados fictícios':'Cópia local';
 $('dashboard').querySelector('[data-filter=all]')?.click();
 renderDashboard();
}
function installSample(){
 const planner=document.createElement('button');planner.id='aeTaskDashboardShortcutV19165';planner.className='btn ae-task-shortcut-v19165';planner.type='button';
 planner.textContent='Abrir Planeamento de Tarefas';planner.onclick=()=>go('taskPlanning');
 document.querySelector('.ae-ux-daily-guide').after(planner);
 pages.splice(1,0,['taskPlanning','Planeamento de Tarefas']);
 const home=document.querySelector('#nav [data-page="dashboard"]');home.classList.add('active');
 const n=document.createElement('button');n.type='button';n.dataset.page='taskPlanning';n.className='ae-task-nav-v19165';
 n.innerHTML='<span class="nav-icon">📋</span><span class="nav-label">Planeamento de Tarefas</span><span class="nav-active-dot"></span>';
 n.onclick=()=>go('taskPlanning');home.after(n);
 $('today').textContent='Ter., 29 dez. · 09:30';$('runtimeVersion').textContent='1.9.290 · Ensaio';
 $('pageContext').textContent='VISÃO GERAL';
 $('dashYear').value=2026;$('dashMonth').value=12;
 $('readClose').onclick=()=>$('readOnly').close();
 scenario('day');
}
window.addEventListener('message',e=>{
 if(e.source!==window.parent||!['day','late','empty','volume','offline','mix'].includes(e.data?.example))return;
 if($('readOnly').open)$('readOnly').close();
 scenario(e.data.example);
 window.scrollTo(0,0);
});
