/* Caixa diária · consulta do livro de movimentos do dia civil de Lisboa. */
(function(root){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
 const euros=n=>Number.isSafeInteger(n)?fmt.format(n/100):'—';
 const signed=n=>(n>0?'+':n<0?'−':'')+euros(Math.abs(n));
 const count=n=>n===1?'1 movimento':n+' movimentos';
 const icons={
  bank:'M3 6h18v12H3zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M6 12h.2M18 12h.2',
  in:'M18 6L6 18M6 8v10h10',out:'M6 18 18 6M8 6h10v10',
  close:'M5 5l14 14m0-14L5 19',next:'M9 5l7 7-7 7',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  transfer:'M3 7h17m-5-5 5 5-5 5M21 17H4m5 5-5-5 5-5',
  phone:'M6 2h12v20H6zM11 18h2',card:'M3 5h18v14H3zM3 10h18M6 15h3',
 };
 const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg>';
 const btn=(k,label,cls='',extra='')=>'<button type="button" class="'+cls+'" data-k-'+k+' '+extra+'>'+label+'</button>';
 const opt=(name,value=name,selected=false)=>'<option value="'+esc(value)+'"'+(selected?' selected':'')+'>'+esc(name)+'</option>';
 const line=(label,amount,cls='')=>'<div class="kd-line '+cls+'"><span>'+esc(label)+'</span><b>'+esc(amount)+'</b></div>';
 const source=(typeof module==='object'&&module.exports?require('./daily-cash-v1.js'):root.aeDailyCashV1)?.sourceOf;
 function rowHTML(c,i){
  const positive=c.signed>0;
  return btn('row="'+i+'"','<span class="kd-arrow">'+icon(positive?'in':'out')+'</span><span class="kd-item">'+
   '<b>'+esc(c.desc)+'</b><small>'+esc(c.method)+' · '+esc(c.type)+'</small></span><b class="kd-sum">'+
   signed(c.signed)+'</b>'+icon('next'),'kd-row '+(positive?'kd-pos':'kd-neg'));
 }

 function detailHTML(r){
  return '<div class="kd-brief">'+line(r.desc,signed(r.signed),'kd-detail')+
   line('Meio',r.method)+line('Origem',source?.(r)||'Movimento')+line('Referência',r.id)+
   (r.orderId?line('Encomenda',r.orderId):'')+(r.quoteId?line('Orçamento',r.quoteId):'')+
   (r.purchaseId?line('Compra',r.purchaseId):'')+(r.paymentId?line('Pagamento',r.paymentId):'')+'</div>';
 }
 if(typeof module==='object'&&module.exports){module.exports={rowHTML,detailHTML};return}
 root.aeMountCashDayV1=function(anchor,switcher){
  const model=root.aeDailyCashV1,doc=document,read=doc.getElementById('dashboardReadV1');
  if(!model||!anchor||!switcher||doc.getElementById('aeCashDay'))return;
  function confirmed(){
   try{
    return read?.dataset.confirmed==='true'&&!doc.querySelector('.app')?.inert&&
     !root.localAccountMismatchV1?.()&&(!root.fullReadConfirmedV1||root.fullReadConfirmedV1());
   }catch{return false}
  }
  const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'});
  const day=()=>clock.format(new Date());
  const tab=doc.createElement('button'),panel=doc.createElement('section');
  tab.type='button';tab.dataset.viewCash='';tab.setAttribute('aria-controls','aeCashDay');
  tab.setAttribute('aria-pressed','false');tab.textContent='Caixa';switcher.append(tab);
  panel.id='aeCashDay';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeKTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  const methods=model.methods.map(m=>opt(m)).join('');

  panel.innerHTML='<header class="kd-head"><h3 id="aeKTitle">Caixa diária</h3><time></time><span data-k-state></span></header>'+
   '<div class="kd-alert" role="status" hidden></div>'+
   '<div class="kd-grid"><div class="kd-hero"></div><div class="kd-totals"></div>'+
   '<div class="kd-actions">'+btn('native','Abrir Caixa e movimentos '+icon('next'),'kd-primary')+'</div><section class="kd-book"><div class="kd-line"><h4>Movimentos</h4><small data-k-num></small></div>'+
   '<div class="kd-filters"><label class="kd-search">'+icon('search')+
    '<input type="search" data-k-search aria-label="Pesquisar movimentos" autocomplete="off" placeholder="Pesquisar movimentos"></label>'+
   '<select data-k-filter aria-label="Meio de pagamento">'+opt('Todos os meios','all')+methods+'</select>'+
   '<select data-k-type aria-label="Tipo de movimento">'+opt('Todos os tipos','all')+opt('Entradas','Entrada')+opt('Saídas e despesas','out')+opt('Saídas','Saída')+opt('Despesas','Despesa')+'</select></div>'+
   '<div class="kd-rows"></div><div class="kd-sub"></div></section>'+
   '<aside class="kd-side"><section class="kd-bank"><h4>Por meio de pagamento</h4><div class="kd-groups"></div></section>'+

    (switcher.querySelector('[data-view-finance]')?'<section><h4>Resumo mensal</h4>'+btn('finance','Ver Finanças '+icon('next'))+'</section>':'')+'</aside></div>'+
   '<dialog id="aeCashDialog" aria-labelledby="aeKHeading"><div class="kd-title"><h4 id="aeKHeading" tabindex="-1"></h4>'+

   btn('close',icon('close'),'kd-close','aria-label="Fechar janela"')+'</div><div class="kd-body"></div></dialog>';
  anchor.after(panel);
  const q=s=>panel.querySelector(s),field=q('[data-k-search]'),method=q('[data-k-filter]'),type=q('[data-k-type]'),

   box=q('dialog'),body=q('.kd-body'),msg=q('.kd-alert');
  let ledger=null,selection=[],rollover=null;
  function cancelRollover(){
   if(rollover!==null)root.clearTimeout(rollover);
   rollover=null;
  }
  function scheduleRollover(date){
   cancelRollover();
   if(doc.hidden||!root.setTimeout)return;
   // A meia-noite de Lisboa ocorre às 23h UTC no verão ou às 00h UTC no inverno.
   // Consultar o fuso no fim do dia também cobre os domingos de mudança da hora.
   const midnightUTC=Date.parse(date+'T00:00:00Z')+86400000;
   const summer=midnightUTC-3600000;
   const next=clock.format(summer)===date?midnightUTC:summer;
   rollover=root.setTimeout(()=>{
    rollover=null;
    if(!doc.hidden&&!panel.hidden)refresh();
   },Math.max(0,next-new Date().getTime()));
  }
  const open=doc.getElementById('aeOpenCashDay');
  if(open){
   open.hidden=false;open.addEventListener('click',()=>{
    go('dashboard');if(doc.getElementById('dashboard')?.classList.contains('active'))tab.click();
   });
  }

  function close(){
   if(box.open)box.close();
   body.replaceChildren();q('#aeKHeading').textContent='';
  }
  box.addEventListener('close',()=>{if(!box.open)close()});
  function resetFilters(){field.value='';type.value=method.value='all'}
  function reset(){
   cancelRollover();
   close();resetFilters();ledger=null;selection=[];msg.hidden=true;msg.textContent='';
   for(const name of ['hero','totals','rows','sub','groups'])q('.kd-'+name).replaceChildren();
   q('[data-k-state]').textContent=q('[data-k-num]').textContent='';
   q('.kd-filters').hidden=true;
  }
  root.aeClearCashV1=reset;
  function filter(){
   if(!ledger?.ok)return;
   if(!confirmed()||ledger.day!==day())return refresh();
   selection=model.filter(ledger.rows,{search:field.value,method:method.value,type:type.value});
   const sub=field.value.trim()||method.value!=='all'||type.value!=='all';
   q('[data-k-num]').textContent=sub?selection.length+' de '+ledger.rows.length:count(ledger.rows.length);
   q('.kd-rows').innerHTML=selection.map(rowHTML).join('')||
    '<p class="kd-empty">'+(sub?'Sem resultados.':'Ainda não há movimentos para mostrar.')+'</p>';
   q('.kd-sub').innerHTML=sub?line('Saldo da seleção',signed(selection.reduce((n,r)=>n+r.signed,0)))+btn('reset','Limpar filtros','kd-link'):'';
   for(const b of panel.querySelectorAll('[data-k-group]'))b.setAttribute('aria-pressed',String(b.dataset.kGroup===method.value));
  }
  function renderMethods(){
   q('.kd-groups').innerHTML=ledger.groups.map(g=>{
    const glyph=({'Dinheiro':'bank','MB Way':'phone','Transferência':'transfer'})[g.method]||'card';
    return btn('group="'+esc(g.method)+'"',icon(glyph)+'<span>'+esc(g.method)+'<small>'+count(g.count)+'</small></span>'+
     '<b>'+signed(g.net)+'</b>','kd-method','aria-label="Filtrar por '+esc(g.method)+'"');
   }).join('')||'<p class="kd-empty">Sem movimentos.</p>';
  }

  function refresh(){
   if(panel.hidden){reset();return}
   const now=day(),valid=confirmed();
   const current=model.summary(valid&&typeof db!=='undefined'?db?.cash:null,now,valid);
   const time=q('time');
   time.dateTime=now;time.textContent=now.split('-').reverse().join('/');
   if(!current.ok||ledger&&ledger.day!==now)reset();
   ledger=current;
   const label=q('[data-k-state]');
   label.textContent=ledger.ok?'Consulta':'Por confirmar';
   label.className=ledger.ok?'kd-ok':'';
   msg.hidden=ledger.ok;
   msg.textContent=[ledger.error,ledger.issues[0]!==ledger.error?ledger.issues[0]:''].filter(Boolean).join(' ');
   const card=(k,title,val,cls='')=>'<div class="kd-stat '+cls+'"><span>'+icon(k)+title+'</span><strong>'+euros(ledger.ok?val:null)+'</strong></div>';
   q('.kd-totals').innerHTML=card('in','Entradas',ledger.inflow,'kd-in')+card('out','Saídas',ledger.outflow,'kd-out')+card('transfer','Saldo do dia',ledger.net);

   q('.kd-hero').innerHTML='<div class="kd-line"><span>Variação em dinheiro</span>'+icon('bank')+'</div>'+
    '<strong>'+(ledger.ok?signed(ledger.physical):'—')+'</strong><p>Entradas menos saídas em numerário.</p>';
   if(!ledger.ok)return;
   scheduleRollover(now);
   q('.kd-filters').hidden=false;
   renderMethods();filter();
   if(box.open)close();
  }
  field.addEventListener('input',filter);
  method.addEventListener('change',filter);type.addEventListener('change',filter);

  panel.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   const d=b.dataset;
   if('kClose'in d)return close();
   if('kNative'in d){close();go('cash');return}
   if('kFinance'in d){
    if(root.aeOpenFinanceMonthV1)root.aeOpenFinanceMonthV1(day().slice(0,7));
    else switcher.querySelector('[data-view-finance]')?.click();
    return;
   }
   if(!ledger?.ok||!confirmed()||day()!==ledger.day)return refresh();
   if('kReset'in d){resetFilters();filter();return}
   if('kGroup'in d){
    const same=method.value===d.kGroup;
    resetFilters();if(!same)method.value=d.kGroup;
    filter();q('.kd-book').scrollIntoView({block:'nearest'});return;
   }

   if('kRow'in d){
    const row=selection[Number(d.kRow)];
    if(!row)return;
    const latest=model.summary(db.cash,ledger.day,true);
    const match=latest.rows.find(r=>r.id===row.id);
    if(!latest.ok||JSON.stringify(match)!==JSON.stringify(row))return refresh();
    q('#aeKHeading').textContent=row.type;body.innerHTML=detailHTML(row);
    if(!box.open)box.showModal();
    q('#aeKHeading').focus({preventScroll:true});
   }
  });
  if(read)new MutationObserver(ms=>{
   if(ms.some(m=>m.oldValue!==read.dataset.confirmed))refresh();
  }).observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)cancelRollover();else if(!panel.hidden)refresh()});
  return {panel,refresh,reset};
 };
})(typeof window==='undefined'?globalThis:window);
