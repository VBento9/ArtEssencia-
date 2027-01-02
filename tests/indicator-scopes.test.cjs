'use strict';
// Ensaios de apresentação. O DOM e todas as linhas são fictícios e não há rede.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html');
function extract(a,b,source=html){
 const i=source.indexOf(a),j=source.indexOf(b,i+1);
 assert.ok(i>=0&&j>i,a);return source.slice(i,j)
}
const source=[
 extract('function calcOrder(', '\n}')+'\n}',
 extract('function receivablesPositionV19223(', 'function openReceivablesOverviewV19223('),
 extract('function productionLisbonTodayV1(', 'function validProductionActualDateV1('),
 extract('function orderAlreadyProducedIds(', '\n'),
 extract('function productionReadyOnlyV1(', 'function productionUnresolvedLinesV148('),
 extract('function dashboardProductionPendingV1(', 'function dashboardPaymentV1('),
 extract('function stockMatchesLevelV1(', 'function normalizePhone('),
 extract('function dashboardKpiGo(', 'function dashboardDailyOpen('),
 extract('function productBelowMarginV1(', 'function renderDashboard(){'),
 extract('function stockSupplierReferenceV1(', 'let stockEditSourceV1='),
 extract('function formatUnitCostV145(', 'function stockGoPurchase('),
 extract('function productArchivedV1803(', 'async function archiveProductV1803('),
 extract('function artessenciaPriceHealthV1251(', '\n'),
 extract('function updateCatalogFiltersV191(', 'function productSearchTextV1752('),
 extract('function productCompletenessV1762(', '\n'),
 extract('function resetProductFiltersV1853(', '// AE stability:'),
 extract('function renderProducts(){','function normalizeRecipeMaterialSearchV1758('),
 extract('let publicationRemoteRowsV1812=', ' function renderAll(){')
].join('\n');
const product=(code,fields={})=>Object.freeze({code,name:code,price:10,cost:5,category:'Exemplo',...fields});
function fixture(t,products=[],stock=[]){
 const select=id=>extract('<select id="'+id+'"','</select>')+'</select>';
 const dom=new JSDOM('<div id="kpis"></div><input id="stockSearch"><div id="stockSummary"></div><div id="stockResultCount"></div><table><tbody id="stockBody"></tbody></table>'+
  ['stockStateFilter','productArchiveFilterV1803','productShopFilter','productCompletenessFilterV1762','productCatalogGroupFilterV191','publicationFilterV1812'].map(select).join('')+
  ['productsCards','productsSummary','productsResultCount','catalogClassificationProgressV191','publicationBodyV1812','publicationSyncDetailV1812','publicationKpisV1812','publicationSyncBadgeV1812','publicationSyncTitleV1812','publicationCountV1812'].map(id=>'<div id="'+id+'"></div>').join(''));
 t.after(()=>dom.window.close());
 const d=dom.window.document,get=id=>d.getElementById(id);
 const c={document:d,db:Object.freeze({products:Object.freeze(products),stock:Object.freeze(stock),orders:[]}),cloudUser:null,cloudClient:null,loadProductEditionsV1245:async()=>[],fillProductEditionOptionsV1244:()=>{},selectedProductEditionIdsV138:()=>[],ArtEssenciaCatalogNavigationV1:require('../catalog-navigation-v1.js'),stockBody:get('stockBody'),Event:dom.window.Event,
  todayISO:()=> '2026-01-01',go:screen=>{c.screen=screen},setTimeout:f=>f(),euro:n=>n+' €',pct:n=>Math.round(n*100)+'%',filteredOrders:()=>[],dashboardProfitabilityV1769:()=>({}),
  escapeHtml:String,escapeAttr:String,displayUnitV1:String,displayQuantityV1:String,artessenciaPriceHealthV1251:null,pricingProductMarginPctV1745:()=>40,
  calculatedProductCost:p=>p.cost,productPublicDescriptionV1762:()=>'',productTechSheetStateV146:()=>({ok:true,label:'OK'}),productTechnicalInfoCompleteV1287:()=>true,
  catalogBrowseFamiliesV1:()=>[],catalogBrowseAssignmentV1:p=>p.group?{category_id:p.group}:null,productEditionIdsV138:()=>[],productEditionMembershipIdsV138:()=>[],
  productManufacturedV130:()=>false,productEditionNamesV138:()=>[],productArgV147:encodeURIComponent,specialEditionsAdmin:[]};
 for(const fn of ['ensureBaseUnitsV120','refreshStockSelectors','aeCardThumbRefresh','refreshTechnicalCategorySelectsV1863','renderTechnicalCategoriesV1863','ensureProductSafetyEditorV1287',
  'renderProductBaseSummaryV12811','setProductEditorModeV145','updateProductTechnicalStatusV1287','updateProductAvailabilityUI','updateProductCollectionFilterV1752','updateCatalogEditorV191',
  'updateCatalogSubFilterV191','updateProductTagFilterV1753','updateProductSeasonFilterV1761','renderBulkPersonalizationV1821','catalogBrowseCardLabelV1','normalizeProductAvailabilityV1244',
  'productionProfileSummaryV130','aeCardThumbHtml'])c[fn]=()=>'';
 c.aePricingMarginTextV1=require('../product-cost-review-v1.js').aePricingMarginTextV1;
 c.aeProductCostReviewV1=p=>{
  const h=c.artessenciaPriceHealthV1251(p,p.cost);
  return {price:h.margin===null?null:Number(p.price),margin:h.margin===null?null:h.margin*100,
   health:h.key,target:40,cost:p.cost,suggested:10,issues:[],breakdown:{total:p.cost,materials:p.cost,labor:0,fixed:0,other:0}};
 };
 c.aeCostReaderV1=()=>c.aeProductCostReviewV1;
 vm.createContext(c);vm.runInContext(source,c);
 const count=label=>[...get('productsSummary').children].find(k=>k.firstElementChild.textContent===label)?.querySelector('strong').textContent;
 const cards=()=>[...d.querySelectorAll('#productsCards h3')].map(e=>e.textContent);
 return {c,get,cards,count};
}
test('A lista, o painel e os alertas distinguem zero, limite positivo e ausência de mínimo',t=>{
 const stock=[[0,0],[0,2],[1,1],[1,2],[3,2],[3,0],[-1,0]].map(([qty,min],i)=>Object.freeze({qty,min,name:'Material '+i,unit:'g'}));
 const {c,get}=fixture(t,[],stock);
 get('stockStateFilter').addEventListener('change',c.renderStock);
 get('stockSearch').value='anterior';c.dashboardKpiGo('Stock baixo · a repor');
 assert.equal(c.screen,'stock');assert.equal(get('stockSearch').value,'');
 assert.equal(c.dash().stockLow,5);assert.equal(get('stockBody').rows.length,5);
 assert.equal(c.smartAlertsDataV1810().stockLow.length,3);
 for(const [mode,count] of Object.entries({out:3,low:2,ok:2,minimum:3,'no-minimum':3,all:7})){
  c.openStockLevelV1(mode);assert.equal(get('stockBody').rows.length,count,mode)
 }
});
test('A margem exclui sem PVP, inativos e arquivo. O filtro coincide com o alerta',t=>{
 const {c,get,cards,count}=fixture(t,[product('Limite',{cost:6,group:'vela'}),product('Inferior',{cost:8}),product('Sem preço',{price:0}),
  product('Perda',{cost:12}),product('Em arquivo',{archivedV1803:true}),product('Inativo',{active:false})]);
 c.renderProducts();
 assert.equal(count('Produtos ativos'),'4');assert.equal(count('Margem baixa'),'2');assert.equal(count('Sem PVP'),'1');assert.equal(count('Margem média'),'13%');
 assert.match(get('productsCards').textContent,/Margem por calcular/);
 assert.equal(c.smartAlertsDataV1810().marginLow.length,2);
 get('productShopFilter').value='published';c.smartAlertProductsFilterV1811('margin');
 assert.deepEqual(cards(),['Inferior','Perda']);
 c.smartAlertProductsFilterV1811('price');assert.deepEqual(cards(),['Sem preço']);
 assert.match(get('catalogClassificationProgressV191').textContent,/Neste dispositivo · 1\/6 classificados · 1 em arquivo/);
});
test('O filtro de associação respeita pendências e a consulta pública mostra a data ou um estado por verificar',async t=>{
 const {c,get,cards,count}=fixture(t,[product('A',{shopVisible:true,price:0}),product('B',{shopVisible:true,publicReleasePendingV1803:true,price:0}),product('C',{shopVisible:true,shopImageUrl:'imagem',price:0})]);
 c.renderProducts();assert.equal(count('Margem média'),'—');assert.equal(count('Associados ao Catálogo'),'2');
 c.smartAlertProductsFilterV1811('photo',true);assert.deepEqual(cards(),['A']);
 assert.equal(c.smartAlertsDataV1810().publicNoPhoto.length,1);
 assert.match(get('productsCards').textContent,/Por verificar/);
 fakeCloud(c,['A','C'].map(prepared),[{code:'C'}]);
 await c.loadPublicationRemoteV1812(true);c.renderProducts();
 assert.match(get('productsCards').textContent,/Fora da lista pública/);
 assert.match(get('publicationSyncDetailV1812').textContent,/\d\d\/\d\d\/\d{4}.*Visíveis entre os preparados · 1/);
 get('publicationFilterV1812').value='issues';c.renderPublicationCenterV1812();
 assert.equal(get('publicationBodyV1812').querySelector('.publication-code-v1926').textContent,'C');
 c.cloudClient.rpc=()=>({data:{}});
 await c.loadPublicationRemoteV1812(true);c.renderProducts();
 assert.match(get('productsCards').textContent,/Por verificar/);
});
test('As diferenças por referência não associam fichas, não interpretam HTML e não alteram a seleção',t=>{
 const dom=new JSDOM('<small id="bulkProgress192"></small><details id="bulkCompare192"><p id="bulkDifferences192"></p></details><fieldset id="bulkFields192"></fieldset>');
 t.after(()=>dom.window.close());
 const E=id=>dom.window.document.getElementById(id),client={},local=[{code:'<img>'},{code:'B',_rid:'b',group:'vela'},{code:'D'},{code:'D'}];
 const c={E,status:()=>{},cloudClient:client,cloudUser:{id:'ensaio'},session:{uid:'ensaio',client},db:{products:local},assignment:p=>p.group&&{category_id:p.group},selected:new Set(['b'])};
 const before=JSON.stringify(local);
 vm.runInNewContext(extract('function resetBulkScope192(','function draw(){',read('catalog-classification-bulk-v192.js')),c);
 c.bulkScope192([{id:'b',data:{code:'B',group:'outro'}},{id:'c',data:{code:'C',archivedV1803:true}}]);
 assert.match(E('bulkProgress192').textContent,/Cloud · 1\/2 classificados · 1 em arquivo/);
 const notes=E('bulkDifferences192');
 for(const line of ['Só neste dispositivo · <img>','Só na Cloud · C','Identidade a confirmar · D','Classificação diferente · B'])assert.ok(notes.textContent.includes(line));
 assert.equal(notes.children.length,0);assert.deepEqual([...c.selected],['b']);assert.equal(JSON.stringify(local),before);
 c.cloudUser={id:'outra'};c.bulkScope192([]);assert.ok(E('bulkCompare192').hidden);assert.equal(notes.textContent,'');
 assert.equal(E('bulkProgress192').textContent,'');assert.ok(E('bulkFields192').hidden);
});
test('O lote compara o arquivo e a classificação efetiva por ID, sem repetir a consulta ao filtrar',async t=>{
 const dom=new JSDOM('<div id="catalogClassificationProgressV191"></div>');
 t.after(()=>dom.window.close());
 const {document}=dom.window,E=id=>document.getElementById(id);
 const category={id:'grupo',label:'Grupo',enabled:true,sort_order:0,subcategories:[]};
 const config={taxonomy:{version:1,categories:[category]},legacy_rules:[{group:'antigo',subgroup:null,category_id:'grupo'}]};
 const local=[{code:'A',_rid:'a',catalogGroupV191:'antigo'},{code:'B'},{code:'C',_rid:'outro'},
  {code:'D',_rid:'d'},{code:'E',_rid:'d'},{code:'F',_rid:'f'}];
 const rows=['A','B','C','D','E','F'].map(code=>({id:code.toLowerCase(),updated_at:'2026-01-01',data:{code,name:code}}));
 Object.assign(rows[0].data,{archivedV1803:true,catalogNavigationV1:{category_id:'grupo'}});
 rows[5].data.code='F2';
 const before=JSON.stringify({local,rows});
 let reads=0;
 const c={document,db:{products:local},cloudClient:{},cloudUser:{id:'ensaio'},cloudMeta:()=>({verified:true}),
  cloudStartupDone:true,cloudBusy:false,cloudConflict:null,cloudPushRunning:false,cloudPushPending:false,cloudHydrating:false,
  cloudValidationFailureV19131:false,productSyncBusyV19104:false,navigator:{onLine:true},REL_DIRTY:'dirty',
  productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,hasPendingProductEditsV19102:()=>false,
  localStorage:{getItem:()=>null},sessionStorage:{getItem:()=>null},
  ArtEssenciaCatalogNavigationV1:require('../catalog-navigation-v1.js'),
  ArtEssenciaNavigationAdminV1:{loadForBatch:async()=>config,batchReady:()=>true,isGroupsMode:()=>false},
  readProductRowsV19231:async()=>{reads++;return rows}};
 c.window=c;vm.runInNewContext(read('catalog-classification-bulk-v192.js'),c);
 document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
 const dialog=E('bulkDialog192'),details=E('bulkCompare192'),notes=E('bulkDifferences192'),progress=E('bulkProgress192');
 dialog.showModal=()=>{dialog.open=true};
 await E('catalogClassificationProgressV191').nextElementSibling.onclick();
 assert.match(progress.textContent,/Cloud · 1\/6 classificados · 1 em arquivo.*Neste dispositivo · 1\/6 classificados · 0 em arquivo/);
 assert.equal(notes.textContent,'Identidade a confirmar · B, C, D, E, F, F2\nArquivo diferente · A');
 details.open=true;
 E('bulkSearch192').oninput({target:{value:'inexistente'}});
 assert.equal(reads,1);assert.ok(details.open);assert.ok(!details.hidden);assert.match(notes.textContent,/Arquivo diferente · A/);
 assert.equal(JSON.stringify({local,rows}),before);
 c.cloudClient={};c.checkCatalogBulkSessionV1();
 assert.equal(notes.textContent,'');assert.equal(progress.textContent,'');assert.ok(details.hidden&&!details.open);
 await E('bulkReload192').onclick();
 assert.match(notes.textContent,/Arquivo diferente · A/);
 c.readProductRowsV19231=async()=>{throw Error('Erro fictício de leitura')};
 await E('bulkReload192').onclick();
 assert.match(E('bulkStatus192').textContent,/Erro fictício/);
 assert.equal(progress.textContent,'');assert.equal(notes.textContent,'');assert.ok(details.hidden);
});
test('O painel abre os 54 a repor, com 53 esgotados e 1 no mínimo. O alerta abre apenas os 4 com mínimo',t=>{
 const stock=Array.from({length:55},(_,i)=>Object.freeze({
  name:'Material '+i,unit:'g',qty:i<53?0:i===53?0.1+0.2:3,min:i<50?0:i===53?0.3:2
 }));
 const {c,get}=fixture(t,[],stock);
 get('stockStateFilter').addEventListener('change',c.renderStock);
 c.document.body.insertAdjacentHTML('beforeend','<table><tbody id="pendingOrders"></tbody></table>');
 Object.assign(c,{LAST:'backup',localStorage:{getItem:()=>null},renderDashboardProfitabilityV1769:()=>{},
  renderDashboardDaily:()=>{},renderReceivables:()=>{},renderQuotePipeline:()=>{},renderTrend:()=>{}});
 vm.runInContext(extract('function renderDashboard(){','\n}')+'\n}',c);
 c.renderDashboard();
 const kpi=[...get('kpis').children].find(el=>el.querySelector('.label').textContent.startsWith('A repor'));
 const alert=[...get('smartAlertsV1810').querySelectorAll('button')].find(el=>el.querySelector('b').textContent==='A repor com mínimo definido');
 assert.equal(kpi.querySelector('.value').textContent,'54');
 assert.equal(alert.querySelector('strong').textContent,'4');
 vm.runInContext(kpi.getAttribute('onclick'),c);
 const body=get('stockBody');
 assert.equal(body.rows.length,54);assert.equal(body.querySelectorAll('.stock-row-out').length,53);
 assert.equal(body.querySelectorAll('.stock-row-low').length,1);
 assert.equal(body.querySelector('.stock-row-low button').getAttribute('onclick'),'stockGoPurchase(53)');
 get('stockSearch').value='pesquisa anterior';
 vm.runInContext(alert.getAttribute('onclick'),c);
 assert.equal(get('stockSearch').value,'');
 assert.deepEqual([...body.rows].map(row=>row.cells[0].querySelector('strong').textContent),['Material 50','Material 51','Material 52','Material 53']);
 c.openStockLevelV1('ok');assert.equal(body.rows.length,1);assert.equal(body.rows[0].cells[5].textContent,'1');
});
test('Produtos, filtros, Custos e alertas distinguem PVP ausente, perda, objetivo atingido, inativos e arquivo',t=>{
 const missing=[0,'0',-1,null,undefined,'','inválido','Infinity'].map((price,i)=>product('Sem PVP '+i,{price}));
 const products=[...missing,product('Limite',{price:'10',cost:6}),product('Perda',{cost:12}),
  product('Arquivo',{archivedV1803:true,cost:12}),product('Parado',{active:false,price:0})];
 const {c,get,count,cards}=fixture(t,products);
 c.renderProducts();
 assert.equal(count('Sem PVP'),String(missing.length));assert.equal(count('Margem baixa'),'1');
 assert.equal(count('Margem média'),'10%');
 assert.equal(c.smartAlertsDataV1810().noPvp.length,missing.length);
 c.smartAlertProductsFilterV1811('price');assert.deepEqual(cards(),missing.map(p=>p.name));
 c.smartAlertProductsFilterV1811('margin');assert.deepEqual(cards(),['Perda']);
 for(const id of ['costMaterialsBody','costProductsBody','costPackagingBody'])c[id]=c.document.createElement('tbody');
 c.costPageRowsV1927=(_,rows)=>rows;
 vm.runInContext(extract('function renderCostTablesV1927(','function saveCostSettings('),c);
 c.renderCostTablesV1927();
 const rows=[...c.costProductsBody.rows];
 assert.equal(rows.length,products.length);
 for(const row of rows.slice(0,missing.length)){
  assert.equal(row.cells[8].textContent,'Por definir');
  assert.equal(row.cells[10].querySelector('.badge').textContent,'—');
  assert.equal(row.cells[10].querySelector('small').textContent,'Sem PVP');
 }
 assert.match(rows.at(-4).cells[10].textContent,/40%.*Dentro da margem/);
 assert.match(rows.at(-3).cells[10].textContent,/-20%.*Abaixo do custo/);
 assert.match(rows.at(-2).cells[0].textContent,/Arquivado/);
 assert.match(rows.at(-1).cells[0].textContent,/Inativo/);
});
test('Atalhos no modo compacto revelam filtros e lista, preservando o rascunho do editor',t=>{
 const {c,get,cards}=fixture(t,[product('Em revisão',{cost:9}),product('Arquivo',{archivedV1803:true,shopVisible:true})]);
 const d=c.document,win=d.defaultView;
 d.body.insertAdjacentHTML('beforeend','<section id="products"><div class="products-hero"><div class="products-filter-group-v1853"></div><div class="products-filter-group-v1853" id="productsStateFiltersV1101"></div></div><div class="products-form-card"><input id="prodName" value="Rascunho"></div><div class="products-list-card"></div></section>');
 const filters=get('productsStateFiltersV1101'),list=d.querySelector('.products-list-card');
 filters.append(get('productArchiveFilterV1803'),get('productCompletenessFilterV1762'));list.append(get('productsCards'));
 win.matchMedia=()=>({matches:false});win.HTMLElement.prototype.scrollIntoView=()=>{};
 vm.runInNewContext(read('products-compact-ui.js'),{document:d,window:win});
 d.dispatchEvent(new win.Event('DOMContentLoaded'));
 const editor=get('aeProductsCompact').querySelectorAll('button')[1];
 editor.click();assert.ok(filters.hidden&&list.hidden);
 c.smartAlertProductsFilterV1811('margin');assert.deepEqual(cards(),['Em revisão']);
 assert.ok(!filters.hidden&&!list.hidden);
 editor.click();c.smartAlertArchivedPublicV1811();
 assert.ok(!filters.hidden&&!list.hidden);assert.deepEqual(cards(),['Arquivo']);
 assert.equal(get('prodName').value,'Rascunho');
});

function prepared(code){return {code,active:true,available:true}}
function fakeCloud(c,rows,products,content={campaigns:[],upcoming_campaigns:[]}){
 const reads=[];c.cloudUser={id:'ensaio'};
 c.cloudClient={
  from:table=>({select:(fields,options)=>{
   assert.equal(table,'store_products');assert.equal(options.count,'exact');reads.push(table);
   return {data:rows,count:rows.length};
  }}),
  rpc:key=>{
   reads.push(key);
   if(key==='store_public_content_v3')return {data:content};
   assert.equal(key,'store_public_catalog_v1');return {data:{products,categories:[]}};
  }
 };
 c.initCloudClient=()=>c.cloudClient;
 return reads;
}
function publicationFixture(t,products){
 const result=fixture(t,products),{c,get}=result;
 c.document.body.insertAdjacentHTML('beforeend','<details id="publicationUnmatchedV1"><small></small></details>');
 const kpi=label=>[...get('publicationKpisV1812').children].find(k=>k.firstElementChild.textContent===label).querySelector('strong').textContent;
 const filter=mode=>{
  get('publicationFilterV1812').value=mode;c.publicationFilterChangedV1925();
  return [...c.document.querySelectorAll('.publication-code-v1926')].map(e=>e.textContent);
 };
 return {...result,kpi,filter};
}
test('Associações inativas, referências em falta ou incompatíveis e registos só na Cloud ficam por rever',async t=>{
 const {c,get,kpi,filter}=publicationFixture(t,[product('A',{shopVisible:true,_rid:'id-a'}),product('B',{shopVisible:true,active:false}),
  product('C',{shopVisible:true,archivedV1803:true}),product('D',{shopVisible:true})]);
 const rows=[{...prepared('A'),backoffice_product_id:'outro'},prepared('B'),prepared('C'),prepared('<img>')];
 const reads=fakeCloud(c,rows,[{code:'A',backoffice_product_id:'outro'},{code:'E'}]);
 await c.loadPublicationRemoteV1812();
 assert.deepEqual(reads,['store_products','store_public_catalog_v1']);
 assert.equal(kpi('Associados'),'2');assert.equal(kpi('Divergências'),'6');
 assert.deepEqual(filter('divergent'),['A','B','C','D']);
 assert.match(get('publicationBodyV1812').textContent,/Identidade a confirmar/);
 assert.equal(get('publicationUnmatchedV1').textContent,'<img> · E');
 assert.equal(get('publicationUnmatchedV1').querySelector('img'),null);
 assert.deepEqual(filter('published'),['A','D']);
 filter('visible');assert.equal(get('publicationCountV1812').textContent,'Por verificar');
 await c.loadPublicationRemoteV1812();assert.equal(reads.length,2);
 await c.loadPublicationRemoteV1812(true);assert.deepEqual(filter('visible'),[]);
 assert.equal(get('publicationSyncBadgeV1812').textContent,'Rever');
});
test('Só a verificação completa confirma exposição, respeitando suspensões, datas e edições exclusivas',async t=>{
 const ids=['A','B','C','D','E','F','G','H','I'];
 const {c,get,filter,kpi}=publicationFixture(t,ids.map(code=>product(code,{shopVisible:true})));
 const products=ids.map(code=>({code,name:code}));
 Object.assign(products[4],{name:'Material de gesso'});
 Object.assign(products[5],{name:'Peça teste'});
 Object.assign(products[6],{published:false});
 Object.assign(products[7],{category_id:'inativa'});
 const ed=(code,fields={})=>({data:{products:[{code,exclusive:true}]},...fields});
 const content={campaigns:[ed('B'),ed('C',{ends_at:'2000-01-01'}),ed('I',{active:false})],upcoming_campaigns:[ed('D',{starts_at:'2099-01-01'})]};
 const reads=fakeCloud(c,ids.map(prepared),products,content);
 await c.loadPublicationRemoteV1812();assert.equal(reads.length,2);
 assert.match(get('publicationBodyV1812').textContent,/Na lista pública/);
 await c.loadPublicationRemoteV1812(true);
 assert.equal(kpi('Divergências'),'0');assert.deepEqual(filter('visible'),['A','B']);
 assert.match(get('publicationBodyV1812').textContent,/Visível na edição/);
 assert.deepEqual(filter('outside'),['C','D','I']);
 assert.match(get('publicationSyncDetailV1812').textContent,/Visíveis entre os preparados · 2/);
 assert.equal(reads.length,5);
 content.catalog_status={mode:'closed'};
 await c.loadPublicationRemoteV1812(true);
 assert.deepEqual(filter('visible'),[]);
 assert.deepEqual(filter('published').length,8);
 assert.match(get('publicationBodyV1812').textContent,/Catálogo fechado/);
});
test('Uma resposta parcial, uma falha e a mudança de conta invalidam os números e permitem nova leitura',async t=>{
 const {c,get,kpi,filter}=publicationFixture(t,[product('A',{shopVisible:true})]);
 const reads=fakeCloud(c,[prepared('A')],[{code:'A'}]);
 c.renderProducts();await c.loadPublicationRemoteV1812(true);
 assert.equal(kpi('Divergências'),'0');assert.deepEqual(filter('visible'),['A']);
 const label=()=>get('productsCards').querySelector('[data-catalog-check-v1] b').textContent;
 assert.equal(label(),'Visível');
 const {from,rpc}=c.cloudClient;
 c.cloudClient.from=()=>({select:()=>({data:[],count:1})});
 await c.loadPublicationRemoteV1812(true);assert.equal(kpi('Divergências'),'—');
 assert.equal(label(),'Por verificar');assert.equal(c.catalogCheckedAtV1(),'');
 c.cloudClient.from=from;c.cloudClient.rpc=()=>({error:Error('erro fictício')});
 await c.loadPublicationRemoteV1812();assert.equal(kpi('Divergências'),'—');
 c.cloudClient.rpc=rpc;const before=reads.length;
 await c.loadPublicationRemoteV1812();assert.equal(reads.length,before+2);
 assert.equal(kpi('Divergências'),'0');assert.equal(label(),'Na lista pública');
 c.cloudUser={id:'outra'};c.checkPublicationSessionV1();
 assert.equal(label(),'Por verificar');assert.equal(kpi('Divergências'),'—');
 assert.equal(get('publicationUnmatchedV1').textContent,'');
});
test('Uma consulta atrasada não substitui a mais recente nem recupera dados ao mudar de conta',async t=>{
 const {c,get,kpi,filter}=publicationFixture(t,[product('A',{shopVisible:true})]);
 fakeCloud(c,[prepared('A')],[]);const {rpc}=c.cloudClient;
 const slow=()=>{
  let resolve;
  c.cloudClient.rpc=name=>name==='store_public_catalog_v1'?new Promise(r=>{resolve=r}):rpc(name);
  const pending=c.loadPublicationRemoteV1812(true);
  c.cloudClient.rpc=rpc;
  return async()=>{resolve({data:{products:[{code:'A'}]}});await pending};
 };
 await c.loadPublicationRemoteV1812(true);
 const last=slow();assert.equal(kpi('Divergências'),'—');assert.equal(c.catalogCheckedAtV1(),'');
 await c.loadPublicationRemoteV1812(true);await last();
 assert.deepEqual(filter('visible'),[]);assert.equal(kpi('Divergências'),'0');
 const switched=slow();c.cloudUser=null;await switched();
 assert.equal(kpi('Divergências'),'—');assert.equal(c.catalogCheckedAtV1(),'');
 assert.equal(get('publicationSyncBadgeV1812').textContent,'Por verificar');
});
test('Uma diferença líquida de três pode ocultar diferenças nos dois sentidos',t=>{
 const dom=new JSDOM('<small id="bulkProgress192"></small><details id="bulkCompare192"><p id="bulkDifferences192"></p></details><fieldset id="bulkFields192"></fieldset>');
 t.after(()=>dom.window.close());
 const E=id=>dom.window.document.getElementById(id),client={};
 const local=Array.from({length:225},(_,i)=>Object.freeze({_rid:'id'+i,code:'R'+i,group:i<139?'grupo':null,archivedV1803:i>=215}));
 const cloud=local.slice(0,221).map((p,i)=>({id:p._rid,data:{...p,group:i<138?'grupo':null}}));
 cloud.push({id:'extra',data:{code:'S'}});const before=JSON.stringify(cloud);
 const c={E,cloudClient:client,cloudUser:{id:'ensaio'},session:{uid:'ensaio',client},db:{products:local},assignment:p=>p.group&&{category_id:p.group}};
 vm.runInNewContext(extract('function resetBulkScope192(','function draw(){',read('catalog-classification-bulk-v192.js')),c);
 c.bulkScope192(cloud);
 assert.match(E('bulkProgress192').textContent,/Cloud · 138\/222.*Neste dispositivo · 139\/225/);
 assert.equal(E('bulkDifferences192').textContent,'Só neste dispositivo · R221, R222, R223, R224\nSó na Cloud · S\nClassificação diferente · R138');
 assert.equal(JSON.stringify(cloud),before);
});
test('Na revisão, os visíveis precedem as prioridades e as restantes fichas. Uma edição terminada não prolonga um destaque',async t=>{
 const ids=['Outros','A','Rever','B','C'];
 const {c,filter}=publicationFixture(t,ids.map(code=>product(code,{shopVisible:true,tagsV1753:code==='Rever'?['Por rever']:[]})));
 const products=[{code:'A',name:'Uma vela'},{code:'B',name:'Vela geral'},{code:'C',name:'Vela teste'}];
 const content={homepage:{featuredProductIds:['uma-vela']},campaigns:[
  {ends_at:'2000-01-01',data:{products:[{code:'A',exclusive:true}]}},
  {data:{products:[{code:'A',exclusive:false}]}}
 ]};
 fakeCloud(c,ids.map(prepared),products,content);await c.loadPublicationRemoteV1812(true);
 assert.deepEqual(filter('issues'),['B','A','Rever','Outros','C']);
 assert.deepEqual(filter('outside'),['A']);assert.deepEqual(filter('visible'),['B']);
 assert.deepEqual(filter('concealed'),['C']);assert.deepEqual(filter('absent'),['Outros','Rever']);
});
