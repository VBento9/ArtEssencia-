/* Previsão de matérias-primas. Uma leitura das encomendas por intervalo, sem movimentos. */
(function(root){
 'use strict';
 const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d>='0001-01-01'&&
  Number.isFinite(Date.parse(d+'T12:00Z'))&&new Date(d+'T12:00Z').toISOString().slice(0,10)===d;
 const week=t=>{const d=new Date(t+'T12:00Z');d.setUTCDate(d.getUTCDate()+6);return d.toISOString().slice(0,10)};
 const clean=n=>Number(n.toFixed(9));
 const supplierText=v=>typeof v==='string'||typeof v==='number'?String(v).trim():'';
 const reference=x=>Object.hasOwn(x,'supplierReference')?supplierText(x.supplierReference):supplierText(x.reference)||supplierText(x.code);
 const insufficient=(stock,need)=>stock+1e-9<need;
 const due=source=>valid(source.day)?source.day:'';
 const number=x=>['number','string'].includes(typeof x)&&String(x).trim()!==''&&Number.isFinite(Number(x));
 const norm=u=>['un','un.','uni','unidade','unidades'].includes(String(u||'').trim().toLowerCase())?'un':String(u||'').trim().toLowerCase();
 const byName=(a,b)=>a.name.localeCompare(b.name,'pt-PT',{numeric:true});
 const rounded=(n,u)=>u==='un'?Math.ceil(clean(n)):clean(n);
 function forecast(cutoff,today){
  if(!valid(cutoff)||!valid(today))throw new RangeError('Prazo inválido');
  const scope=root.aeWorkshopTotalsV1(cutoff);
  const items=new Map(),receipts=new Map(),rows=[];
  const issues=scope.issues.slice();
  const add=(map,key,v)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(v)};
  for(const item of db.stock||[]){
   if(!String(item?.name||'').trim()){issues.push('Existe um material por identificar no stock.');continue}
   add(items,item.name,item);
  }
  const purchaseCounts=new Map();
  for(const p of db.purchases||[]){
   const key=String(p?.id??'').trim();purchaseCounts.set(key,(purchaseCounts.get(key)||0)+1);
  }
  for(const p of db.purchases||[]){
   if(purchaseStatusV135(p)!=='ordered'||purchaseIsTestVoidedV1770(p))continue;
   if(!p.item){issues.push('Existe uma compra por receber sem material associado.');continue}
   add(receipts,p.item,p);
  }
  const names=new Set([...items.keys(),...(scope.needs?.keys()||[]),...receipts.keys()]);
  for(const name of names){
   const entries=items.get(name)||[],x=entries[0]||{},unit=norm(x.unit);
   const stock=Number(x.qty),need=scope.needs?.get(name)||0;
   const minimum=Number(x.min||0),target=stockTargetValueV135(x),saved=Number(x.target)>0;
   // Em Todos, reservar primeiro o consumo sem prazo, tal como no Plano de reposição.
   const sources=(scope.sources?.get(name)||[]).sort((a,b)=>due(a).localeCompare(due(b)));
   const warnings=[];
   if(entries.length!==1)warnings.push(entries.length?'Artigo repetido no stock':'Material sem registo de stock');
   if(!unit||scope.mismatched?.has(name)||scope.bags?.has(name)&&!['un','unidade','unidades','uni'].includes(String(x.unit).trim().toLowerCase()))warnings.push('Confirma a unidade');
   if(!number(x.qty)||scope.bags?.has(name)&&!Number.isFinite(x.qty)||stock<0||!Number.isFinite(need)||need<0)warnings.push('Confirma a quantidade');
   if(!Number.isFinite(minimum)||minimum<0||x.target!=null&&x.target!==''&&(!number(x.target)||Number(x.target)<0)||saved&&target<minimum)warnings.push('Confirma o mínimo e o objetivo');
   const lines=[],short=insufficient(stock,need);
   // Os sacos já reservados reduzem o saldo disponível para o primeiro prazo,
   // mesmo quando a entrega da encomenda que os reservou ainda não tem data.
   let incoming=0,used=sources.reduce((sum,a)=>sum+(a.bagQty||0),0),firstGap='';
   if(short)for(const a of sources){
    used+=a.qty-(a.bagQty||0);
    if(valid(a.day)&&insufficient(stock,used)){firstGap=a.day;break}
   }
   for(const p of receipts.get(name)||[]){
    const id=String(p.id??'').trim();
    if(!id||purchaseCounts.get(id)!==1){
     if(!warnings.includes('Confirma a referência da compra'))warnings.push('Confirma a referência da compra');
     continue;
    }
    if(!number(p.qty)||Number(p.qty)<=0||norm(p.baseUnit)!==unit){warnings.push('Confirma a quantidade e a unidade da compra');continue}
    const qty=Number(p.qty),d=p.expectedReceiptV1;
    const day=valid(d)&&valid(p.date)&&d>=p.date?d:'';
    const when=!day?'Sem previsão válida':day<today?'Em atraso desde':
     day===firstGap?'No dia da primeira falta · Chegada prevista a':
     firstGap&&day>firstGap?'Após a primeira falta · Chegada prevista a':'Chegada prevista a';
    lines.push({day,qty,when});incoming+=qty;
   }
   const invalid=!!warnings.length;
   const known=!scope.blocked&&!invalid;
   // Aplicar a tolerância da Produção antes de apresentar o saldo ou sugerir compras.
   const gap=known&&short?clean(need-stock):0;
   // Distinguir um saldo positivo muito pequeno do resíduo de 0,1 + 0,2 − 0,3.
   const free=stock-need>Number.EPSILON*stock*4?stock-need:0;
   const balance=known?(gap?-gap:free):null;
   if(!gap)firstGap='';
   const low=known&&stockMatchesLevelV1({...x,qty:balance},'replenish');
   const topUp=low?clean(Math.max(0,target-Math.max(0,balance))):0;
   // Uma encomenda ao fornecedor fica separada do stock até ser recebida.
   const review=!known||(incoming>0&&(gap>0||topUp>0));
   const buy=review?0:rounded(gap+topUp,unit);
   const state=!known?'invalid':gap?'gap':incoming?'pending':low?'low':'ok';
   const supplier=entries.length===1?String(x.preferredSupplier||'').trim():'';
   const supplierReference=entries.length===1?reference(x):'';
   const supplierDimensions=entries.length===1&&typeof x.supplierDimensions==='string'?x.supplierDimensions.trim():'';
   rows.push({name,supplier,supplierReference,supplierDimensions,unit,stock,need,balance,gap,low,minimum,target,saved,topUp,incoming,buy,review,
    warnings,lines,sources,state,invalid,known,firstGap});
  }
  const rank={gap:0,invalid:1,low:2,pending:3,ok:4};
  rows.sort((a,b)=>rank[a.state]-rank[b.state]||byName(a,b));
  return {rows,issues,blocked:scope.blocked||issues.length>0,orders:scope.orders.length,missingDates:scope.missingDates};
 }
 if(typeof module==='object'&&module.exports){module.exports={forecast};return}
 const esc=s=>escapeHtml(String(s??''));
 function supplierHtml(r){
  const details=[r.supplierReference&&'Ref. '+r.supplierReference,r.supplierDimensions&&'Medidas '+r.supplierDimensions].filter(Boolean);
  return details.length?'<small>'+esc(details.join(' · '))+'</small>':'';
 }
 const pt=d=>valid(d)?d.split('-').reverse().join('/'):'Sem data';
 const fmt=(n,u)=>(n>0&&n<1e-9?'menos de 0,000000001':clean(n).toLocaleString('pt-PT',{maximumFractionDigits:9}))+'\u00a0'+(u==='un'?'un.':u);
 const amount=(row,n)=>esc(fmt(n,row.unit));
 const quantity=(n,one,many)=>n+' '+(n===1?one:many);
 const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="'+({
  box:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 4l9 5',
  list:'M8 5H5v16h14V5h-3 M9 3h6v4H9z M8 12l1 1 2-2 M13 12h3 M8 17l1 1 2-2 M13 17h3',
  find:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0zM16 16l5 5',
  arrow:'M6 9l6 6 6-6',close:'M5 5l14 14 M19 5L5 19',
  gap:'M12 3 2 21h20L12 3Z M12 10v4 M12 17v.2',
  low:'M4 10a8 8 0 0 1 14-3l2 3M20 5v5h-5 M20 14a8 8 0 0 1-14 3l-2-3 M4 19v-5h5',
  pending:'M2 5h13v13H8 M4 18H2V5 M15 10h4l3 4v4h-1 M15 18h2 M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M21 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0'
 })[k]+'"/></svg>';
 const filters={all:'Materiais',gap:'Em falta',low:'A repor',pending:'A caminho'};
 const matches=(r,key)=>key==='all'||(key==='pending'?r.incoming>0:r.state===key);
 const period=(range,today)=>range==='today'?'Até '+pt(today):range==='week'?'Até '+pt(week(today)):'Todos os prazos';
 function detail(r){
  const summary=[];
  if(r.known){
   summary.push('<span>Mínimo <b>'+(r.minimum?amount(r,r.minimum):'Por definir')+'</b></span>');
   if(r.firstGap)summary.push('<span>Primeira falta <b>'+pt(r.firstGap)+'</b></span>');
   if(r.target)summary.push('<span>Objetivo '+(r.saved?'definido':'sugerido')+' <b>'+amount(r,r.target)+'</b></span>');
   if(r.low&&r.topUp)summary.push('<span>Reposição adicional <b>'+amount(r,r.topUp)+'</b></span>');
  }
  const refs=r.known?r.sources.map(a=>'<li><span>'+esc(a.id)+' · '+pt(a.day)+(a.bagOnly?' · Saco reservado':'')+'</span><b>'+amount(r,a.qty)+'</b></li>').join(''):'';
  const lines=r.lines.map(a=>'<li><span>'+a.when+(a.day?' '+pt(a.day):'')+'</span><b>'+amount(r,a.qty)+'</b></li>').join('');
  return '<div class="sp-detail">'+(r.warnings.length?'<p>'+esc(r.warnings.join(' · '))+'</p>':'')+
   (summary.length?'<div class="sp-meta">'+summary.join('')+'</div>':'')+
   (refs?'<h5>Necessidades por encomenda</h5><ul>'+refs+'</ul>':'')+
   (lines?'<h5>Compras por receber</h5><ul>'+lines+'</ul><p>O stock só aumenta após a receção.</p>':'')+
   (!r.known&&!r.invalid?'<p>Confirma os dados antes de usar a previsão.</p>':'')+'</div>';
 }
 function rowHtml(r,isOpen){
  const value=r.known?amount(r,r.need):'—';
  const actual=r.known&&Number.isFinite(r.stock)?amount(r,r.stock):'A rever';
  const state=r.state==='invalid'?'A rever':r.gap?(r.gap===1?'Falta ':'Faltam ')+amount(r,r.gap):r.incoming?amount(r,r.incoming)+' a caminho':
   r.low?r.topUp?'A repor':r.balance===0?'Sem stock':'No mínimo':'Disponível';
  const left=r.known?amount(r,Math.max(0,r.balance)):'—';
  const bar=r.known&&r.stock>0?Math.max(0,Math.min(100,Math.round(100*r.balance/r.stock))):0;
  const name=esc(r.name);
  const wide=[actual,value,left,state].some(s=>/[0-9,\u00a0]{7}/.test(s));
  return '<article data-sp-row="'+name+'" data-supply="'+r.state+'"'+(wide?' data-sp-wide':'')+'><button type="button" class="sp-line" data-sp-detail="'+name+'" aria-expanded="'+isOpen+'">'+
   '<strong class="sp-name">'+name+(r.supplier?'<small>'+esc(r.supplier)+'</small>':'')+supplierHtml(r)+(r.gap&&r.incoming?'<small>'+amount(r,r.incoming)+' a caminho</small>':'')+'</strong>'+
   '<span class="sp-val"><small>Em stock</small>'+actual+'</span><span class="sp-val"><small>Necessário</small>'+value+'</span>'+
   '<span class="sp-val sp-left"><small>Saldo livre</small>'+left+'<i><i style="width:'+bar+'%"></i></i></span>'+
   '<span class="sp-state">'+state+'</span>'+icon('arrow')+'</button>'+(isOpen?detail(r):'')+'</article>';
 }
 root.aeMountSuppliesV1=function(anchor,switcher,dateISO){
  const panel=document.createElement('section'),tab=document.createElement('button');
  tab.type='button';tab.dataset.viewSupplies='';tab.setAttribute('aria-pressed','false');
  tab.setAttribute('aria-controls','aeSupplies');tab.innerHTML=icon('box')+'Stock';switcher.append(tab);
  panel.id='aeSupplies';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeSupplyTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML=`
   <div class="sp-header">
    <div><h3 id="aeSupplyTitle">Stock e compras</h3><span class="sp-dates"></span></div>
    <div class="sp-range" role="group" aria-label="Prazos de entrega">
     <button type="button" data-sp-range="today">Até hoje</button>
     <button type="button" data-sp-range="week">7 dias</button>
     <button type="button" data-sp-range="all">Todos</button>
    </div>
    <button type="button" data-sp-list>${icon('list')}Lista de compras</button>
   </div>
   <div class="sp-summary" role="group" aria-label="Filtrar por estado">${Object.entries(filters).map(([k,v])=>'<button type="button" data-sp-filter="'+k+'">'+icon(k==='all'?'box':k)+'<span><b></b><small>'+v+'</small></span></button>').join('')}</div>
   <div class="sp-warnings" role="status"></div>
   <div class="sp-actions">
    <div><h4>Materiais e embalagens</h4><small class="sp-caption" aria-live="polite"></small></div>
    <label>${icon('find')}<input id="aeSupplySearch" type="search" autocomplete="off" placeholder="Material, fornecedor, referência ou medidas…" aria-label="Pesquisar material, embalagem, fornecedor, referência, medidas ou unidade"><button type="button" data-sp-reset aria-label="Limpar pesquisa e filtros">${icon('close')}</button></label>
   </div>
   <div class="sp-grid">
    <div class="sp-labels" aria-hidden="true"><span>Material</span><span>Em stock</span><span>Necessário</span><span>Saldo livre</span><span>Estado</span><span></span></div>
    <div class="sp-rows"></div>
   </div>
   <button type="button" data-sp-more hidden>Mostrar mais</button>
   <dialog id="aeBuyDialog" aria-labelledby="aeBuyTitle">
    <div class="sp-head"><div><h3 id="aeBuyTitle">Lista de compras</h3><small class="sp-scope"></small></div>
    <button type="button" data-sp-close aria-label="Fechar lista">${icon('close')}</button></div>
    <div class="sp-mode" role="group" aria-label="Objetivo da lista">
     <button type="button" data-sp-mode="gap">Só encomendas</button><button type="button" data-sp-mode="full">Com reposição</button>
    </div>
    <p class="sp-explain"></p>
    <div class="sp-buy-items"></div><div class="sp-review"></div>
    <div class="sp-foot"><b role="status"></b><button type="button" data-sp-clear>Desmarcar</button></div>
    <p class="sp-note">A lista é temporária. Marcar um artigo não regista compras nem altera o stock.</p>
   </dialog>`;
  anchor.after(panel);
  const el=s=>panel.querySelector(s),field=el('#aeSupplySearch'),dialog=el('#aeBuyDialog');
  const read=document.getElementById('dashboardReadV1');
  const select=(key,value)=>{for(const b of panel.querySelectorAll('[data-sp-'+key+']'))b.setAttribute('aria-pressed',String(b.getAttribute('data-sp-'+key)===value))};
  const page=24,marks=new Set();
  let range='today',selectedFilter='all',mode='gap',active='',today='',size=page,model,offline=true,stamp='',list=[];
  const locked=()=>offline||model.blocked;
  const markKey=(r,n)=>JSON.stringify([r.name,r.unit,n]);
  function updateChecks(){
   const n=list.filter(({key})=>marks.has(key)).length;
   el('.sp-foot b').textContent=n+' de '+list.length+' marcados';
   el('.sp-foot').hidden=!list.length;el('[data-sp-clear]').disabled=!n;
  }
  function showList(){
   const full=mode==='full';
   select('mode',mode);
   el('.sp-scope').textContent=period(range,today)+' · Todos os materiais';
   el('.sp-explain').textContent=full?'Cobre as faltas e repõe até ao objetivo os materiais que atingiram o mínimo.':'Cobre apenas as faltas das encomendas confirmadas ou em produção.';
   list=[];const held=[];
   for(const r of model.rows){
    const qty=full?r.buy:rounded(r.gap,r.unit);
    if(r.review){
     if(r.invalid||r.gap||full&&r.topUp)held.push(r);
    }else if(qty>0)list.push({r,qty,key:markKey(r,qty)});
   }
   el('.sp-buy-items').innerHTML=list.map(({r,qty,key})=>{
    const why=full&&r.topUp?(r.gap?amount(r,r.gap)+' em falta + ':'')+amount(r,r.topUp)+' para repor'+(r.saved?'':' · Objetivo sugerido'):'Para encomendas';
    return '<label data-sp-buy="'+esc(r.name)+'"><input type="checkbox" data-sp-check '+(marks.has(key)?'checked':'')+'><span><b>'+esc(r.name)+'</b>'+supplierHtml(r)+'<small>'+why+'</small></span><strong>'+amount(r,qty)+'</strong></label>';
   }).join('')||'<p class="sp-empty">'+(held.length?'Confirma os artigos abaixo antes de comprar.':'Sem artigos a comprar para esta seleção.')+'</p>';
   el('.sp-review').innerHTML=held.length?'<h4>Confirmar antes de comprar</h4>'+held.map(r=>
    '<div><b>'+esc(r.name)+'</b>'+supplierHtml(r)+'<small>'+(r.invalid?esc(r.warnings.join(' · ')):
     (r.gap?amount(r,r.gap)+' em falta · ':'')+amount(r,r.incoming)+' a caminho · '+r.lines.map(t=>t.when+(t.day?' '+pt(t.day):'')).join(' / '))+'</small></div>').join(''):'';
   updateChecks();
  }
  const normalized=v=>normalizeOrderSearchV1928(v);
  function paint(){
   // Mostrar os materiais sem atribuir um estado enquanto a leitura decorre.
   const filter=offline?'all':selectedFilter;
   select('range',range);select('filter',filter);
   const terms=normalized(field.value).split(/\s+/).filter(Boolean);
   const matchMaterial=materialQueryV1(field.value);
   const result=model.rows.filter(r=>matches(r,filter)&&matchMaterial(r.name,r.supplier,r.unit,r.supplierReference,r.supplierDimensions));
   el('.sp-dates').textContent=period(range,today)+' · '+quantity(model.orders,'encomenda','encomendas');
   for(const b of panel.querySelectorAll('[data-sp-filter]')){
    const key=b.dataset.spFilter;
    b.disabled=offline&&key!=='all';
    b.querySelector('b').textContent=b.disabled?'—':model.rows.filter(r=>matches(r,key)).length;
    if(key==='all')b.querySelector('small').textContent=model.rows.length===1?'Material':'Materiais';
   }
   el('[data-sp-list]').disabled=locked();
   el('[data-sp-reset]').hidden=!field.value&&filter==='all';
   const warns=model.issues.slice();
   if(offline)warns.unshift('Leitura por confirmar. A lista de compras está suspensa.');
   if(model.missingDates&&range!=='all')warns.push(quantity(model.missingDates,'encomenda sem prazo','encomendas sem prazo')+' · Só os sacos estão incluídos. Seleciona «Todos» para ver os restantes consumos.');
   el('.sp-warnings').innerHTML=warns.map(t=>'<p>'+esc(t)+'</p>').join('');
   el('.sp-caption').textContent=filter!=='all'||terms.length?quantity(result.length,'resultado','resultados')+' · '+filters[filter]:
    range==='all'?'Inclui encomendas sem data e sacos reservados.':'Inclui atrasos e todas as reservas de sacos.';
   const html=result.slice(0,size).map(r=>rowHtml(r,active===r.name)).join('')||'<p class="sp-empty">Sem materiais para esta seleção.</p>';
   const tray=el('.sp-rows');
   if(tray._rendered!==html){
    const focus=tray.contains(document.activeElement)?document.activeElement?.dataset.spDetail:null;
    tray.innerHTML=html;tray._rendered=html;
    if(focus)Array.from(tray.querySelectorAll('[data-sp-detail]')).find(b=>b.dataset.spDetail===focus)?.focus({preventScroll:true});
   }
   el('[data-sp-more]').hidden=result.length<=size;
  }
  function awaitingStock(){
   try{return read?.dataset.confirmed!=='true'||!!root.aeStockReadPendingV1?.()||!!root.stockReadActiveV1?.()}
   catch{return true}
  }
  function refresh(){
   if(panel.hidden)return;
   today=dateISO();offline=awaitingStock();
   const cutoff=range==='week'?week(today):range==='all'?'9999-12-31':today;
   try{model=forecast(cutoff,today)}
   catch(_){model={issues:['O cálculo ficou suspenso. Confirma os dados de stock e as fichas técnicas.'],rows:[],orders:0,blocked:true}}
   if(offline)for(const r of model.rows){r.known=false;r.state='invalid';r.incoming=0;r.lines=[];r.gap=0}
   const owner=typeof cloudUser!=='undefined'?cloudUser?.id:null;
   const fingerprint=JSON.stringify([owner,offline,cutoff,model]);
   if(stamp!==fingerprint){marks.clear();stamp=fingerprint;if(dialog.open)dialog.close()}
   paint();
  }
  const reset=()=>{selectedFilter='all';field.value='';size=page;active='';paint()};
  field.addEventListener('input',()=>{active='';size=page;paint()});
  dialog.addEventListener('change',e=>{
   const box=e.target.closest('[data-sp-check]');if(!box)return;
   const item=list.find(({r})=>r.name===box.closest('[data-sp-buy]').dataset.spBuy);
   if(item){if(box.checked)marks.add(item.key);else marks.delete(item.key);updateChecks()}
  });
  panel.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   const d=b.dataset;
   if(d.spRange){range=d.spRange;active='';size=page;refresh()}
   else if(d.spFilter){selectedFilter=d.spFilter;active='';size=page;paint()}
   else if(d.spReset!=null){reset();field.focus({preventScroll:true})}
   else if(d.spDetail!=null){active=active===d.spDetail?'':d.spDetail;paint()}
   else if(d.spMore!=null){
    const before=size;size+=page;paint();panel.querySelectorAll('[data-sp-detail]')[before]?.focus();
   }else if(d.spList!=null){
    refresh();if(locked())return;
    mode='gap';showList();dialog.showModal();dialog.scrollTop=0;
   }else if(d.spMode){mode=d.spMode;showList()}
   else if(d.spClear!=null){for(const {key} of list)marks.delete(key);showList();el('[data-sp-check]')?.focus()}
   else if(d.spClose!=null)dialog.close();
  });
  root.addEventListener?.('ae-stock-read-change',refresh);
  if(read&&typeof MutationObserver==='function'){
   new MutationObserver(records=>{
    if(!panel.hidden&&(offline!==awaitingStock()||records.some(x=>x.oldValue!==read.dataset.confirmed)))refresh();
   })
    .observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  }
  const shortcut=document.getElementById('aeOpenSupplies');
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
