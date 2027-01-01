'use strict';
// Compras e planeamento de reposição. Apenas dados fictícios e ficheiros locais.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..'));
const output=process.env.AE_TEST_SCREENSHOTS;
const origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
async function run(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
 await ctx.clock.setFixedTime(new Date('2026-12-29T12:00:00Z'));
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
  const loc=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!loc.startsWith(root+path.sep)||!fs.existsSync(loc)||!fs.statSync(loc).isFile())return r.abort();
  return r.fulfill({body:fs.readFileSync(loc),contentType:mime[path.extname(loc)]||'application/octet-stream'});
 });
 const p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(origin);
 await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
 await p.evaluate(()=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};queueOrderBusinessSyncV1757=()=>{};
  const wax='Cera vegetal de soja para velas em recipiente',wick='Pavio de algodão com suporte metálico';
  const supplier='Ateliê do Vale';
  db.stock=[{name:wax,unit:'g',qty:200,min:100,unitCost:.01,preferredSupplier:supplier},
   {name:wick,unit:'un',qty:4,min:5,unitCost:.2,preferredSupplier:supplier},
   {name:'Caixa de apresentação em cartão',unit:'un',qty:0,min:2,preferredSupplier:'Oficina da Serra'},
   {name:'Fita de algodão',unit:'cm',qty:500,min:100,unitCost:.02,preferredSupplier:'Oficina da Serra'}];
  db.products=[{code:'V01',name:'Vela de ensaio',price:10,cost:4,category:'Vela',productionType:'wax_container',laborMinutes:30}];
  db.productRecipes={V01:[{item:wax,qty:100},{item:wick,qty:1}]};
  db.clients=[{id:'CLI-A',name:'Cliente de ensaio'}];
  db.orders=[{id:'ENS-001',client:'Cliente de ensaio',clientId:'CLI-A',status:'Confirmada',source:'manual',paymentHistory:[],
   created:'2026-12-27',delivery:'2026-12-31',items:[{code:'V01',name:'Vela de ensaio',qty:3,price:10,cost:4}]}];
  db.purchases=[{id:'COMP-001',item:wax,qty:50,total:.50,baseUnit:'g',supplier,status:'ordered',
   date:'2026-12-28',expectedReceiptV1:'2026-12-31',cashId:null}];
  db.cash=[];db.productionRuns=[];db.stockMoves=[];db.quotes=[];
  go('purchases');
  document.getElementById('purchaseSupplier').value='Rascunho de ensaio';
 });
 p.on('dialog',async d=>{errors.push('Confirmação inesperada');await d.dismiss()});
 p.on('download',()=>errors.push('Transferência inesperada'));
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.clients,db.orders,db.purchases,db.cash,db.stock,db.stockMoves,
  db.products,db.productRecipes,db.productionRuns,localStorage.getItem(KEY)]));
 const before=await snapshot(),host=p.locator('#purchasePlannerV1');
 const toggle=p.locator('#aePurchasesToolbar [aria-controls="purchasePlannerV1"]');
 const controls=host.locator('.rp-controls'),search=controls.locator('input[type=search]');
 const filters=controls.locator('select'),incoming=controls.locator('input[type=checkbox]');
 const group=host.locator('.rp-supplier'),items=host.locator('.rp-item'),first=items.first();
 const field=first.locator('.rp-edit input'),cost=first.locator('.rp-cost'),total=host.locator('.rp-total');
 const reset=controls.locator('button');
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(view){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(()=>document.fonts.ready);
   const stats=await host.evaluate((root,state)=>{
    const $=s=>root.querySelector(s),box=e=>e.getBoundingClientRect();
    const bar=document.querySelector('.topbar'),bottom=document.querySelector('.sidebar');
    const top=bar&&['sticky','fixed'].includes(getComputedStyle(bar).position)?bar.offsetHeight+12:12;
    const floor=innerHeight-(bottom&&getComputedStyle(bottom).position==='fixed'?bottom.offsetHeight:0)-12;
    const area=state==='filtros'?root:$('.rp-supplier');
    window.scrollBy(0,state==='simulacao'?box(area).bottom-floor:box(area).top-top);
    const frame=box(root),visible=[...root.querySelectorAll('*')].filter(e=>
     !e.closest('details:not([open]) > :not(summary)')&&box(e).width&&box(e).height);
    const controls=visible.filter(e=>e.matches('button,input,select,summary')).map(e=>
     e.matches('input[type=checkbox]')?e.labels[0]||e:e);
    controls.push(document.querySelector('#aePurchasesToolbar [aria-controls="purchasePlannerV1"]'));
    const bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('input,select')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    const height=s=>$(s)?.offsetHeight,font=s=>parseFloat(getComputedStyle($(s)).fontSize);
    return {width:root.clientWidth,height:root.scrollHeight,heading:height('.rp-heading'),filters:height('.rp-controls'),
     rule:height('.rp-rule'),hint:height('.rp-hint'),total:height('.rp-total'),supplier:height('.rp-supplier'),
     item:height('.rp-item'),balances:height('.rp-balances'),receipts:height('.rp-receipts'),edit:height('.rp-edit'),
     editWidth:$('.rp-edit').clientWidth,fieldWidth:$('.rp-edit input').clientWidth,
     articleFont:font('.rp-info strong'),balanceFont:font('.rp-balances b'),fieldFont:font('.rp-edit input'),
     min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(root.scrollWidth-root.clientWidth,-frame.left,frame.right-innerWidth),
     issues:bad.map(e=>e.id||e.className||e.tagName)};
   },view);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    for(const font of [stats.fieldFont,stats.balanceFont,stats.articleFont])assert.ok(font>=16*scale/100,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);
   }
  }
  await toggle.click();await host.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.equal(await group.count(),2);assert.equal(await items.count(),3);
  assert.match(await total.innerText(),/4,30/);
  assert.equal(await field.inputValue(),'250');
  assert.deepEqual((await first.locator('.rp-balances b').allTextContents()).map(s=>s.replace(/\s/g,'')),['200g','300g','0g','50g']);
  assert.match(await cost.innerText(),/2,50/);
  assert.match(await first.locator('.rp-receipts').textContent(),/ENS-001/);
  assert.doesNotMatch(await host.innerText(),/Cliente de ensaio/);
  await check('filtros');
  await filters.nth(1).selectOption('all');assert.equal(await items.count(),4);
  await filters.nth(1).selectOption('plan');
  await search.fill('ATELIE');assert.equal(await group.count(),1);
  await search.fill('');assert.equal(await group.count(),2);
  await filters.first().selectOption({label:'Ateliê do Vale'});
  assert.equal(await group.count(),1);assert.equal(await items.count(),2);
  assert.match(await group.locator('h4').innerText(),/Ateliê do Vale/);
  await check('fornecedor');
  const units=items.nth(1).locator('.rp-edit input');
  await units.fill('1,1');assert.equal(await units.getAttribute('aria-invalid'),'true');
  await reset.click();assert.equal(await units.inputValue(),'9');
  await incoming.uncheck();assert.equal(await field.inputValue(),'300');
  await filters.nth(2).selectOption('orders');assert.equal(await field.inputValue(),'100');
  await incoming.check();assert.equal(await field.inputValue(),'50');
  await filters.nth(2).selectOption('minimum');
  await filters.nth(1).selectOption('deadline');assert.equal(await items.count(),1);
  assert.equal(await field.inputValue(),'250');
  await field.fill('125,5');assert.equal(await field.getAttribute('aria-invalid'),'false');
  assert.match(await cost.innerText(),/1,26/);assert.match(await total.innerText(),/1,26/);
  assert.match(await first.locator('.rp-after').innerText(),/75,5/);
  await check('simulacao');
  await search.fill('Cera');assert.equal(await field.inputValue(),'125,5');
  await reset.click();assert.equal(await field.inputValue(),'250');
  await toggle.click();await host.waitFor({state:'hidden'});
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await p.locator('#purchaseSupplier').inputValue(),'Rascunho de ensaio');
  assert.ok(await snapshot()===before,'Coleções ou armazenamento alterados');
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 24 estados, pesquisa, fornecedor, prazos, compromissos e simulação sem alterar compras, stock ou rascunho');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
