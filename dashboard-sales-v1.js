/* Vendas · consulta local. O ponto de venda nativo trata de toda a operação. */
(function(root){
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const format=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
 const count=(n,a,b)=>n+' '+(n===1?a:b);
 function thumbnail(product){
  try{
   const url=root.aeCardThumbSource?.(product),source=product.shopImageUrl;
   if(!url||url===source)return '';
   return root.productThumbnailForSourceV1?.({source_url:source,url},source)?.url||'';
  }catch{return ''}
 }
 function card(r){
  const balance=r.available==null?'Por confirmar':r.available===0?'Sem peças livres':count(r.available,'livre','livres');
  const line=(name,value,reserved)=>'<div class="vs-row"><span>'+esc(name)+'</span><span><b>'+esc(value)+'</b>'+
   (reserved?'<small>'+esc(count(reserved,'reservada','reservadas'))+'</small>':'')+'</span></div>';
  return '<article class="vs-item"><div class="vs-head"><span class="vs-photo" aria-hidden="true">'+
   '<svg viewBox="0 0 24 24" width="23" height="23"><path d="M4 8h16l1 13H3zM8 9V6a4 4 0 1 1 8 0v3"/></svg></span>'+
   '<div><small>'+esc(r.code||'Sem referência')+'</small><h4>'+esc(r.name)+'</h4></div><b>'+format.format(r.price)+'</b></div>'+
   '<div class="vs-row vs-balance"><strong'+(r.available>0?' class="vs-free"':'')+'>'+balance+(r.available>0&&r.variants.length>1?' no total':'')+'</strong>'+
   '<small>'+(r.reserved?count(r.reserved,'reservada','reservadas'):'')+'</small></div>'+
   (r.notice?'<small>'+esc(r.notice)+'</small>':'')+
   r.variants.map(v=>line(v.name,count(v.available,'livre','livres'),v.reserved)).join('')+
   (r.locations.length?'<details><summary>Stock livre por local</summary>'+(r.variants.length?'<small>A contagem por fragrância inclui todos os locais.</small>':'')+r.locations.map(l=>line(l.name,count(l.available,'peça','peças'))).join('')+'</details>':'')+'</article>';
 }
 if(typeof module==='object'&&module.exports){module.exports={card,thumbnail};return}
 root.aeMountSalesV1=function(anchor,switcher){
  const model=root.aeQuickSaleV1;
  if(!model)return;
  const tab=document.createElement('button'),panel=document.createElement('section');
  tab.type='button';tab.dataset.viewSales='';tab.textContent='Vendas';
  tab.setAttribute('aria-controls','aeSales');tab.setAttribute('aria-pressed','false');switcher.append(tab);
  panel.id='aeSales';panel.hidden=true;panel.setAttribute('aria-labelledby','aeSalesTitle');
  panel.setAttribute('aria-describedby','dashboardReadV1');
  panel.innerHTML='<header class="vs-banner"><div><h3 id="aeSalesTitle">Venda direta</h3>'+
   '<p>Consulta o stock livre. Escolhe as peças e o local no ponto de venda.</p></div>'+
   '<button type="button" data-v-native disabled>Abrir ponto de venda</button></header>'+
   '<div class="vs-tools"><input type="search" autocomplete="off" placeholder="Referência, produto ou fragrância" aria-label="Pesquisar por referência, produto, categoria, fragrância ou local">'+
   '<select aria-label="Filtrar disponibilidade"><option value="ready">Com peças livres</option><option value="all">Todos os artigos</option>'+
   '<option value="reserved">Com reservas</option><option value="check">Por confirmar</option></select>'+
   '<button type="button" data-v-reset>Limpar filtros</button></div>'+
   '<p role="status" aria-live="polite"></p><div class="vs-grid"></div><button type="button" data-v-more hidden>Ver mais artigos</button>';
  anchor.after(panel);
  const el=k=>panel.querySelector(k),search=el('input'),mode=el('select'),grid=el('.vs-grid');
  const status=el('[role=status]'),more=el('[data-v-more]'),open=el('[data-v-native]');
  const read=document.getElementById('dashboardReadV1'),page=18;
  let rows=[],limit=page;
  function ready(){
   return typeof unlocked!=='undefined'&&unlocked===true&&read?.dataset.confirmed==='true'&&
    !root.aeStockReadPendingV1?.()&&!root.stockReadActiveV1?.()&&typeof root.readyStockInventory==='function';
  }
  function reset(){
   rows=[];search.value='';mode.value='ready';limit=page;grid.replaceChildren();
   more.hidden=true;open.disabled=true;status.textContent='';
  }
  function paint(){
   const list=model.filter(rows,search.value,mode.value),shown=list.slice(0,limit);
   status.textContent=list.length?count(list.length,'artigo','artigos')+' · As reservas já estão descontadas.':
    rows.length?'Não há artigos com estes filtros.'+(mode.value==='ready'?' Experimenta «Todos os artigos».':''):'Não há artigos ativos com preço de venda.';
   el('[data-v-reset]').disabled=!search.value&&mode.value==='ready';
   more.hidden=shown.length===list.length;
   grid.innerHTML=shown.map(card).join('');
   grid.querySelectorAll('.vs-photo').forEach((host,index)=>{
    const src=thumbnail(shown[index].product);
    if(!src)return;
    const img=new Image();img.loading='lazy';img.decoding='async';img.alt='';img.referrerPolicy='no-referrer';
    img.onerror=()=>img.remove();img.src=src;host.appendChild(img);
   });
  }
  function refresh(){
   if(panel.hidden)return;
   try{
    if(ready()){
     const stock=root.readyStockInventory();
     if(stock instanceof Map&&Array.isArray(db.products)&&Array.isArray(db.productionRuns)&&Array.isArray(db.orders)){
      rows=model.catalog(db,stock,true,productUsableV1803,root.readySaleLocationsV1);
      open.disabled=typeof root.openDirectSalePOS!=='function';
      paint();
      if(open.disabled)status.textContent+=' Ponto de venda indisponível.';
      return;
     }
    }
   }catch{/* Não conservar saldos de uma leitura anterior. */}
   rows=[];grid.replaceChildren();more.hidden=true;open.disabled=true;
   status.textContent='Stock por confirmar. Aguarda a atualização dos dados.';
  }
  open.addEventListener('click',()=>{
   refresh();
   if(!panel.hidden&&!open.disabled)root.openDirectSalePOS();
  });
  const update=()=>{limit=page;refresh()};
  search.addEventListener('input',update);mode.addEventListener('change',update);
  el('[data-v-reset]').addEventListener('click',()=>{search.value='';mode.value='ready';update();search.focus()});
  more.addEventListener('click',()=>{limit+=page;refresh()});
  const shortcut=document.getElementById('aeOpenSales');
  if(shortcut){
   shortcut.hidden=false;
   shortcut.addEventListener('click',()=>{
    go('dashboard');
    if(document.getElementById('dashboard')?.classList.contains('active'))tab.click();
   });
  }
  if(read)new MutationObserver(ms=>{if(ms.some(m=>m.oldValue!==read.dataset.confirmed))refresh()})
   .observe(read,{attributes:true,attributeFilter:['data-confirmed'],attributeOldValue:true});
  root.addEventListener('ae-stock-read-change',refresh);
  root.aeClearSalesV1=reset;
  root.aeResumeSalesV1=refresh;
  return {panel,refresh,reset};
 };
})(typeof window==='undefined'?globalThis:window);
