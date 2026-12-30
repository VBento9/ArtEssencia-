/* Quadro de encomendas. A ficha e a Produção mantêm as operações de negócio. */
(function(root){
 'use strict';
 const titles={request:'Por confirmar',confirmed:'Confirmadas',making:'Em produção',ready:'Prontas',delivered:'Entregues',review:'A rever'};
 const singular={...titles,confirmed:'Confirmada',ready:'Pronta',delivered:'Entregue'};
 const stages=new Map([['Pedido','request'],['Confirmada','confirmed'],['Confirmado','confirmed'],
  ['Em produção','making'],['Produção','making'],['Pronta','ready'],['Entregue','delivered']]);
 const stagesActive=['request','confirmed','making','ready'];
 const filters={all:'Ativas',today:'Hoje',late:'Em atraso',missing:'Sem data',due:'Por receber',delivered:'Entregues'};
 const pageSize=12;
 const stamp=s=>typeof s==='string'&&s>='0001-01-01'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00Z'))&&new Date(s+'T12:00Z').toISOString().slice(0,10)===s;
 const clock=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)?t:'';
 const datePT=d=>d.slice(8)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
 const esc=v=>escapeHtml(String(v??''));
 function eligible(o){
  return o&&!o.voidedAt&&o.source!=='direct_sale'&&!['Cancelado','Cancelada'].includes(o.status);
 }
 function appointment(o){
  const read=root.ArtEssenciaOrderPickupNotice?.appointment;
  if(typeof read==='function')return read(o);
  // A consulta isolada também aceita marcações anteriores ao registo do local.
  const t=o.pickupNoticeV1;
  return o.status==='Pronta'&&!o.deliveredAt&&!o.promoReconciliationPending?.newOrder&&o.deliveryMethod!=='local_delivery'&&
   t?.state==='agendado'&&stamp(t.date)&&clock(t.time)?t:null;
 }
 function project(orders,today,done){
  const seen=new Map();
  for(const o of orders){
   const key=String(o?.id??'');
   seen.set(key,(seen.get(key)||0)+1);
  }
  return orders.filter(eligible).map(o=>{
   const id=String(o.id??''),unique=!!id.trim()&&seen.get(id)===1;
   const delivered=o.status==='Entregue',voucher=!!o.promoReconciliationPending?.newOrder;
   const checkDelivery=!delivered&&!!o.deliveredAt;
   const lane=unique&&!checkDelivery?(stages.get(o.status)||'review'):'review';
   const pickup=appointment(o);
   const date=pickup?.date||(stamp(o.delivery)?o.delivery:'');
   const time=pickup?.time||clock(o.deliveryTime);
   const bucket=delivered?'delivered':checkDelivery?'review':!date?'missing':date<today?'late':date===today?'today':'next';
   const raw=delivered?String(o.deliveredAt||''):'';
   const completedDate=stamp(raw)?raw:stamp(raw.slice(0,10))&&raw[10]==='T'&&Number.isFinite(Date.parse(raw))?
    productionLisbonTodayV1(new Date(raw)):'';
   const completedAt=completedDate&&raw[10]==='T'?Date.parse(raw):Number.MIN_SAFE_INTEGER;
   const total=calcOrder(o).total;
   const payment=!unique?{label:'Saldo por confirmar',due:0}:voucher?{label:'Voucher por confirmar',due:0}:dashboardPaymentV1(o,total);
   const canProduce=unique&&!!date&&!voucher&&!checkDelivery&&Array.isArray(o.items)&&o.items.length>0&&dashboardProductionPendingV1(o,done);
   const items=(Array.isArray(o.items)?o.items:[]).filter(l=>l&&['number','string'].includes(typeof l.qty)&&Number.isFinite(Number(l.qty))&&
    Number(l.qty)>0&&!['quote_discount','quote_adjustment','quote_extra'].includes(l.type));
   return {o,id,lane,unique,delivered,date,time,scheduled:!!pickup,bucket,completedDate,completedAt,canProduce,items,payment,total,voucher};
  }).sort((a,b)=>{
   if(a.delivered!==b.delivered)return a.delivered?1:-1;
   const cmp=a.delivered?b.completedDate.localeCompare(a.completedDate)||b.completedAt-a.completedAt:
    (a.date||'9999-12-31').localeCompare(b.date||'9999-12-31')||
    (a.time||'99:99').localeCompare(b.time||'99:99');
   return cmp||a.id.localeCompare(b.id,'pt-PT',{numeric:true});
  });
 }
 function select(rows,query,filter,phase){
  const matchesOrder=orderQueryV1(query);
  const hits=rows.filter(r=>matchesOrder(r.o));
  const matches=(r,k)=>k==='all'?!r.delivered:k==='due'?r.payment.due>0:r.bucket===k;
  const counts=Object.fromEntries(Object.keys(filters).map(k=>[k,hits.filter(r=>matches(r,k)).length]));
  const pool=hits.filter(r=>matches(r,filter));
  const laneCounts=Object.fromEntries(Object.keys(titles).map(k=>[k,pool.filter(r=>r.lane===k).length]));
  const selected=phase?pool.filter(r=>r.lane===phase):pool;
  return {counts,laneCounts,selected};
 }
 if(typeof module==='object'&&module.exports){module.exports={project,select,stamp};return}
 const glyphs={
  board:'M3 4h18v16H3z M9 4v16 M15 4v16 M6 8v3 M12 8v6 M18 8v2',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  request:'M4 5h16v15H4z M8 3v4 M16 3v4 M8 12h8 M8 16h4',
  confirmed:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 6-7',
  making:'M6 12h12v9H6z M12 12v-2 M12 9c-5 0-3-4 0-8 1 3 6 6 0 8Z M6 16h12',
  ready:'M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8C1 7 9-3 12 8c3-11 11-1 0 0Z',
  delivered:'M2 5h13v13H8 M4 18H2V5 M15 10h4l3 4v4h-1 M15 18h2 M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M21 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  review:'M12 3 2 21h20L12 3ZM12 10v4m0 3v.1'
 };
 const icon=key=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+glyphs[key]+'"/></svg>';
 function deadline(r){
  if(r.delivered)return r.completedDate?'Entregue · '+datePT(r.completedDate):'Entrega registada';
  if(r.bucket==='review')return 'Verificar entrega';
  if(!r.date)return 'Sem data';
  const day=r.bucket==='today'?'Hoje':(r.bucket==='late'?'Em atraso · ':'')+datePT(r.date);
  const label=r.scheduled?'Levantamento · ':
   r.o.status==='Pronta'&&r.o.pickupNoticeV1?.state==='agendado'?'Entrega prevista · ':'';
  return label+day+(r.time?' · '+r.time:'');
 }
 function card(r){
  const {o,id,lane,unique,items,payment,voucher}=r,ref=esc(id);
  const first=items[0];
  const item=first?esc(first.qty)+' × '+esc(first.name||first.code||'Artigo')+
   (items.length>1?' · +'+(items.length-1):''):'Sem artigos identificados';
  const info=!unique?'Verificar referência':voucher?'Verificar voucher':
   lane==='review'&&r.bucket!=='review'?'Verificar estado':'';
  const actions=unique?'<div class="ob-actions">'+
   (r.canProduce?'<button type="button" class="ob-make" data-dashboard-production="'+ref+'" aria-label="Abrir produção da encomenda '+ref+'">Produção</button>':'')+
   '<button type="button" class="ob-open" data-dashboard-order="'+ref+'" aria-label="Abrir encomenda '+ref+'">Abrir ficha</button></div>':'';
  return '<article class="ob-card" data-lane="'+lane+'" data-board-card="'+ref+'" data-state="'+lane+'">'+
   '<div class="ob-stamp"><span data-bucket="'+r.bucket+'">'+esc(deadline(r))+'</span><small>'+esc(id||'Sem referência')+'</small></div>'+
   '<div class="ob-name"><strong>'+esc(o.client||'Cliente')+'</strong><span>'+singular[lane]+'</span></div>'+
   '<p class="ob-item">'+item+'</p>'+
   (info?'<p class="ob-info">'+esc(info)+'</p>':'')+
   '<div class="ob-cash"><b>'+(voucher?'Provisório':Number.isFinite(r.total)&&r.total>=0?esc(euro(r.total)):'A verificar')+'</b>'+
    '<span class="'+(payment.due?'ob-due':payment.label==='Pagamento OK'?'':'ob-pending')+'">'+esc(payment.label)+'</span></div>'+actions+'</article>';
 }
 root.aeMountOrderBoardV1=function(anchor,switcher,dateISO){
  const panel=document.createElement('section'),tab=document.createElement('button');
  tab.type='button';tab.dataset.viewBoard='';tab.setAttribute('aria-pressed','false');
  tab.setAttribute('aria-controls','aeOrderBoard');tab.innerHTML=icon('board')+'Quadro';
  switcher.append(tab);
  panel.id='aeOrderBoard';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeBoardTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML=`
   <div class="ob-title"><h3 id="aeBoardTitle">Quadro de encomendas</h3>
    <div class="ob-tools"><label>${icon('search')}<input type="search" autocomplete="off" id="aeBoardSearch" placeholder="Cliente, artigo, fragrância…" aria-label="Pesquisar por cliente, referência, contacto, artigo ou fragrância"></label>
     <button id="aeBoardClear" type="button">Limpar</button></div>
   </div>
   <div class="ob-filters" role="group" aria-label="Filtrar encomendas">${Object.entries(filters).map(([k,t])=>'<button type="button" data-board-filter="'+k+'">'+t+' <b></b></button>').join('')}</div>
   <div class="ob-meta"><p role="status" aria-live="polite" aria-atomic="true"></p><button class="ob-reset-lane" type="button" hidden>Todos os estados</button></div>
   <div class="ob-heads" role="group" aria-label="Escolher estado"></div>
   <div class="ob-results"></div>`;
  anchor.after(panel);
  const get=s=>panel.querySelector(s),field=get('#aeBoardSearch');
  let phase='',filter='all',rows=[],expanded=new Set(),narrow=false,rendered=[],lastHtml='';
  const setText=(el,v)=>{if(el.textContent!==v)el.textContent=v};
  function render(){
   if(panel.hidden)return;
   narrow=panel.clientWidth<970;
   const model=select(rows,field.value,filter,phase),shown=model.selected;
   const due=filter==='due',archived=filter==='delivered';
   const lanes=archived?['delivered']:stagesActive.slice();
   if(due&&model.laneCounts.delivered)lanes.push('delivered');
   if(model.laneCounts.review||phase==='review')lanes.push('review');
   if(phase&&!lanes.includes(phase)&&!model.laneCounts[phase]){phase='';return render()}
   const flat=narrow||!!phase||lanes.length>4||archived;
   panel.dataset.flat=String(flat);
   for(const btn of panel.querySelectorAll('[data-board-filter]')){
    const name=btn.dataset.boardFilter;
    btn.setAttribute('aria-pressed',String(filter===name));
    setText(btn.querySelector('b'),String(model.counts[name]));
   }
   const count=shown.length;
   let summary=count+(count===1?' encomenda':' encomendas')+(phase?' · '+titles[phase]:'');
   if(due)summary+=' · '+euro(shown.reduce((n,r)=>n+Math.round(r.payment.due*100),0)/100)+' por receber'+(shown.some(r=>r.delivered)?' · Inclui entregues':'');
   else if(!archived&&count>1)summary+=' · Por prazo de entrega';
   else if(archived)summary+=' · Mais recentes primeiro';
   setText(get('.ob-meta p'),summary);
   get('#aeBoardClear').disabled=!(field.value||filter!=='all'||phase);
   get('.ob-reset-lane').hidden=!phase;
   const heads=get('.ob-heads');
   heads.hidden=archived;
   for(const el of Array.from(heads.children))if(!lanes.includes(el.dataset.boardPhase))el.remove();
   for(const key of lanes){
    let el=heads.querySelector('[data-board-phase="'+key+'"]');
    if(!el){
     el=document.createElement('button');el.type='button';el.dataset.boardPhase=key;el.dataset.state=key;
     el.innerHTML=icon(key)+'<span>'+titles[key]+'</span><b></b>';heads.append(el);
    }
    el.setAttribute('aria-pressed',String(phase===key));
    setText(el.querySelector('b'),String(model.laneCounts[key]));
   }
   rendered=[];
   function group(data,key){
    const limit=expanded.has(key)?data.length:pageSize;
    const visible=data.slice(0,limit);
    rendered.push(...visible);
    const rest=data.length-visible.length;
    return '<div class="ob-lane" data-lane="'+key+'">'+(visible.length?visible.map(card).join(''):'<p class="ob-none">Sem encomendas</p>')+
     (rest>0?'<button type="button" data-board-more="'+key+'">Ver mais '+rest+'</button>':'')+'</div>';
   }
   const focused=document.activeElement,body=get('.ob-results');
   const slot=body.contains(focused)?[focused.dataset.dashboardOrder,focused.dataset.dashboardProduction]:null;
   const markup=!count?'<div class="ob-empty">'+icon('board')+'<p>'+(field.value||phase||filter!=='all'?'Sem encomendas para esta seleção.':'Sem encomendas ativas.')+'</p></div>':
    flat?group(shown,phase||'list'):lanes.map(k=>group(shown.filter(r=>r.lane===k),k)).join('');
   if(lastHtml!==markup){
    lastHtml=markup;
    body.innerHTML=markup;
    if(slot){
     const key=slot[0]!=null?'dashboardOrder':'dashboardProduction',id=slot[0]??slot[1];
     Array.from(body.querySelectorAll('button')).find(b=>id!=null&&b.dataset[key]===id)?.focus({preventScroll:true});
    }
   }
  }
  function refresh(){
   if(panel.hidden)return;
   rows=project(Array.isArray(db.orders)?db.orders:[],dateISO(),orderAlreadyProducedIds());
   render();
  }
  function reset(){
   field.value='';filter='all';phase='';expanded.clear();refresh();
  }
  document.getElementById('orderDialog')?.addEventListener('close',refresh);
  field.addEventListener('input',()=>{expanded.clear();render()});
  panel.addEventListener('click',event=>{
   const button=event.target.closest('button');
   if(!button)return;
   const d=button.dataset;
   if(d.dashboardOrder!=null||d.dashboardProduction!=null){
    event.stopPropagation();
    const id=d.dashboardOrder??d.dashboardProduction;
    const record=rendered.find(r=>r.unique&&r.id===id);
    const matches=(db.orders||[]).filter(o=>String(o?.id??'')===id);
    const current=matches[0];
    if(!record||matches.length!==1||!eligible(current)||record.o!==current){
     refresh();return toast('A encomenda mudou. Confirma a ficha no quadro atualizado.');
    }
    if(d.dashboardProduction!=null&&record.canProduce&&!current.deliveredAt&&Array.isArray(current.items)&&current.items.length&&stamp(current.delivery)&&
       !current.promoReconciliationPending?.newOrder&&dashboardProductionPendingV1(current,orderAlreadyProducedIds())){
     return dashboardGoProduction(current.id);
    }
    return showOrder(current.id);
   }
   if(button.id==='aeBoardClear'){reset();field.focus();return}
   if(d.boardMore){
    const lane=button.closest('.ob-lane'),n=lane.querySelectorAll('article').length;
    expanded.add(d.boardMore);render();
    const updated=Array.from(panel.querySelectorAll('.ob-lane')).find(el=>el.dataset.lane===d.boardMore);
    updated?.querySelectorAll('article')[n]?.querySelector('button')?.focus();return;
   }
   if(d.boardFilter){filter=d.boardFilter;phase=''}
   else if(d.boardPhase)phase=phase===d.boardPhase?'':d.boardPhase;
   else if(button.classList.contains('ob-reset-lane')){phase='';field.focus({preventScroll:true})}
   else return;
   expanded.clear();render();
  });
  if(typeof ResizeObserver==='function'){
   new ResizeObserver(()=>{if(!panel.hidden&&narrow!==(panel.clientWidth<970))render()}).observe(panel);
  }
  return {panel,refresh,reset};
 };
})(typeof window==='undefined'?globalThis:window);
