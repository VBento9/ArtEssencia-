'use strict';
// Vistas secundárias do Dashboard · 1.9.364. Dados exclusivamente fictícios, sem rede.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..')),origin='http://127.0.0.1:8765';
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
const cash=orders.filter(o=>o.paid>0).map((o,i)=>({id:'ENSAIO-CX'+i,date:o.status==='Entregue'?o.delivery:'2026-12-29',value:o.paid,type:'Entrada',source:'order_payment',paymentId:'ENSAIO-PAG'+i,orderId:o.id,method:'MB Way',desc:'Pagamento de ensaio '+o.id})).concat(purchases.filter(p=>p.status==='received').map((p,i)=>({id:'ENSAIO-SA'+i,date:p.date,value:p.total,type:'Despesa',source:'purchase',purchaseId:p.id,method:'Transferência',desc:'Compra de ensaio '+p.item})));
const productRecipes=Object.fromEntries(products.map((p,i)=>[p.code,[{item:materials[0],qty:90+i*10},{item:materials[1],qty:10},{item:materials[2],qty:1},{item:materials[3],qty:1}]]));
const productionRuns=products.slice(0,6).map((p,i)=>({id:'ENSAIO-LOTE'+i,kind:'ready_stock',mode:'already',date:'2026-12-27',orders:[],products:[{code:p.code,name:p.name,qty:4+i}],fragranceSelectionV1:[{id:'ENSAIO-A'+(i%5),name:aromas[i%5],qty:4+i}],fragranceLibraryPolicyV1:'already_accounted'}));
const fixture={products,stock,clients,orders,quotes,purchases,cash,productRecipes,productionRuns};


const captures=process.env.AE_TEST_SCREENSHOTS;
const views={board:'aeOrderBoard',workshop:'aeWorkshop',supplies:'aeSupplies',sales:'aeSales',
 cash:'aeCashDay',funds:'aeFundsDay',pricing:'aePricing',finance:'aeFinance',
 clients:'aeClients',quotes:'aeQuotes',products:'aeProducts'};
const details={clients:'[data-cl-open]',quotes:'[data-qt-open]',products:'[data-pg-open]',
 cash:'.kd-row',finance:'[data-fn-open=due]',pricing:'.pr-pick',funds:'.mf-pending',supplies:'[data-sp-list]'};

async function run(browser,width){
 const context=await browser.newContext({viewport:{width,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
 await context.clock.setFixedTime(new Date('2026-12-29T12:00:00Z'));
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
  const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
  return r.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
 });
 const p=await context.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(origin,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
 await p.evaluate(f=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};
  Object.assign(db,f);go('dashboard');
  // Simular a leitura completa apenas no contexto isolado com as nove coleções fictícias.
  window.fullReadConfirmedV1=()=>true;
  window.aeStockReadPendingV1=window.stockReadActiveV1=()=>false;
  document.getElementById('dashboardReadV1').dataset.confirmed='true';
 },fixture);
 p.setDefaultTimeout(12000);
 const snapshot=()=>p.evaluate(keys=>JSON.stringify(keys.map(k=>db[k])),Object.keys(fixture));
 const before=await snapshot(),nav=p.locator('#aeNavDialog');
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 for(const scale of [100,125]){
  const style=await p.addStyleTag({content:'html:root{font-size:'+scale+'% !important}'});
  async function inspect(name,el,take=true){
   await el.waitFor();
   if(take)await el.evaluate(e=>{
    if(e.matches('dialog'))e.scrollTop=0;
    else {
     const top=document.querySelector('.topbar');
     const inset=top&&['fixed','sticky'].includes(getComputedStyle(top).position)?top.offsetHeight:0;
     window.scrollTo(0,Math.max(0,scrollY+e.getBoundingClientRect().top-inset-12));
    }
   });
   const stats=await el.evaluate(e=>{
    const over=[],short=[];
    for(const node of e.querySelectorAll('*')){
     if(!node.clientWidth||!node.clientHeight||node.matches('input,svg,textarea,select'))continue;
     if(node.scrollWidth>node.clientWidth+2&&getComputedStyle(node).overflowX==='visible')
      over.push([node.tagName,node.className,node.innerText?.slice(0,15),node.scrollWidth-node.clientWidth]);
     if(node.matches('button')&&node.offsetHeight<44)short.push([node.innerText.slice(0,12),node.offsetHeight]);
    }
    return {extra:Math.max(e.scrollWidth-e.clientWidth,document.documentElement.scrollWidth-innerWidth),over:over.slice(0,4),short:short.slice(0,4)};
   });
   console.log(width,scale,name,JSON.stringify(stats));
   if(!process.env.AE_TEST_ROOT){
    assert.ok(stats.extra<=2,name+' '+JSON.stringify(stats));
    assert.deepEqual(stats.over,[],name+' · largura dos elementos');
    assert.deepEqual(stats.short,[],name+' · altura dos botões');
   }
   if(captures&&take)await p.screenshot({path:path.join(captures,name+'-'+width+'-'+scale+'.jpg'),quality:83,type:'jpeg',animations:'disabled'});
  }
  await p.locator('#aeNavMore').click();
  await inspect('more',nav);
  const search=nav.locator('[data-nv-search]');
  await search.fill('stock');
  assert.ok(await nav.locator('[data-nv-go=supplies]').isVisible());
  await search.fill('zzzsemresultados');
  assert.ok(await nav.locator('[data-nv-empty]').isVisible());
  await nav.locator('[data-nv-clear]').click();
  await nav.locator('[data-nv-edit]').click();
  await inspect('pins',nav);
  const selected=nav.locator('[data-nv-pin][aria-pressed=true]');
  assert.equal(await selected.count(),2);
  await selected.first().click();
  assert.equal(await selected.count(),1);
  await nav.locator('[data-nv-cancel]').click();
  await nav.locator('[data-nv-close]').click();
  assert.equal(await nav.isVisible(),false);
  for(const [name,id] of Object.entries(views)){
   const view=p.locator('#'+id);
   await p.locator('#aeNavMore').click();
   await nav.locator('[data-nv-go='+name+']').click();
   await view.waitFor();
   if(name==='workshop'){
    await view.locator('#aeWorkshopDate').fill('2026-12-31');
    await view.locator('#aeWorkshopDate').blur();
    await view.locator('[data-ws-job]').first().waitFor();
   }
   if(name==='pricing'){
    await view.locator('[data-pr-target]').fill('35');
    await view.locator('[data-pr-result]').waitFor();
    assert.equal(await view.locator('[data-pr-target]').getAttribute('aria-invalid'),'false');
   }
   await inspect(name,view);
   if(name==='board'){
    assert.ok(await view.locator('.ob-card').count()>0);
    await view.locator('[data-board-filter=late]').click();
    await view.locator('[data-board-filter=late][aria-pressed=true]').waitFor();
    await view.locator('[data-board-filter=all]').click();
    await view.locator('#aeBoardSearch').fill('zzzsemresultados');
    await view.locator('.ob-card').first().waitFor({state:'hidden'});
    await inspect('empty',view);
    await view.locator('#aeBoardClear').click();
    await view.locator('.ob-card').first().waitFor();
   }
   if(name==='workshop'){
    const narrow=await view.locator('[data-ws-panel=materials]').isVisible();
    if(narrow)await view.locator('[data-ws-panel=materials]').click();
    await inspect('materials',view.locator('#aeWsMaterials'),false);
    assert.ok(await view.locator('[data-ws-material]').count()>0);
    if(narrow)await view.locator('[data-ws-panel=jobs]').click();
   }
   if(name==='supplies'){
    await view.locator('[data-sp-detail]').first().click();
    await view.locator('[data-sp-detail][aria-expanded=true]').first().waitFor();
    await inspect('material',view,false);
    await view.locator('[data-sp-detail]').first().click();
   }
   if(details[name]){
    const trigger=view.locator(details[name]).first();
    await trigger.click();
    const modal=view.locator('dialog[open]');
    await inspect(name+'-detail',modal);
    for(const tab of await modal.locator('[data-pg-tab],[data-cl-tab],[data-qt-tab],[data-sp-mode=full]').all()){
     await tab.click();
     await inspect(name+'-tab',modal,false);
    }
    if(name==='supplies'){
     // Todos os materiais abaixo do mínimo já têm compras a caminho.
     assert.ok(await modal.locator('.sp-review h4').isVisible());
     assert.equal(await modal.locator('[data-sp-check]').count(),0);
    }
    await p.keyboard.press('Escape');
    await modal.waitFor({state:'hidden'});
   }
  }
  assert.ok(await snapshot()===before,'Alteração inesperada das coleções de teste');
  assert.deepEqual(errors,[]);
  console.log('PASS',width,scale);
  await style.evaluate(e=>e.remove());
 }
 await context.close();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
 try{
  const widths=process.env.AE_TEST_WIDTHS?.split(',').map(Number)||[320,390,800,1440];
  for(const width of widths)await run(browser,width);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
