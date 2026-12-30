/* Agenda de entregas e levantamentos. O fabrico continua associado ao prazo da encomenda. */
(function(root){
 'use strict';
 const atNoon=iso=>new Date(iso+'T12:00:00Z');
 function add(iso,n){
  const d=atNoon(iso);
  d.setUTCDate(d.getUTCDate()+n);
  return d.toISOString().slice(0,10);
 }
 const dateOf=row=>row.date??row.o.delivery;
 const piece=line=>line&&['number','string'].includes(typeof line.qty)&&Number.isFinite(Number(line.qty))&&Number(line.qty)>0;
 function period(rows,today,offset,filter,ignored){
  const first=add(today,offset*7);
  const days=Array.from({length:7},(_,i)=>({date:add(first,i),rows:[]}));
  const dates=new Map(days.map(d=>[d.date,d.rows]));
  const late=[],missing=[];
  for(const row of rows){
   if(row.bucket==='missing'){missing.push(row);continue}
   const date=dateOf(row);
   if(date<today)late.push(row);
   dates.get(date)?.push(row);
  }
  const all=days.flatMap(day=>day.rows);
  const active=filter==='late'?late:filter==='missing'?missing:dates.get(filter)||all;
  const jobs=[];
  for(const {o,productionAllowed} of active){
   if(!productionAllowed||!Array.isArray(o.items))continue;
   for(const line of o.items){
    if(!piece(line)||ignored(line))continue;
    // Aplicar o mesmo critério do Ateliê quando há fichas de produto.
    if(typeof productionProductForLineV130==='function'&&typeof productManufacturedV130==='function'){
     const p=productionProductForLineV130(line);
     if(!p||!productManufacturedV130(p))continue;
    }
    jobs.push({qty:Number(line.qty),name:line.name||line.code||'Artigo',id:o.id,date:o.delivery});
   }
  }
  return {days,late,missing,all,active,jobs,units:jobs.reduce((sum,j)=>sum+j.qty,0)};
 }
 if(typeof module==='object'&&module.exports){module.exports={period,add};return}
 const fmt=options=>new Intl.DateTimeFormat('pt-PT',{timeZone:'UTC',...options});
 const dayName=fmt({weekday:'short'}),month=fmt({month:'short'}),long=fmt({weekday:'long',day:'numeric',month:'long',year:'numeric'});
 const short=(date,format)=>format.format(atNoon(date)).replace(/\.$/,'');
 const count=(n,a,b)=>n.toLocaleString('pt-PT')+' '+(n===1?a:b);
 const dateLabel=(date,year)=>Number(date.slice(8))+' '+short(date,month)+(year?' '+date.slice(0,4):'');
 const esc=v=>escapeHtml(String(v??''));
 const calendar='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2"/></svg>';
 const sun='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg>';
 const arrow='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
 function rowCard({o,bucket,payment,productionAllowed,refIssue,scheduled,time}){
  const id=esc(o.id),valid=!refIssue&&id.trim()!=='',noDate=bucket==='missing';
  const lines=(Array.isArray(o.items)?o.items:[]).filter(l=>piece(l)&&!['quote_discount','quote_adjustment','quote_extra'].includes(l.type));
  const lead=lines[0];
  const detail=lead?esc(lead.qty)+' × '+esc(lead.name||lead.code||'Artigo')+
   (lines.length>1?' · +'+(lines.length-1):''):'Sem artigos identificados';
  const appointment=noDate?'':scheduled?'Levantamento · '+time:
   o.status==='Pronta'&&o.pickupNoticeV1?.state==='agendado'?'Entrega prevista'+(time?' · '+time:''):time;
  const status=o.status==='Pedido'?'Por confirmar':o.status||'Estado por definir';
  const tone=o.status==='Pronta'?'ready':o.status==='Pedido'?'check':productionAllowed?'work':'plain';
  const production=valid&&!noDate&&productionAllowed?'<button type="button" class="aw-make" data-dashboard-production="'+id+'" aria-label="Abrir produção da encomenda '+id+'">Produção</button>':'';
  const open=valid?'<button type="button" class="aw-open" data-dashboard-order="'+id+'" aria-label="Abrir encomenda '+id+'">Abrir</button>':esc(refIssue||'Sem referência');
  return '<article data-week-row class="aw-row"><div class="aw-client"><div><strong>'+esc(o.client||'Cliente')+'</strong><small>'+id+'</small></div><p>'+detail+'</p>'+
   (appointment?'<p>'+esc(appointment)+'</p>':'')+'</div>'+
   '<div class="aw-state"><b data-tone="'+tone+'">'+esc(status)+'</b>'+
   (o.status==='Pedido'&&!o.promoReconciliationPending?.newOrder?'':'<span class="'+(payment.due?'aw-due':'')+'">'+esc(payment.label)+'</span>')+'</div>'+
   '<div class="aw-actions">'+production+open+'</div></article>';
 }
 function groups(model,today,range){
  if(!model.active.length){
   const msg=range==='missing'?'Todas as encomendas pendentes têm data.':
    range==='late'?'Não há encomendas em atraso.':
    range==='all'?'Sem entregas pendentes nestes sete dias.':'Sem entregas pendentes neste dia.';
   return '<div class="aw-empty">'+calendar+'<p>'+msg+'</p></div>';
  }
  const grouped=new Map();
  for(const row of model.active){
   const date=row.bucket==='missing'?'':dateOf(row);
   if(!grouped.has(date))grouped.set(date,[]);
   grouped.get(date).push(row);
  }
  return Array.from(grouped,([key,rows])=>{
   const title=!key?'Prazo por definir':(key===today?'Hoje · ':key===add(today,1)?'Amanhã · ':key<today?'Em atraso · ':'')+dateLabel(key,key.slice(0,4)!==today.slice(0,4));
   return '<section class="aw-group"><h4'+(key&&key<today?' class="aw-late"':'')+'>'+title+'<small>'+count(rows.length,'encomenda','encomendas')+'</small></h4>'+rows.map(rowCard).join('')+'</section>';
  }).join('');
 }
 function sidebar(model,range){
  const missing=range==='missing';
  const title=missing?'Prazos por definir':count(model.units,'peça por produzir','peças por produzir');
  const subtitle=missing?'Abre a ficha para rever a data de entrega.':'Segundo os prazos selecionados';
  const lines=model.jobs.map(j=>'<li><span>'+esc(j.qty)+'×</span><div>'+esc(j.name)+'<small>'+esc(j.id)+' · '+dateLabel(j.date,false)+'</small></div></li>').join('');
  return '<h4>'+title+'</h4><p>'+subtitle+'</p>'+(lines?'<ul>'+lines+'</ul>':'');
 }
 root.aeMountWeekV1=function(card,source,dateISO){
  const intro=document.getElementById('aeTodayDate')?.parentElement,title=intro?.querySelector('h3');
  if(!title||document.getElementById('aeWeek'))return;
  const switcher=document.createElement('div');
  switcher.id='aeWeekSwitch';switcher.setAttribute('role','group');switcher.setAttribute('aria-label','Vista do painel');
  switcher.innerHTML='<button data-view-today type="button" aria-pressed="true" aria-controls="aeTodayBoard">'+sun+'Hoje</button>'+
   '<button data-view-week type="button" aria-pressed="false" aria-controls="aeWeek">'+calendar+'Agenda</button>';
  card.id='aeTodayBoard';
  title.hidden=true;title.after(switcher);
  const panel=document.createElement('section');
  panel.id='aeWeek';panel.hidden=true;panel.setAttribute('aria-labelledby','aeWeekTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML=`
   <div class="aw-calendar">
    <div class="aw-top">
     <div><h3 id="aeWeekTitle">Agenda de entregas</h3><span class="aw-interval"></span></div>
     <div class="aw-nav">
      <button type="button" data-week-reset hidden>Voltar a hoje</button>
      <button type="button" data-week-shift="-1" aria-label="Sete dias anteriores">${arrow}</button>
      <button type="button" data-week-shift="1" aria-label="Sete dias seguintes">${arrow}</button>
     </div>
    </div>
    <div class="aw-days" role="group" aria-label="Encomendas pendentes por dia"></div>
   </div>
   <div class="aw-filters" role="group" aria-label="Filtrar prazos">
    <button type="button" data-range="all">7 dias <b></b></button>
    <button type="button" data-range="late">Em atraso <b></b></button>
    <button type="button" data-range="missing">Sem data <b></b></button>
   </div>
   <div class="aw-meta">
    <p role="status" aria-live="polite" aria-atomic="true" class="aw-summary"></p>
    <button class="aw-toggle" type="button" aria-controls="aeWeekWork" aria-expanded="false"></button>
   </div>
   <div class="aw-body"><div class="aw-orders"></div><aside id="aeWeekWork" class="aw-production" aria-label="Produção em falta"></aside></div>`;
  card.after(panel);
  const board=root.aeMountOrderBoardV1?.(panel,switcher,dateISO);
  const workshop=root.aeMountWorkshopV1?.(board?.panel||panel,switcher,dateISO);
  const supplies=root.aeMountSuppliesV1?.(workshop?.panel||board?.panel||panel,switcher,dateISO);
  const finance=root.aeMountFinanceV1?.(supplies?.panel||workshop?.panel||board?.panel||panel,switcher,dateISO);
  const products=root.aeMountProductsV1?.(finance?.panel||supplies?.panel||workshop?.panel||board?.panel||panel,switcher);
  const clients=root.aeMountClientsV1?.(products?.panel||finance?.panel||supplies?.panel||workshop?.panel||board?.panel||panel,switcher);
  const quotes=root.aeMountQuotesV1?.(clients?.panel||products?.panel||finance?.panel||supplies?.panel||workshop?.panel||board?.panel||panel,switcher);
  const sales=root.aeMountSalesV1?.(quotes?.panel||panel,switcher);
  const cash=root.aeMountCashDayV1?.(sales?.panel||panel,switcher,dateISO);
  const funds=root.aeMountFundsMonthV1?.(cash?.panel||panel,switcher,dateISO);
  const pricing=root.aeMountPricingV1?.(funds?.panel||panel,switcher);
  // O bloqueio fecha as fichas abertas. Repor apenas
  // a lista visível a partir dos dados atuais, sem reabrir a ficha anterior.
  root.aeResumeDashboardListsV1=()=>{
   if(!document.getElementById('dashboard')?.classList.contains('active'))return;
   navigation?.refresh();
   for(const ui of [sales,cash,funds,pricing])if(ui&&!ui.panel.hidden)ui.refresh();
   if(clients&&!clients.panel.hidden)clients.refresh();
   if(quotes&&!quotes.panel.hidden)quotes.refresh();
  };
  const openBoard=document.getElementById('aeOpenBoardFromOrders');
  if(board&&openBoard){
   openBoard.hidden=false;
   openBoard.addEventListener('click',()=>{
    go('dashboard');
    if(!document.getElementById('dashboard')?.classList.contains('active'))return;
    const trigger=switcher.querySelector('[data-view-board]');
    trigger.click();trigger.focus({preventScroll:true});
   });
  }
  const q=selector=>panel.querySelector(selector);
  let offset=0,range='all',anchor='';
  const days=Array.from({length:7},()=>{
   const btn=document.createElement('button');btn.type='button';
   btn.innerHTML='<span></span><strong></strong><small></small>';
   q('.aw-days').append(btn);return btn;
  });
  const put=(el,text)=>{if(el.textContent!==text)el.textContent=text};
  function render(){
   if(panel.hidden)return;
   const today=dateISO();
   if(anchor!==today){anchor=today;offset=0;range='all'}
   const model=period(source(true),today,offset,range,productionLineIgnoredV148);
   const from=model.days[0].date,to=model.days[6].date;
   put(q('.aw-interval'),dateLabel(from,from.slice(0,4)!==to.slice(0,4))+' – '+dateLabel(to,true));
   q('[data-week-reset]').hidden=!offset;
   for(const [i,el] of days.entries()){
    const {date,rows}=model.days[i],n=rows.length;
    el.dataset.day=date;
    el.dataset.occupied=String(!!n);
    el.setAttribute('aria-pressed',String(date===range));
    if(date===today)el.setAttribute('aria-current','date');else el.removeAttribute('aria-current');
    el.setAttribute('aria-label',long.format(atNoon(date))+' · '+count(n,'encomenda pendente','encomendas pendentes'));
    const weekday=short(date,dayName);
    put(el.querySelector('span'),date===today?'Hoje':weekday.slice(0,3));
    put(el.querySelector('strong'),String(Number(date.slice(8))));
    put(el.querySelector('small'),n?String(n):'–');
   }
   for(const btn of panel.querySelectorAll('[data-range]')){
    const name=btn.dataset.range;
    put(btn.querySelector('b'),String(model[name].length));
    btn.setAttribute('aria-pressed',String(range===name));
   }
   const caption=range==='missing'?'Sem data válida':range==='late'?'Prazos anteriores a hoje':range==='all'?'':long.format(atNoon(range));
   put(q('.aw-summary'),(caption?caption+' · ':'')+count(model.active.length,'encomenda pendente','encomendas pendentes'));
   const showWork=q('.aw-toggle');
   showWork.hidden=range==='missing'||model.jobs.length===0;
   put(showWork,count(model.units,'peça por produzir','peças por produzir'));
   q('.aw-orders').innerHTML=groups(model,today,range);
   q('.aw-production').innerHTML=sidebar(model,range);
   q('.aw-production').hidden=!model.active.length;
   panel.dataset.range=range;
  }
  switcher.addEventListener('click',event=>{
   const btn=event.target.closest('button');
   if(!btn)return;
   const on=btn.hasAttribute('data-view-week'),onBoard=!!board&&btn.hasAttribute('data-view-board');
   for(const choice of switcher.children)choice.setAttribute('aria-pressed',String(choice===btn));
   const onWork=!!workshop&&btn.hasAttribute('data-view-workshop');
   const onStock=!!supplies&&btn.hasAttribute('data-view-supplies');
   const onFinance=!!finance&&btn.hasAttribute('data-view-finance');
   const onProducts=!!products&&btn.hasAttribute('data-view-products');
   const onClients=!!clients&&btn.hasAttribute('data-view-clients');
   const onQuotes=!!quotes&&btn.hasAttribute('data-view-quotes');
   const extra=[['sales',sales],['cash',cash],['funds',funds],['pricing',pricing]];
   const chosen=extra.find(([key,ui])=>ui&&btn.hasAttribute('data-view-'+key))?.[1];
   card.hidden=on||onBoard||onWork||onStock||onFinance||onProducts||onClients||onQuotes||!!chosen;panel.hidden=!on;
   for(const [,ui] of extra)if(ui)ui.panel.hidden=ui!==chosen;
   if(quotes)quotes.panel.hidden=!onQuotes;
   if(onQuotes)quotes.refresh();
   if(clients)clients.panel.hidden=!onClients;
   if(onClients)clients.refresh();
   if(products)products.panel.hidden=!onProducts;
   if(onProducts)products.refresh();
   if(finance)finance.panel.hidden=!onFinance;
   if(onFinance)finance.refresh();
   if(supplies)supplies.panel.hidden=!onStock;
   if(onStock)supplies.refresh();
   if(workshop)workshop.panel.hidden=!onWork;
   if(onWork)workshop.refresh();
   if(board)board.panel.hidden=!onBoard;
   if(onBoard)board.refresh();
   if(on)render();
   chosen?.refresh();
  });
  panel.addEventListener('click',event=>{
   const btn=event.target.closest('button');
   if(!btn)return;
   if(btn.classList.contains('aw-toggle')){
    btn.setAttribute('aria-expanded',String(btn.getAttribute('aria-expanded')!=='true'));
    return;
   }
   if(btn.hasAttribute('data-week-reset')){
    range='all';offset=0;q('[data-range="all"]').focus({preventScroll:true});
   }else if(btn.dataset.weekShift){
    offset+=Number(btn.dataset.weekShift);range='all';
   }else if(btn.dataset.day)range=range===btn.dataset.day?'all':btn.dataset.day;
   else if(btn.dataset.range)range=btn.dataset.range;
   else return;
   render();
  });
  const navigation=root.aeMountNavigationV1?.(switcher);
  return {refresh(){navigation?.refresh();sales?.refresh();cash?.refresh();funds?.refresh();pricing?.refresh();render();board?.refresh();workshop?.refresh();supplies?.refresh();finance?.refresh();products?.refresh();clients?.refresh();quotes?.refresh()}};
 };
})(typeof window==='undefined'?globalThis:window);
