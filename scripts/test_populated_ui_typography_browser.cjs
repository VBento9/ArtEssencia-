'use strict';
// Regressão da auditoria 1.9.347. Dados exclusivamente fictícios, sem rede.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const names=['Vela de soja com pétalas de rosa e fragrância de lavanda','Conjunto de quatro corações artesanais perfumados','Ceras perfumadas para queimador','Vela em lata de demonstração','Arranjo floral em cera de soja personalizado','Peça decorativa em resina de ensaio','Lembrança personalizada com embalagem individual','Vela de edição sazonal de demonstração'];
const materials=['Cera de soja para velas decorativas','Fragrância de lavanda e camomila','Pavio de algodão com base metálica','Caixa kraft com janela e proteção interior','Fragrância de coco e baunilha','Etiqueta artesanal de demonstração','Lata para vela de 150 ml','Resina acrílica de demonstração'];
const products=names.map((name,i)=>({code:'ENSAIO-P'+String(i+1).padStart(2,'0'),name,price:i===7?null:7.5+i*3.2,category:i===1?'Conjuntos':i===2?'Ceras perfumadas':i===5?'Peças em resina':i===3?'Velas em recipiente':'Velas decorativas',manufactured:true,shopVisible:i!==7,shopDescription:'Descrição exclusivamente fictícia para verificar a paginação, os textos compridos e a organização de dados.',laborMinutes:8+i*3,otherCost:.4,availabilityType:i===7?'edition':'regular',publicPriceMode:i===7?'quote':'fixed',seasonalTagsV1761:i===7?['Natal']:[]}));
const stock=materials.map((name,i)=>({name,qty:[4200,18,95,0,180,4,36,2000][i],unit:['g','g','un','un','g','un','un','g'][i],unitCost:[.012,.09,.12,.55,.09,.05,1.25,.01][i],min:[500,30,10,10,30,10,5,500][i],target:[4500,100,100,30,100,30,50,4000][i],preferredSupplier:'Fornecedor fictício de materiais artesanais '+(i%3+1)}));
const clients=Array.from({length:8},(_,i)=>({id:'ENSAIO-C'+(i+1),name:i===0?'Cliente fictício com nome especialmente comprido para ensaio de leitura':'Cliente de ensaio '+(i+1),email:'cliente'+(i+1)+'@example.invalid',created:'2026-10-12'}));
const aromas=['Lavanda e Camomila','Coco e Baunilha','Figo e Lótus','Frutos Vermelhos','Âmbar e Sândalo'];
function line(i,qty){const p=products[i%products.length],price=p.price??20;return {code:p.code,name:p.name,category:p.category,qty,price,cost:price*.42,costBreakdownSnapshotV1769:{materials:price*.2,labor:price*.17,fixed:price*.05,other:0,total:price*.42},fragranceSelectionV1:[{id:'ENSAIO-A'+(i%5),name:aromas[i%5],qty}]} }
const statuses=['Pedido','Confirmada','Em produção','Pronta','Entregue','Cancelado'];
const days=['2026-12-30','2026-12-31','2027-01-02','2027-01-03','2026-12-20','2026-12-28'];
const orders=Array.from({length:16},(_,i)=>{const c=clients[i%8],status=statuses[i%6],delivery=days[i%6],items=[line(i,1+i%4),...(i%3===0?[line(i+2,2)]:[])],total=items.reduce((s,x)=>s+x.price*x.qty,0);return {id:'ENSAIO-E'+String(i+1).padStart(3,'0'),client:c.name,clientId:c.id,email:c.email,status,delivery,created:'2026-12-21',deliveryTime:'16:00',items,paid:status==='Entregue'?total:status==='Pronta'?total/2:0,payment:'MB Way',note:'Nota de ensaio fictícia, sem comunicação externa.',...(status==='Entregue'?{deliveredAt:delivery+'T15:00:00Z'}:{})}});
const quotes=Array.from({length:8},(_,i)=>{const c=clients[i],status=['Rascunho','Enviado','Aceite','Recusado'][i%4];return {id:'ENSAIO-O'+String(i+1).padStart(3,'0'),client:c.name,clientId:c.id,email:c.email,status,created:'2026-12-21',validUntil:'2027-01-05',eventDate:'2027-01-15',items:[line(i,10+i),line(i+1,2)],depositPaid:0,paymentHistory:[],statusHistory:[{status,date:'2026-12-21T12:00:00Z'}],depositPct:50,paymentTerms:'50_50',paymentMethod:'MB Way',balanceDays:3,discountType:'none',discountValue:0}});
const purchases=stock.map((s,i)=>({id:'ENSAIO-COMP'+i,item:s.name,supplier:s.preferredSupplier,date:'2026-12-2'+(i%7),qty:100+i*10,total:50+i*3.5,unitCost:(50+i*3.5)/(100+i*10),baseUnit:s.unit,purchaseUnit:s.unit,status:i%2?'ordered':'received',method:'Transferência',expectedReceiptV1:'2027-01-05',note:'Material fictício para verificar a leitura do histórico de compras.'}));
const cash=orders.filter(o=>o.paid>0).map((o,i)=>({id:'ENSAIO-CX'+i,date:o.status==='Entregue'?o.delivery:'2026-12-29',value:o.paid,type:'Entrada',source:'order_payment',orderId:o.id,method:'MB Way',desc:'Pagamento de ensaio '+o.id})).concat(purchases.filter(p=>p.status==='received').map((p,i)=>({id:'ENSAIO-SA'+i,date:p.date,value:p.total,type:'Despesa',source:'purchase',method:'Transferência',desc:'Compra de ensaio '+p.item})));
const productRecipes=Object.fromEntries(products.slice(0,7).map((p,i)=>[p.code,[{item:materials[0],qty:90+i*10},{item:materials[1],qty:10},{item:materials[2],qty:1},{item:materials[3],qty:1}]]));
const productionRuns=products.slice(0,6).map((p,i)=>({id:'ENSAIO-LOTE'+i,kind:'ready_stock',mode:'already',date:'2026-12-27',orders:[],products:[{code:p.code,name:p.name,qty:4+i}],fragranceSelectionV1:[{id:'ENSAIO-A'+(i%5),name:aromas[i%5],qty:4+i}],fragranceLibraryPolicyV1:'already_accounted'}));
const fixture={products,stock,clients,orders,quotes,purchases,cash,productRecipes,productionRuns};
const screens=['dashboard','taskPlanning','sale','orders','quotes','production','costs','technicalLibrary','stock','purchases','cash','funds','clients','reports','quantityPricing','products','commercialCalendar','catalogDigital','publication','homepage','specialEditions','visualCatalogs','catalogs','campaigns','delivery','legal','settings','cloud','backup','email','digitalStats'];


// Testar as barras e os indicadores nas mesmas vistas com dados fictícios.
async function checkModuleLayout(p,id,width){
 const result=await p.evaluate(id=>{
  const root=document.getElementById(id);
  const rect=e=>e.getBoundingClientRect();
  const bar=document.querySelector('.topbar');
  const controls=[...bar.querySelectorAll('h1,button,input')].filter(e=>e.getClientRects().length);
  const clipped=controls.filter(e=>rect(e).left<-1||rect(e).right>innerWidth+1||e.scrollWidth>e.clientWidth+2).map(e=>e.id);
  const group=root.querySelector('#costKpis,#clientsSummary,#quoteKpis,#productsSummary,#productionSummary,#stockSummary,#purchaseSummary');
  const intro=root.querySelector('.commercial-hero-v1850,.publication-hero-v1812,.quantity-pricing-hero-v1750,.fl-library-header,.reports-hero,.backup-pro-hero,.cloud-pro-hero,.legal-hero-v1286,.delivery-hero');
  return {
   clipped,bar:bar.offsetHeight,jump:bar.querySelector('#aeJumpModule')?.offsetHeight,
   grid:group?.children.length?getComputedStyle(group).gridTemplateColumns.split(' ').length:null,
   font:intro?getComputedStyle(intro.querySelector('.section-title,h2')).fontFamily.split(',')[0]:null,
   text:intro?getComputedStyle(intro.querySelector('div:first-child > :is(p,small)')).color:null
  };
 },id);
 const detail=JSON.stringify({id,width,...result});
 assert.deepEqual(result.clipped,[],detail);
 if(id!=='dashboard')assert.ok(result.jump>=44,detail);
 if(width<500)assert.ok(result.bar<220,detail);
 if(result.grid!==null&&width>=390)assert.ok(result.grid>=2,detail);
 if(result.font)assert.equal(result.font,'Georgia',detail);
 if(result.text)assert.ok(result.text.match(/\d+/g).slice(0,3).every(n=>Number(n)>=200),detail);
}

async function checkHistoryPanels(p,width,goScreen){
 const note='Embalagem <teste> & '+('A'.repeat(65));
 await p.evaluate(message=>{
  db.clients[0].communications=[{date:'2026-12-27T15:00:00Z',channel:'Email',kind:'Encomenda',message}];
  db.quotes[0].statusHistory.push({status:'Enviado',to:'Enviado',date:'2026-12-24T11:00:00Z',note:message});
 },note);
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.clients,db.quotes,db.orders,db.cash]));
 const before=await snapshot();
 for(const scale of [100,125]){
  const style=await p.addStyleTag({content:'html:root {font-size:'+scale+'% !important;}'});
  const label=width+' px, letra '+scale+'%';
  const checkFields=async selector=>{
   const fields=await p.locator(selector).evaluateAll(els=>els.map(e=>{
    const s=getComputedStyle(e),ctx=document.createElement('canvas').getContext('2d');
    ctx.font=s.fontWeight+' '+s.fontSize+' '+s.fontFamily;
    const texts=e.options?[...e.options].map(o=>o.text):[e.placeholder];
    const available=e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)-(e.options?20:0);
    return {id:e.id,available,needed:Math.max(...texts.map(t=>ctx.measureText(t).width))};
   }));
   assert.equal(fields.length,selector.split(',').length);
   for(const f of fields)assert.ok(f.needed<=f.available+1,label+' '+JSON.stringify(f));
  };
  const close=async id=>{
   const button=p.locator('#'+id+' > .card > div:first-child > .btn');
   const dims=await button.evaluate(e=>{
    const r=document.createRange();r.selectNodeContents(e);
    return {lines:r.getClientRects().length,h:e.offsetHeight,overflow:e.parentElement.scrollWidth-e.parentElement.clientWidth};
   });
   assert.ok(dims.lines===1&&dims.h>=44&&dims.overflow<=1,label+' '+id+' '+JSON.stringify(dims));
   await button.click({timeout:5000});
   assert.equal(await p.locator('#'+id).isVisible(),false);
  };
  const checkTables=async (id,count)=>{
   const tables=p.locator('#'+id+' .ae-detail-history');
   const results=await tables.evaluateAll(areas=>areas.map(w=>{
    const table=w.querySelector('table'),columns=[...table.querySelectorAll('th')].map(e=>e.textContent);
    const cells=[...table.querySelectorAll('td[data-label]')];
    const narrow=getComputedStyle(table).display==='block';
    const match=cells.length>0&&cells.every(c=>c.dataset.label===columns[c.cellIndex]&&
     (!narrow||getComputedStyle(c,'::before').content.includes(c.dataset.label)));
    const overflow=Math.max(...[w,table,...cells,...table.querySelectorAll('td span')].map(e=>e.scrollWidth-e.clientWidth));
    return {name:table.getAttribute('aria-label'),match,narrow,overflow};
   }));
   assert.equal(results.length,count,label+' '+id);
   for(const r of results)assert.ok(r.match&&r.overflow<=2&&(width>390||r.narrow)&&
    (width<800||id!=='quoteHistoryDetail'||!r.narrow),label+' '+JSON.stringify(r));
   assert.ok((await tables.allTextContents()).some(t=>t.includes(note)),label+' '+id);
  };
  await goScreen('clients');
  await checkFields('#clientSearch');
  await p.evaluate(()=>showClientDetail('ENSAIO-C1'));
  await checkTables('clientDetailBody',4);
  await close('clientDetailDialog');
  await p.evaluate(()=>openClientCommunicationV172('ENSAIO-C1','email'));
  await close('clientCommunicationDialogV172');
  await goScreen('quotes');
  await checkFields('#quotePaymentTerms,#quoteFreeDesc,#quoteNotes');
  await p.evaluate(()=>showQuoteHistory('ENSAIO-O001'));
  await checkTables('quoteHistoryDetail',1);
  await close('quoteHistoryDialog');
  for(const [screen,open,key] of [['quotes','#aeOpenQuoteList','qt'],['clients','#aeOpenClientList','cl']]){
   await goScreen(screen);await p.locator(open).click({timeout:5000});
   await p.locator('[data-'+key+'-open]').filter({hasText:'especialmente'}).first().click({timeout:5000});
   const tabs=p.locator('dialog[open] [data-'+key+'-tab]');
   const sizes=await tabs.evaluateAll(es=>es.map(e=>({h:e.offsetHeight,w:e.offsetWidth,font:parseFloat(getComputedStyle(e).fontSize),overflow:e.scrollWidth-e.clientWidth})));
   assert.ok(sizes.length===3&&sizes.every(s=>s.h>=44&&s.w>=44&&s.font>=13&&s.overflow<=1),label+' '+key+' '+JSON.stringify(sizes));
   for(const i of [1,2,0]){
    await tabs.nth(i).click({timeout:5000});
    assert.equal(await tabs.nth(i).getAttribute('aria-pressed'),'true');
   }
   await p.keyboard.press('Escape');
  }
  assert.ok(await snapshot()===before,'A consulta alterou os registos '+label);
  await style.evaluate(e=>e.remove());
 }
}

async function inspectFormLayout(p,width,selectors,values={}){
  for(const scale of [100,125]){
   const style=await p.addStyleTag({content:'html:root {font-size:'+scale+'% !important;}'});
   const issues=await p.evaluate(({selectors,values})=>{
    const issues=[],visible=e=>e.offsetWidth&&e.offsetHeight&&!e.closest('details:not([open])');
    for(const selector of selectors){
     const root=document.querySelector(selector);
     if(!root||!visible(root)){issues.push(selector+' oculto');continue}
     const box=root.getBoundingClientRect();
     const children=root.querySelectorAll('input:not([type=hidden],[type=file],[type=checkbox],[type=radio]),select,button,.mini,.cart-row,td,.field,.aeq-tab-nav,.tablewrap');
     for(const el of [root,...children].filter(visible)){
      const rect=el.getBoundingClientRect(),name=el.id||el.className||el.tagName;
      if(rect.left<box.left-2||rect.right>box.right+2||(!el.matches('input,select')&&el.scrollWidth>el.clientWidth+2))issues.push(name+' largura');
      if(el.matches('input,select,button')&&rect.height<43.9)issues.push(name+' altura');
     }
    }
    for(const [selector,expected] of Object.entries(values)){
     const e=document.querySelector(selector);
     if(!e||!visible(e)||e.innerText.trim().replace(/\s+/g,' ')!==expected)issues.push([selector,e?.innerText,expected]);
    }
    return issues;
   },{selectors,values});
   await style.evaluate(e=>e.remove());
   assert.deepEqual(issues,[],JSON.stringify({width,scale,selectors,issues}));
  }
}

async function checkPlanningAndStock(p,width,goScreen){
 const inspect=(selectors,values)=>inspectFormLayout(p,width,selectors,values);
 await p.evaluate(()=>{
  db.stockMoves=[{date:'2026-12-30',type:'production',item:db.stock[0].name,qty:180,note:'Produção de ensaio',orderIds:['ENSAIO-E001']}];
  db.settings.readyShopsV1=[{id:'oficina',name:'Oficina de ensaio',items:[],consignment:false}];
 });
 const snapshot=()=>p.evaluate(()=>JSON.stringify(db));
 const before=await snapshot();
 await goScreen('taskPlanning');
 await p.waitForFunction(()=>typeof aeTaskCapacityV1==='function'&&document.querySelector('.ae-tm-head-actions'));
 // O módulo de tarefas usa uma leitura separada. Apenas este cliente local fornece a amostra.
 await p.evaluate(async()=>{
  const previous=cloudClient;
  const data=[
   {id:'t1',kind:'task',title:'Preparar etiquetas para as velas de lavanda',status:'pendente',due_date:'2026-12-31',estimate_min:25,priority:'normal',category:'Produção'},
   ...['ae-routine-daily-comms-v2','ae-routine-daily-priorities-v2'].map(id=>({id,kind:'recurring_rule',frequency:'daily',active:false,anchor_date:'2026-12-31'}))
  ].map(data=>({record_id:data.id,data}));
  const query={select(){return this},eq(){return this},is(){return this},order(){return this},async range(){return {data}}};
  try{
   cloudClient={auth:{async getSession(){return {data:{session:{user:{id:'ensaio'}}}}}},from(){return query}};
   document.querySelector('.ae-tm-head-actions button:last-child').click();
   for(let i=0;i<60&&!document.querySelector('.ae-tm-task');i++)await new Promise(r=>setTimeout(r,25));
  }finally{cloudClient=previous}
 });
 await p.locator('.ae-tm-task').first().waitFor({timeout:5000});
 await p.locator('.ae-tm-head-actions button.primary').click();
 await inspect(['.ae-tm-tabs','.ae-tm-form']);
 await p.locator('.ae-tm-form .ae-tm-actions button').first().click();
 await p.locator('.ae-tm-tab').nth(1).click();
 await inspect(['.ae-tm-week-select']);
 await goScreen('production');
 await p.evaluate(()=>{prodDate.value='2027-01-02';renderProduction()});
 for(const index of [1,2,3]){
  await p.locator('#aeProductionTabs button').nth(index).click();
  await inspect(['#production .production-section-v1729:not([hidden])']);
 }
 await goScreen('purchases');
 await p.locator('button[aria-controls="purchasePlannerV1"]').click();
 const planner=p.locator('#purchasePlannerV1');
 await inspect(['#purchasePlannerV1 .rp-controls','#purchasePlannerV1 .rp-supplier'],{'#purchasePlannerV1 .rp-total':'Na lista visível · 1 artigo · Estimativa 7,38 €'});
 await planner.locator('.rp-edit input').first().fill('10');
 await inspect(['#purchasePlannerV1 .rp-item'],{'#purchasePlannerV1 .rp-total':'Na lista visível · 2 artigos · Estimativa 12,88 €'});
 await planner.locator('.rp-controls button').click();
 await goScreen('stock');
 await p.evaluate(()=>showStockHistory(0));
 await inspect(['#stockDialog'],{'#stockHistoryDetail tbody td:nth-child(3)':'180 g'});
 assert.match(await p.locator('#stockHistoryDetail tbody').innerText(),/ENSAIO-E001/);
 await p.locator('#stockDialog .btn').click();
 await p.evaluate(()=>openReadyStock(true));
 await p.locator('#readyFilter').fill('ENSAIO-P01');
 await p.locator('#readyList summary').click();
 await inspect(['#readyStockDialog'],{'#readyList .ready-balances':'Físico 4 · Reservado 0 · Livre 4 no inventário'});
 await p.locator('#readyRegisterTab').click();
 await p.locator('#readyProduct').selectOption('ENSAIO-P01');
 await p.locator('#readyMode').selectOption('damage');
 await inspect(['#readyForm']);
 assert.ok(await p.locator('#readyReason').isVisible()&&await p.locator('#readySubmit').isDisabled());
 await p.locator('#rsTab').click();
 await p.locator('#rsTransfer summary').click();
 await inspect(['#readyShops','#rsTransfer']);
 await p.locator('#readyClose').click();
 assert.ok(await snapshot()===before,'A navegação ou a simulação de reposição alterou os dados de ensaio');
}

async function checkSeasonalForms(p,width,goScreen){
 const inspect=(selectors,values)=>inspectFormLayout(p,width,selectors,values);
 const snapshot=()=>p.evaluate(()=>JSON.stringify(db));
 const before=await snapshot();
 await goScreen('publication');
 const search=p.locator('#publicationSearchV1812');
 const first='#publicationBodyV1812 article:first-child';
 await p.locator('.publication-filter-drawer-v1925 summary').click();
 await p.locator('#publication [data-filter="hidden"]').click();
 assert.equal(await p.locator('#publicationBodyV1812 article').count(),1);
 assert.equal(await p.locator('#publication [data-filter="hidden"]').getAttribute('aria-pressed'),'true');
 await p.locator('#publication [data-filter="all"]').click();
 await search.fill('ENSAIO-P01');
 await p.locator(first+' summary').click();
 await inspect(['#publicationKpisV1812','.publication-search-card-v1925',first],{
  '#publicationCountV1812':'1–1 de 1 produtos',[first+' .publication-item-quick-v1925 > div:last-child strong']:'7,50 €'
 });
 await search.fill('');
 assert.equal(await p.locator('#publicationBodyV1812 article').count(),8);
 await goScreen('campaigns');
 const title='Novos aromas para o inverno',body='Conhece as velas de soja e as ceras perfumadas da coleção de inverno.';
 await p.locator('#campaignTitleV12626').fill(title);
 await p.locator('#campaignBodyV12626').fill(body);
 const destination=p.locator('#campaignDestinationV12626'),product=p.locator('#campaignProductFieldV214');
 await destination.selectOption('product');
 assert.ok(await product.isVisible());
 await inspect(['#campaigns .campaign-grid']);
 await destination.selectOption('collection');
 assert.equal(await product.isVisible(),false);
 await inspect(['#campaigns .campaign-grid','#campaigns .campaign-links-v1856'],{
  '#campaignPreviewTitleV12626':title,'#campaignPreviewBodyV12626':body
 });
 assert.ok(before===await snapshot(),'A consulta de publicação ou a pré-visualização alterou os dados');
 // Duas edições locais. Os filtros e a abertura da ficha não guardam alterações.
 await goScreen('commercialCalendar');
 const editions=await p.evaluate(()=>{
  db.products.forEach((product,i)=>Object.assign(product,{_rid:'ens-'+i,shopVisible:true}));
  specialEditionsAdmin=[
   {id:'ensaio-ed1',name:'Jardim de primavera',active:true,starts_at:'2027-03-01T10:00:00Z',ends_at:'2027-03-27T18:00:00Z',
    data:{catalogEnabled:false,products:[{id:'ens-0',exclusive:true},{id:'ens-1',exclusive:false},{id:'ens-4',exclusive:false}]}},
   {id:'ensaio-ed2',name:'Inverno à luz das velas',active:true,starts_at:'2026-12-01T10:00:00Z',ends_at:'2027-01-02T18:00:00Z',
    data:{catalogEnabled:true,products:[{id:'ens-5',exclusive:true}]}}
  ];
  renderCommercialCalendarV1850();
  return specialEditionsAdmin;
 });
 const loaded=await snapshot();
 await inspect(['#commercialKpisV1850','.commercial-tools-v1850','#commercialListV1850']);
 await p.locator('#commercialFilterV1850').selectOption('planned');
 assert.equal(await p.locator('#commercialListV1850 article').count(),1);
 assert.match(await p.locator('#commercialListV1850').innerText(),/Jardim de primavera/);
 await goScreen('specialEditions');
 await p.evaluate(rows=>{specialEditionsAdmin=rows;renderSpecialEditionsAdmin()},editions);
 await inspect(['.special-saved-filters-v1964','#specialEditionsGrid .special-pro-card']);
 await p.locator('#specialEditionsGrid .special-pro-foot .btn').first().click();
 await inspect(['.special-compact-tabs-v1962','#specialEditions .special-form-section-v1816:first-child']);
 await p.locator('#specialEditions [data-step=produtos]').click();
 await inspect(['.special-picker-tools-v1962','#specialEditionProducts .special-product-option']);
 await p.locator('#specialPickerOnlySelectedV1962').click();
 assert.equal(await p.locator('#specialEditionProducts .special-product-option:visible').count(),3);
 assert.equal(await p.locator('#specialEditionProducts input[data-role=exclusive]:checked').count(),1);
 assert.deepEqual(await p.evaluate(()=>specialEditionsAdmin),editions);
 assert.ok(loaded===await snapshot(),'Consultar o calendário ou a ficha da edição alterou os dados de ensaio');
}

async function checkSalesAndPurchases(p,width,goScreen){
 const snapshot=()=>p.evaluate(()=>JSON.stringify([cart,db.orders,db.clients,db.quotes,db.purchases,db.stock,db.cash]));
 const before=await snapshot();
 const inspect=(selectors,values)=>inspectFormLayout(p,width,selectors,values);
 const actions=async selector=>{
  const buttons=p.locator(selector+':visible');
  assert.ok(await buttons.evaluateAll(list=>list.length>0&&list.every(b=>
   b.offsetWidth>=44&&b.offsetHeight>=44&&parseFloat(getComputedStyle(b).fontSize)>=14)),
   'Legibilidade das ações em '+selector+' a '+width+' px');
 };

 await goScreen('sale');
 await p.evaluate(()=>{renderPicker();renderCart()});
 await actions('#sale .sale-hero-v1727 button');
 assert.ok(await p.locator('#sale .sale-client-new-v19157').evaluate(e=>e.offsetHeight>=44));
 await p.locator('#saleProductSearchV1754').fill('ENSAIO-P01');
 assert.equal(await p.locator('#productPicker button').count(),1);
 await inspect(['#sale .sale-hero-v1727','#sale .sale-picker-meta-v1754','#sale .sale-totalbox-v1727'],
  {'#cartQty':'3','#saleFinalTotalV1813':'35,30 €'});
 await p.locator('#sale .sale-clear-product-filters-v19165').click();
 assert.equal(await p.locator('#saleProductSearchV1754').inputValue(),'');

 await goScreen('clients');
 await p.locator('#clientSearch').fill('ENSAIO-E001');
 const cards=p.locator('#clientsCards > .client-card:not([hidden])');
 assert.equal(await cards.count(),1);
 assert.match(await cards.locator('.client-card-foot > span').innerText(),/Entrega da última encomenda · 30\/12\/2026 · 1 orçamento no histórico/);
 await cards.locator('summary').click();
 await actions('#clientsCards .client-actions button');
 await inspect(['#clients .clients-hero','#clients .ae-clients-pages','#clientsCards > .client-card:not([hidden])']);
 await cards.getByRole('button',{name:'Ver ficha',exact:true}).click();
 await inspect(['#clientDetailBody .client-detail-grid'],{'#clientDetailBody .client-detail-grid > .mini:last-child strong':'21/12/2026'});
 await p.locator('#clientDetailDialog > .card > div:first-child > .btn').click();
 await p.locator('#clientSearch').fill('');
 assert.equal(await cards.count(),8);

 await goScreen('purchases');
 await inspect(['#purchases .ae-purchases-pages','#purchasesBody tr:not([hidden])']);
 await actions('#purchasesBody .purchase-actions button');
 await p.locator('#purchasesBody tr:not([hidden]) .purchase-actions .primary').first().click();
 const receipt=p.locator('#purchaseReceiptV1');
 await receipt.locator('#receiptQtyV1').fill('85');
 await receipt.locator('#receiptMoneyV1').selectOption('new');
 await inspect(['#purchaseReceiptV1']);
 assert.match(await receipt.locator('[role=status]').innerText(),/85 g.*37,25/s);
 await receipt.locator('[type=button]').click();
 await receipt.waitFor({state:'detached'});
 assert.equal(await snapshot(),before,'A consulta ou o cancelamento da receção alterou os registos de ensaio');
}


async function checkProductLookup(p,width,goScreen){
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.products,db.orders,db.cash,db.stock,db.productionRuns,db.quotes]));
 const initial=await snapshot();
 await goScreen('products');
 await p.locator('#aeProductsListNav1997').click();
 await inspectFormLayout(p,width,['#products .products-classification-v1101','#productsCards .product-card']);
 await p.locator('#aeProductsReviewNav1997').click();
 const review=p.locator('#aeReviewRows1995 .ae-review-clickable').first();
 await review.waitFor();
 await inspectFormLayout(p,width,['#aeReviewWorkflow1995 .ae-review-pagination']);
 assert.ok(await p.locator('#aeReviewWorkflow1995 .ae-review-pagination button').evaluateAll(bs=>
  bs.length===2&&bs.every(b=>b.offsetWidth>=44)),'Paginação da revisão '+width);
 assert.ok(await review.locator('.btn').evaluateAll(bs=>bs.length&&bs.every(b=>
  b.offsetHeight>=44&&parseFloat(getComputedStyle(b).fontSize)>=14)),'Ações de revisão '+width);
 await p.locator('#aeProductsListNav1997').click();

 await goScreen('technicalLibrary');
 await p.evaluate(()=>{
  db.settings.manualFragranceLibraryV1=[{
   id:'fl-local',name:'Gardénia de ensaio',family:'Floral',capacityUnits:100000,
   movements:[{id:'fl-ajuste',type:'correction',date:'2026-12-29',delta:76500}]
  }];
  aeFragrancesV1.clearFilters();
  aeFragrancesV1.setView('cards');
 });
 const search=p.locator('#aeFlSearchV1');
 await search.fill('gardenia');
 const card=p.locator('#aeFlCardsV1 article');
 assert.equal(await card.count(),1);
 const ref='Nível do frasco · 76,5% de 100 ml';
 assert.equal(await card.locator('.fl-tank').getAttribute('aria-label'),ref);
 await inspectFormLayout(p,width,['#technicalLibrary .fl-library-controls','#aeFlCardsV1 article'],{'.fl-tank-reference':ref});
 await p.locator('#technicalLibrary [data-view="list"]').first().click();
 await card.locator('.fl-card-more summary').click();
 await inspectFormLayout(p,width,['#aeFlCardsV1 article .fl-card-secondary']);
 await search.fill('inexistente');
 assert.equal(await card.count(),0);
 await p.locator('#technicalLibrary .fl-clear-filters').click();
 assert.equal(await card.count(),1);

 await goScreen('catalogDigital');
 await p.evaluate(()=>packagingSimulatorV1.open({
  products:[{name:'Flor de cera de ensaio',code:'F',price:5.5,cost:2.1}],
  config:{bag_boxes:[{name:'Caixa de ensaio',id:'A',stock_ref:'Caixa',refs:['F'],w:90,d:90,h:100,g:200}],
   options:[{id:'M',name:'Kraft M',stock_ref:'M',price_cents:70,active:true,max_qty:10,cost_cents:25,
    bag:{style:'Kraft',size:'M',w:200,d:100,h:110,g:550,boxes:['A']}}]},
  reserved:{M:1},boxReserved:{Caixa:1},stock:['Caixa','M'].map(name=>({name,unit:'un',qty:5,unitCost:.25,min:2}))
 }));
 const dlg=p.locator('#packagingSimulatorV1');
 await dlg.locator('.ps-entry input').fill('2');
 await dlg.locator('.ps-primary').click();
 const plans=dlg.locator('.ps-plans .ps-card');
 assert.equal(await plans.count(),2);
 for(const [i,total] of ['11,70','12,40'].entries())assert.ok((await plans.nth(i).innerText()).includes(total));
 await plans.first().locator('summary').click();
 await dlg.locator('figure').first().waitFor();
 assert.equal(await dlg.locator('.ps-floor span').count(),2);
 await inspectFormLayout(p,width,['#packagingSimulatorV1 .ps-setup','#packagingSimulatorV1 .ps-report']);
 await dlg.getByRole('button',{name:'Fechar'}).click();
 assert.equal(await snapshot(),initial,'A consulta ou simulação alterou os registos de ensaio');
}


async function checkAdministration(p,width,goScreen){
 await goScreen('settings');
 await p.evaluate(()=>{
  db.settings.personalizationLibraryV1791={fragrances:['Rosa de ensaio'],fragranceCategories:['Florais de demonstração'],colors:[],colorCategories:[]};
  renderPersonalizationLibraryV1791();
 });
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.products,db.orders,db.cash,db.stock,db.clients,db.settings]));
 const initial=await snapshot();
 await inspectFormLayout(p,width,['#settings .apreco-config-grid-v1744','#settings .apreco-fixed-costs-v1744',
  '#settings .settings-card:has(#packName)','#personalizationLibraryCardV1791','#settings .settings-card:has(#businessNameInput)']);
 const actions=p.locator('#fragranceCategoryListV1792 button');
 assert.ok(await actions.evaluateAll(btns=>btns.length>=2&&btns.every(b=>b.offsetWidth>=44&&b.offsetHeight>=44)),'Ações das categorias '+width);
 const auto=p.locator('#cfgAutoPriceFromCostsV1802');
 assert.ok(await auto.evaluate(e=>e.parentElement.offsetHeight>=44),'Área de seleção do PVP '+width);
 const fields=await p.locator('#settings .apreco-config-grid-v1744').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length);
 if(width===1440)assert.equal(fields,3);
 if(width<=390)assert.equal(fields,1);
 const mode=p.locator('#cfgPricingLaborModeV1745');
 for(const value of ['hourly','salary']){
  await mode.selectOption(value);
  assert.equal(await p.locator('#cfgPricingHourlyRateV1745').isVisible(),value==='hourly');
  assert.equal(await p.locator('#cfgPricingSalaryV1744').isVisible(),value==='salary');
 }

 await goScreen('cloud');
 const info=await p.evaluate(()=>{
  const cfg=cloudCfg,meta=cloudMeta;
  try{
   cloudCfg=()=>({email:'oficina@exemplo.invalid'});
   cloudMeta=()=>({lastSync:'2026-12-31T11:42:00Z'});
   renderCloudUICore({cls:'warn',label:'Por confirmar'});
   return ['cloudUserInfo','cloudLastSync'].map(id=>document.getElementById(id).textContent);
  }finally{cloudCfg=cfg;cloudMeta=meta;renderCloudUI()}
 });
 assert.equal(info[0],'oficina@exemplo.invalid');
 assert.match(info[1],/^31[./]12[./]2026.*11:42/);
 const status=p.locator('#pushStatusV12625');
 await status.evaluate(e=>{e.textContent='Desativadas'});
 await inspectFormLayout(p,width,['#cloud .cloud-pro-grid','#cloud .cloud-safety-card','#cloud .cloud-activity-card']);
 assert.ok(await status.evaluate(e=>{
  const r=document.createRange();r.selectNodeContents(e);
  return r.getClientRects().length===1&&e.scrollWidth<=e.clientWidth+1;
 }),'Estado das notificações partido '+width);
 assert.ok(await p.locator('#cloud .cloud-safety-note').isVisible());

 await goScreen('backup');
 const file=p.locator('#backupFile');
 const check=async(schema,valid)=>{
  const data={orders:[],products:[],stock:[]};
  await file.setInputFiles({name:'ensaio.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({schema,data}))});
  await p.locator('#backupPreview strong').filter({hasText:valid?'Backup válido':'Ficheiro inválido'}).waitFor();
  assert.equal(await file.getAttribute('data-valid'),valid?'1':'');
  await inspectFormLayout(p,width,['#backupProSummary','#backup .backup-pro-grid','#backup .backup-history-card']);
  assert.ok(await p.locator('#backup .backup-safety-note').isVisible());
 };
 const stable=await p.addStyleTag({content:'#backup .backup-actions .btn {transition:none!important}'});
 const restoreColor=()=>p.locator('#backup .backup-pro-card:has(#backupFile) .btn.primary').evaluate(e=>getComputedStyle(e).backgroundColor);
 const neutral=await restoreColor();
 await check(7,true);
 assert.notEqual(await restoreColor(),neutral);
 await check(8,false);
 assert.equal(await restoreColor(),neutral);
 await check(7,true);
 await file.setInputFiles([]);
 assert.equal(await restoreColor(),neutral);
 assert.equal(await p.locator('#backupPreview strong').count(),0);
 await stable.evaluate(e=>e.remove());
 assert.equal(await snapshot(),initial,'A consulta de Definições, Cloud e Backup alterou os dados de ensaio');
}


async function checkServiceScreens(p,width,goScreen){
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.products,db.orders,db.cash,db.stock,db.clients]));
 const initial=await snapshot();
 await goScreen('legal');
 await p.evaluate(()=>fillLegalFormV1286({tradeName:'Atelier de ensaio',email:'teste@example.invalid',status:'draft'}));
 await inspectFormLayout(p,width,['#legal .legal-section-v1286:has(#legalNameV1286)','#legal .legal-section-v1286:has(#legalReviewedAtV1286)','#legal .legal-actions-v1286']);
 const heading=p.locator('#legal .legal-section-head-v1286 .section-title').first();
 assert.ok(await heading.evaluate(e=>e.clientWidth>=160&&e.offsetHeight<145),'Identificação com título demasiado estreito '+width);
 const confirm=p.locator('#legalProfessionalReviewV1286');
 await confirm.press('Space');assert.ok(await confirm.isChecked());
 await confirm.press('Space');assert.ok(!await confirm.isChecked());
 assert.equal(await p.evaluate(()=>legalFormV1286().status),'draft');

 await goScreen('email');
 await p.evaluate(()=>{
  emailRowsV177=[{id:'m-teste',direction:'inbound',from_email:'cliente@example.invalid',to_email:'loja@example.invalid',
   subject:'Personalização das velas de demonstração',received_at:'2026-12-31T10:52:00Z',body_text:'Mensagem de ensaio'}];
  setEmailFolderV177('inbound');
  if(document.getElementById('emailComposeBodyV1715').classList.contains('hidden'))toggleEmailComposeV1715();
 });
 const pick=p.locator('#email .email1715-select').first();
 // A consulta agendada pode redesenhar a lista. Procurar e medir o controlo na mesma chamada.
 const size=await p.evaluate(()=>{
  const e=document.querySelector('#email .email1715-select');
  return e&&[e.offsetWidth,e.offsetHeight];
 });
 assert.ok(size&&size[0]>=44&&size[1]>=44,'Seleção de email '+width+' px, dimensões '+JSON.stringify(size));
 await pick.click();
 await inspectFormLayout(p,width,['#email .email1715-compose','#email .email177-toolbar','#emailBulkToolbarV1715','#emailListV177']);
 assert.equal(await p.locator('#email .email1715-row-shell.selected').count(),1);
 await pick.click();
 assert.equal(await p.locator('#email .email1715-row-shell.selected').count(),0);

 await goScreen('delivery');
 await p.evaluate(async()=>{
  const read=deliveryZonesRpcV197;
  try{
   deliveryZonesRpcV197=async name=>{
    if(name!=='artessencia_list_delivery_zones_v1')throw Error('Apenas consulta no ensaio');
    return [{locality:'Localidade fictícia de ensaio',fee_cents:250,active:false,verified_postal_count:0}];
   };
   await loadDeliveryZonesV197();
  }finally{deliveryZonesRpcV197=read}
 });
 await inspectFormLayout(p,width,['#deliveryZonesV197','#delivery .delivery-v33-card:has(#setLocalStart)','#delivery .delivery-v33-card:has(#setLeadDays)']);
 assert.ok(await p.locator('#deliveryZonesRowsV197 .btn').evaluateAll(els=>els.length===2&&els.every(e=>parseFloat(getComputedStyle(e).fontSize)>=14)));

 // A última vista usa dados locais. O pedido agendado por go() não deve substituir a amostra.
 await p.evaluate(()=>{loadDigitalStatsV1795=async()=>{};});
 await goScreen('digitalStats');
 await p.evaluate(()=>{
  clearInterval(digitalStatsAutoRefreshV1907);
  document.getElementById('digitalStatsPeriodV1795').value='custom';
  digitalStatsPeriodChangedV1795();
  Object.assign(digitalStatsStateV1795,{loading:false,error:'',updatedAt:new Date(),data:{
   daily:[{day:'2026-12-31',visits:22,visitors:18,product_views:42}],top_products:[],
   totals:{visitors:18,sessions:22,product_views:42,contact_clicks:2}
  }});
  renderDigitalStatsV1795();
  document.querySelector('[data-ds-tab="resumo"]').click();
 });
 await inspectFormLayout(p,width,['#digitalStats .card:has(#digitalStatsPeriodV1795)','#dsExecutiveV1966'],{'#dsExecutiveV1966 .ds-insight-kpi-v1966:first-child strong':'18'});
 assert.equal(await snapshot(),initial,'Registos alterados nos módulos de apoio '+width);
}


async function checkCatalogEditors(p,width,goScreen){
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.products,db.stock,db.orders,db.cash,db.productionRuns]));
 const before=await snapshot();
 await goScreen('catalogDigital');
 await p.evaluate(()=>{
  catalogFamiliesAdminV1823=[{id:'candles',label:'Velas de ensaio',enabled:true,sort_order:10,categories:['Velas em molde']}];
  renderCatalogFamiliesV1823(); renderTechnicalCategoriesV1863();
  fillCatalogAppearanceV1864({catalogBackgroundPreset:'primavera'});
 });
 await inspectFormLayout(p,width,['#catalogAppearanceCardV1864','#technicalCategoriesCardV1863','#catalogFamiliesCardV1823']);
 const chip=p.locator('#catalogFamiliesListV1843 label.chip:has(input:not(:checked))').first();
 const name=await chip.locator('input').getAttribute('data-family-category-v242');
 const field=p.locator('[data-family-category-v242="'+name+'"]').first();
 assert.ok(await chip.evaluate(e=>e.getBoundingClientRect().height>=44));
 const hasCategory=()=>p.evaluate(n=>catalogFamiliesAdminV1823[0].categories.includes(n),name);
 assert.equal(await hasCategory(),false);
 await chip.click();
 assert.ok(await field.isChecked()&&await hasCategory());
 await field.press('Space');
 assert.ok(!await field.isChecked()&&!await hasCategory());
 await p.locator('[data-catalog-preset="natal"]').click();
 assert.equal(await p.locator('[data-catalog-preset][aria-pressed=true]').getAttribute('data-catalog-preset'),'natal');

 await goScreen('homepage');
 await p.evaluate(()=>fillHomepageFormV12637({
  title:'Ensaio',featuredCategories:[{name:'Peças em resina',text:'Coleção de ensaio'}],
  featuredProductIds:db.products.slice(0,3).map(p=>p.code)
 }));
 await inspectFormLayout(p,width,['#homeFeaturedProductsV1906','#homepage .homepage-category-card','#homepage .homepage-benefits-v12649']);
 if(width===1440)assert.ok(await p.locator('#homeFeaturedProductV1906_0').evaluate(e=>e.offsetWidth>350));

 await p.evaluate(()=>{
  db.visualCatalogsV1935={legacyImports:[],rows:[{id:'ensaio-a4',title:'Velas e corações de demonstração',format:'A4',showPrice:true,productIds:db.products.slice(0,3).map(visualProductIdV192),updatedAt:'2026-12-30'}]};
 });
 await goScreen('visualCatalogs');
 await p.evaluate(()=>editVisualCatalogV192('ensaio-a4'));
 await inspectFormLayout(p,width,['#visualCatalogEditorV192 > .form-grid','#visualCatalogOrderV192','#visualCatalogListV192']);
 await p.evaluate(()=>{
  db.themedBoxes=[{id:'CX-TESTE',name:'Caixa de inverno com pétalas e lavanda',description:'Duas velas de soja',capacity:2,price:24.50,active:true}];
 });
 await goScreen('catalogs');
 await p.evaluate(()=>aeBoxesShowTabV1('pdf'));
 await inspectFormLayout(p,width,['#catalogs .catalog-documents-stack-v1731']);
 await p.evaluate(()=>{aeBoxesShowTabV1('ready');editThemedBox('CX-TESTE');document.getElementById('catalogSavedBoxes').open=true});
 await inspectFormLayout(p,width,['#catalogs #catalogBoxEditor .catalog-editor-grid-v1731','#catalogs #themedBoxesGrid .catalog-pro-card']);
 for(const [selector,min] of [['.catalog-pro-metrics small',13],['.catalog-pro-metrics>div:nth-child(-n+2) strong',16],['.catalog-pro-metrics>div:last-child strong',14]]){
  assert.ok(await p.locator('#catalogs '+selector).evaluateAll((els,n)=>els.length>0&&els.every(e=>parseFloat(getComputedStyle(e).fontSize)>=n),min));
 }
 assert.equal(await snapshot(),before,'A consulta dos catálogos alterou os registos '+width);
}


async function checkFinancialViews(p,width,goScreen){
 const inspect=(selectors,values)=>inspectFormLayout(p,width,selectors,values);
 const snapshot=()=>p.evaluate(()=>JSON.stringify(db));
 const before=await snapshot();
 await goScreen('cash');
 const page=p.locator('#cash .ae-cash-pages').first();
 await inspect(['#receivablesTotalsV19223','.receivables-filters-v19223','#receivablesRowsV19223','#cashBody','#cash .ae-cash-pages'],{
  '#receivablesRowsV19223 tr:first-child td:nth-child(7) strong':'57,70 €'
 });
 await p.locator('#receivablesGroupV19223').selectOption('ready');
 assert.equal(await p.locator('#receivablesRowsV19223 tr').count(),3);
 await p.locator('#receivablesGroupV19223').selectOption('');
 await page.locator('button').last().click();
 assert.equal(await p.locator('#cashBody tr:visible').count(),4);
 await page.locator('button').first().click();
 assert.equal(await p.locator('#cashBody tr:visible').count(),10);
 await p.locator('#aeOpenFinance').click();
 await inspect(['#aeFinance .fn-head','#aeFinance .fn-metrics','#aeFinance .fn-split','#aeFinance .fn-net'],{
  '#aeFinance [data-fn-open=profit] strong':'35,96 €','#aeFinance .fn-due > strong':'413,90 €'
 });
 for(const key of ['profit','goals','due']){
  await p.locator('#aeFinance [data-fn-open='+key+']').click();
  await inspect(['#aeFinanceDialog']);
  if(key==='due')assert.equal(await p.locator('#aeFinanceDialog [data-fn-order]').count(),9);
  await p.locator('[data-fn-close]').click();
 }
 await goScreen('funds');
 await p.locator('#fundsCoverage').waitFor();
 await inspect(['#fundsCoverage','#fundsTableBodyV1929','#fundsMovementBodyV1929'],{
  '#fundsTableBodyV1929 .funds-total-v1929 td:last-child strong':'-140,60 €'
 });
 await goScreen('reports');
 await inspect(['#reportMethods','#reportActivity','#reportProducts','#reportFinancial','#reports .reports-export-card'],{
  '#reportFinancial .report-line:first-child strong':'62,00 €','#reportMethods .report-line:first-child strong':'396,40 €'
 });
 assert.equal(await p.locator('#reportProducts .report-product').count(),2);
 assert.equal(await p.locator('#reportActivity .report-activity').count(),6);
 assert.ok(before===await snapshot(),'A consulta financeira alterou os dados de ensaio');
}

async function checkOrderAndCostForms(p,width,goScreen){
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.products,db.stock,db.productRecipes,db.orders,db.quotes,db.cash]));
 const before=await snapshot();
 const inspect=(selectors,values)=>inspectFormLayout(p,width,selectors,values);
 await goScreen('sale');
 await p.evaluate(()=>{renderPicker();renderCart()});
 await inspect(['.sale-customer-card-v1727','.sale-cart-side-v1754'],{'#saleFinalTotalV1813':'35,30 €'});
 await goScreen('quotes');
 await inspect(['.quotes-main-card-v1730','.quotes-custom-line-v1730','.quotes-items-card-v1730','.quotes-summary-card-v1730'],
  {'#quoteTotal':'96,40 €','#quoteDepositView':'48,20 €'});
 await goScreen('costs');
 await p.evaluate(()=>{showCostTabV1927('recipes');chooseRecipeProductV1763('ENSAIO-P01');chooseRecipeMaterialV1763(db.stock[2].name)});
 await inspect(['.cost-tabs-v1927','#costPanelrecipes'],{
  '.cost-totalbox-v1248 .mini:nth-last-child(2) strong':'4,56 €','.cost-totalbox-v1248 .mini:last-child strong':'7,60 €'});
 const price=await p.locator('.cost-totalbox-v1248 .mini:last-child').evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el.querySelector('strong')).color]);
 assert.deepEqual(price,['rgb(32, 75, 60)','rgb(255, 250, 240)']);
 await p.locator('#costTabrecipes').press('ArrowRight');
 await p.locator('#costSearchproducts').fill('ENSAIO-P01');
 const table=p.locator('#costPanelproducts table');
 for(const details of [false,true]){
  await p.locator('.cost-details-toggle-v1927 input').setChecked(details);
  await inspect(['#costPanelproducts'],{'#costProductsBody td:nth-child(10) strong':'7,60 €'});
  const cells=await table.evaluate(t=>[...t.querySelectorAll('tbody td')].filter(e=>e.offsetWidth).map(e=>({
   label:getComputedStyle(e,'::before').content,header:t.tHead.rows[0].cells[e.cellIndex].textContent
  })));
  assert.equal(cells.length,details?11:5);
  if(width<=800)for(const {label,header} of cells.slice(1))assert.equal(label,JSON.stringify(header));
 }
 await p.locator('#costTabmaterials').click();
 await p.locator('.cost-manual-details-v1927 summary').click();
 await inspect(['#costPanelmaterials .costs-table-card','.costs-manual-section-v1720']);
 await p.locator('#costTabpackaging').click();await inspect(['#costPanelpackaging']);
 await p.locator('#costTabpricing').click();await inspect(['#costPanelpricing']);
 await goScreen('quantityPricing');
 await p.locator('#qtyPricingProductV1750').selectOption('ENSAIO-P01');
 await inspect(['.aeq-main-summary','.aeq-tab-nav'],{'#aeqSummaryTotal':'380,00 €','#aeqSummaryProfit':'152,12 €'});
 assert.ok(await snapshot()===before,'A consulta de preços alterou a amostra');
}

async function checkEntryPanels(p,width,goScreen){
 const panels=[
  ['clients','.clients-form-card','#aeClientsToolbar',4],
  ['purchases','.purchase-form-card','#aePurchasesToolbar',9],
  ['cash','.cash-form-card','#aeCashToolbar',5],
  ['stock','#aeStockMovementPanel','button[aria-controls="aeStockMovementPanel"]',4],
  ['stock','#aeStockCreatePanel','button[aria-controls="aeStockCreatePanel"]',5]
 ];
 const snapshot=()=>p.evaluate(()=>JSON.stringify(db));
 const before=await snapshot();
 for(const [screen,selector,trigger,minFields] of panels){
  await goScreen(screen);
  const form=p.locator(selector),open=screen==='stock'?p.locator(trigger):
    p.locator(trigger).getByRole('button',{name:/^(Abrir|Ocultar) formulário$/});
  assert.equal(await form.isVisible(),false,selector);
  await open.click({timeout:5000});
  assert.equal(await open.getAttribute('aria-expanded'),'true',selector);
  assert.ok(await form.isVisible(),selector);
  const inspect=async()=>{
   for(const scale of [100,125]){
    const style=await p.addStyleTag({content:'html:root {font-size:'+scale+'% !important;}'});
    const result=await form.evaluate((panel,compact)=>{
     const rect=e=>e.getBoundingClientRect(),box=rect(panel);
     const visible=e=>e.getClientRects().length&&e.offsetHeight&&(!e.closest('details:not([open])')||e.matches('summary'));
     const all=s=>[...panel.querySelectorAll(s)].filter(visible);
     const fields=all('input:not([type=hidden],[type=file]),select,textarea'),buttons=all('button,summary');
     const name=e=>e.id||e.className||e.tagName;
     const font=e=>parseFloat(getComputedStyle(e).fontSize);
     const problems=[];
     for(const e of [panel,...all('.field,label,.section-title,input,textarea,select,button,summary,details,.purchase-preview-item,.stock-auto-item-v1736')]){
      const b=rect(e);
      if(b.left<box.left-2||b.right>box.right+2||(!e.matches('input,textarea,select')&&e.scrollWidth>e.clientWidth+2))problems.push('limites '+name(e));
     }
     for(const e of fields)if(font(e)<16||rect(e).height<44)problems.push('campo '+name(e));
     for(const e of buttons)if(font(e)<14||rect(e).height<44)problems.push('botão '+name(e)+' '+e.textContent.trim());
     for(const e of all('[hidden],.hidden'))problems.push('visível '+name(e));
     if(compact)for(const [a,b] of [['cashDate','cashType'],['cashMethod','cashValue'],['moveStockType','moveStockQty']]){
      const first=panel.querySelector('#'+a);
      if(!first)continue;
      const left=rect(first),right=rect(panel.querySelector('#'+b));
      if(left.right>right.left||Math.abs(left.top-right.top)>2)problems.push('par '+a+' / '+b);
     }
     return {fields:fields.length,buttons:buttons.length,problems};
    },width===390&&scale===100);
    await style.evaluate(e=>e.remove());
    const label=JSON.stringify({selector,width,scale,...result});
    assert.ok(result.fields>=minFields&&result.buttons>=2,label);
    assert.deepEqual(result.problems,[],label);
   }
  };
  await inspect();
  if(screen==='purchases'){
   const forecast=form.locator('#purchaseForecastV1');
   assert.equal(await forecast.isVisible(),false);
   await form.locator('#purchaseItem').selectOption({index:1});
   await form.locator('#purchaseStatus').selectOption('ordered');
   assert.ok(await forecast.isVisible()&&await forecast.isEnabled());
   await inspect();
   await form.locator('#purchaseStatus').selectOption('received');
   assert.ok(!await forecast.isVisible()&&await forecast.isDisabled());
  }
  if(selector==='#aeStockCreatePanel'){
   const toggle=form.locator('.stock-advanced-v1736 > summary');
   await toggle.click({timeout:5000});
   assert.ok(await form.locator('#stockMinPurchaseV1736').isVisible());
   assert.ok(await form.locator('#stockTargetPurchaseV1736').isVisible());
   await inspect();
   await toggle.click({timeout:5000});
  }
  await form.getByRole('button',{name:/^Voltar/}).click({timeout:5000});
  assert.equal(await open.getAttribute('aria-expanded'),'false',selector);
  assert.equal(await form.isVisible(),false,selector);
 }
 assert.ok(await snapshot()===before,'A navegação entre formulários alterou os dados de ensaio');
}

(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.AE_TEST_CHROMIUM?{executablePath:process.env.AE_TEST_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 try{
 for(const width of [390,320,800,1440]){
   const context=await browser.newContext({viewport:{width,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
   await context.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
    const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
    return r.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
   });
   const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
   await p.goto(origin);await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
   await p.evaluate(f=>{
    document.getElementById('authGateV1880')?.remove();if(!finishAppUnlockV19135())throw Error('Ensaio visual não desbloqueado');scheduleCloudPushV1860=()=>{};
    Object.assign(db,f);db.settings={...db.settings,pricingLaborMode:'salary',pricingSalaryMonthly:1300,pricingProductiveHoursMonthly:130,pricingFixedCosts:[{name:'Espaço de ensaio',value:125},{name:'Energia de ensaio',value:45}],pricingDefaultMarginPct:40};
    cart=f.orders[0].items.map(x=>({...x}));quoteCart=f.quotes[0].items.map(x=>({...x}));go('dashboard');
   },fixture);
   const fit=async id=>{assert.ok(await p.evaluate(()=>unlocked&&!document.querySelector('.app').inert&&document.getElementById('lockScreen').classList.contains('hidden')),'Ensaio bloqueado '+id+' '+width);assert.ok(await p.locator('#'+id).evaluate(e=>e.getBoundingClientRect().width>0&&e.scrollWidth<=e.clientWidth+2),'Overflow '+id+' '+width);};
   const goScreen=async id=>{await p.evaluate(id=>go(id),id);await p.locator('#'+id+'.active').waitFor();await p.waitForTimeout(100)};
   const metrics=async (selector,minimum,count)=>{
    const nodes=p.locator(selector+':visible');assert.ok(await nodes.count()>=count,selector+' '+width);
    const sizes=await nodes.evaluateAll(es=>es.map(e=>({font:parseFloat(getComputedStyle(e).fontSize),overflow:e.scrollWidth-e.clientWidth,text:e.textContent.trim()})));
    assert.ok(sizes.every(x=>x.font>=minimum&&x.overflow<=2),JSON.stringify({width,selector,sizes}));
   };
   await goScreen('cash');
   const link=p.locator('#cash .business-account-launch');await link.waitFor();
   const a=await link.evaluate(e=>({href:e.getAttribute('href'),rects:e.getClientRects().length,h:e.getBoundingClientRect().height,overflow:e.scrollWidth-e.clientWidth,display:getComputedStyle(e).display}));
   assert.equal(a.href,'/conta/');assert.equal(a.rects,1);assert.ok(a.h>=43.99&&a.overflow<=2&&a.display==='flex',JSON.stringify({width,a}));
   // Verificar ocultação em modo Conta sem navegar, autenticar ou abrir a conta.
   await p.evaluate(()=>document.documentElement.classList.add('business-account'));assert.equal(await link.isVisible(),false);
   await p.evaluate(()=>document.documentElement.classList.remove('business-account'));assert.equal(await link.isVisible(),true);await fit('cash');
   await goScreen('dashboard');
   await metrics('#dashboardProfitabilityV1769 small',13,8);await metrics('#dashboardProfitabilityV1769 em',13,8);
   await metrics('#dashboardProfitabilityV1769 strong',18,8);await metrics('#dashboardProfitabilityNoteV1769 strong',13,1);await metrics('#dashboardProfitabilityNoteV1769 span',13,1);
   const amounts=await p.locator('#dashboardProfitabilityV1769 strong').allTextContents();
   const normalized=amounts.map(s=>s.replace(/\s+/g,' ').trim());
   assert.deepEqual(normalized,['82,90 €','70,47 €','20,73 €','0,00 €','174,09 €','240,41 €','58,0%','242,00 €']);
   await fit('dashboard');
   await goScreen('production');await metrics('#production .prod-notes-v130 strong',14,3);await fit('production');
   await goScreen('specialEditions');await metrics('#specialEditionsCount',13,1);
   await goScreen('settings');await metrics('#aprecoOrganizationSummaryV1761 small',13,1);
   if(process.env.AE_TEST_SCREENSHOTS){
    const out=process.env.AE_TEST_SCREENSHOTS;fs.mkdirSync(out,{recursive:true});
    for(const [id,sel,name] of [['cash','#cash .cash-hero','cash'],['dashboard','#dashboardProfitabilityV1769','profit'],['dashboard','#dashboardProfitabilityNoteV1769','profit-note'],['production','#production .prod-notes-v130','production-note']]){
     await goScreen(id);const l=p.locator(sel).first();await l.scrollIntoViewIfNeeded();await l.screenshot({path:path.join(out,name+'-'+width+'.png'),animations:'disabled'});
    }
   }
   for(const id of screens){
    await goScreen(id);await fit(id);await checkModuleLayout(p,id,width);
    if(id==='orders'){const state=await p.evaluate(()=>{showOrder('ENSAIO-E001');return {unlocked,available:orderEditorAvailableV2(),open:orderDialog.open,order:!!dashboardUniqueOrderV1('ENSAIO-E001'),detail:orderDetail.innerHTML.length}});assert.ok(state.open&&state.detail>0,JSON.stringify(state));await p.locator('#orderDetail').waitFor({timeout:3000});await fit('orderDetail');}
   }
   await checkSalesAndPurchases(p,width,goScreen);
   await checkFinancialViews(p,width,goScreen);
   await checkHistoryPanels(p,width,goScreen);
   await checkEntryPanels(p,width,goScreen);
   await checkOrderAndCostForms(p,width,goScreen);
   await checkPlanningAndStock(p,width,goScreen);
   await checkSeasonalForms(p,width,goScreen);
   await checkCatalogEditors(p,width,goScreen);
   await checkAdministration(p,width,goScreen);
   await checkServiceScreens(p,width,goScreen);
   await checkProductLookup(p,width,goScreen);
   assert.deepEqual(errors,[],'Erros JavaScript durante a passagem '+width);
   const counts=await p.evaluate(()=>Object.fromEntries(['products','stock','clients','orders','quotes','purchases','cash','productionRuns'].map(k=>[k,db[k].length])));
   assert.deepEqual(counts,{products:8,stock:8,clients:8,orders:16,quotes:8,purchases:8,cash:14,productionRuns:6});
   console.log('PASS',width,'px: ligação íntegra, estados, rentabilidade e 32 vistas, fichas a 100% e 125%; valores e contagens preservados');await context.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
