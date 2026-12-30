/* Dashboard operativo: apenas apresentação de encomendas existentes, sem novas fontes de dados. */
(function(){
 'use strict';
 const HOST='dashboardTodayList';
 const escaped=value=>typeof escapeHtml==='function'?escapeHtml(String(value??'')):String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const dateISO=()=>{
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day;
 };
 const shift=iso=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)};
 const validISO=iso=>{if(typeof iso!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(iso)||iso.startsWith('0000-'))return false;const date=new Date(iso+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===iso};
 function deadlineOf(order,today,tomorrow){
  const pickup=window.ArtEssenciaOrderPickupNotice?.appointment?.(order);
  // A data de produção da encomenda mantém-se mesmo com um levantamento posterior.
  const o=pickup?{delivery:pickup.date,deliveryTime:pickup.time}:order;
  const date=validISO(o.delivery)?o.delivery:'';
  const time=date&&typeof o.deliveryTime==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(o.deliveryTime)?o.deliveryTime:'';
  const bucket=!date?'missing':o.delivery<today?'late':o.delivery===today?'today':o.delivery===tomorrow?'tomorrow':'next';
  return {date,time,bucket,scheduled:!!pickup};
 }
 let selected='all',installed=false,week;
 function source(includeUndated=false){
  if(typeof db==='undefined'||!db||!Array.isArray(db.orders)||typeof calcOrder!=='function')return [];
  const today=dateISO(),tomorrow=shift(today),done=typeof orderAlreadyProducedIds==='function'?orderAlreadyProducedIds():new Set();
  const refs=new Map();
  for(const order of db.orders){
   const key=String(order?.id??'');
   refs.set(key,(refs.get(key)||0)+1);
  }
  const rows=[];
  for(const o of db.orders){
   if(!(o&&!o.voidedAt&&!o.deliveredAt&&o.source!=='direct_sale'&&o.status!=='Cancelado'&&o.status!=='Cancelada'&&o.status!=='Entregue'))continue;
   const due=deadlineOf(o,today,tomorrow);
   if(!includeUndated&&!due.date)continue;
   const key=String(o.id??''),voucher=!!o.promoReconciliationPending?.newOrder;
   const refIssue=!key.trim()?'Sem referência':refs.get(key)!==1?'Referência repetida':'';
   const productionAllowed=!refIssue&&!voucher&&!!due.date&&Array.isArray(o.items)&&o.items.length>0&&
    typeof dashboardProductionPendingV1==='function'&&dashboardProductionPendingV1(o,done);
   const payment=refIssue?{label:'Saldo por confirmar',due:0}:voucher?{label:'Voucher por confirmar',due:0}:
    typeof dashboardPaymentV1==='function'?dashboardPaymentV1(o,calcOrder(o).total):{label:'Pagamento por confirmar',due:0};
   rows.push({o,...due,productionAllowed,payment,refIssue});
  }
  return rows.sort((a,b)=>a.date.localeCompare(b.date)||
   (!a.date&&String(a.o.delivery||'').localeCompare(String(b.o.delivery||'')))||
   (a.time||'99:99').localeCompare(b.time||'99:99')||
   String(a.o.id??'').localeCompare(String(b.o.id??''),'pt-PT',{numeric:true}));
 }
 // A prioridade é global. Os filtros abaixo mudam apenas a lista de prazos.
 function deadline(first){
  const box=document.getElementById('aeNextDeadline');
  if(!box)return;
  const tag=box.querySelector('.ae-next-tag'),title=box.querySelector('h4');
  const note=box.querySelector('p'),open=box.querySelector('button');
  const o=first?.o,late=first?.bucket==='late';
  const date=o?new Date(first.date+'T12:00:00Z').toLocaleDateString('pt-PT',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'}):'';
  const when=late?'Em atraso':first?.bucket==='today'?'Prazo de hoje':first?.bucket==='tomorrow'?'Amanhã':'A seguir';
  box.dataset.bucket=first?.bucket||'empty';
  tag.textContent=o?[when,date,first.time].filter(Boolean).join(' · '):'Prazos';
  title.textContent=!o?'Agenda de entregas':late?'Rever encomenda em atraso':
   o.status==='Pronta'?'Rever encomenda pronta':
   first.productionAllowed&&['Em produção','Produção'].includes(o.status)?'Acompanhar produção':
   first.productionAllowed&&['Confirmada','Confirmado'].includes(o.status)?'Preparar encomenda':'Rever encomenda';
  note.textContent=o?[o.id,o.client,o.status,first.scheduled?'Levantamento':'',first.refIssue].filter(Boolean).join(' · '):'Sem encomendas pendentes com data definida.';
  if(o&&!first.refIssue){
   open.dataset.dashboardOrder=String(o.id);
   open.setAttribute('aria-label','Abrir encomenda '+o.id);
   open.hidden=false;
  }else{
   open.hidden=true;
   open.removeAttribute('data-dashboard-order');
   open.removeAttribute('aria-label');
  }
  box.hidden=false;
 }
 function display(){
  const list=document.getElementById(HOST),card=list?.closest('.dashboard-today-card');
  if(!list||!card)return;
  const data=source();
  deadline(data[0]);
  week?.refresh();
  const counts={all:data.length,late:data.filter(x=>x.bucket==='late').length,today:data.filter(x=>x.bucket==='today').length,next:data.filter(x=>['tomorrow','next'].includes(x.bucket)).length};
  let tools=card.querySelector('#aeDeliveryFocusControlsV19165');
  if(!tools){
   tools=document.createElement('div');tools.id='aeDeliveryFocusControlsV19165';tools.className='ae-delivery-focus-controls';
   const heading=card.querySelector('.dashboard-today-head');
   const headingTitle=heading?.querySelector('strong');if(headingTitle)headingTitle.textContent='Entregas e prazos';
   heading?.after(tools);
  }
  tools.replaceChildren();
  for(const [key,label] of [['all','Todas'],['late','Atrasadas'],['today','Hoje'],['next','Próximas']]){
   const b=document.createElement('button');b.type='button';b.textContent=label+' · '+counts[key];
   b.dataset.filter=key;
   b.className=key===selected?'active':'';
   b.setAttribute('aria-pressed',String(key===selected));
   b.addEventListener('click',()=>{
    selected=key;display();
    tools.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
   });
   tools.append(b);
  }
  const filtered=data.filter(x=>selected==='all'||(selected==='next'?['tomorrow','next'].includes(x.bucket):x.bucket===selected)).slice(0,6);
  const html=filtered.map(({o,date,time,scheduled,productionAllowed,payment,bucket,refIssue})=>{
   const atNoon=new Date(date+'T12:00:00Z');
   const dateText=atNoon.toLocaleDateString('pt-PT',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'});
   const priority=bucket==='late'?'Em atraso':bucket==='today'?'Hoje':bucket==='tomorrow'?'Amanhã':atNoon.toLocaleDateString('pt-PT',{timeZone:'UTC',weekday:'short'});
   const productionButton=productionAllowed?'<button type="button" class="ae-delivery-focus-open ae-delivery-focus-production" data-dashboard-production="'+escaped(o.id)+'" aria-label="Abrir produção da encomenda '+escaped(o.id)+'">Produção</button>':'';
   return '<div class="ae-delivery-focus-row '+bucket+'">'
    +'<div class="ae-delivery-focus-date"><b>'+escaped(priority)+'</b><small>'+escaped(dateText)+(time?' · '+escaped(time):'')+'</small></div>'
    +'<div class="ae-delivery-focus-person"><b>'+escaped(o.client||'Cliente')+'</b><small>'+escaped(o.id||'')+'</small></div>'
    +'<div class="ae-delivery-focus-detail"><b>'+escaped(o.status||'Estado por definir')+(scheduled?' · Levantamento':'')+'</b><small class="'+(payment.due?'unpaid':'')+'">'+escaped(payment.label)+'</small></div>'
    +'<div class="ae-delivery-focus-actions">'+(refIssue?escaped(refIssue):productionButton+'<button type="button" class="ae-delivery-focus-open" data-dashboard-order="'+escaped(o.id)+'" aria-label="Abrir encomenda '+escaped(o.id)+'">Abrir</button>')+'</div>'
    +'</div>';
  }).join('');
  const nextHTML=html||'<div class="dashboard-today-empty">'+(data.length?'Sem encomendas neste filtro.':'Não existem entregas pendentes com data definida.')+'</div>';
  if(list.innerHTML!==nextHTML)list.innerHTML=nextHTML;
  const label=document.getElementById('dashboardTodayLabel');
  if(label){
   const count=counts[selected];
   label.textContent=(count>6?'A mostrar 6 de '+count:count+(count===1?' encomenda':' encomendas'))+
    (counts.late?' · '+counts.late+' em atraso no total':'');
  }
  let foot=card.querySelector('#aeDeliveryFocusFooterV19165');
  if(!foot){foot=document.createElement('div');foot.id='aeDeliveryFocusFooterV19165';foot.className='ae-delivery-focus-footer';card.append(foot)}
  foot.replaceChildren();
  const seeAll=document.createElement('button');seeAll.type='button';seeAll.className='btn';seeAll.textContent='Ver todas as encomendas';
  seeAll.addEventListener('click',()=>go('orders'));foot.append(seeAll);
 }
 function init(){
  const list=document.getElementById(HOST);if(!list||installed)return;
  installed=true;
  week=window.aeMountWeekV1?.(list.closest('.dashboard-today-card'),source,dateISO);
  // Interceta apenas o renderizador já existente. Não observar mutações criadas por esta vista.
  const original=window.renderDashboardDaily;
  if(typeof original==='function'){
   window.renderDashboardDaily=function(...args){const result=original.apply(this,args);display();return result};
  }
  display();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
