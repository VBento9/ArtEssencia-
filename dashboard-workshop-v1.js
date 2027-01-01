/* Planeamento de leitura por prazo. As marcações vivem apenas nesta vista. */
(function(root){
 'use strict';
 const safeDate=s=>typeof s==='string'&&s>='0001-01-01'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T12:00Z'))&&new Date(s+'T12:00Z').toISOString().slice(0,10)===s;
 const shift=(day,n)=>{const d=new Date(day+'T12:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const clean=n=>Math.round(Number(n)*1e9)/1e9;
 const validNumber=x=>['number','string'].includes(typeof x)&&String(x).trim()!==''&&Number.isFinite(Number(x));
 const units=u=>['un','un.','uni','unidade','unidades'].includes(String(u||'').trim().toLowerCase())?'un':String(u||'').trim().toLowerCase();
 const byTime=(a,b)=>String(a.deliveryTime||'99:99').localeCompare(String(b.deliveryTime||'99:99'))||String(a.id).localeCompare(String(b.id),'pt-PT',{numeric:true});
 const isPending=(o,done)=>o&&o.source!=='direct_sale'&&dashboardProductionPendingV1(o,done);
 function kind(name){
  const n=String(name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if(/\b(fragrancias?|essencias?|aromas?|oleos? essenciais?)\b/.test(n))return 'scent';
  if(/^(cera(s)?\b|parafina\b)/.test(n))return 'wax';
  return 'other';
 }
 function plan(day,aggregate=false){
  if(!safeDate(day))throw new RangeError('Data de entrega inválida');
  const all=Array.isArray(db.orders)?db.orders:[];
  const done=orderAlreadyProducedIds(),pending=all.filter(o=>isPending(o,done));
  const included=pending.filter(o=>aggregate?(day==='9999-12-31'||(safeDate(o.delivery)&&o.delivery<=day)):o.delivery===day);
  const orders=[...included].sort(byTime);
  const sources=new Map();
  const hits=new Map(),jobs=[],issues=[],needs=new Map(),bags=new Set(),mismatched=new Set();
  for(const o of all){const id=String(o?.id??'');hits.set(id,(hits.get(id)||0)+1)}
  let pieces=0,blocked=false;
  const block=t=>{blocked=true;if(!issues.includes(t))issues.push(t)};
  const missingDates=pending.filter(o=>!safeDate(o.delivery)).length;
  const deadlines=[...new Set(pending.map(o=>o.delivery).filter(safeDate))].sort();
  const model=()=>({orders,jobs,pieces,materials:[],issues,blocked,missingDates,deadlines});
  if(!aggregate&&!orders.length)return model();
  // Uma unidade incompatível numa reserva anterior afeta o saldo do mesmo
  // material hoje. Aplicar a mesma verificação às duas fichas.
  function recipeIssue(o,line,index){
   const snap=orderSnapshotLineV1757(o,line,index);
   const recipe=productionRecipeForOrderLineV1757(o,line,index);
   if(snap?.code&&line.code&&snap.code!==line.code)return 'Verifica a ficha guardada.';
   if(!Array.isArray(recipe)||!recipe.length||recipe.some(r=>!r?.item?.trim()||!validNumber(r.qty)||Number(r.qty)<=0))
    return 'Falta uma ficha técnica válida.';
   for(const [i,r] of recipe.entries()){
    const unit=snap?.materialsCaptured?snap.materials?.[i]?.unit:r.unit;
    if(unit&&units(unit)!==units(stockByName(r.item)?.unit))mismatched.add(r.item);
   }
   return '';
  }
  for(const o of orders){
   const id=String(o.id??''),unique=!!id.trim()&&hits.get(id)===1;
   if(!unique)block((id.trim()||'Sem referência')+' · Confirma a referência da encomenda.');
   if(o.promoReconciliationPending?.newOrder)block(id+' · Falta confirmar o voucher.');
   if(o.deliveredAt)block(id+' · Existe uma data de entrega efetiva. Confirma o estado da encomenda.');
   if(!Array.isArray(o.items)){block(id+' · Faltam os artigos da encomenda.');continue}
   const job={o,id,unique,lines:[],ready:0,pack:[]};
   jobs.push(job);
   for(const [index,line] of o.items.entries()){
    if(!line){block(id+' · Verifica os artigos da encomenda.');continue}
    if(productionLineIgnoredV148(line)){
     if(line.fulfillment==='ready'){
      if(!validNumber(line.qty)||Number(line.qty)<=0)block(id+' · Quantidade de peças prontas por confirmar.');
      else job.ready+=Number(line.qty);
     }
     continue;
    }
    const p=productionProductForLineV130(line),name=line.name||p?.name||line.code||'Artigo';
    const qty=Number(line.qty);
    if(!validNumber(line.qty)||qty<=0){block(id+' · '+name+' · Quantidade por confirmar.');continue}
    const built=!!p&&productManufacturedV130(p);
    job.lines.push({name,qty,built,known:!!p,line});
    if(!p)continue;
    const matches=(db.products||[]).filter(prod=>line.code?prod.code===line.code:prod.name===line.name);
    if(matches.length!==1)block(id+' · '+name+' · Confirma a referência do artigo.');
    if(!built)continue;
    pieces+=qty;
    const warning=recipeIssue(o,line,index);
    if(warning)block(id+' · '+name+' · '+warning);
   }
   const pkg=orderPackagingStockNeedV1757(o);
   if(pkg)job.pack.push(pkg.qty+' × '+pkg.name);
   for(const [name,n] of Object.entries(catalogBagNeedsV1(o))){job.pack.push(n+' × '+name);bags.add(name)}
   if(!job.lines.length&&!job.pack.length)block(id+' · Faltam artigos ou embalagens para preparar.');
  }
  for(const row of productionUnresolvedLinesV148(orders))block(row.orderId+' · '+row.name+' · Artigo por identificar.');
  if(blocked)return model();
  // Usar a encomenda completa preserva os índices das fichas congeladas e as embalagens.
  function add(o,part,bagOnly=false){
   const reservedBags=aggregate?(bagOnly?part:catalogBagNeedsV1(o)):null;
   for(const [name,n] of Object.entries(part)){
    if(!Number.isFinite(n)||n<=0){block(o.id+' · '+name+' · Quantidade por confirmar.');continue}
    const total=(needs.get(name)||0)+n;
    needs.set(name,aggregate?clean(total):total);
    if(aggregate){
     if(!sources.has(name))sources.set(name,[]);
     sources.get(name).push({id:String(o.id),day:o.delivery,qty:n,bagOnly,bagQty:reservedBags[name]||0});
     if(bagOnly)bags.add(name);
    }
   }
  }
  // A soma diária segue a ordem da Produção, independentemente da hora dos cartões.
  for(const o of aggregate?orders:included)add(o,productionOrderNeedsV12632(o));
  // Os sacos ficam reservados desde a confirmação, mesmo fora do prazo selecionado.
  const selected=new Set(orders),uncertainBags=new Set();
  for(const o of pending){
   if(selected.has(o)||!o.catalogExtrasV1)continue;
   const extras=catalogBagNeedsV1(o),names=Object.keys(extras);
   if(!names.length)continue;
   if(!String(o.id??'').trim()||hits.get(String(o.id))!==1||o.promoReconciliationPending?.newOrder||o.deliveredAt){
    if(aggregate)block('Confirma a reserva de sacos da encomenda '+String(o.id||'sem referência')+'.');
    else for(const name of names)uncertainBags.add(name);
    continue;
   }
   if(aggregate)add(o,extras,true);
  }
  if(aggregate)return {...model(),needs,sources,bags,mismatched};
  if(blocked)return model();
  const reserved=productionOtherCommitmentsV20261021(day,orders);
  const earlier=pending.filter(o=>o.delivery&&String(o.delivery)<day);
  const doubtful=earlier.some(o=>!safeDate(o.delivery)||o.deliveredAt||o.status==='Confirmado'||!String(o.id??'').trim()||
    hits.get(String(o.id))!==1||o.promoReconciliationPending?.newOrder||!Array.isArray(o.items)||
    o.items.some((line,index)=>{
     if(productionLineIgnoredV148(line))return false;
     if(!validNumber(line?.qty)||Number(line.qty)<=0)return true;
     const product=productionProductForLineV130(line);
     return !product||productManufacturedV130(product)&&!!recipeIssue(o,line,index);
    }))||
   all.some(o=>o&&!done.has(o.id)&&!selected.has(o)&&
    ((o.voidedAt||o.source==='direct_sale')&&['Confirmada','Em produção','Produção'].includes(o.status)&&
      (o.delivery&&o.delivery<=day||o.catalogExtrasV1)||o.status==='Confirmado'&&o.catalogExtrasV1));
  if(doubtful)issues.push('Há reservas por confirmar noutras encomendas. Confere o stock antes de separar materiais.');
  const materials=[];
  for(const [name,need] of needs){
   const entries=(db.stock||[]).filter(item=>item.name===name),item=entries[0];
   const unit=units(item?.unit),prior=Number(Object.hasOwn(reserved,name)?reserved[name]:0);
   const stock=Number(item?.qty);
   // A Produção verifica o artigo do saco antes de normalizar a unidade ou a quantidade.
   const invalidBag=bags.has(name)&&(!Number.isFinite(item?.qty)||
    !['un','unidade','unidades','uni'].includes(String(item?.unit||'').trim().toLowerCase()));
   const invalid=entries.length!==1||!validNumber(item?.qty)||stock<0||!unit||mismatched.has(name)||
    invalidBag||!Number.isFinite(prior)||prior<0;
   const known=!invalid&&!doubtful&&!uncertainBags.has(name);
   if(invalid)issues.push(name+' · Confirma o registo, a quantidade e a unidade no stock.');
   if(uncertainBags.has(name))issues.push(name+' · Confirma as encomendas com sacos reservados.');
   // Como na Produção, comparar o saldo sem arredondar. Só a disponibilidade
   // tem mínimo zero. A falta inclui a parte das reservas ainda por cobrir.
   const balance=stock-prior;
   const free=known?Math.max(0,balance):null;
   const short=known?(balance+1e-9>=need?0:Number((need-balance).toFixed(9))):null;
   materials.push({name,kind:kind(name),unit:invalid?'':unit,stock,prior,need,free,short,known});
  }
  const rank=m=>!m.known?0:m.short?1:m.kind==='wax'?2:m.kind==='scent'?3:4;
  materials.sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name,'pt-PT'));
  return {...model(),materials,blocked:blocked||materials.some(m=>!m.known||m.short>0)};
 }
 const totals=day=>plan(day,true);
 if(typeof module==='object'&&module.exports){module.exports={plan,totals};return}
 root.aeWorkshopTotalsV1=totals;
 const esc=v=>escapeHtml(String(v??''));
 const fmt=n=>n>0&&n<1e-9?'menos de 0,000000001':Number(n.toFixed(9)).toLocaleString('pt-PT',{maximumFractionDigits:9});
 const amount=(n,u)=>fmt(n)+'\u00a0'+(u==='un'?'un.':u);
 const dateLabel=d=>d.slice(8)+'/'+d.slice(5,7);
 const count=(n,a,b)=>fmt(n)+' '+(n===1?a:b);
 const paths={
  calendar:'M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 17h2',
  workshop:'M3 9h18v12H3z M7 9V5h10v4 M3 14h18 M10 14v2h4v-2',
  pieces:'M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5',
  wax:'M5 10h14v11H5z M12 10V8 M12 8c-5 0-1-5 0-7 1 3 5 7 0 7Z M5 15h14',
  scent:'M12 2S5 10 5 14a7 7 0 0 0 14 0c0-4-7-12-7-12z M8.5 15a4 4 0 0 0 3 3',
  alert:'M12 3 2 21h20L12 3Z M12 10v4 M12 17v.2',
  check:'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M8 12l3 3 5-6',
  arrow:'M9 5l7 7-7 7'
 };
 const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
 function groupTotal(model,type){
  if(model.issues.length&&!model.materials.length)return 'A rever';
  const totals=new Map();
  for(const m of model.materials.filter(m=>m.kind===type)){
   if(!m.unit)return 'A rever';
   totals.set(m.unit,(totals.get(m.unit)||0)+m.need);
  }
  return Array.from(totals,([u,n])=>amount(n,u)).join(' + ')||'—';
 }
 function tile(i,v,caption){
  const wide=/[0-9,\u00a0]{8}/.test(v);
  return '<div class="ws-tile ws-'+i+(wide?' ws-long':'')+'">'+icon(i)+'<div><strong>'+esc(v)+'</strong><span>'+esc(caption)+'</span></div></div>';
 }
 function jobCard(job){
  const {o,id,unique,lines,ready,pack}=job;
  const making=['Em produção','Produção'].includes(o.status);
  const items=lines.map(r=>{
   const note=directOrderLineInstructionsV19158(r.line).join(' · ');
   const context=[!r.known?'Artigo por confirmar':!r.built?'Sem fabrico':'',note].filter(Boolean).join(' · ');
   return '<div class="ws-item"><b>'+fmt(r.qty)+'×</b><div><strong>'+esc(r.name)+'</strong>'+(context?'<small>'+esc(context)+'</small>':'')+'</div></div>';
  }).join('');
  return '<article data-ws-job><div class="ws-name"><span>'+esc(id)+(o.deliveryTime?' · '+esc(o.deliveryTime):'')+'</span>'+
   '<b class="'+(making?'ws-making':'ws-confirmed')+'">'+(making?'Em produção':'Confirmada')+'</b></div>'+
   items+(ready?'<small class="ws-ready">'+esc(count(ready,'peça já pronta','peças já prontas'))+' · Fora do fabrico</small>':'')+
   (pack.length?'<small class="ws-pack">'+esc(pack.join(' · '))+'</small>':'')+
   '<div class="ws-actions"><span>'+esc(o.client||'Cliente')+'</span>'+
   (unique?'<button type="button" data-ws-order="'+esc(id)+'" aria-label="Abrir encomenda '+esc(id)+'">Ficha</button>'+
   (o.promoReconciliationPending?.newOrder||o.deliveredAt?'':'<button type="button" data-ws-run="'+esc(id)+'" aria-label="Ver produção de '+esc(id)+'">Ver produção</button>'):'')+'</div></article>';
 }
 function materialRow(m,marks,offline){
  const invalid=!m.known||offline,locked=invalid||m.short>0;
  let cap=invalid?'Disponibilidade por confirmar':amount(m.free,m.unit)+' disponíveis';
  const uncovered=!invalid&&m.prior>m.stock;
  if(uncovered)cap=amount(m.stock,m.unit)+' em stock · '+amount(m.prior,m.unit)+' reservados · '+cap;
  else if(!invalid&&m.prior>0)cap=amount(m.stock,m.unit)+' em stock − '+amount(m.prior,m.unit)+' reservados = '+cap;
  return '<label class="ws-material" data-ws-material="'+esc(m.name)+'"'+(locked?' data-ws-issue':'')+'>'+
   '<input type="checkbox" data-ws-check aria-label="Separar '+esc(m.name)+'"'+(locked?' disabled':marks.has(m.name)?' checked':'')+'>'+
   '<span class="ws-matter"><strong>'+esc(m.name)+'</strong><small>'+esc(cap)+'</small></span>'+
   '<span class="ws-need"><strong>'+esc(m.unit?amount(m.need,m.unit):'A rever')+(uncovered?' para esta data':'')+'</strong>'+
   (!invalid&&m.short?'<small>Faltam '+esc(amount(m.short,m.unit))+(uncovered?' no total':'')+'</small>':'')+'</span></label>';
 }
 root.aeMountWorkshopV1=function(anchor,switcher,dateISO){
  const panel=document.createElement('section'),tab=document.createElement('button');
  tab.type='button';tab.dataset.viewWorkshop='';
  tab.setAttribute('aria-pressed','false');tab.setAttribute('aria-controls','aeWorkshop');
  tab.innerHTML=icon('workshop')+'Produção';switcher.append(tab);
  panel.id='aeWorkshop';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeWorkshopTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML=`
   <div class="ws-top">
    <div><h3 id="aeWorkshopTitle">Plano de produção</h3><span>Por data de entrega</span></div>
    <div class="ws-dates" role="group" aria-label="Data de entrega">
     <button type="button" data-ws-prev aria-label="Dia anterior">${icon('arrow')}</button>
     <label class="ws-picker"><span aria-hidden="true"><b class="ws-local"></b>${icon('calendar')}</span>
      <input type="date" id="aeWorkshopDate" aria-label="Data de entrega" min="0001-01-01" max="9999-12-31"></label>
     <button type="button" data-ws-next aria-label="Dia seguinte">${icon('arrow')}</button>
     <button type="button" data-ws-today>Hoje</button>
    </div>
   </div>
   <div class="ws-summary" aria-live="polite"></div>
   <div class="ws-warnings"></div>
   <div class="ws-tabs" role="group" aria-label="Vista de produção">
    <button type="button" data-ws-panel="jobs" aria-controls="aeWsJobs" aria-pressed="true">Peças</button>
    <button type="button" data-ws-panel="materials" aria-controls="aeWsMaterials" aria-pressed="false">Materiais</button>
   </div>
   <div class="ws-body">
    <section id="aeWsJobs"><div class="ws-heading"><h4>Peças a preparar</h4><span class="ws-count"></span></div><div class="ws-cards"></div></section>
    <section id="aeWsMaterials">
     <div class="ws-heading"><h4>Materiais</h4><span class="ws-count" role="status"></span></div>
     <div class="ws-tray"><div class="ws-rows"></div>
      <div class="ws-bottom"><p>Marca o que já separaste. A lista é temporária e não desconta stock.</p><button type="button" data-ws-reset>Limpar</button></div>
     </div>
    </section>
   </div>
   <div class="ws-other"></div>`;
  anchor.after(panel);
  const find=s=>panel.querySelector(s),date=find('#aeWorkshopDate'),rows=find('.ws-rows');
  const decisions=new Map();
  let day=dateISO(),followToday=true,model=null,marks=new Set(),lastOwner=null;
  panel.dataset.show='jobs';
  const html=(el,s)=>{if(el._wsHtml!==s){el.innerHTML=s;el._wsHtml=s}};
  function progress(){
   const n=model.materials.length;
   find('#aeWsMaterials .ws-count').textContent=n?marks.size+' de '+n+' separados':'';
   find('[data-ws-reset]').disabled=!marks.size;
   find('.ws-bottom').hidden=!n;
  }
  function refresh(){
   if(panel.hidden)return;
   const owner=typeof cloudUser!=='undefined'?cloudUser?.id:null;
   if(lastOwner!==owner){decisions.clear();lastOwner=owner}
   if(followToday)day=dateISO();
   date.value=day;
   find('.ws-local').textContent=dateLabel(day)+'/'+day.slice(0,4);
   find('[data-ws-prev]').disabled=day==='0001-01-01';
   find('[data-ws-next]').disabled=day==='9999-12-31';
   try{model=plan(day)}
   catch(_){model={jobs:[],orders:[],issues:['Não foi possível calcular este dia. Confere as fichas e as quantidades na Produção.'],pieces:0,materials:[],deadlines:[],missingDates:0,blocked:true}}
   const {orders,pieces,jobs,materials,issues,deadlines,missingDates}=model;
   let offline=true;
   try{offline=read?.dataset.confirmed!=='true'||!!root.aeStockReadPendingV1?.()||!!root.stockReadActiveV1?.()}catch{}
   const fingerprint=JSON.stringify([offline,jobs.map(j=>[j.id,j.o.status,j.o.items,j.pack]),materials,issues]);
   if(decisions.get(day)?.fingerprint!==fingerprint)decisions.set(day,{fingerprint,marks:new Set()});
   marks=decisions.get(day).marks;
   const short=materials.filter(m=>m.short>0).length;
   const unknown=offline||issues.length>0;
   const status=!orders.length&&!issues.length?'Sem trabalho':unknown?'A rever':short?short+' em falta':'Sem faltas';
   html(find('.ws-summary'),tile('pieces',model.blocked&&!materials.length?'A rever':count(pieces,'peça','peças'),'A fabricar')+tile('wax',groupTotal(model,'wax'),'Cera')+
    tile('scent',groupTotal(model,'scent'),'Fragrâncias')+tile(unknown||short?'alert':'check',status,'Stock previsto'));
   html(find('.ws-warnings'),issues.map(t=>'<p data-ws-issue>'+esc(t)+'</p>').join(''));
   find('#aeWsJobs .ws-count').textContent=count(orders.length,'encomenda','encomendas');
   const empty=t=>'<p class="ws-empty">'+t+'</p>';
   html(find('.ws-cards'),jobs.map(jobCard).join('')||empty(issues.length?'Revê os dados deste dia.':'Sem encomendas por preparar para esta data.'));
   html(rows,materials.map(m=>materialRow(m,marks,offline)).join('')||empty(issues.length?'Totais suspensos até confirmares as fichas e os artigos.':'Sem materiais a separar.'));
   for(const input of rows.querySelectorAll('[data-ws-check]'))input.checked=marks.has(input.closest('[data-ws-material]').dataset.wsMaterial);
   progress();
   const other=deadlines.filter(d=>d!==day);
   html(find('.ws-other'),(other.length?'<span>Outros prazos</span>'+other.slice(0,6).map(d=>'<button type="button" data-ws-date="'+d+'">'+dateLabel(d)+(d.slice(0,4)!==day.slice(0,4)?'/'+d.slice(0,4):'')+'</button>').join(''):'')+
    (missingDates?'<span>'+count(missingDates,'encomenda sem data','encomendas sem data')+' · Ver no Quadro</span>':''));
  }
  function choose(d,today=false){if(safeDate(d)){day=d;followToday=today}refresh()}
  date.addEventListener('click',()=>{
   // A representação estável é dia/mês/ano. A edição por teclado fica a cargo do navegador.
   try{date.showPicker?.()}catch(_){}
  });
  date.addEventListener('change',()=>choose(date.value));
  panel.addEventListener('change',e=>{
   const box=e.target.closest('[data-ws-check]');
   if(!box||box.disabled)return;
   const key=box.closest('[data-ws-material]').dataset.wsMaterial;
   if(box.checked)marks.add(key);else marks.delete(key);
   progress();
  });
  panel.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   const d=b.dataset;
   if(d.wsPanel){
    panel.dataset.show=d.wsPanel;
    for(const option of panel.querySelectorAll('[data-ws-panel]'))option.setAttribute('aria-pressed',String(option===b));
   }else if(d.wsToday!=null)choose(dateISO(),true);
   else if(d.wsNext!=null||d.wsPrev!=null)choose(shift(day,d.wsNext!=null?1:-1));
   else if(d.wsDate)choose(d.wsDate);
   else if(d.wsReset!=null){marks.clear();refresh();rows.querySelector('input:enabled')?.focus({preventScroll:true})}
   else if(d.wsOrder!=null||d.wsRun!=null){
    const id=d.wsOrder??d.wsRun,order=model.orders.find(o=>String(o.id)===id);
    const matches=(db.orders||[]).filter(o=>String(o?.id??'')===id);
    if(!order||matches.length!==1||matches[0]!==order||order.delivery!==day||!isPending(order,orderAlreadyProducedIds())){
     refresh();return toast('A encomenda mudou. Confirma o plano atualizado.');
    }
    if(d.wsRun!=null&&!order.promoReconciliationPending?.newOrder&&!order.deliveredAt)return dashboardGoProduction(order.id);
    showOrder(order.id);
   }
  });
  document.getElementById('orderDialog')?.addEventListener('close',refresh);
  const read=document.getElementById('dashboardReadV1');
  root.addEventListener?.('ae-stock-read-change',refresh);
  if(read&&typeof MutationObserver==='function'){
   new MutationObserver(records=>{
    if(records.some(x=>x.oldValue!==read.dataset.confirmed))refresh();
   }).observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  }
  const open=document.getElementById('aeOpenWorkshop');
  if(open){
   open.hidden=false;
   open.addEventListener('click',()=>{
    const asked=document.getElementById('prodDate')?.value;
    go('dashboard');
    if(!document.getElementById('dashboard')?.classList.contains('active'))return;
    followToday=!safeDate(asked);day=followToday?dateISO():asked;tab.click();tab.focus({preventScroll:true});
   });
  }
  return {panel,refresh};
 };
})(typeof window==='undefined'?globalThis:window);
