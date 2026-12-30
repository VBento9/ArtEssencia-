/* Consulta da ficha guardada e simulação local. Nunca escreve no preço nem na receita. */
(function(root){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const normalize=t=>String(t??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const fmt=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR',useGrouping:'always'});
 const money=n=>!Number.isFinite(n)?'Por apurar':n&&Math.abs(n)<.005?(n<0?'> −':'< ')+'0,01 €':fmt.format(n);
 const signed=n=>n>0?'+'+money(n):n<0?'−'+money(-n):money(n);
 const number=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('pt-PT',{maximumFractionDigits:d}):'—';
 const fixed=n=>Number.isFinite(n)?n.toFixed(2).replace('.',','):'';
 const percent=n=>Number.isFinite(n)?number(n)+'%':'—';
 function marginText(v){
  if(!Number.isFinite(v.margin))return '—';
  if(v.margin<0&&v.margin>-.05)return '> −0,1%';
  if(v.health==='warn'&&Math.round(v.margin*10)/10>=v.target)return '< '+percent(v.target);
  if(v.margin<100&&v.margin>=99.95)return '< 100%';
  if(v.health==='good'&&Math.round(v.margin*10)/10<v.target)return percent(v.margin);
  return number(v.margin,1)+'%';
 }
 const valid=r=>Number.isFinite(r?.cost)&&r.cost>0&&!!r.breakdown;
 const status=r=>!valid(r)?'incomplete':r.price==null||r.target==null?'missing':r.health;
 const stateName=k=>({good:'Meta atingida',warn:'Abaixo da meta',loss:'Abaixo do custo',missing:'Sem comparação',incomplete:'Custo por apurar'})[k]||'Por rever';
 function choose(rows,search,group){
  const words=normalize(search).split(/\s+/);
  return rows.filter(r=>words.every(w=>r.index.includes(w))&&
   (group==='all'||group==='below'&&['warn','loss'].includes(r.status)||group===r.status));
 }
 const paths={
  tag:'M3 3h10l9 9-10 10-9-9V3zM9 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0M11 16l5-5M11 11h.2M16 16h.2',
  next:'M9 5l7 7-7 7',close:'M5 5l14 14m0-14L5 19',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M16 16l6 6',
  chart:'M4 20V9h3v11zm7 0V4h3v16zm7 0v-7h3v7z',
  check:'M4 12l5 5L20 6',reset:'M4 11a8 8 0 1 1 1 6M4 5v6h6',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v5m0-9v.4',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  swap:'M3 7h17m-4-4 4 4-4 4m5 6H4l4 4m-4-4 4-4',
  box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7 5l9 5v4',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2'
 };
 const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>';
 const btn=(k,v,cls='',attrs='')=>'<button type="button" class="'+cls+'" data-pr-'+k+' '+attrs+'>'+v+'</button>';
 const line=(name,value,note='',cls='')=>'<div class="pr-line '+cls+'"><span>'+esc(name)+(note?'<small>'+esc(note)+'</small>':'')+'</span><b>'+esc(value)+'</b></div>';
 const image=()=>'<span aria-hidden="true" class="pr-photo">'+icon('box')+'</span>';
 const detailRows=lines=>lines.map(l=>line(l.item||'Sem nome',money(l.cost),l.qty==null?'Por confirmar':number(l.qty,6)+' '+l.unit)).join('');
 function parts(review,minutes){
  if(!valid(review))return [];
  const b=review.breakdown;
  return [
   ['Materiais e embalagem',b.materials,review.lines.length+(review.lines.length===1?' componente':' componentes')],
   ['Mão de obra',b.labor,number(minutes)+' min'],
   ['Custos fixos',b.fixed,''],
   ['Desperdício',b.waste,percent(b.wasteRate*100)],
   ['Eletricidade',b.energy,''],
   ['Acréscimo sazonal',b.editionLabor,''],
   ['Outros custos',b.other,'']
  ].filter(([,n],i)=>n>0||i<2);
 }
 if(typeof module==='object'&&module.exports){module.exports={parts,choose,marginText,detailRows,money,status};return}
 root.aeMountPricingV1=function(anchor,switcher){
  const api=root.aePricingSimulationV1;
  if(!api||!root.aeProductCostReviewV1)return;
  const doc=document,read=doc.getElementById('dashboardReadV1'),tab=doc.createElement('button'),panel=doc.createElement('section');
  tab.type='button';tab.dataset.viewPricing='';tab.setAttribute('aria-controls','aePricing');
  tab.setAttribute('aria-pressed','false');tab.textContent='Preços';switcher.append(tab);
  panel.id='aePricing';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aePrTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML='<header class="pr-header"><h3 id="aePrTitle">Preços e margens</h3>'+
   btn('products',icon('grid')+'Produtos','pr-link')+'</header><div class="pr-grid"></div>'+
   '<dialog id="aePricingDialog" aria-labelledby="aePrHeading">'+
   '<div class="pr-title"><div><small data-pr-caption></small><h4 id="aePrHeading" tabindex="-1"></h4></div>'+
   btn('close',icon('close'),'pr-round','aria-label="Fechar"')+'</div><div class="pr-body"></div></dialog>';
  anchor.after(panel);
  const q=s=>panel.querySelector(s),field=key=>q('[data-pr-'+key+']'),box=q('dialog'),body=q('.pr-body'),grid=q('.pr-grid');
  const ready=()=>read?.dataset.confirmed==='true'&&!root.aeStockReadPendingV1?.()&&!root.stockReadActiveV1?.();
  let selected=null,requested=null,rows=[],filtered=[],filter='all',limit=18,focusFrom=null,step=null;
  function close(){
   if(box.open)box.close();
   body.replaceChildren();filtered=[];field('caption').textContent=q('#aePrHeading').textContent='';
   if(focusFrom?.isConnected&&!panel.hidden)focusFrom.focus({preventScroll:true});focusFrom=null;
  }
  function show(heading,caption,html){
   if(!box.open)focusFrom=doc.activeElement;
   field('caption').textContent=caption;q('#aePrHeading').textContent=heading;
   body.innerHTML=html;if(!box.open)box.showModal();
   box.scrollTop=0;q('#aePrHeading').focus({preventScroll:true});
  }
  box.addEventListener('cancel',e=>{e.preventDefault();close()});
  box.addEventListener('close',()=>{if(!box.open)close()});
  root.aeClearPricingV1=()=>{
   focusFrom=null;close();selected=null;requested=null;rows=[];step=null;delete panel.dataset.code;
   grid.replaceChildren();
  };
  root.aeOpenPricingV1=code=>{
   requested=code||null;tab.click();root.scrollTo(0,0);
  };
  const entry=doc.getElementById('aeOpenPricing');
  if(entry){
   entry.hidden=false;entry.addEventListener('click',()=>{
    go('dashboard');
    if(doc.getElementById('dashboard')?.classList.contains('active'))root.aeOpenPricingV1();
   });
  }
  function photo(host,row){
   if(host&&row)root.aeProductPhotoV1?.(host,row.p);
  }
  const currentPrice=row=>row.review.price==null?(row.p.publicPriceMode==='quote'?'Sob consulta':'Sem preço'):money(row.review.price);
  function card(row){
   const {review:r,p}=row;
   const category=p.category||'Sem categoria';
   const metric=(k,title,val)=>'<span><small>'+title+'</small><b data-pr-'+k+'>'+esc(val)+'</b></span>';
   return '<section class="pr-card pr-product">'+btn('choose',image()+
    '<span class="pr-label"><small>'+esc(row.code)+' · '+esc(category)+'</small><b>'+esc(row.name)+'</b></span>'+
    '<span class="pr-change">'+icon('swap')+'Escolher</span>','pr-pick','aria-label="Escolher produto. Atual, '+esc(row.name)+'"')+
    '<div class="pr-trio">'+metric('current','PVP atual',currentPrice(row))+metric('cost','Custo unitário',money(r.cost))+
    metric('existing','Margem atual',marginText(r))+'</div></section>';
  }
  function breakdown(row){
   const r=row.review;
   if(!valid(r))return '<section class="pr-card pr-missing"><h4>Ficha por completar</h4><div role="status" data-pr-warning>'+
    esc(r.issues.join(' ')||'Confirma o custo completo da unidade.')+'</div>'+
    btn('detail','Ver ficha de custos '+icon('next'),'pr-wide')+'<small>Completa os dados na ficha do produto para simular o preço.</small></section>';
   const items=parts(r,Number(row.p.laborMinutes));
   return '<section class="pr-card pr-costs"><div class="pr-top"><h4>Custo por peça</h4>'+
    btn('detail','Ver detalhe '+icon('next'),'pr-link')+'</div>'+
    '<div class="pr-strip" aria-hidden="true">'+items.map(([,n],i)=>'<i class="pr-hue'+i+'" style="flex:'+n+'"></i>').join('')+'</div>'+
    '<div class="pr-sum">'+items.map(([name,value,note],i)=>'<div><i class="pr-hue'+i+'"></i><span>'+name+'</span>'+
     '<small>'+esc(note)+'</small><b>'+money(value)+'</b></div>').join('')+'</div>'+
    line('Custo total',money(r.cost),'','pr-rule')+'</section>';
  }
  function inputs(){
   const control=(key,title,unit)=>'<label>'+title+'<span><input type="text" inputmode="'+(key==='quantity'?'numeric':'decimal')+
    '" maxlength="16" data-pr-'+key+' aria-label="'+title+'" aria-describedby="aePrIssue" autocomplete="off">'+
    '<i aria-hidden="true">'+unit+'</i></span></label>';
   return '<section class="pr-card pr-sim"><div class="pr-top"><h4>Simular venda</h4>'+btn('reset',icon('reset')+'Repor','pr-link')+'</div>'+
    '<div class="pr-inputs">'+control('price','Preço unitário','€')+control('target','Meta de margem','%')+control('quantity','Quantidade','un.')+'</div>'+
    '<div class="pr-proposal"><div><small>PVP sugerido</small><b data-pr-suggested></b></div>'+
    btn('apply','Usar na simulação','pr-main')+'</div>'+
    '<p role="status" id="aePrIssue" hidden></p></section>'+
    '<section class="pr-hero" data-pr-result aria-live="polite"></section>'+
    '<div class="pr-footer"><small>Simulação sem alterar os preços.</small>'+btn('help',icon('info')+'Cálculo','pr-link')+'</div>';
  }
  function calculate(){
   return api.simulate(selected.review,{price:field('price').value,target:field('target').value,quantity:field('quantity').value,step});
  }
  function project(){
   const out=field('result'),err=q('#aePrIssue'),v=calculate();
   for(const k of ['price','target','quantity'])field(k).setAttribute('aria-invalid',String(!!v.errors[k]));
   err.hidden=v.ok;err.textContent=Object.values(v.errors).join(' ');
   field('suggested').textContent=money(v.suggested);
   field('apply').disabled=v.suggested==null||v.suggested===v.price;
   field('apply').innerHTML=v.suggested!=null&&v.suggested===v.price?icon('check')+'Já em simulação':'Usar na simulação';
   out.hidden=!v.ok;
   if(!v.ok){out.replaceChildren();return}
   const good=v.health==='good',loss=v.health==='loss',plural=v.quantity!==1;
   const label=(loss?'Prejuízo':'Lucro estimado')+' · '+number(v.quantity)+(plural?' peças':' peça');
   const change=v.difference===null?'Sem PVP comparável':v.difference===0?'Igual ao PVP atual':signed(v.difference);
   out.dataset.state=v.health;
   out.innerHTML='<div class="pr-top"><span>'+label+'</span><span class="pr-badge">'+icon(good?'check':'info')+stateName(v.health)+'</span></div>'+
    '<div class="pr-outcome"><strong data-pr-profit>'+money(v.profit)+'</strong><span>Margem <b data-pr-margin>'+esc(marginText(v))+'</b></span></div>'+
    '<div class="pr-pair"><span>Vendas<b data-pr-revenue>'+money(v.revenue)+'</b></span>'+
    '<span>Custo total<b data-pr-total>'+money(v.totalCost)+'</b></span>'+
    (plural?'<span>'+(loss?'Perda/peça':'Lucro/peça')+'<b>'+money(v.unitProfit)+'</b></span>':'')+'</div>'+
    '<div class="pr-delta"><span>Face ao preço atual</span><b data-pr-delta>'+change+'</b></div>';
  }
  function reset(){
   const r=selected.review;
   field('price').value=fixed(r.price);field('quantity').value='1';
   field('target').value=Number.isFinite(r.target)?String(r.target).replace('.',','):'';
   project();
  }
  function populate(row,previous){
   selected=row;panel.dataset.code=row.code;
   grid.innerHTML=card(row)+breakdown(row)+(valid(row.review)?inputs():'');
   photo(q('.pr-photo'),row);
   if(valid(row.review)){
    if(previous){
     for(const [k,val] of Object.entries(previous))field(k).value=val;
     project();
    }else reset();
   }
  }
  function unavailable(message){
   root.aeClearPricingV1();
   grid.innerHTML='<div role="status" data-pr-warning>'+esc(message)+'</div>';
  }
  function refresh(){
   if(panel.hidden)return;
   try{
    if(!ready()||!Array.isArray(db.products)||!Array.isArray(db.stock))return unavailable('Aguarda a confirmação dos produtos e dos custos antes de simular.');
    const saved=selected,priorStep=step,code=requested||saved?.code,explicit=requested!==null;
    requested=null;
    if(box.open)close();
    const round=db.settings?.priceRoundStep;
    step=(round==null||round===''||Number.isFinite(Number(round))&&Number(round)>0)&&db.settings?artessenciaPricingRoundStepV1251():null;
    rows=db.products.filter(p=>productUsableV1803(p)).map(p=>{
     const review=root.aeProductCostReviewV1(p),code=String(p.code||''),name=String(p.name||'Sem nome');
     const index=normalize([code,name,p.category,...review.lines.map(l=>l.item)].join(' '));
     return {p,code,name,review,index,status:status(review)};
    });
    if(!rows.length)return unavailable('Ainda não há produtos ativos para simular. Consulta as fichas em Produtos.');
    const matches=rows.filter(item=>item.code===code);
    if(code&&matches.length>1)return unavailable('Esta referência está repetida. Confirma a ficha em Produtos.');
    const match=matches[0];
    if(!match&&code&&explicit)return unavailable('A referência escolhida já não está disponível. Volta a Produtos.');
    const item=match||rows.find(row=>valid(row.review))||rows[0];
    const keep=!explicit&&match&&saved&&field('price')&&saved.code===item.code&&priorStep===step&&
      ['cost','price','target'].every(k=>saved.review[k]===item.review[k]);
    const old=doc.activeElement,key=old&&grid.contains(old)?['price','quantity','target'].find(k=>field(k)===old):null;
    const pos=key?old.selectionStart:0;
    populate(item,keep?{price:field('price').value,target:field('target').value,quantity:field('quantity').value}:null);
    if(key&&keep){field(key).focus({preventScroll:true});field(key).setSelectionRange(pos,pos)}
   }catch{unavailable('Não foi possível confirmar os custos. Revê os dados das fichas em Produtos.')}
  }
  function search(){
   const term=field('search').value;
   filtered=choose(rows,term,filter);
   field('clear').disabled=!term;
   for(const b of body.querySelectorAll('[data-pr-filter]')){
    b.setAttribute('aria-pressed',String(b.dataset.prFilter===filter));
    b.querySelector('b').textContent=choose(rows,term,b.dataset.prFilter).length;
   }
   field('matches').textContent=filtered.length+(filtered.length===1?' produto':' produtos');
   const entries=filtered.slice(0,limit);
   q('.pr-list').innerHTML=entries.map((r,i)=>btn('product="'+esc(r.code)+'"',image()+
    '<span class="pr-label"><b>'+esc(r.name)+'</b><small>'+esc(r.code)+'</small></span>'+
    '<span class="pr-sale"><b>'+currentPrice(r)+'</b><small class="pr-'+r.status+'">'+stateName(r.status)+'</small></span>'+icon('next'),
    'pr-row','data-pr-index="'+i+'" aria-pressed="'+(r===selected)+'"')).join('')||'<p>Nenhum produto encontrado.</p>';
   q('.pr-list').querySelectorAll('.pr-photo').forEach((el,i)=>photo(el,entries[i]));
   field('more').hidden=entries.length>=filtered.length;
  }
  function picker(){
   filter='all';limit=18;
   show('Escolher produto','Precificação',
    '<div class="pr-search"><label>'+icon('search')+'<input type="search" data-pr-search autocomplete="off" placeholder="Produto, código ou material" aria-label="Pesquisar produtos"></label>'+
    btn('clear',icon('close'),'pr-round','aria-label="Limpar pesquisa"')+'</div>'+
    '<div class="pr-filters">'+[['all','Todos'],['below','Abaixo da meta'],['incomplete','Sem custo']].map(([key,title])=>
     btn('filter="'+key+'"',title+' <b></b>')).join('')+'</div><small data-pr-matches role="status"></small><div class="pr-list"></div>'+
    btn('more','Ver mais produtos'));
   search();
  }
  function details(){
   const {p,review:r,name,code}=selected;
   const lines=r.lines.length?detailRows(r.lines):'<p>Ficha técnica sem materiais confirmados.</p>';
   const extra=valid(r)?line('Total de materiais',money(r.breakdown.materials),'','pr-rule')+
    '<h5>Produção e despesas</h5>'+parts(r,Number(p.laborMinutes)).slice(1).map(([k,n,t])=>line(k,money(n),t)).join('')+
    line('Custo por unidade',money(r.cost),'','pr-rule')+
    '<small>Os cálculos mantêm todas as casas decimais da ficha. Ao somar os valores apresentados pode haver diferenças de um cêntimo.</small>':
    '<p class="pr-alert">'+esc(r.issues.join(' ')||'Confirma o custo de produção.')+'</p>';
   show(name,code+' · Custo por peça','<section class="pr-details"><h5>Materiais e embalagem</h5>'+lines+extra+'</section>');
  }
  function explain(){
   const v=calculate(),r=selected.review;
   show('Como se calcula',selected.name,
    '<div class="pr-note">'+line('Custo unitário',money(r.cost))+line('Preço mínimo sem perda',money(v.minimum))+
    line('Arredondamento do PVP',money(step))+line('PVP sugerido',money(v.suggested),'','pr-rule')+'</div>'+
    '<h5>Margem sobre a venda</h5><p>Divide-se o lucro pelo preço de venda. Para obter o preço sugerido, divide-se o custo por um menos a margem pretendida e arredonda-se para cima ao intervalo definido na Precificação.</p>'+
    '<h5>Resultado da venda</h5><p>O lucro estimado corresponde à diferença entre o preço e o custo por peça, multiplicada pela quantidade. Os cálculos usam o custo da ficha antes do arredondamento.</p>'+
    '<p>Os encargos que não constem da ficha ficam de fora. A simulação considera o mesmo custo por unidade, sem descontos de quantidade.</p>'+
    '<small>O preço e a margem da ficha guardada mantêm-se. O simulador não altera o Catálogo.</small>');
  }
  panel.addEventListener('input',e=>{
   if(!selected)return;
   if(e.target===field('search')){limit=18;search()}
   if(e.target.matches('[data-pr-price],[data-pr-target],[data-pr-quantity]'))project();
  });
  panel.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   const d=b.dataset;
   if('prClose'in d)return close();
   if('prProducts'in d){switcher.querySelector('[data-view-products]')?.click();root.scrollTo(0,0);return}
   if(!selected||!ready())return;
   if('prChoose'in d)return picker();
   if('prDetail'in d)return details();
   if('prHelp'in d)return explain();
   if('prClear'in d){field('search').value='';limit=18;search();field('search').focus();return}
   if(d.prFilter){filter=d.prFilter;limit=18;search();return}
   if('prMore'in d){
    const from=limit;limit+=18;search();q('[data-pr-index="'+from+'"]')?.focus();return;
   }
   if('prProduct'in d){
    const row=filtered[Number(d.prIndex)];
    if(!row||row.code!==d.prProduct)return;
    close();if(row!==selected)populate(row);field('choose').focus({preventScroll:true});return;
   }
   if('prReset'in d)return reset();
   if('prApply'in d){
    const v=calculate();
    if(v.suggested!=null){field('price').value=fixed(v.suggested);project()}
   }
  });
  if(read)new MutationObserver(ms=>{
   if(ms.some(m=>m.oldValue!==read.dataset.confirmed))refresh();
  }).observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  if(read)new MutationObserver(ms=>{if(ms.some(m=>m.oldValue!==read.dataset.confirmed))refresh()})
   .observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  root.addEventListener('ae-stock-read-change',refresh);
  return {panel,refresh,reset:root.aeClearPricingV1};
 };
})(typeof window==='undefined'?globalThis:window);
