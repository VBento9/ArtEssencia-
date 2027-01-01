'use strict';
// Produção por produto, materiais e verificação de stock. Apenas dados fictícios e ficheiros locais.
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
  const candle='Vela de cera de soja com pétalas de flores e inscrição personalizada';
  const products=[
   ['V01',candle,'wax_mold',48,83,74,63],
   ['V02','Vela com tampa em cortiça','wax_container',24,80,74,66],
   ['V03','Vela para lembrança de casamento em copo de vidro âmbar','wax_container',72,85,76,63],
   ['V04','Coração com flores secas','wax_mold',36,79,73,62],
   ['V05','Saqueta de algodão com fita de cetim','other']];
  db.products=products.map(([code,name,productionType,cureHours,prepTemp,mixTemp,pourTemp])=>({code,name,price:8,cost:3,
    category:productionType==='other'?'Embalagem':'Vela',manufactured:productionType!=='other',laborMinutes:30,
    productionType,cureHours,prepTemp,mixTemp,pourTemp}));
  const stock=[['Cera vegetal de soja para velas em moldes de silicone','g',2985.35],['Pavio de algodão entrançado com suporte metálico','un',87],
   ['Fragrância de lavanda e flor de laranjeira','ml',1300.75],['Corante verde sálvia','g',43.85],['Flores secas para decoração','g',150.41],
   ['Cera de soja para recipientes','g',14634.25],['Copo de vidro âmbar com tampa de cortiça','un',20],['Etiqueta de segurança','un',420]];
  db.stock=stock.map(([name,unit,qty])=>({name,unit,qty,unitCost:.02}));
  const recipe=lines=>lines.map(([i,qty])=>({item:stock[i][0],qty}));
  db.productRecipes={V01:recipe([[0,205.56],[1,1],[2,14.53],[3,.22],[4,2.4],[7,1]]),
   V02:recipe([[5,188.52],[1,1],[2,16.76],[6,1],[7,1]]),V03:recipe([[5,95.54],[2,7.22],[1,1],[6,1],[7,1]]),
   V04:recipe([[0,31.28],[2,2.1],[4,1.5],[1,1],[7,1]])};
  db.clients=[{id:'F-1',name:'Cliente de ensaio'}];
  db.orders=[[21,10,8,7,5],[30,4,0,1,1],[77,0,0,0,0]].map((quantities,i)=>({
    id:'ENS-00'+(i+1),client:'Cliente de ensaio',clientId:'F-1',status:i===1?'Em produção':'Confirmada',source:'manual',paymentHistory:[],
    created:'2026-12-27',delivery:i===2?'2026-12-28':'2026-12-29',deliveryTime:'10:30',
    items:db.products.map(({code,name},j)=>({code,name,qty:quantities[j],price:8,cost:3})).filter(l=>l.qty)}));
  db.productionRuns=[];db.packaging=[];db.cash=[];
  go('production');
 });
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.products,db.productRecipes,db.stock,db.clients,db.productionRuns,db.packaging,db.cash]));
 const before=await snapshot(),tabs=p.locator('#aeProductionTabs button');
 const ids=['productionOrders','productionProducts','productionRecipe','productionStockCheck','productionPackaging','productionHistory'];
 const views=['','produtos','materiais','stock'];
 assert.equal(await tabs.count(),ids.length);
 async function openTab(i){
  const button=tabs.nth(i),panel=p.locator('#'+ids[i]);
  await button.click();
  await panel.waitFor();
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  assert.equal(await p.locator('#aeProductionTabs button[aria-pressed=true]').count(),1);
  assert.equal(await p.locator('#production .production-section-v1729:visible').count(),1);
  return panel;
 }
 // A encomenda anterior reserva 77 unidades de V01. A seleção atual
 // não faz parte dessa reserva. Conferir os oito materiais, incluindo os esgotados.
 const balances=[[15828.12,0],[77,10],[1118.81,181.94],[16.94,26.91],[184.8,0],[0,14634.25],[0,20],[77,343]];
 // Comparar valores e unidades independentemente da redação e dos espaços de milhar.
 const values=text=>(text.replace(/(\d)\s+(?=\d{3}\b)/g,'$1').match(/\d+(?:,\d+)?/g)||[]).map(n=>Number(n.replace(',','.')));
 const names=await p.evaluate(()=>({products:db.products.map(x=>x.name),stock:db.stock.map(x=>x.name),units:db.stock.map(x=>x.unit)}));
 const quantities=[51,14,8,8,6],needs=[10733.80,81,1050.23,11.22,134.40,3403.60,22,81];
 async function verify(panel,i){
  const rows=await panel.locator(i===3?'.prod-stock-line':'.prod-line').evaluateAll(lines=>lines.map(line=>({
   text:line.innerText.replace(/\s+/g,' '),qty:line.querySelector(':scope > strong')?.innerText,
   profile:line.querySelector('.prod-tech-v130')?.innerText,
   missing:line.classList.contains('prod-stock-missing'),badge:line.querySelector('.badge')?.className
  })));
  const expected=i===1?names.products:names.stock;
  assert.equal(rows.length,expected.length);
  for(const [j,name] of expected.entries()){
   const row=rows.find(x=>x.text.includes(name));assert.ok(row,name);
   if(i===1){
    assert.deepEqual(values(row.qty),[quantities[j]],name);
    if(j===0)assert.deepEqual(values(row.profile),[48,83,74,63],name);
   }else{
    assert.ok(row.text.includes(names.units[j]),name);
    if(i===2)assert.deepEqual(values(row.qty),[needs[j]],name);
    else{
     const amounts=values(row.text);
     assert.equal(amounts.length,3,name);
     const [required,committed,available]=amounts;
     assert.equal(required,needs[j],name);
     assert.ok(committed>=0&&available>=0,name);
     assert.deepEqual([committed,available],balances[j],name);
     const missing=available<required;
     assert.equal(row.missing,missing,name);
     assert.ok(row.badge.split(' ').includes(missing?'bad':'ok'),name);
    }
   }
  }
  if(i===2)assert.deepEqual(values(await panel.locator('.prod-recipe-head').innerText()),[4]);
  if(i===3){
   const count=rows.filter(row=>row.missing).length;
   assert.equal(count,5);
   assert.deepEqual(values(await p.locator('#productionSummary .prod-kpi-alert strong').textContent()),[count]);
  }
 }
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  for(let i=0;i<ids.length;i++){
   const panel=await openTab(i);
   if(!views[i])continue;
   await p.evaluate(()=>document.fonts.ready);
   await verify(panel,i);
   const key=views[i]+'-'+width+'-'+scale;
   const stats=await panel.evaluate(host=>{
    const bar=document.querySelector('.topbar'),nav=document.querySelector('#aeProductionTabs');
    const top=bar&&['sticky','fixed'].includes(getComputedStyle(bar).position)?bar.offsetHeight+12:12;
    window.scrollBy(0,nav.getBoundingClientRect().top-top);
    const box=e=>e.getBoundingClientRect(),buttons=[...nav.querySelectorAll('button')];
    const issues=[];
    let overflow=document.documentElement.scrollWidth-innerWidth;
    for(const root of [nav,host]){
     const frame=box(root);
     overflow=Math.max(0,overflow,root.scrollWidth-root.clientWidth,-frame.left,frame.right-innerWidth);
     for(const e of root.querySelectorAll('*')){
      const r=box(e);
      if(!r.width||!r.height)continue;
      if(r.left<frame.left-1||r.right>frame.right+1||e.clientWidth&&e.scrollWidth>e.clientWidth+1)
       issues.push(e.className||e.tagName);
     }
    }
    const split=[...host.querySelectorAll('.prod-line > strong,.prod-stock-line small b,.prod-stock-line small strong')]
     .filter(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length>1});
    return {width:host.clientWidth,height:host.scrollHeight,nav:nav.offsetHeight,split:split.length,
     rows:new Set(buttons.map(b=>b.offsetTop)).size,min:Math.min(...buttons.map(b=>Math.min(box(b).width,box(b).height))),
     overflow,issues};
   });
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    assert.ok(stats.rows<=3,key);assert.equal(stats.split,0,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);
   }
  }
  assert.equal(await snapshot(),before);
  await sheet.evaluate(e=>e.remove());
 }
 // Um dia sem produção não deve conservar os valores do dia consultado.
 await p.locator('#prodDate').fill('2026-12-30');
 for(const i of [1,2,3]){
  const panel=await openTab(i);
  assert.ok(await panel.locator('.empty').isVisible());
  assert.equal(await panel.locator('.prod-line,.prod-stock-line,.prod-recipe-head').count(),0);
 }
 assert.equal(await snapshot(),before);
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 24 estados, seis separadores, quatro produtos de fabrico, oito materiais, disponibilidades, faltas e dia sem produção');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
