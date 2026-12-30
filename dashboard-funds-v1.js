/* Mapa mensal do painel. Consulta dos saldos e da cobertura do livro de fundos. */
(function(root){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR',useGrouping:'always'});
 const money=n=>Number.isSafeInteger(n)?fmt.format(n/100):'Por apurar';
 const signed=n=>n<0?'−'+money(-n):n>0?'+'+money(n):money(n);
 const clean=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 const displayDate=d=>d.split('-').reverse().join('/');
 const showMonth=month=>new Date(month+'-15T12:00:00Z').toLocaleDateString('pt-PT',{month:'long',year:'numeric'}).replace(' de ',' ');
 const count=n=>n+(n===1?' movimento':' movimentos');
 const paths={
  materials:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 5l9 5v4',
  expenses:'M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2zM9 10h6m-6 4h4',
  fixed:'M2 11l10-8 10 8M5 9v12h14V9M10 21v-7h4v7',
  labor:'M20 17a9 9 0 1 1-3-13M12 7v5l3 2M18 5l1 2 3 1-3 1-1 3-1-3-3-1 3-1z',
  profit:'M4 20L19 5m-8 1 9-2-2 9M6 4v5m-2-3h5',
  prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',close:'M5 5l14 14m0-14L5 19',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l6 6',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5m0-9v.4',
  pending:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
  check:'M4 12l5 5L20 6',
  chart:'M4 20V9h3v11zm7 0V4h3v16zm7 0v-7h3v7z'
 };
 const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
 const btn=(k,v,cls='',attrs='')=>'<button type="button" class="'+cls+'" data-mf-'+k+' '+attrs+'>'+v+'</button>';
 const label=(k,hourly)=>({materials:'Materiais e embalagens',expenses:'Custos extras',fixed:'Custos fixos',
  labor:hourly?'Mão de obra':'Salário',profit:'Lucro'})[k];
 const line=(title,n,cls='',plus=false)=>'<div class="mf-line '+cls+'"><span>'+esc(title)+'</span><b>'+(plus?signed(n):money(n))+'</b></div>';
 const match=(rows,value)=>{
  const tokens=clean(value).split(/\s+/).filter(Boolean);
  return rows.filter(r=>{
   const term=clean([r.desc,r.day,displayDate(r.day),r.id,r.orderId,r.why].join(' '));
   return tokens.every(t=>term.includes(t));
  });
 };
 function percentage(g){
  if(g.goal==null||g.covered==null)return null;
  if(g.missing===0)return 100;
  return Math.max(0,Math.min(99,Math.round(100*g.covered/g.goal)));
 }
 function goal(k,g,hourly){
  const percent=percentage(g),title=label(k,hourly);
  const state=g.missing===null?'Por apurar':g.missing===0?'Objetivo atingido':'Faltam '+money(g.missing);
  return '<section class="mf-goal'+(percent===100?' mf-met':'')+'" data-mf-goal="'+k+'">'+
   '<div class="mf-line"><b>'+title+'</b><span>'+(percent===null?'Sem cálculo':percent+'%')+'</span></div>'+
   (percent===null?'':'<progress max="100" value="'+percent+'" aria-label="Cobertura de '+title+'"></progress>')+
   '<small>'+(g.goal===null?'Objetivo por definir':money(g.covered)+' de '+money(g.goal))+'</small>'+
   '<strong>'+(percent===100?icon('check'):'')+state+'</strong></section>';
 }
 function movement(r,pending){
  return '<details data-mf-row><summary><span><b>'+esc(r.desc)+'</b><small>'+displayDate(r.day)+(r.orderId?' · '+esc(r.orderId):'')+'</small></span>'+
   '<b class="'+(r.amount<0?'mf-down':'')+'">'+signed(r.amount)+'</b>'+icon('next')+'</summary>'+
   '<div class="mf-more"><small>'+esc(r.id)+'</small>'+line('Movimento original',r.signed,'',true)+
   (pending?'':line('Parcela deste fundo',r.amount,'',true))+'<p>'+esc(r.why)+'</p></div></details>';
 }
 const art='<svg class="mf-art" viewBox="0 0 156 112" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5">'+
  '<ellipse cx="70" cy="61" rx="33" ry="10"/><path d="M37 61v25c0 14 66 14 66 0V61M37 69c0 14 66 14 66 0M37 77c0 14 66 14 66 0M70 61c4-26 26-46 57-47-5 24-19 38-52 35M73 49l31-18M74 46C52 42 46 28 45 12c19 4 31 16 29 34M61 29l13 17M112 92c22-15 29-34 28-53M121 84c-9-12-10-25-3-36 8 14 6 27 3 36M131 68c14-5 18-11 20-19-9 3-14 9-20 19M27 86c-15-9-18-22-17-33 10 4 17 17 17 33M15 91c15 10 24 11 43 12"/></g></svg>';
 if(typeof module==='object'&&module.exports){module.exports={goal,match,percentage,movement,showMonth,money};return}
 root.aeMountFundsMonthV1=function(anchor,switcher,dateISO){
  const model=root.aeMonthlyFundsV1;
  if(!model)return;
  const doc=document,read=doc.getElementById('dashboardReadV1'),tab=doc.createElement('button'),panel=doc.createElement('section');
  tab.type='button';tab.dataset.viewFunds='';tab.setAttribute('aria-controls','aeFundsDay');
  tab.setAttribute('aria-pressed','false');tab.textContent='Fundos';switcher.append(tab);
  panel.id='aeFundsDay';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeMfTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML='<header class="mf-header"><h3 id="aeMfTitle">Mapa de Fundos</h3>'+
   '<div class="mf-month">'+btn('prev',icon('prev'),'','aria-label="Mês anterior"')+
   '<b aria-live="polite"></b>'+btn('next',icon('next'),'','aria-label="Mês seguinte"')+'</div>'+
   btn('current','Mês atual','mf-current')+'</header><div role="status" data-mf-warning hidden></div>'+
   '<div class="mf-grid"></div>'+btn('native','Abrir mapa completo '+icon('next'),'mf-original')+
   '<dialog id="aeFundsDialog" aria-labelledby="aeMfHeading">'+
   '<div class="mf-title"><div><small data-mf-period></small><h4 id="aeMfHeading" tabindex="-1"></h4></div>'+
   btn('close',icon('close'),'mf-round','aria-label="Fechar"')+'</div><div class="mf-body"></div></dialog>';
  anchor.after(panel);
  const q=s=>panel.querySelector(s),box=q('dialog'),body=q('.mf-body'),grid=q('.mf-grid'),warn=q('[data-mf-warning]');
  const current=()=>dateISO().slice(0,7),confirmed=()=>read?.dataset.confirmed==='true';
  let chosen=null,v=null,dialogRows=null,focusFrom=null;
  function close(){
   if(box.open)box.close();
   dialogRows=null;body.replaceChildren();q('[data-mf-period]').textContent=q('#aeMfHeading').textContent='';
   if(focusFrom?.isConnected&&!panel.hidden)focusFrom.focus({preventScroll:true});focusFrom=null;
  }
  function show(heading,html,period=v.label){
   if(!box.open)focusFrom=doc.activeElement;
   q('[data-mf-period]').textContent=period;q('#aeMfHeading').textContent=heading;
   body.innerHTML=html;if(!box.open)box.showModal();
   box.scrollTop=0;q('#aeMfHeading').focus({preventScroll:true});
  }
  box.addEventListener('cancel',e=>{e.preventDefault();close()});
  box.addEventListener('close',()=>{if(!box.open)close()});
  root.aeOpenFundsMonthV1=month=>{
   chosen=model.shift(month,0);tab.click();root.scrollTo(0,0);
  };
  root.aeClearFundsV1=()=>{
   focusFrom=null;close();chosen=null;v=null;grid.replaceChildren();warn.hidden=true;warn.textContent='';
   q('.mf-month b').textContent='';delete panel.dataset.month;
  };
  const entry=doc.getElementById('aeOpenFundsMonth');
  if(entry){
   entry.hidden=false;entry.addEventListener('click',()=>{
    go('dashboard');
    if(doc.getElementById('dashboard')?.classList.contains('active'))root.aeOpenFundsMonthV1(current());
   });
  }
  function fundButton(d){
   const net=d.inflow-d.outflow;
   return btn('fund="'+d.key+'"','<span class="mf-glyph">'+icon(d.key)+'</span><span class="mf-name"><b>'+
    label(d.key,v.coverage.hourly)+'</b><small>'+(d.rows.length?signed(net)+' no mês':'Sem movimentos no mês')+
    '</small></span><strong class="'+(d.closing<0?'mf-down':'')+'">'+money(d.closing)+'</strong>'+icon('next'),'mf-fund');
  }
  function paint(){
   const c=v.coverage;
   const pending=btn('pending',icon('pending')+'<span>Por conciliar ('+v.pending.length+')</span><b>'+money(v.unclassified)+'</b>'+icon('next'),'mf-pending');
   const total='<section class="mf-hero">'+art+'<span>Total distribuído</span><strong data-mf-total>'+money(v.distributed)+'</strong>'+
    '<div class="mf-split"><span>Saldo de caixa até ao fim do mês</span><b data-mf-balance>'+money(v.balance)+'</b></div>'+pending+'</section>';
   const balances='<section class="mf-card mf-list"><div class="mf-top"><h4>Saldos por fundo</h4><small>Acumulado</small></div>'+
    v.departments.map(fundButton).join('')+'</section>';
   const goals='<section class="mf-card mf-aim"><div class="mf-top"><h4>Objetivos do mês</h4>'+
    btn('help',icon('info')+'Cálculo','mf-link','aria-label="Como se calcula a cobertura?"')+'</div>'+
    goal('fixed',c.fixed,c.hourly)+goal('labor',c.labor,c.hourly)+
    line('Total em falta',c.missing,'mf-em mf-rule')+
    (c.pending?'<small>'+count(c.pending)+' de pagamento por conciliar neste mês.</small>':'')+
    '<small>Com os objetivos atuais da Precificação.</small></section>';
   const cash='<section class="mf-card mf-flow"><h4>Movimentos do mês</h4>'+
    line('Saldo inicial',v.opening)+line('Entradas',v.inflow,'mf-up',true)+line('Saídas',-v.outflow,'mf-down',true)+
    line('Variação do mês',v.net,'mf-rule',true)+
    (typeof root.aeOpenFinanceMonthV1==='function'?btn('finance',icon('chart')+'Ver Finanças deste mês','mf-main'):'')+'</section>';
   grid.innerHTML='<div class="mf-stack">'+total+balances+'</div><div class="mf-stack">'+goals+cash+'</div>';
  }
  function refresh(){
   if(panel.hidden)return;
   const month=chosen||current();
   const old=box.open?focusFrom:doc.activeElement;
   const prevFocus=old&&grid.contains(old)?[...grid.querySelectorAll('button')].indexOf(old):-1;
   if(box.open)close();
   v=model.summary(month,confirmed()&&typeof db!=='undefined'&&model.readable(db));
   panel.dataset.month=month;q('.mf-month b').textContent=showMonth(month);
   q('[data-mf-prev]').disabled=model.shift(month,-1)===month;
   q('[data-mf-next]').disabled=model.shift(month,1)===month;
   q('[data-mf-current]').disabled=month===current();
   warn.hidden=v.ok;warn.textContent=v.ok?'':[...new Set([v.error,...v.issues])].join(' ');
   if(!v.ok){grid.replaceChildren();return}
   paint();
   if(prevFocus>=0)grid.querySelectorAll('button')[prevFocus]?.focus({preventScroll:true});
  }
  function filter(){
   if(!dialogRows)return;
   const input=q('[data-mf-search]'),rows=match(dialogRows.rows,input.value);
   q('[data-mf-clear]').disabled=!input.value;
   q('[data-mf-count]').textContent=count(rows.length);
   q('.mf-lines').innerHTML=rows.map(r=>movement(r,dialogRows.pending)).join('')||
    '<p class="mf-empty">'+(input.value?'Sem resultados.':dialogRows.pending?'Não há movimentos por conciliar.':'Sem movimentos neste mês.')+'</p>';
  }
  function breakdown(fund){
   const pending=!fund,rows=pending?v.pending:fund.rows;
   const top=pending?'<div class="mf-brief">'+line('Saldo por conciliar',v.unclassified,'mf-em')+'</div>'+
    '<p>Estes movimentos estão na caixa. Ficam fora dos cinco fundos até ser possível identificar a sua origem ou os custos.</p>':
    '<div class="mf-brief">'+line('Saldo inicial',fund.opening)+line('Entradas',fund.inflow,'mf-up',true)+
    line('Saídas',-fund.outflow,'mf-down',true)+line('Saldo final',fund.closing,'mf-em mf-rule')+'</div>';
   const search='<div class="mf-search"><label>'+icon('search')+
    '<input type="search" data-mf-search aria-label="Pesquisar movimentos" autocomplete="off" placeholder="Descrição, data ou referência"></label>'+
    btn('clear',icon('close'),'mf-round','aria-label="Limpar pesquisa"')+'</div>';
   const list='<div class="mf-top"><h5>'+(pending?'Por rever':'Movimentos do mês')+'</h5><small data-mf-count></small></div>'+
    '<div class="mf-lines"></div>';
   dialogRows={pending,rows};
   show(pending?'Por conciliar':label(fund.key,v.coverage.hourly),top+search+list+
    '<small>'+(pending?'Inclui movimentos transitados de meses anteriores.':fund.key==='profit'?'O lucro distribuído com base nos pagamentos pode diferir do lucro estimado das encomendas entregues.':'Os valores das linhas são as parcelas atribuídas a este fundo.')+'</small>',
    (pending?'Até ':'')+v.label);
   filter();
  }

  function help(){
   const c=v.coverage;
   show('Cálculo dos objetivos',
    '<div class="mf-brief">'+line('Vendas aplicáveis aos objetivos',c.pool,'mf-em')+
    line('Para custos fixos',c.fixed.covered)+line(c.hourly?'Para mão de obra':'Para salário',c.labor.covered)+
    line('Total em falta',c.missing,'mf-em mf-rule')+'</div>'+
    '<h5>O que conta para o mês?</h5><p>Das vendas recebidas, contam as parcelas de custos fixos e mão de obra, após correções e devoluções. Primeiro cobrem-se os custos fixos. O restante conta para '+(c.hourly?'a mão de obra':'o salário')+'.</p>'+
    '<p>Os materiais e os extras ficam protegidos. Excluem-se o lucro, os movimentos manuais, os pagamentos por conciliar e os saldos de meses anteriores.</p>'+
    '<h5>Porque diferem os saldos?</h5><p>Os saldos acumulam os movimentos até ao fim do mês selecionado, incluindo pagamentos de despesas e retiradas. A cobertura mede o que as vendas geraram no mês, mesmo que já tenha sido gasto.</p>'+
    '<small>Usam-se as metas atuais da Precificação'+(c.hourly?', com o valor por hora multiplicado pelas horas produtivas':'')+'. Esta consulta não reserva dinheiro.</small>');
  }
  box.addEventListener('input',e=>{
   if(e.target.matches('[data-mf-search]'))filter();
  });
  panel.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   const d=b.dataset;
   if('mfClose'in d)return close();
   if('mfPrev'in d||'mfNext'in d||'mfCurrent'in d){
    chosen='mfCurrent'in d?null:model.shift(panel.dataset.month,'mfNext'in d?1:-1);
    return refresh();
   }
   if('mfNative'in d)return go('funds');
   if(!confirmed())return refresh();
   if(!v?.ok)return;
   if(d.mfFund)return breakdown(v.departments.find(f=>f.key===d.mfFund));
   if('mfPending'in d)return breakdown(null);
   if('mfClear'in d){const input=q('[data-mf-search]');input.value='';filter();input.focus();return}
   if('mfHelp'in d)return help();
   if('mfFinance'in d)return root.aeOpenFinanceMonthV1?.(panel.dataset.month);
  });
  if(read)new MutationObserver(ms=>{
   if(!confirmed())root.aeClearFundsV1();
   if(ms.some(m=>m.oldValue!==read.dataset.confirmed))refresh();
  }).observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  return {panel,refresh,reset:root.aeClearFundsV1};
 };
})(typeof window==='undefined'?globalThis:window);
