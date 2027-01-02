/* Resumo financeiro. A consulta não altera o período da Caixa nem o Mapa de Fundos. */
(function(root){
 'use strict';
 const pad=n=>String(n).padStart(2,'0');
 const clock=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Europe/Lisbon'});
 const cents=n=>Math.round(Number(n)*100);
 function dayOf(value){
  const raw=String(value||'').trim();
  if(!/^\d{4}-\d\d-\d\d(?:$|[T ])/.test(raw))return '';
  const day=raw.slice(0,10),check=new Date(day+'T12:00:00Z');
  if(!Number.isFinite(check.getTime())||check.toISOString().slice(0,10)!==day)return '';
  if(raw.length===10||!/(Z|[+-]\d\d:?\d\d)$/i.test(raw))return day;
  const moment=new Date(raw);
  return Number.isFinite(moment.getTime())?clock.format(moment):'';
 }
 function summary(month){
  if(!/^(20\d\d|21\d\d|2200)-(0[1-9]|1[012])$/.test(month))throw RangeError('Mês inválido');
  const [year,m]=month.split('-').map(Number);
  const label=new Date(year,m-1,15).toLocaleDateString('pt-PT',{month:'long',year:'numeric'});
  const period={from:month+'-01',until:month+'-'+new Date(year,m,0).getDate(),year,firstMonth:m,lastMonth:m,label};
  // Excluir da caixa, dos fundos e das metas os mesmos movimentos inválidos.
  const {r,coverage,pending,isPayment}=root.aeFundsSnapshotV1(period,({c,date})=>
   !!dayOf(date)&&['Entrada','Saída','Despesa'].includes(c.type)&&c.value!=null&&String(c.value).trim()!==''&&
   (root.aeDailyCashV1?.amountCents?root.aeDailyCashV1.amountCents(c)!==null:Number.isFinite(Number(c.value))&&Number(c.value)>=0));
  const orders=(db.orders||[]).filter(o=>o&&!o.voidedAt&&!['Cancelado','Cancelada'].includes(o.status));
  const delivered=[];
  let sales=0,cost=0,missing=0,badDate=0,approx=0;
  for(const o of orders){
   if(o.status!=='Entregue')continue;
   const effective=dayOf(o.deliveredAt),day=effective||dayOf(o.delivery)||dayOf(o.created);
   if(!day){badDate++;continue}
   if(day<period.from||day>period.until)continue;
   if(!effective)approx++;
   const f=reportOrderFinanceV20261202(o),amount=cents(f.total);
   const incomplete=f.missing||f.cost==null||!Number.isFinite(f.cost)||!(o.items||[]).length||
    (Number(o.boxes)>0&&!f.boxReplaced&&(o.boxCostSnapshot==null||o.boxCostSnapshot===''||!Number.isFinite(Number(o.boxCostSnapshot))));
   if(incomplete)missing++;else cost+=cents(f.cost);
   sales+=amount;
   delivered.push({o,day,amount,cost:incomplete?null:cents(f.cost),approx:!effective});
  }
  delivered.sort((a,b)=>b.day.localeCompare(a.day));
  const receivables=receivablesPositionV19223(orders,calcOrder);
  receivables.rows.sort((a,b)=>['delivered','ready','future'].indexOf(a.group)-['delivered','ready','future'].indexOf(b.group)||
    String(a.o.delivery||'9999').localeCompare(String(b.o.delivery||'9999')));
  let inflow=0,outflow=0,expenses=0;
  // Usar o sinal do movimento real. Uma margem negativa pode afetar vários fundos.
  for(const {c,signed} of r.rows){
   if(signed>=0)inflow+=signed;
   else {outflow-=signed;if(!isPayment(c.source))expenses-=signed}
  }
  return {r,coverage,sales,delivered,missing,badDate,approx,cost:missing?null:cost,profit:missing?null:sales-cost,
   receivables,inflow,outflow,expenses,net:inflow-outflow,pending};
 }
 if(typeof module==='object'&&module.exports){module.exports={summary};return}
 const euros=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR',useGrouping:'always'});
 const money=n=>n==null?'Por apurar':euros.format(n/100);
 const fmt=n=>n.toLocaleString('pt-PT',{maximumFractionDigits:1})+'%';
 const brief=day=>day.slice(8,10)+'/'+day.slice(5,7);
 const esc=s=>escapeHtml(String(s??''));
 const path={sales:'M3 8h18v13H3z M8 10V6a4 4 0 0 1 8 0v4',profit:'M3 18l7-7 4 4 7-10 M14 5h7v7',
  cash:'M3 5h16v5H3a2 2 0 0 1 0-5 M3 9v10h18v-9h-2 M21 14h-5v2h5',
  materials:'M12 2l10 5v10l-10 5-10-5V7z M2 7l10 5 10-5 M12 12v10 M7 4.5l10 5',
  next:'M9 5l7 7-7 7',prev:'M15 5l-7 7 7 7',link:'M5 19 19 5 M6 5h13v13',close:'M5 5l14 14 M5 19 19 5'};
 const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+path[k]+'"/></svg>';
 const line=(name,value,note='')=>'<div class="fn-row"><span>'+esc(name)+(note?'<small>'+esc(note)+'</small>':'')+'</span><b>'+money(value)+'</b></div>';
 const note=text=>'<p class="fn-note">'+esc(text)+'</p>';
 function goal(name,g){
  const ratio=g.covered==null?null:g.goal?100*g.covered/g.goal:100;
  const status=ratio==null?(g.goal==null?'Meta por definir':'Define os custos fixos'):g.missing?'Faltam '+money(g.missing):'Meta atingida';
  return '<div class="fn-goal"><div><b>'+name+'</b><strong>'+status+'</strong></div>'+
   (ratio==null?'':'<progress max="100" value="'+ratio+'" aria-label="'+name+'"></progress><div><small>'+money(g.covered)+' de '+money(g.goal)+'</small><small>'+fmt(ratio)+'</small></div>')+'</div>';
 }
 function card(id,title,amount,sub){
  return '<button type="button" class="fn-metric'+(amount==null?' is-unknown':amount<0?' is-negative':'')+'" data-fn-open="'+id+'"><span>'+icon(id)+title+icon('link')+'</span><strong>'+
   money(amount)+'</strong><small>'+esc(sub)+'</small></button>';
 }
 function paint(x){
  const {r,coverage:v,receivables:d}=x,n=x.delivered.length,warnings=[];
  if(x.badDate)warnings.push('Entregas sem data válida excluídas · '+x.badDate);
  if(r.invalid.length)warnings.push('Movimentos inválidos excluídos · '+r.invalid.length);
  if(v.pending)warnings.push('Pagamentos do mês por conciliar · '+v.pending);
  if(d.invalid)warnings.push('Saldos por verificar · '+d.invalid);

  const profitNote=x.missing?'Vendas sem custo completo · '+x.missing:x.sales?'Margem de '+fmt(x.profit/x.sales*100):'Sem margem calculável';
  return '<div class="fn-metrics">'+
   card('sales','Vendas',x.sales,n===1?'1 entrega':n+' entregas')+
   card('profit','Lucro estimado',x.profit,profitNote)+
   card('cash','Despesas',x.expenses,'Entradas de '+money(x.inflow))+
   card('materials','Materiais',r.closing.materials,'Saldo do fundo')+'</div>'+
   '<div class="fn-split"><section class="fn-goals"><div class="fn-heading"><h4>Objetivos do mês</h4>'+
   '<button type="button" data-fn-open="goals">Ver cálculo '+icon('next')+'</button></div>'+
   goal('Custos fixos',v.fixed)+goal(v.hourly?'Mão de obra':'Salário',v.labor)+
   '<small>Simulação com '+money(v.pool)+' das vendas recebidas. Os custos fixos têm prioridade.</small></section>'+
   '<section class="fn-due"><div class="fn-heading"><h4>Por receber</h4><small>Todos os meses</small></div>'+
   '<strong>'+money(d.total)+'</strong><small>Saldo atual de '+d.rows.length+(d.rows.length===1?' encomenda':' encomendas')+'</small>'+
   line('Entregues',d.delivered)+line('Prontas',d.ready)+line('Confirmadas e em produção',d.future)+
   '<button type="button" data-fn-open="due">Ver encomendas '+icon('next')+'</button></section></div>'+
   '<button type="button" class="fn-net" data-fn-open="cash"><span>Variação de caixa</span><strong>'+money(x.net)+'</strong><small>'+
   money(x.inflow)+' em entradas − '+money(x.outflow)+' em saídas</small>'+icon('next')+'</button>'+
   (r.closing.unclassified?'<button type="button" class="fn-pending" data-fn-open="pending"><span>Por conciliar até ao fim do mês · <b>'+money(r.closing.unclassified)+'</b></span>Ver origem '+icon('next')+'</button>':'')+
   (warnings.length?'<p class="fn-alert">'+warnings.map(esc).join(' · ')+'</p>':'');
 }
 function orderLink(o,amount,info){
  const unique=o.id&&(db.orders||[]).filter(v=>String(v?.id)===String(o.id)).length===1;
  const inner='<span>'+esc(o.client||'Venda direta')+'<small>'+esc(o.id||'Sem referência')+' · '+esc(info)+'</small></span><b>'+money(amount)+'</b>';
  return unique?'<button class="fn-row" type="button" data-fn-order="'+esc(o.id)+'">'+inner+icon('next')+'</button>':'<div class="fn-row">'+inner+'</div>';
 }
 function details(key,x){
  const {r,coverage:v,receivables:d}=x;
  switch(key){
   case 'pending':return line('Saldo por conciliar',r.closing.unclassified)+note('Inclui valores que transitam de meses anteriores. Só entram nos objetivos os pagamentos com custos conciliados.')+
    [...x.pending].sort((a,b)=>b.date.localeCompare(a.date)).map(m=>line(brief(m.date)+'/'+m.date.slice(0,4)+' · '+(m.c.orderId||m.c.description||m.c.desc||m.c.id||m.c.type),m.amounts.unclassified,m.why)).join('');
   case 'sales':return line('Vendas entregues',x.sales)+note('Inclui vendas diretas e encomendas entregues no mês, mesmo com pagamento parcial. Pedidos e anulações ficam de fora.')+
    (x.approx?note('Entregas sem data efetiva · '+x.approx+'. Usou-se a data prevista ou a de criação.'):'')+
    x.delivered.map(a=>orderLink(a.o,a.amount,brief(a.day)+(a.approx?' · data aproximada':''))).join('');
   case 'profit':return line('Vendas entregues',x.sales)+line('Custo das vendas',x.cost)+line('Lucro estimado',x.profit)+
    note('Retiramos às vendas os custos das peças, incluindo materiais, embalagens, extras, mão de obra e a parte dos custos fixos. As despesas de caixa não são deduzidas de novo.')+
    (x.missing?note('Faltam custos nas vendas indicadas. O lucro e a margem ficam por apurar.'):'')+
    x.delivered.map(a=>orderLink(a.o,a.cost==null?null:a.amount-a.cost,a.cost==null?'Custo em falta':'Custo de '+money(a.cost))).join('');
   case 'cash':return line('Entradas',x.inflow)+line('Despesas e outras saídas',x.expenses,'Inclui compras e movimentos manuais')+
    line('Devoluções e correções de pagamentos',x.outflow-x.expenses)+line('Variação de caixa',x.net)+
    note('Entradas menos saídas do mês. Inclui sinais recebidos antes da entrega.')+
    [...r.rows].sort((a,b)=>b.date.localeCompare(a.date)).map(({c,date,signed,why})=>line(brief(date)+' · '+(c.orderId||c.description||c.desc||c.type),signed,why)).join('');
   case 'materials':return line('Saldo anterior',r.opening.materials)+line('Entradas',r.inflow.materials)+line('Saídas',r.outflow.materials)+
    line('Saldo para materiais e embalagens',r.closing.materials)+note('Este fundo inclui o saldo dos meses anteriores. O Mapa de Fundos reserva a parte dos pagamentos atribuída a materiais e desconta as compras registadas.')+
    r.rows.filter(m=>m.amounts.materials).map(m=>line(brief(m.date)+' · '+(m.c.orderId||m.c.description||m.c.desc||m.c.type),m.amounts.materials)).join('');
   case 'goals':return line('Valor para os objetivos',v.pool)+
    note('Usamos apenas as parcelas dos recebimentos destinadas a custos fixos e mão de obra, após correções. Preservamos materiais e extras. Não entram o lucro, os saldos anteriores nem os movimentos manuais.')+
    [['Custos fixos',v.fixed],[v.hourly?'Mão de obra':'Salário',v.labor]].map(([label,g])=>'<h5>'+label+'</h5>'+line('Objetivo',g.goal)+line('Coberto',g.covered)+line('Em falta',g.missing)).join('')+
    note('Aplicam-se as metas das definições atuais, mesmo para meses anteriores.'+(v.hourly?' A meta de mão de obra usa o valor por hora e as horas produtivas mensais.':'')+' A cobertura é uma simulação e não regista pagamentos.')+
    (v.pending?note('Pagamentos por conciliar excluídos · '+v.pending):'');
   case 'due':return line('Total por receber',d.total)+note('Saldo atual de todos os meses. Abre uma encomenda para consultar os artigos e o pagamento.')+
    [['delivered','Entregues'],['ready','Prontas'],['future','Confirmadas e em produção']].map(([group,label])=>d[group]?'<h5>'+label+'</h5>'+
     d.rows.filter(a=>a.group===group).map(a=>orderLink(a.o,a.due,'Pago '+money(a.paid)+' de '+money(a.total))).join(''):'').join('')+
    (!d.rows.length?note('Sem encomendas com saldo em aberto.'):'')+(d.unconfirmed?note('Pedidos ainda por confirmar excluídos · '+d.unconfirmed):'')+(d.invalid?note('Saldos a verificar · '+d.invalid):'');
  }
 }
 root.aeMountFinanceV1=function(anchor,switcher,dateISO){
  const panel=document.createElement('section'),tab=document.createElement('button');
  tab.type='button';tab.dataset.viewFinance='';tab.setAttribute('aria-pressed','false');
  tab.setAttribute('aria-controls','aeFinance');tab.innerHTML=icon('cash')+'Finanças';switcher.append(tab);
  panel.id='aeFinance';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeFinanceTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML=`
   <header class="fn-head"><h3 id="aeFinanceTitle" class="fn-title">Finanças</h3>
    <div class="fn-nav">
     <button type="button" aria-label="Mês anterior" data-fn-prev>${icon('prev')}</button>
     <b class="fn-month" aria-live="polite"></b>
     <button type="button" aria-label="Mês seguinte" data-fn-next>${icon('next')}</button>
    </div>
    <button type="button" data-fn-today>Mês atual</button>
   </header>
   <div role="status" class="fn-alert" hidden></div>
   <div class="fn-body"></div>
   <dialog id="aeFinanceDialog" aria-labelledby="aeFnTitle">
    <div class="fn-heading"><div><small class="fn-when"></small><h4 id="aeFnTitle"></h4></div>
     <button type="button" data-fn-close aria-label="Fechar" autofocus>${icon('close')}</button></div>
    <div class="fn-content"></div>
   </dialog>`;
  anchor.after(panel);
  const el=s=>panel.querySelector(s),box=el('dialog'),read=document.getElementById('dashboardReadV1');
  const current=()=>dateISO().slice(0,7);
  let chosen=null,model;
  root.aeOpenFinanceMonthV1=month=>{
   chosen=/^(20\d\d|21\d\d|2200)-(0[1-9]|1[012])$/.test(month)?month:null;
   tab.click();root.scrollTo(0,0);
  };
  function warn(){
   const status=el('[role=status]');
   status.hidden=read?.dataset.confirmed==='true';
   status.textContent=status.hidden?'':'Leitura por confirmar. Os valores podem estar desatualizados.';
  }
  function refresh(){
   if(panel.hidden)return;
   const month=chosen||current();
   const old=document.activeElement,focus=old?.getAttribute('data-fn-open');
   if(box.open)box.close();
   warn();
   el('[data-fn-prev]').disabled=month==='2000-01';
   el('[data-fn-next]').disabled=month==='2200-12';
   try{
    model=summary(month);
    el('.fn-month').textContent=model.r.period.label.replace(' de ',' ');
    el('.fn-body').innerHTML=paint(model);
    if(focus)el('[data-fn-open="'+focus+'"]')?.focus({preventScroll:true});
   }catch(e){
    model=null;
    el('.fn-month').textContent=month;
    el('.fn-body').innerHTML=note('Não foi possível calcular este mês. Verifica os dados da Caixa e do Mapa de Fundos.');
   }
  }
  const titles={pending:'Por conciliar',cash:'Movimentos de caixa',materials:'Fundo de materiais',goals:'Objetivos do mês',sales:'Vendas entregues',profit:'Lucro estimado',due:'Por receber'};
  panel.addEventListener('click',event=>{
   const b=event.target.closest('button');
   if(!b)return;
   if(b.hasAttribute('data-fn-funds')){
    box.close();root.aeOpenFundsMonthV1?.(chosen||current());return;
   }
   if(b.hasAttribute('data-fn-close')){box.close();return}
   if(b.hasAttribute('data-fn-order')){
    const id=b.dataset.fnOrder;
    if(id&&(db.orders||[]).filter(o=>String(o?.id)===id).length===1){box.close();showOrder(id)}
    return;
   }
   const key=b.dataset.fnOpen;
   if(key&&model&&Object.hasOwn(titles,key)){
    el('#aeFnTitle').textContent=titles[key];
    el('.fn-when').textContent=key==='due'?'Todos os meses':key==='pending'?'Até '+model.r.period.label:model.r.period.label;
    el('.fn-content').innerHTML=details(key,model)+
     (['goals','materials','pending'].includes(key)&&root.aeOpenFundsMonthV1?'<button type="button" data-fn-funds>Abrir Mapa de Fundos '+icon('next')+'</button>':'');
    box.showModal();box.scrollTop=0;return;
   }
   if(b.hasAttribute('data-fn-today'))chosen=null;
   else if(b.hasAttribute('data-fn-prev')||b.hasAttribute('data-fn-next')){
    const [y,m]=(chosen||current()).split('-').map(Number);
    const date=new Date(y,m-1+(b.hasAttribute('data-fn-prev')?-1:1),15);
    chosen=date.getFullYear()+'-'+pad(date.getMonth()+1);
   }else return;
   refresh();
  });
  if(read)new MutationObserver(warn).observe(read,{attributes:true,attributeFilter:['data-confirmed']});
  const shortcut=document.getElementById('aeOpenFinance');
  if(shortcut){
   shortcut.hidden=false;
   shortcut.addEventListener('click',()=>{
    go('dashboard');
    if(!document.getElementById('dashboard')?.classList.contains('active'))return;
    tab.click();tab.focus({preventScroll:true});
   });
  }
  return {panel,refresh};
 };
})(typeof window==='undefined'?globalThis:window);
