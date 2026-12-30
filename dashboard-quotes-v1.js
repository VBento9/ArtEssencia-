/* Acompanhamento de orçamentos. O simulador só é incluído no ficheiro autónomo. */
(function(root){
 'use strict';
 const clean=x=>typeof x==='string'||typeof x==='number'?String(x).trim():'';
 const term=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
 const esc=v=>escapeHtml(clean(v));
 const money=c=>Number.isSafeInteger(c)?euro(c/100):'Por confirmar';
 const date=d=>/^\d{4}-\d\d-\d\d$/.test(d)?d.split('-').reverse().join('/'):'Por definir';
 const lisbon=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',
  day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 // Os registos antigos podem trazer só a data civil. As horas com fuso
 // horário explícito têm de ser convertidas antes de se mostrar o dia.
 function stamp(value){
  const raw=clean(value),civil=raw.slice(0,10);
  if(!/^\d{4}-\d\d-\d\d$/.test(civil))return '';
  const d=new Date(civil+'T12:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==civil)return '';
  if(raw===civil)return civil;
  if(!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/i.test(raw))return '';
  const time=new Date(raw.replace(' ','T'));
  if(!Number.isFinite(time.getTime()))return '';
  return /(Z|[+-]\d\d:?\d\d)$/i.test(raw)?lisbon.format(time):raw.replace('T',' ');
 }
 const day=v=>date(stamp(v).slice(0,10));
 const list=arr=>Array.isArray(arr)?arr.filter(o=>o&&typeof o==='object'):[];
 const label={sent:'Enviado',deposit:'Falta sinal',ready:'Pronto a converter',converted:'Convertido',draft:'Rascunho',review:'A rever',closed:'Fechado'};
 const filters=[['all','Todos'],['sent','Enviados'],['deposit','Falta sinal'],['ready','Prontos'],['converted','Convertidos'],['review','A rever']];
 const glyph={
  doc:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4',
  search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 0 0 15 0Zm-2 5.5 5 5',
  next:'m9 6 6 6-6 6', close:'M6 6l12 12M6 18 18 6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  undo:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  check:'m5 12 4 4 10-10',alert:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v6m0 4h.01'
 };
 const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+glyph[k]+'"/></svg>';
 const ref=r=>esc(r.q.id)||'Sem referência';
 const name=r=>esc(r.q.client)||'Cliente por identificar';
 const badge=r=>'<span class="qt-badge qt-'+r.stage+'">'+(r.stage==='closed'?esc(r.status):label[r.stage])+'</span>';
 function parseAmount(v){
  const raw=clean(v);
  if(!/^\d+(?:[,.]\d{1,2})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split(/[,.]/),value=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(value)&&value>0?value:null;
 }
 function select(rows,key,search,sort){
  const terms=term(search).split(' ');
  const result=rows.filter(r=>{
   if(key!=='all'&&r.stage!==key)return false;
   const q=r.q,n=term([q.id,q.client,q.clientId,r.order?.id,r.status,label[r.stage],...list(q.items).flatMap(i=>[i.code,i.name])].map(clean).join(' '));
   return terms.every(t=>n.includes(t));
  });
  if(sort==='date')result.sort((a,b)=>(a.nextDate||'9999').localeCompare(b.nextDate||'9999'));
  if(sort==='total')result.sort((a,b)=>(b.total??-1)-(a.total??-1));
  if(sort==='name')result.sort((a,b)=>clean(a.q.client).localeCompare(clean(b.q.client),'pt-PT'));
  return result;
 }
 const canAct=r=>({sent:'accept',deposit:'pay',ready:'convert'})[r.stage]||'';
 const due=r=>esc(r.nextLabel)+(r.nextDate?' · '+date(r.nextDate):'');
 function progress(r){
  if(r.paid==null||!(r.total>0)||['review','closed','draft'].includes(r.stage))return '';
  return '<progress aria-label="Parte recebida do total" max="'+r.total+'" value="'+r.paid+'"></progress>';
 }
 function card(r,i){
  const lines=list(r.q.items),head=lines[0],item=head?esc(head.qty)+' × '+esc(head.name||head.code):'Sem artigos';
  const foot=r.stage==='converted'?'Saldo da encomenda':r.stage==='review'?'Estado original':r.stage==='closed'?'Estado':
   r.stage==='deposit'?'Falta para o sinal':r.stage==='ready'?'Recebido':r.pct===100?'Pagamento inicial':'Sinal previsto';
  const value=['closed','review'].includes(r.stage)?esc(r.status):money(r.stage==='converted'?r.balance:r.stage==='ready'?r.paid:r.stage==='deposit'?r.missing:r.required);
  return '<div class="qt-card" data-qt-id="'+ref(r)+'"><button type="button" data-qt-open="'+i+'" aria-haspopup="dialog">'+
   '<span class="qt-row"><span class="qt-ref">'+icon('doc')+ref(r)+'</span>'+badge(r)+'</span>'+
   '<strong class="qt-name">'+name(r)+'</strong><span class="qt-item">'+item+(lines.length>1?' + '+(lines.length-1):'')+'</span>'+
   '<span class="qt-row qt-numbers"><span><small>'+(r.stage==='converted'?'Encomenda':'Orçamento')+'</small><strong>'+money(r.total)+'</strong></span>'+
   '<span><small>'+foot+'</small><strong>'+value+'</strong></span></span>'+
   '<span class="qt-row qt-when '+(r.overdue?'qt-late':'')+'">'+icon(r.stage==='review'?'alert':'clock')+'<span>'+due(r)+'</span>'+icon('next')+'</span></button></div>';
 }
 const pair=(a,b)=>'<div class="qt-pair"><span>'+a+'</span><strong>'+b+'</strong></div>';
 function summary(r){
  const q=r.q,lines=list(q.items);
  const changed=r.stage==='converted'&&r.delivery&&r.delivery!==r.eventDate;
  return '<div class="qt-dates"><div><small>Validade</small>'+date(r.validUntil)+'</div><div><small>'+
   (changed?'Entrega da encomenda':'Entrega ou evento')+'</small>'+date(changed?r.delivery:r.eventDate)+'</div></div>'+
   (changed?pair('Entrega ou evento na proposta',date(r.eventDate)):'')+
   '<h5>Proposta</h5>'+lines.map(l=>{
    const qty=Number(l.qty),price=Number(l.price);
    const total=qty>0&&clean(l.price)!==''&&price>=0?Math.round(qty*price*100):null;
    return pair(esc(l.qty)+' × '+esc(l.name||l.code),money(total));
   }).join('')+(r.discount?pair('Desconto','−'+money(r.discount)):'')+
   (r.linked?pair('Total da proposta',money(r.quoteTotal)):'')+
   '<h5>Condições de pagamento</h5>'+pair(r.pct===100?'Pagamento antecipado':'Sinal de '+esc(r.pct)+'%',money(r.required))+
   (r.dueDate?pair('Saldo até',date(r.dueDate)):'')+
   (r.stage==='deposit'?'<p class="qt-note">Faltam '+money(r.missing)+' para atingir o valor inicial.</p>':'')+
   (r.stage==='sent'?'<p class="qt-note">A aguardar a resposta do cliente.</p>':'')+
   (r.stage==='converted'?'<p class="qt-note">O pagamento do orçamento já está incluído na encomenda '+esc(r.order.id)+'.</p>':'');
 }
 function payments(r){
  const history=list(r.q.paymentHistory);
  return '<h5>Recebimentos do orçamento</h5>'+
   (history.length?history.map(p=>pair(day(p.date)+' · '+esc(p.method||r.q.paymentMethod),money(clean(p.amount)?Math.round(Number(p.amount)*100):null))).join(''):
    '<p class="qt-note">'+(r.quotePaid?'Recebimento sem movimento detalhado.':'Sem pagamentos registados.')+'</p>')+
   pair('Total recebido no orçamento',money(r.quotePaid))+
   (r.stage==='converted'?'<h5>Encomenda '+esc(r.order.id)+'</h5>'+pair('Recebido depois da conversão',money(r.paid-r.quotePaid))+
    pair('Recebido no total',money(r.paid))+'<p class="qt-note">O sinal conta uma única vez. Os próximos pagamentos pertencem à encomenda.</p>':
    !['review','closed'].includes(r.stage)?pair('Valor inicial em falta',money(r.missing)):'')+
   (r.balance>0&&r.dueDate&&!['review','closed'].includes(r.stage)?pair('Data prevista para o saldo',date(r.dueDate)):'');
 }
 function history(r){
  const states=list(r.q.statusHistory);
  const log=states.map((s,i)=>({stamp:stamp(s.date),label:esc(s.to||s.status)||'Estado por confirmar',i}));
  if(!log.length&&r.q.created)log.push({stamp:stamp(r.q.created),label:'Orçamento criado',i:-1});
  if(r.stage==='converted'&&r.q.convertedAt&&!states.some(s=>s.to==='Convertido'||s.status==='Convertido'))
   log.push({stamp:stamp(r.q.convertedAt),label:'Convertido',i:log.length});
  list(r.q.paymentHistory).forEach(p=>log.push({stamp:stamp(p.date),label:'Recebido · '+money(clean(p.amount)?Math.round(Number(p.amount)*100):null),i:0}));
  log.sort((a,b)=>a.stamp.localeCompare(b.stamp)||a.i-b.i);
  return (log.length?log.map(e=>'<div class="qt-event"><span></span><div><small>'+date(e.stamp.slice(0,10))+'</small><strong>'+e.label+'</strong></div></div>').join(''):
   '<p class="qt-note">Sem alterações registadas.</p>')+(r.stage==='converted'?pair('Encomenda',esc(r.order.id)):'');
 }
 if(typeof module==='object'&&module.exports){module.exports={select,parseAmount,card,summary,payments,history,canAct};return}
 root.aeMountQuotesV1=function(anchor,switcher){
  const tab=document.createElement('button'),panel=document.createElement('section');
  tab.type='button';tab.dataset.viewQuotes='';tab.setAttribute('aria-pressed','false');
  tab.setAttribute('aria-controls','aeQuotes');tab.innerHTML=icon('doc')+'Orçamentos';switcher.append(tab);
  panel.id='aeQuotes';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeQtTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML='<header class="qt-header"><div><h3 id="aeQtTitle">Orçamentos</h3><span>Prazos, sinais e encomendas</span></div>'+
   '<div class="qt-tools"><label>'+icon('search')+'<input autocomplete="off" type="search" id="aeQuoteSearch" aria-label="Pesquisar por cliente, referência ou artigo" placeholder="Cliente, referência ou artigo…"></label>'+
   '<select aria-label="Ordenar orçamentos"><option value="">Ordem da lista</option><option value="date">Próximo prazo</option><option value="total">Maior total</option><option value="name">Cliente A a Z</option></select></div></header>'+
   '<div class="qt-filters" role="group" aria-label="Filtrar orçamentos">'+filters.map(([k,t])=>'<button type="button" data-qt-filter="'+k+'">'+t+' <b></b></button>').join('')+'</div>'+
   '<p class="qt-alert" data-qt-offline hidden>Dados por confirmar. A consulta usa a última leitura disponível.</p>'+
   '<div class="qt-info"><span role="status"></span><button type="button" data-qt-reset hidden>Limpar filtros</button><button type="button" data-qt-restart hidden>'+icon('undo')+'Repor exemplo</button></div>'+
   '<div class="qt-list"></div><button hidden type="button" data-qt-more>Ver mais orçamentos</button>'+
   '<dialog id="aeQuoteDialog" aria-labelledby="aeQtName"><div class="qt-title"><div></div><button type="button" data-qt-close autofocus aria-label="Fechar ficha">'+icon('close')+'</button></div>'+
   '<div class="qt-totals"></div><div class="qt-tabs" role="group" aria-label="Detalhes do orçamento">'+
   '<button type="button" data-qt-tab="summary">Resumo</button><button type="button" data-qt-tab="payments">Pagamentos</button><button type="button" data-qt-tab="history">Histórico</button></div>'+
   '<div class="qt-detail"></div><div class="qt-msg" role="status" hidden></div><div class="qt-actions"></div></dialog>';
  anchor.after(panel);
  const el=s=>panel.querySelector(s),field=el('input'),sort=el('select'),grid=el('.qt-list'),box=el('dialog'),content=el('.qt-detail');
  const read=document.getElementById('dashboardReadV1'),buttons=[...panel.querySelectorAll('[data-qt-filter]')];
  let rows=[],shown=[],key='all',limit=18,selected=null,section='summary',pending='';
  const simulation=()=>typeof root.aeQuoteSimulationV1==='function'&&typeof exampleMode!=='undefined'&&exampleMode==='quotes';
  const actionText={accept:'Simular aceitação',pay:'Simular pagamento',convert:'Simular conversão'};
  function paint(){
   const subset=select(rows,'all',field.value,sort.value);
   for(const b of buttons){
    b.setAttribute('aria-pressed',String(key===b.dataset.qtFilter));
    b.querySelector('b').textContent=subset.filter(r=>b.dataset.qtFilter==='all'||r.stage===b.dataset.qtFilter).length;
   }
   shown=subset.filter(r=>key==='all'||r.stage===key);
   el('[data-qt-reset]').hidden=key==='all'&&!field.value&&!sort.value;
   el('[data-qt-restart]').hidden=!simulation();
   el('[data-qt-more]').hidden=shown.length<=limit;
   el('.qt-info [role=status]').textContent=shown.length?(shown.length>limit?limit+' de ':'')+shown.length+(shown.length===1?' orçamento':' orçamentos'):
    !rows.length?'Sem orçamentos':'Nenhum resultado';
   if(key==='all'){
    const drafts=shown.filter(r=>r.stage==='draft').length,closed=shown.filter(r=>r.stage==='closed').length;
    el('.qt-info [role=status]').textContent+=(drafts?' · '+drafts+(drafts===1?' rascunho':' rascunhos'):'')+
     (closed?' · '+closed+(closed===1?' fechado':' fechados'):'');
   }
   grid.innerHTML=shown.slice(0,limit).map(card).join('');
  }
  function message(text){
   el('.qt-msg').textContent=text;
   el('.qt-msg').hidden=!text;
  }
  function details(id){
   section=id;pending='';message('');
   el('.qt-tabs').hidden=false;
   for(const b of box.querySelectorAll('[data-qt-tab]'))b.setAttribute('aria-pressed',String(b.dataset.qtTab===id));
   const r=selected;content.innerHTML=(id==='payments'?payments:id==='history'?history:summary)(r);content.scrollTop=0;
   const actions=el('.qt-actions');
   const a=canAct(r);
   if(r.stage==='converted')actions.innerHTML='<button class="qt-main" type="button" data-qt-order>Abrir '+esc(r.order.id)+icon('next')+'</button>';
   else if(!el('[data-qt-offline]').hidden)actions.textContent='Dados por confirmar.';
   else if(a&&simulation())actions.innerHTML='<button class="qt-main" type="button" data-qt-action="'+a+'">'+actionText[a]+icon('next')+'</button>';
   else if(a)actions.textContent='Para atualizar o estado ou o pagamento, usa o módulo Orçamentos.';
   else actions.textContent='';
  }
  function show(r,id='summary'){
   if(!r)return;
   selected=r;
   el('.qt-title>div').innerHTML='<div class="qt-ref">'+ref(r)+badge(r)+'</div><h4 id="aeQtName">'+name(r)+'</h4>';
   const alert=r.issues.length?'<p class="qt-alert">'+esc(r.issues.join(' '))+'</p>':'';
   const proposed=['sent','draft','review','closed'].includes(r.stage);
   el('.qt-totals').innerHTML=alert+'<div class="qt-metrics"><div><small>'+(r.stage==='converted'?'Encomenda':'Total')+'</small><strong>'+money(r.total)+'</strong></div>'+
    '<div><small>Recebido</small><strong>'+money(r.paid)+'</strong></div><div><small>'+(proposed?'Valor inicial':'Por receber')+'</small><strong>'+money(proposed?r.required:r.balance)+'</strong></div></div>'+
    (proposed?'':progress(r));
   details(id);if(!box.open)box.showModal();
  }
  function request(action){
   if(!simulation()||action!==canAct(selected)||!el('[data-qt-offline]').hidden)return;
   pending=action;message('');el('.qt-tabs').hidden=true;
   const r=selected;
   const confirm=action==='accept'?'Confirmar aceitação':action==='pay'?'Confirmar pagamento':'Criar encomenda';
   content.innerHTML='<h5>'+actionText[action]+'</h5>'+
    (action==='pay'?'<label for="aeQuoteAmount">Valor recebido em euros</label><input id="aeQuoteAmount" inputmode="decimal" type="text" autocomplete="off" value="'+(r.missing/100).toFixed(2).replace('.',',')+'">'+
      '<p class="qt-note">Para completar o sinal faltam '+money(r.missing)+'. O pagamento pode ser parcial.</p>':
     action==='accept'?'<p>Confirmas que o cliente aceitou o orçamento '+ref(r)+' de '+money(r.total)+'?</p>':
     '<p>A encomenda ficará confirmada para '+date(r.eventDate)+', com '+money(r.paid)+' já recebidos e '+money(r.balance)+' por receber.</p>')+
    '<p class="qt-note">Esta simulação só altera o exemplo aberto. Não envia mensagens nem movimenta dinheiro.</p>';
   content.scrollTop=0;
   el('.qt-actions').innerHTML='<button type="button" data-qt-cancel>Cancelar</button><button class="qt-main" type="button" data-qt-confirm>'+confirm+'</button>';
   (el('#aeQuoteAmount')||el('[data-qt-cancel]')).focus({preventScroll:true});
  }
  function confirmAction(){
   if(!pending||!selected||!simulation()||read?.dataset.confirmed!=='true')return;
   const value=pending==='pay'?parseAmount(el('#aeQuoteAmount')?.value):null;
   if(pending==='pay'&&(!value||value>selected.balance))return message('Indica um valor positivo até '+money(selected.balance)+', com até duas casas decimais.');
   const q=selected.q,action=pending;pending='';
   const result=root.aeQuoteSimulationV1(db,q,action,todayISO(),value);
   if(result.ok)renderDashboard();
   refresh();
   const current=rows.find(t=>t.q===q);
   if(!current)return;
   show(current);message(result.message);
   (el('[data-qt-order]')||el('[data-qt-action]')||el('[data-qt-close]')).focus({preventScroll:true});
  }
  function clearBox(){
   pending='';selected=null;message('');
   for(const s of ['.qt-title>div','.qt-totals','.qt-detail','.qt-actions'])el(s).replaceChildren();
  }
  function reset(){field.value='';sort.value='';key='all';limit=18;paint()}
  root.aeClearQuotesV1=()=>{
   if(box.open)box.close();clearBox();rows=[];shown=[];reset();
  };
  function refresh(){
   if(panel.hidden)return;
   rows=root.aeQuoteTrackingV1(db,todayISO());
   el('[data-qt-offline]').hidden=read?.dataset.confirmed==='true';
   paint();
   if(box.open&&selected){
    const same=rows.find(r=>r.q===selected.q);
    if(!same)box.close();
    else show(same,section);
   }
  }
  field.addEventListener('input',()=>{limit=18;paint()});
  sort.addEventListener('change',()=>{limit=18;paint()});
  box.addEventListener('close',()=>{if(!box.open)clearBox()});
  panel.addEventListener('click',event=>{
   const b=event.target.closest('button');
   if(!b)return;
   if(b.hasAttribute('data-qt-close'))box.close();
   else if(b.dataset.qtFilter){key=b.dataset.qtFilter;limit=18;paint()}
   else if(b.hasAttribute('data-qt-reset')){reset();field.focus({preventScroll:true})}
   else if(b.hasAttribute('data-qt-restart')&&simulation())restoreQuotesDemo();
   else if(b.hasAttribute('data-qt-more')){const start=limit;limit+=18;paint();grid.querySelectorAll('[data-qt-open]')[start]?.focus()}
   else if(b.hasAttribute('data-qt-open'))show(shown[Number(b.dataset.qtOpen)]);
   else if(b.dataset.qtTab&&selected)details(b.dataset.qtTab);
   else if(b.dataset.qtAction&&selected)request(b.dataset.qtAction);
   else if(b.hasAttribute('data-qt-cancel')&&selected){details(section);el('[data-qt-action]')?.focus({preventScroll:true})}
   else if(b.hasAttribute('data-qt-confirm'))confirmAction();
   else if(b.hasAttribute('data-qt-order')&&selected){
    const o=selected.order;
    const valid=o&&root.aeQuoteTrackingV1(db,todayISO()).some(r=>r.q===selected.q&&r.stage==='converted'&&r.order===o);
    box.close();if(valid)showOrder(o.id);else refresh();
   }
  });
  const shortcut=document.getElementById('aeOpenQuoteList');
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
