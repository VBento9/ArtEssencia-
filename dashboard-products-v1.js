/* Grelha de consulta. O editor e a publicação do Catálogo continuam no módulo Produtos. */
(function(root){
 'use strict';
 const term=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 const stockOf=root.aeProductInventoryV1||
  (typeof module==='object'&&module.exports&&typeof require==='function'&&require('./product-inventory-v1.js').aeProductInventoryV1);
 const byFilter=(row,key)=>key==='review'?!!row.review.issues.length:key==='ready'?row.stock.available>0:
  key==='missing'?row.review.cost==null:true;
 function select(rows,key,search='',category=''){
  const tokens=term(search).split(/\s+/).filter(Boolean);
  return rows.filter(r=>{
   if((category&&r.category!==category)||!byFilter(r,key))return false;
   return stockOf.matches(tokens,r.index,r.stock,key,term(r.code));
  });
 }
 const quantity=(n,unit)=>Number.isFinite(n)&&unit?n.toLocaleString('pt-PT',{maximumFractionDigits:6})+' '+unit:'Por confirmar';
 const safeImage=src=>{
  if(typeof src!=='string')return '';
  if(/^data:image\/(?:jpeg|jpg|webp|png|avif);base64,[A-Za-z0-9+/]+=*$/.test(src))return src;
  try{
   const u=new URL(src);
   if(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.startsWith('/storage/v1/object/public/artessencia-shop/'))return u.href;
  }catch{}
  return '';
 };
 function snapshot(confirmed){
  let inventory;
  if(confirmed)try{inventory=root.readyStockInventory?.()}catch{confirmed=false}
  const balances=root.aeProductInventoryV1(db,inventory,confirmed),rows=[];
  const readCost=root.aeCostReaderV1?.()||root.aeProductCostReviewV1;
  for(const p of (db.products||[])){
   if(!productUsableV1803(p))continue;
   const code=String(p.code||''),name=String(p.name||'Produto sem nome');
   const stock=balances.get(code)||{available:null,variants:[],reason:'Referência por confirmar.'};
   const review=readCost(p);
   const category=String(p.category||'Sem categoria').trim()||'Sem categoria';
   const seasonal=normalizeProductAvailabilityV1244(p)==='edition';
   let catalog='',editions=[];
   try{if(typeof catalogBreadcrumbV191==='function')catalog=catalogBreadcrumbV191(p)}catch{}
   try{if(typeof productEditionNamesV138==='function')editions=productEditionNamesV138(p)}catch{}
   const tags=[p.tagsV1753,p.seasonalTagsV1761,editions].filter(Array.isArray).flat();
   const fields=[code,name,category,catalog,...tags,...review.lines.map(v=>v.item)];
   const index=term(fields.join(' '));
   rows.push({p,code,name,review,stock,category,catalog,seasonal,index});
  }
  return rows;
 }
 if(typeof module==='object'&&module.exports){module.exports={select,snapshot,term,safeImage,quantity};return}
 root.aeProductPhotoV1=(host,product)=>fillPhoto(host,{p:product});
 const esc=s=>escapeHtml(String(s??''));
 const money=n=>!Number.isFinite(n)?'Por apurar':n&&Math.abs(n)<.005?(n<0?'> −':'< ')+'0,01 €':euro(n);
 const percent=n=>Number.isFinite(n)?n.toLocaleString('pt-PT',{maximumFractionDigits:2})+'%':'—';
 const price=r=>r.review.price==null?(r.p.publicPriceMode==='quote'?'Sob consulta':'Sem PVP'):money(r.review.price);
 const paths={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0 M16 16l6 6',close:'M5 5l14 14 M5 19 19 5',
  forward:'M9 5l7 7-7 7',box:'M12 2l10 5v10l-10 5-10-5V7z M2 7l10 5 10-5 M12 12v10 M7 4.5l10 5',
  picture:'M3 3h18v18H3z M3 17l5-5 4 4 4-6 5 6 M8 8h1'};
 const icon=id=>'<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';
 const photo=()=>'<span class="pg-photo">'+icon('picture')+'<span>Sem fotografia</span></span>';
 function fillPhoto(host,r){
  const original=safeImage(visualProductImageV192(r.p));
  if(!original)return;
  let thumb='';
  if(typeof aeCardThumbSource==='function')try{thumb=safeImage(aeCardThumbSource(r.p))}catch{}
  const img=new Image();
  host.setAttribute('aria-hidden','true');
  img.alt='';img.loading=host.closest('dialog')?'eager':'lazy';img.decoding='async';img.referrerPolicy='no-referrer';
  let fallback=!!thumb&&thumb!==original;
  img.onerror=()=>{if(fallback){fallback=false;img.src=original}else {img.remove();host.removeAttribute('aria-hidden')}};
  img.src=thumb||original;host.appendChild(img);
 }
 function card(row,i){
  const {code,name,review:r,stock:s}=row;
  const badge=r.cost==null?'Custo por apurar':r.health==='loss'?'Abaixo do custo':r.health==='warn'?'Margem baixa':r.issues.length?'A rever':'';
  return '<article class="pg-card" data-pg-code="'+esc(code)+'"><button type="button" data-pg-open="'+i+'" aria-haspopup="dialog">'+
   '<span class="pg-cover">'+photo()+(badge?'<span class="pg-badge">'+badge+'</span>':'')+'</span>'+
   '<span class="pg-copy"><small>'+esc(code||'Sem referência')+'</small><strong>'+esc(name)+'</strong>'+
   '<span class="pg-amount"><b>'+esc(price(row))+'</b><span class="pg-rate pg-'+esc(r.health)+'">'+esc(root.aePricingMarginTextV1(r))+'</span></span>'+
   '<span class="pg-caption">Custo · '+esc(money(r.cost))+'</span>'+
   '<span class="pg-foot">'+icon('box')+(s.available==null?'Por confirmar':s.available===0?'Sem stock livre':s.available===1?'1 livre':s.available+' livres')+
   (s.available>0&&s.variants.length>1?' no total':'')+icon('forward')+'</span></span></button></article>';
 }
 const metric=(label,value)=>'<div><small>'+esc(label)+'</small><b>'+esc(value)+'</b></div>';
 const item=(label,value,extra='')=>'<div class="pg-line"><span>'+esc(label)+(extra?'<small>'+esc(extra)+'</small>':'')+'</span><b>'+esc(value)+'</b></div>';
 const info=s=>'<p class="pg-note">'+esc(s)+'</p>';
 function detail(row,section){
  const {review:r,stock:s,p}=row;
  if(section==='stock'){
   if(s.available==null)return info('Stock por confirmar. '+(s.reason==='Stock por confirmar.'?'Aguarda uma leitura completa do inventário.':s.reason));
   const parts='<div class="pg-numbers">'+metric('Físico',s.physical)+metric('Reservado',s.reserved)+metric('Livre',s.available)+'</div>';
   const variants=s.variants.map(v=>item(v.name,v.available+(v.available===1?' livre':' livres'),'Físico · '+v.physical+'   /   Reservado · '+v.reserved)).join('');
   return parts+(variants?'<h5>Por fragrância</h5>'+variants:'')+(s.reason?info(s.reason):'')+
    info('O stock livre já desconta as reservas e inclui as peças nas lojas. Confirma o local de levantamento antes de prometer uma entrega.');
  }
  if(section==='cost'){
   const b=r.breakdown;
   return '<div class="pg-numbers">'+metric('PVP direto',price(row))+metric('Custo',money(r.cost))+metric('Margem',root.aePricingMarginTextV1(r))+'</div>'+
    (b?'<h5>Custo por unidade</h5>'+[['Materiais',b.materials],['Desperdício',b.waste],['Mão de obra',b.labor],['Acréscimo sazonal',b.editionLabor],['Eletricidade',b.energy],['Custos fixos',b.fixed],['Outros custos',b.other]]
      .filter(([,n])=>n>0).map(([label,n])=>item(label,money(n))).join('')+item('Custo total',money(r.cost))+
      (r.price!=null?item('Margem em euros',money(r.price-r.cost)):'')+
      (r.suggested!=null?info('PVP sugerido de '+money(r.suggested)+' para uma margem de '+percent(r.target)+'. O preço atual mantém-se.'):''):
      info('O custo desta peça está por apurar. Revê os dados da ficha antes de avaliar a margem.'))+
    (p.publicPriceMode==='quote'?info('O preço no Catálogo é sob consulta.'):p.publicPriceMode==='from'?info('O Catálogo apresenta o preço como valor de partida.'):'');
  }
  const time=Number(p.laborMinutes);
  const formula=r.lines.map(l=>item(l.item||'Material por identificar',money(l.cost),quantity(l.qty,l.unit))).join('');
  return '<div class="pg-numbers pg-pair">'+metric('Ficha técnica',r.tech)+metric('Tempo por peça',time>0?quantity(time,'min'):'Por confirmar')+'</div>'+
   (r.issues.length?'<div class="pg-review"><b>A rever</b><ul>'+r.issues.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'')+
   (formula?'<h5>Materiais por unidade</h5>'+formula:'')+
   (row.catalog?item('Categoria comercial',row.catalog):'')+
   (row.seasonal?info('Artigo exclusivo de edição. A consulta mantém as regras de disponibilidade do Catálogo.'):'');
 }
 root.aeMountProductsV1=function(anchor,switcher){
  const tab=document.createElement('button'),panel=document.createElement('section');
  tab.type='button';tab.dataset.viewProducts='';tab.setAttribute('aria-pressed','false');
  tab.setAttribute('aria-controls','aeProducts');tab.innerHTML=icon('grid')+'Produtos';switcher.append(tab);
  panel.id='aeProducts';panel.hidden=true;
  panel.setAttribute('aria-labelledby','aeProductsTitle');panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML=`
   <header class="pg-header"><div><h3 id="aeProductsTitle">Produtos</h3><span class="pg-sub">Fichas técnicas e stock</span></div>
    <div class="pg-tools"><label class="pg-find">${icon('search')}<input type="search" aria-label="Pesquisar por nome, referência, material ou fragrância" id="aeProductSearch" placeholder="Pesquisar produto ou fragrância…" autocomplete="off"></label>
     <select aria-label="Categoria do produto" id="aeProductCategory"><option value="">Todas as categorias</option></select></div>
   </header>
   <div class="pg-filters" role="group" aria-label="Filtrar produtos">
    <button type="button" data-pg-filter="all">Todos <b></b></button>
    <button type="button" data-pg-filter="review">A rever <b></b></button>
    <button type="button" data-pg-filter="ready">Com stock livre <b></b></button>
    <button type="button" data-pg-filter="missing">Custo por apurar <b></b></button>
   </div>
   <p class="pg-note" data-pg-warn hidden>Stock por confirmar. A consulta usa a última leitura disponível.</p>
   <div class="pg-summary"><span role="status"></span><button hidden type="button" data-pg-reset>Limpar filtros</button></div>
   <div class="pg-list"></div>
   <button type="button" data-pg-more hidden>Ver mais produtos</button>
   <dialog id="aeProductDialog" aria-labelledby="aePgItem">
    <div class="pg-dialog-header">
     <div class="pg-identity"></div>
     <button type="button" data-pg-close aria-label="Fechar ficha" autofocus>${icon('close')}</button>
    </div>
    <div class="pg-tabs" role="group" aria-label="Detalhes do produto">
     <button type="button" data-pg-tab="recipe">Ficha técnica</button>
     <button type="button" data-pg-tab="cost">Custos</button>
     <button type="button" data-pg-tab="stock">Stock</button>
    </div>
    <div class="pg-details"></div>
   </dialog>`;
  anchor.after(panel);
  const el=s=>panel.querySelector(s),field=el('input'),category=el('select'),grid=el('.pg-list'),box=el('dialog');
  const read=document.getElementById('dashboardReadV1'),buttons=[...panel.querySelectorAll('[data-pg-filter]')];
  let rows=[],shown=[],key='all',limit=12,selected;
  function paint(){
   const matches=filter=>select(rows,filter,field.value,category.value);
   shown=matches(key);
   for(const b of buttons){
    const filter=b.dataset.pgFilter;
    b.setAttribute('aria-pressed',String(key===filter));
    b.querySelector('b').textContent=(key===filter?shown:matches(filter)).length;
   }
   const page=shown.slice(0,limit);
   el('[data-pg-reset]').hidden=!field.value&&!category.value&&key==='all';
   el('[data-pg-more]').hidden=page.length>=shown.length;
   el('[role=status]').textContent=shown.length?(shown.length===1?'1 produto':shown.length+' produtos')+' · '+(shown.length>limit?'A mostrar '+limit:'Preços de venda direta'):
    !rows.length?'Sem produtos ativos':'Nenhum produto encontrado';
   grid.innerHTML=page.map(card).join('');
   grid.querySelectorAll('.pg-photo').forEach((host,i)=>fillPhoto(host,page[i]));
  }
  function showSection(id){
   for(const b of box.querySelectorAll('[data-pg-tab]'))b.setAttribute('aria-pressed',String(b.dataset.pgTab===id));
   const contents=el('.pg-details');
   contents.innerHTML=detail(selected,id)+(id==='cost'&&root.aeOpenPricingV1&&selected.code?
    '<button type="button" data-pg-pricing>Simular preço de venda '+icon('forward')+'</button>':'');
   contents.scrollTop=0;
  }
  function open(row){
   if(!row)return;
   selected=row;
   el('.pg-identity').innerHTML=photo()+'<div><small>'+esc(row.code||'Sem referência')+'</small><h4 id="aePgItem">'+esc(row.name)+'</h4><small>'+esc(row.category)+'</small></div>';
   fillPhoto(el('.pg-identity .pg-photo'),row);
   showSection('recipe');box.showModal();
  }
  function refresh(){
   if(panel.hidden)return;
   if(box.open)box.close();
   let confirmed=false;
   try{confirmed=read?.dataset.confirmed==='true'&&!root.aeStockReadPendingV1?.()&&!root.stockReadActiveV1?.()&&typeof root.readyStockInventory==='function'}catch{}
   el('[data-pg-warn]').hidden=confirmed;
   const previous=category.value;
   try{rows=snapshot(confirmed)}catch{
    rows=[];category.replaceChildren(new Option('Todas as categorias',''));category.value='';
    el('[data-pg-warn]').hidden=false;paint();
    el('[role=status]').textContent='Não foi possível consultar os produtos. Verifica a leitura dos dados.';return;
   }
   if(rows.some(r=>r.stock.reason==='Stock por confirmar.'))el('[data-pg-warn]').hidden=false;
   const categories=[...new Set(rows.map(r=>r.category))].sort((a,b)=>a.localeCompare(b,'pt-PT'));
   category.replaceChildren(new Option('Todas as categorias',''),...categories.map(c=>new Option(c,c)));
   category.value=categories.includes(previous)?previous:'';
   paint();
  }
  function reset(){key='all';field.value='';category.value='';limit=12;paint()}
  field.addEventListener('input',()=>{limit=12;paint()});
  category.addEventListener('change',()=>{limit=12;paint()});
  box.addEventListener('close',()=>{if(!box.open){selected=null;el('.pg-details').replaceChildren();el('.pg-identity').replaceChildren()}});
  panel.addEventListener('click',event=>{
   const b=event.target.closest('button');
   if(!b)return;
   if(b.hasAttribute('data-pg-pricing')&&selected){
    const code=selected.code;box.close();root.aeOpenPricingV1(code);return;
   }
   if(b.hasAttribute('data-pg-close'))box.close();
   else if(b.dataset.pgFilter){key=b.dataset.pgFilter;limit=12;paint()}
   else if(b.hasAttribute('data-pg-reset')){reset();field.focus({preventScroll:true})}
   else if(b.hasAttribute('data-pg-more')){const old=limit;limit+=12;paint();grid.querySelectorAll('[data-pg-open]')[old]?.focus()}
   else if(b.hasAttribute('data-pg-open'))open(shown[Number(b.dataset.pgOpen)]);
   else if(b.dataset.pgTab&&selected)showSection(b.dataset.pgTab);
  });
  const shortcut=document.getElementById('aeOpenProductGrid');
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
  root.addEventListener('ae-stock-read-change',refresh);
  return {panel,refresh,reset};
 };
})(typeof window==='undefined'?globalThis:window);
