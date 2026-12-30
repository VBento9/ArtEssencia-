/* Clientes · consulta local a partir das encomendas e dos recebimentos registados. */
(function(root){
 'use strict';
 const term=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
 const clean=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
 const money=cents=>cents==null?'Por confirmar':euro(cents/100);
 const date=d=>d?d.split('-').reverse().join('/'):'Sem data';
 const count=(n,one,many)=>n+' '+(n===1?one:many);
 const title=c=>clean(c.name)||'Sem nome';
 const code=c=>clean(c.id)||'Sem referência';
 const glyph={
  users:'M3 20v-1a6 6 0 0 1 12 0v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 4a4 4 0 0 1 0 7m1 3a6 6 0 0 1 4 6',
  search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 0 0 15 0Zm-2 5.5 5 5',
  next:'m9 6 6 6-6 6', close:'M6 6l12 12M6 18 18 6',
  review:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v6m0 4h.01',
  repeat:'M3 11V9a3 3 0 0 1 3-3h14m-3-3 3 3-3 3M21 13v2a3 3 0 0 1-3 3H4m3-3-3 3 3 3'
 };
 const icon=name=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+glyph[name]+'"/></svg>';
 // Só os pedidos e as anulações ficam fora da consulta. Um saldo desconhecido
 // nas restantes encomendas não permite concluir que o cliente já pagou.
 const paymentRow=({order:o})=>!o.voidedAt&&!['Pedido','Cancelado','Cancelada'].includes(o.status);
 function snapshot(data,originalId){
  const clients=(Array.isArray(data.clients)?data.clients:[]).filter(c=>c&&(typeof isQuarantinedProductClient!=='function'||!isQuarantinedProductClient(c)));
  const {rows,unlinked}=root.aeClientLinksV1(clients,data.orders,originalId);
  return {unlinked,rows:rows.map(({client,orders,issues})=>{
   const h=root.aeClientHistoryV1(orders);
   return {...h,client,flags:issues,partial:h.items.some(i=>paymentRow(i)&&i.due==null),
    search:term([title(client),code(client),...orders.map(o=>clean(o.id)),...h.scents.map(s=>s.name)].join(' '))};
  })};
 }
 const purchasesText=r=>r.items.some(i=>i.order.status==='Entregue'&&!i.order.voidedAt&&i.total==null)?
  (r.spent?money(r.spent)+' *':'A confirmar'):money(r.spent);
 const matches=(r,k)=>k==='recurring'?r.recurring:k==='due'?r.due>0:k==='active'?r.active>0:true;
 function select(rows,key,query,sort){
  const terms=term(query).split(' ');
  const result=rows.filter(r=>matches(r,key)&&terms.every(t=>r.search.includes(t)));
  if(sort==='name')result.sort((a,b)=>title(a.client).localeCompare(title(b.client),'pt-PT'));
  if(sort==='last')result.sort((a,b)=>b.last.localeCompare(a.last));
  if(sort==='due')result.sort((a,b)=>b.due-a.due);
  return result;
 }
 function identity(c){
  const parts=title(c).split(/\s+/),initials=parts[0][0]+(parts.length>1?parts.at(-1)[0]:'');
  const tone=Array.from(code(c)).reduce((n,t)=>(n+t.charCodeAt(0))%5,0);
  return '<span class="cl-monogram cl-tone-'+tone+'" aria-hidden="true">'+escapeHtml(initials.toUpperCase())+'</span>';
 }
 function card(r,i){
  const c=r.client,ref=escapeHtml(code(c));
  const purchases=count(r.delivered,'entrega','entregas');
  const state=r.active+' em curso';
  return '<div class="cl-card" data-cl-id="'+ref+'"><button type="button" data-cl-open="'+i+'" aria-haspopup="dialog">'+
   '<span class="cl-ident">'+identity(c)+'<span><strong>'+escapeHtml(title(c))+'</strong><small>'+ref+'</small></span></span>'+
   '<span class="cl-activity"><span class="cl-chip '+(r.recurring?'again':'')+'">'+(r.recurring?icon('repeat'):'')+purchases+'</span>'+
   (r.active?'<small>'+state+'</small>':'')+'</span>'+
   '<span class="cl-date">'+(r.last?date(r.last):'Sem entrega')+'</span>'+
   '<span class="cl-total"><small>Compras</small>'+purchasesText(r)+'</span>'+
   '<span class="cl-balance '+(r.due?'pending':'')+'"><small>Por receber</small>'+(r.partial&&!r.due?'A confirmar':money(r.due)+(r.partial?' *':''))+'</span>'+
   icon('next')+'</button></div>';
 }
 function history(r){
  if(!r.items.length)return '<p>Sem encomendas associadas a esta ficha.</p>';
  return r.items.map(({order:o,date:d,total},i)=>{
   const status=o.voidedAt?'Anulada':clean(o.status)||'Por confirmar';
   const items=Array.isArray(o.items)?o.items.filter(Boolean):[];
   const product=clean(items[0]?.name);
   const detail=product+(items.length>1?' + '+(items.length-1):'');
   return '<button type="button" data-cl-order="'+i+'"><span><small>'+escapeHtml(o.id)+' · '+date(d)+'</small><strong>'+
    escapeHtml(detail||'Ver encomenda')+'</strong></span><span class="cl-price">'+(total==null?'':money(total))+
    '<small class="'+(o.voidedAt?'':status==='Entregue'?'done':'')+'">'+escapeHtml(status)+'</small></span>'+icon('next')+'</button>';
  }).join('')+'<p class="cl-foot">A data é a da entrega registada ou prevista. Se faltar, aparece a data de criação.</p>';
 }
 function payments(r){
  const rows=r.items.filter(paymentRow);
  if(!rows.length)return '<p>Sem encomendas com pagamentos a contabilizar.</p>';
  const paid=r.partial&&!r.paid?'A confirmar':money(r.paid)+(r.partial?' *':'');
  return '<p class="cl-foot">Recebido nas encomendas entregues e em curso, incluindo sinais</p><strong class="cl-paid">'+paid+'</strong>'+
   rows.map(i=>'<div class="cl-line"><div><strong>'+escapeHtml(i.order.id)+'</strong><small>'+escapeHtml(i.order.status||'Estado por confirmar')+'</small></div><div class="cl-price"><strong class="'+(i.due==null?'':i.due?'pending':'done')+'">'+
   (i.due==null?'Por confirmar':i.due?money(i.due)+' em falta':i.total===0?'Sem valor a pagar':'Pago')+'</strong>'+
   (i.paid==null&&i.total==null?'':'<small>'+money(i.paid)+' de '+money(i.total)+'</small>')+'</div></div>').join('');
 }
 function scents(r){
  if(!r.scents.length)return '<p>Sem fragrâncias identificadas nas entregas desta ficha.</p>';
  return '<p class="cl-foot">Unidades entregues por fragrância. Só contam as escolhas registadas nas encomendas.</p>'+
   r.scents.map(s=>'<div class="cl-scent"><div><strong>'+escapeHtml(s.name)+'</strong><b>'+s.qty+' un.</b></div>'+
    '<meter min="0" max="'+r.scents[0].qty+'" value="'+s.qty+'" aria-label="'+escapeHtml(s.name)+'"></meter><small>'+
    count(s.orders,'entrega','entregas')+'</small></div>').join('');
 }
 if(typeof module==='object'&&module.exports){module.exports={term,snapshot,select,card,history,payments,scents};return}
 root.aeMountClientsV1=function(anchor,switcher){
  const tab=document.createElement('button'),panel=document.createElement('section');
  tab.type='button';tab.dataset.viewClients='';tab.setAttribute('aria-pressed','false');
  tab.setAttribute('aria-controls','aeClients');tab.innerHTML=icon('users')+'Clientes';switcher.append(tab);
  panel.id='aeClients';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeClientsTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML='<header class="cl-header"><div><h3 id="aeClientsTitle">Clientes</h3><span>Histórico e saldos</span></div>'+
    '<div class="cl-tools"><label>'+icon('search')+'<input autocomplete="off" type="search" id="aeClientSearch" aria-label="Pesquisar por nome, referência, encomenda ou fragrância" placeholder="Nome, referência ou fragrância…"></label>'+
    '<select aria-label="Ordenar clientes"><option value="">Ordem da lista</option><option value="name">Nome A a Z</option><option value="last">Última entrega</option><option value="due">Maior saldo</option></select></div></header>'+
   '<div class="cl-filters" role="group" aria-label="Filtrar clientes">'+
    [['all','Todos'],['recurring','Recorrentes'],['due','Por receber'],['active','Em curso']].map(([key,title])=>'<button type="button" data-cl-filter="'+key+'">'+title+' <b></b></button>').join('')+'</div>'+
   '<p class="cl-warning" data-cl-offline hidden>Dados por confirmar. A consulta usa a última leitura disponível.</p>'+
   '<div class="cl-summary"><span role="status"></span><button type="button" hidden data-cl-reset>Limpar filtros</button>'+
   '<button type="button" hidden data-cl-check aria-haspopup="dialog">'+icon('review')+'<span></span>'+icon('next')+'</button></div>'+
   '<div class="cl-table"><div class="cl-head" aria-hidden="true"><span>Cliente</span><span>Encomendas</span><span>Última entrega</span><span>Compras</span><span>Por receber</span></div><div class="cl-list"></div></div>'+
   '<button type="button" data-cl-more hidden>Ver mais clientes</button><p class="cl-foot" data-cl-legend></p>'+
   '<dialog id="aeClientDialog" aria-labelledby="aeClName"><div class="cl-top"><div class="cl-ident"></div>'+
    '<button type="button" data-cl-close aria-label="Fechar" autofocus>'+icon('close')+'</button></div>'+
    '<div class="cl-stats"></div><div class="cl-tabs" role="group" aria-label="Detalhes do cliente">'+
    '<button type="button" data-cl-tab="history">Histórico</button><button type="button" data-cl-tab="payments">Pagamentos</button>'+
    '<button type="button" data-cl-tab="scents">Fragrâncias</button></div><div class="cl-detail"></div></dialog>';
  anchor.after(panel);
  const el=s=>panel.querySelector(s),field=el('input'),sort=el('select'),box=el('dialog'),grid=el('.cl-list');
  const read=document.getElementById('dashboardReadV1'),buttons=[...panel.querySelectorAll('[data-cl-filter]')];
  let rows=[],held=[],shown=[],key='all',limit=15,selected=null;
  function paint(){
   const subset=select(rows,'all',field.value,sort.value);
   for(const b of buttons){
    b.setAttribute('aria-pressed',String(key===b.dataset.clFilter));
    b.querySelector('b').textContent=subset.filter(r=>matches(r,b.dataset.clFilter)).length;
   }
   shown=subset.filter(r=>matches(r,key));
   const page=shown.slice(0,limit);
   el('[data-cl-reset]').hidden=!field.value&&!sort.value&&key==='all';
   el('[data-cl-more]').hidden=page.length>=shown.length;
   el('[data-cl-check]').hidden=!held.length;
   el('[data-cl-check] span').textContent=held.length+' por associar';
   el('[role=status]').textContent=shown.length?(shown.length>limit?limit+' de ':'')+count(shown.length,'cliente','clientes'):
    !rows.length?'Sem fichas de cliente':'Nenhum resultado';
   el('.cl-table').hidden=!shown.length;
   grid.innerHTML=page.map(card).join('');
   el('[data-cl-legend]').textContent=shown.length?
    'Um cliente é recorrente a partir da segunda entrega. As compras somam o valor das entregas. O saldo inclui também encomendas em curso.'+
    (page.some(r=>r.partial)?' * Totais parciais. Consulte a ficha.':''):'';
  }
  function section(id){
   const content=el('.cl-detail');
   for(const b of box.querySelectorAll('[data-cl-tab]'))b.setAttribute('aria-pressed',String(b.dataset.clTab===id));
   content.innerHTML=(id==='payments'?payments:id==='scents'?scents:history)(selected);
   content.scrollTop=0;
  }
  function open(r){
   if(!r)return;
   selected=r;
   const c=r.client;
   el('.cl-top .cl-ident').innerHTML=identity(c)+'<div><h4 id="aeClName">'+escapeHtml(title(c))+'</h4><small>'+escapeHtml(code(c))+
    (r.recurring?' · Cliente recorrente':'')+'</small></div>';
   const flags=[...r.flags,...r.issues];
   if(el('[data-cl-offline]').hidden===false)flags.unshift('Dados por confirmar');
   el('.cl-stats').innerHTML=(flags.length?'<p class="cl-warning">'+icon('review')+escapeHtml(flags.join(' · '))+'</p>':'')+
    '<div class="cl-metrics"><div><small>Entregas</small><strong>'+r.delivered+'</strong></div><div><small>Compras</small><strong>'+purchasesText(r)+
    '</strong></div><div><small>Por receber</small><strong class="'+(r.due?'pending':'')+'">'+(r.partial&&!r.due?'A confirmar':money(r.due)+(r.partial?' *':''))+
    '</strong></div></div><p class="cl-foot">As compras incluem apenas encomendas entregues. O saldo inclui também as encomendas em curso.</p>';
   el('.cl-tabs').hidden=false;
   section('history');if(!box.open)box.showModal();
  }
  function check(){
   selected=null;
   el('.cl-top .cl-ident').innerHTML='<h4 id="aeClName">Por associar</h4>';
   el('.cl-stats').innerHTML='<p class="cl-foot">Estas encomendas ficam fora das fichas e dos totais por cliente. Confirme a referência e o contacto antes de as associar.</p>';
   el('.cl-tabs').hidden=true;
   el('.cl-detail').innerHTML=held.map(({order:o,reason})=>'<div class="cl-line"><div><strong>'+escapeHtml(o.id||'Sem referência')+
    '</strong><small>'+escapeHtml(o.client||'Sem nome')+'</small></div><span>'+escapeHtml(reason)+'</span></div>').join('');
   el('.cl-detail').scrollTop=0;if(!box.open)box.showModal();
  }
  function clearBox(){
   selected=null;
   for(const s of ['.cl-top .cl-ident','.cl-detail','.cl-stats'])el(s).replaceChildren();
  }
  function reset(){key='all';field.value='';sort.value='';limit=15;paint()}
  root.aeClearClientsV1=()=>{
   if(box.open)box.close();
   clearBox();rows=[];held=[];shown=[];reset();
  };
  function refresh(){
   if(panel.hidden)return;
   const data=snapshot(db,typeof clientHistoryIdV1==='function'?clientHistoryIdV1:undefined);
   if(box.open){
    const same=selected&&data.rows.find(r=>r.client===selected.client);
    if(selected&&(!same||same.items.length!==selected.items.length||same.items.some((x,i)=>x.order!==selected.items[i].order)))box.close();
    else if(same)selected=same;
   }
   rows=data.rows;held=data.unlinked;
   el('[data-cl-offline]').hidden=read?.dataset.confirmed==='true';
   paint();
   if(box.open){
    if(!selected)check();
    else {
     const current=el('[data-cl-tab][aria-pressed=true]')?.dataset.clTab;
     open(selected);
     if(current)section(current);
    }
   }
  }
  field.addEventListener('input',()=>{limit=15;paint()});
  sort.addEventListener('change',()=>{limit=15;paint()});
  box.addEventListener('close',()=>{if(!box.open)clearBox()});
  panel.addEventListener('click',event=>{
   const b=event.target.closest('button');
   if(!b)return;
   if(b.hasAttribute('data-cl-close'))box.close();
   else if(b.dataset.clFilter){key=b.dataset.clFilter;limit=15;paint()}
   else if(b.hasAttribute('data-cl-reset')){reset();field.focus({preventScroll:true})}
   else if(b.hasAttribute('data-cl-more')){const old=limit;limit+=15;paint();grid.querySelectorAll('[data-cl-open]')[old]?.focus()}
   else if(b.hasAttribute('data-cl-open'))open(shown[Number(b.dataset.clOpen)]);
   else if(b.hasAttribute('data-cl-check'))check();
   else if(b.dataset.clTab&&selected)section(b.dataset.clTab);
   else if(b.hasAttribute('data-cl-order')&&selected){
    const o=selected.items[Number(b.dataset.clOrder)]?.order;
    const matches=o&&db.orders.filter(x=>x?.id===o.id);
    box.close();
    if(matches?.length===1&&matches[0]===o)showOrder(o.id);
    else refresh();
   }
  });
  const shortcut=document.getElementById('aeOpenClientList');
  if(shortcut){
   shortcut.hidden=false;
   shortcut.onclick=()=>{
    go('dashboard');
    if(!document.getElementById('dashboard')?.classList.contains('active'))return;
    tab.click();tab.focus({preventScroll:true});
   };
  }
  if(read)new MutationObserver(ms=>{if(ms.some(m=>m.oldValue!==read.dataset.confirmed))refresh()})
   .observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  return {panel,refresh,reset};
 };
})(typeof window==='undefined'?globalThis:window);
