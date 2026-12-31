'use strict';
// CSS-only synthetic layout smoke. Neither Cloud nor business handlers are loaded.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const base='<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}.app{display:grid;grid-template-columns:205px minmax(0,1fr)}.side{background:#eee;min-height:100vh}.main{min-width:0;padding:20px}.screen{min-width:0}.card{min-width:0;padding:12px;margin:0 0 12px;border:1px solid #ddd}.field{min-width:0;display:grid;gap:4px}.field input,.field select{width:100%}.sale-customer-grid-v1727{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.sale-product-filters-v1754{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.sale-product-picker-v1754{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.sale-product-btn-v1754{display:grid;grid-template-columns:minmax(0,1fr) auto}.fl-library-summary{display:grid;grid-template-columns:repeat(5,minmax(0,1fr))}.fl-filters{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.ae-fl-cards-v1{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.special-picker-tools-v1962{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.special-editions-grid-pro{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.special-saved-filters-v1964{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.special-pro-card{display:grid;grid-template-columns:100px minmax(0,1fr)}.catalog-documents-stack-v1731{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.visual-catalog-layout{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.cost-tabs-v1927{display:grid;grid-template-columns:repeat(5,minmax(0,1fr))}@media(max-width:650px){.app{grid-template-columns:1fr}.side{display:none}.main{padding:12px}}</style></head><body><div class="app"><aside class="side"></aside><main class="main">';
const saleFields=[
 ['saleClient','Cliente','sale-client-v1727'],['saleContact','Contacto'],['saleEmail','Email'],
 ['saleDate','Data de entrega'],['salePayment','Método de pagamento'],['salePaid','Valor recebido (€)'],
 ['salePromoCodeV1813','Código promocional / voucher','sale-promo-v19165'],['saleNotes','Notas / personalização','sale-notes-v1727']
].map(([id,label,cls=''])=>{
 const types={saleContact:'tel',saleEmail:'email',saleDate:'date',salePaid:'number'};
 const control=id==='salePayment'?'<select id="salePayment"><option>Dinheiro</option></select>':
  id==='saleNotes'?'<textarea id="saleNotes" rows="3"></textarea>':
  '<input id="'+id+'" type="'+(types[id]||'text')+'">';
 return '<div class="field '+cls+'"><label for="'+id+'">'+label+'</label>'+control+'</div>';
}).join('');
const sale='<section id="sale" class="screen"><section class="card sale-customer-card-v1727"><div class="sale-customer-grid-v1727">'+saleFields+'</div></section>'+
 '<div class="sale-product-workspace-v1754"><section class="card sale-products-browser-v1754"><div class="sale-product-filters-v1754">'+
 '<div class="field sale-product-search-v1754"><label>Pesquisar</label><input></div>'+
 ['Tipo','Grupo','Coleção'].map(name=>'<div class="field"><label>'+name+'</label><select><option>Todos</option></select></div>').join('')+
 '</div><div class="sale-product-picker-v1754">'+Array.from({length:2},()=>'<button class="sale-product-btn-v1754"><div class="sale-product-main-v1754"><strong>Vela de soja decorativa</strong><small>Velas</small></div><div class="sale-product-action-v1754"><span class="price">12,00 €</span></div></button>').join('')+'</div></section></div></section>';
const fragrance='<section id="technicalLibrary" class="screen"><div class="card fl-library-shell"><div class="fl-library-summary">'+Array.from({length:5},()=>'<button><span>Disponíveis</span><strong>20</strong></button>').join('')+'</div><div class="fl-library-controls"><div class="fl-filters"><label>Pesquisar<input></label><label>Família<select><option>Todas</option></select></label><label>Estado<select><option>Todas</option></select></label><label>Ordenar<select><option>Nome</option></select></label></div></div><div class="ae-fl-cards-v1" data-view="cards">'+Array.from({length:2},()=>'<article class="ae-fl-card-v1"><div class="fl-card-identity"><h3>Maçã e Especiarias</h3><small>Aromática</small></div><div class="fl-card-bottom"><button>Registar consumo</button></div></article>').join('')+'</div></div></section>';
const special='<section id="specialEditions" class="screen"><div class="card"><div class="special-picker-tools-v1962"><label class="special-picker-search-v1962">Pesquisar<input></label><label class="special-picker-category-v1962">Categoria<select><option>Todas</option></select></label><button class="special-only-selected-v1962">Selecionados</button><button class="special-clear-filters-v1963">Limpar</button><div class="special-picker-status-v1962">2 artigos</div></div><div id="specialEditionProducts">'+Array.from({length:2},()=>'<div class="special-product-option"><input type="checkbox"><img alt=""><span><b>Produto de Natal</b><small>Em stock</small></span></div>').join('')+'</div></div><div class="special-saved-filters-v1964"><label class="special-saved-search-v1964">Pesquisa<input></label><label>Estado<select><option>Todas</option></select></label><span class="special-saved-result-v1964">2 edições</span></div><div class="special-editions-grid-pro">'+Array.from({length:2},()=>'<article class="special-pro-card"><div class="special-pro-cover"></div><div class="special-edition-body"><h3>Edição de Natal 2026</h3><div class="special-pro-metrics"><div><strong>10</strong></div></div><div class="special-pro-foot"><button class="btn">Editar</button></div></div></article>').join('')+'</div></section>';
const costs='<section id="costs" class="screen"><div class="cost-tabs-v1927">'+['Fichas técnicas','Produtos','Matérias-primas','Embalagens','Precificação'].map((x,i)=>'<button role="tab" aria-selected="'+(i===0)+'">'+x+'</button>').join('')+'</div><div class="costs-summary"><div class="costs-kpi"><strong>35,00 €</strong></div></div><div class="cost-list-tools-v1927"><label>Pesquisar<input></label><label>Por página<select><option>10</option></select></label></div></section>';
const catalogs='<section id="catalogs" class="screen"><div class="catalog-documents-stack-v1731">'+Array.from({length:2},()=>'<article class="card catalog-document-card-v1731"><div><h3>Produtos ArtEssencia</h3></div><div class="catalog-actions-v1731">'+['Ver PDF','Enviar PDF','Guardar PDF'].map(x=>'<button class="btn">'+x+'</button>').join('')+'</div></article>').join('')+'</div></section>';
const visual='<section id="visualCatalogs" class="screen"><div class="visual-catalog-layout"><div class="card">Editor</div><div class="card">Catálogos guardados</div></div></section>';
const html=base+sale+fragrance+special+costs+catalogs+visual+'</main></div></body></html>';
// Fields sharing a row may align at the bottom when their labels wrap.
const rowSizes=async(page,selector)=>{
 const boxes=await page.locator(selector).evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
 const rows=[];
 let bottom=-Infinity,right=0;
 for(const box of boxes){
  assert.ok(box.width>0&&box.height>0,selector);
  if(box.top>=bottom-0.5){rows.push(0);right=0;bottom=box.bottom;}
  assert.ok(box.left>=right-0.5,selector+' overlaps or changes reading order');
  rows[rows.length-1]++;
  bottom=Math.max(bottom,box.bottom);
  right=box.right;
 }
 return rows;
};
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const width of [1440,1024,900,800,390,320]){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  await page.setContent(html);
  for(const file of ['backoffice-visual.css','sale-tablet-ux-v19165.css','fragrance-library.css','special-editions-compact-v1962.css','special-editions-overview-v1964.css','backoffice-typography.css'])await page.addStyleTag({path:path.resolve(__dirname,'..',file)});
  const v=await page.evaluate(()=>{
   const $=s=>document.querySelector(s),cs=s=>getComputedStyle($(s)),n=s=>cs(s).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length,d=s=>$(s).scrollWidth-$(s).clientWidth;
   return {s:$('.sale-customer-grid-v1727').clientWidth,p:$('.sale-product-filters-v1754').clientWidth,picker:n('.sale-product-picker-v1754'),saleOverflow:d('.sale-product-picker-v1754'),f:$('.fl-library-shell').clientWidth-24,fragrance:n('.fl-library-summary'),filters:n('.fl-filters'),fragranceOverflow:d('.fl-library-summary'),sp:$('#specialEditions').clientWidth,editions:n('.special-editions-grid-pro'),editionsOverflow:d('.special-editions-grid-pro'),productPicker:n('#specialEditionProducts'),cost:$('#costs').clientWidth,catalog:$('#catalogs').clientWidth,catalogs:n('.catalog-documents-stack-v1731'),visual:$('#visualCatalogs').clientWidth,visualColumns:n('.visual-catalog-layout')};
  });
  const customerRows=v.s>=720?[3,3,2]:v.s>=576?[1,2,3,2]:v.s>=328?[1,2,2,1,1,1]:[1,1,1,1,1,1,1,1];
  assert.deepEqual(await rowSizes(page,'.sale-customer-grid-v1727 > .field'),customerRows,JSON.stringify({width,v}));
  assert.deepEqual(await rowSizes(page,'.sale-product-filters-v1754 > .field'),v.p>=736?[4]:v.p>=336?[2,2]:[1,1,1,1],JSON.stringify({width,v}));
  for(const selector of ['.sale-customer-grid-v1727 :is(input,select,textarea)','.sale-product-filters-v1754 :is(input,select)','.cost-list-tools-v1927 input','.cost-list-tools-v1927 select','.cost-tabs-v1927 button']){
   const controls=await page.locator(selector).evaluateAll(els=>els.map(el=>[getComputedStyle(el).fontSize,el.getBoundingClientRect().height,el.scrollWidth-el.clientWidth]));
   const size=selector.endsWith('button')?'14px':'16px';
   assert.ok(controls.length&&controls.every(([font,height,overflow])=>font===size&&height>=44&&overflow<=1),JSON.stringify({width,selector,controls}));
  }
  assert.equal(v.picker,v.p<=620?1:2,JSON.stringify({width,v}));
  assert.equal(v.fragrance,v.f<=570?2:v.f<=1000?3:5,JSON.stringify({width,v}));
  assert.equal(v.filters,v.f<=395?1:v.f<=1000?2:4,JSON.stringify({width,v}));
  assert.equal(v.editions,v.sp<=1050?1:2,JSON.stringify({width,v}));
  assert.equal(v.productPicker,v.sp<=650?1:2,JSON.stringify({width,v}));
  const costNumber=await page.locator('.costs-kpi strong').evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.fontSize,style.lineHeight,style.fontVariantNumeric,style.overflowWrap];
  });
  assert.deepEqual(costNumber,['22px','28.6px','tabular-nums','anywhere']);
  const costButton=page.locator('.cost-tabs-v1927 button').first();
  assert.equal(await costButton.evaluate(el=>getComputedStyle(el).minHeight),'44px');
  const catalogActions=page.locator('.catalog-actions-v1731').first();
  assert.equal(await catalogActions.evaluate(el=>getComputedStyle(el).display),'grid');
  assert.equal(await catalogActions.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),v.catalog<=470?1:v.catalog<=730?2:3);
  assert.deepEqual(await rowSizes(page,'.cost-tabs-v1927 button'),v.cost>=720?[5]:v.cost>=416?[2,3]:[2,2,1],JSON.stringify({width,v}));
  assert.equal(v.catalogs,v.catalog<=1150?1:2,JSON.stringify({width,v}));
  assert.equal(v.visualColumns,v.visual<=1150?1:2,JSON.stringify({width,v}));
  assert.ok(v.saleOverflow<=2&&v.fragranceOverflow<=2&&v.editionsOverflow<=2,'Overflow: '+JSON.stringify({width,v}));
  await page.close();
 }console.log('PASS: Vendas, Fragrâncias, Edições, Custos e Catálogos (1440,1024,900,800,390,320px)');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
