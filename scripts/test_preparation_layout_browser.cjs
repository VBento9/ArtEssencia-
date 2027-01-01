'use strict';
// Preparar e embalar em Produção e na ficha de encomenda. Apenas dados fictícios e ficheiros locais.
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
  db.products=[{code:'V01',name:candle,price:10,cost:4,category:'Vela',laborMinutes:30,productionType:'wax_mold'},
   {code:'V02',name:'Vela em copo',price:8,cost:3,category:'Vela',laborMinutes:30,productionType:'wax_container'}];
  db.clients=[{id:'F-1',name:'Cliente de ensaio'},{id:'F-2',name:'Cliente de teste'}];
  db.orders=[{id:'ENS-001',client:'Cliente de ensaio',clientId:'F-1',status:'Confirmada',source:'manual',paymentHistory:[],
   created:'2026-12-27',delivery:'2026-12-29',deliveryTime:'10:30',box:'Caixa de oferta',boxes:1,notes:'Juntar um cartão com a mensagem de aniversário.',
   items:[{code:'V01',name:candle,qty:2,price:10,cost:4,
    directSaleOptionsV19158:{colors:['Verde sálvia','Marfim'],colorLabels:['Base','Pétalas'],fragrance:'Lavanda'}}]},
   {id:'ENS-002',client:'Cliente de teste',clientId:'F-2',status:'Pronta',source:'manual',paymentHistory:[],
    created:'2026-12-28',delivery:'2026-12-29',deliveryTime:'15:00',
    items:[{code:'V02',name:'Vela em copo',qty:1,price:8,cost:3,fragrance:'Flor de laranjeira'}]}];
  db.stock=[{name:'Cera de soja',qty:1000,unit:'g',unitCost:.02},{name:'Pavio de algodão',qty:30,unit:'un',unitCost:.2}];
  db.productRecipes={V01:[{item:'Cera de soja',qty:80},{item:'Pavio de algodão',qty:1}]};
  db.productionRuns=[];db.packaging=[{name:'Caixa de oferta',cost:1}];db.cash=[];
 });
 p.on('download',()=>errors.push('Transferência inesperada'));
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.products,db.stock,db.clients,db.productionRuns,db.packaging,db.cash]));
 const before=await snapshot(),daily=p.locator('#preparationPackV1'),detail=p.locator('#orderDetail .pp-detail');
 const order=daily.locator('.pp-order[data-order-id="ENS-001"]'),line=order.locator('label.pp-line').first();
 const button=p.locator('#ppOpenV1');
 async function labels(area,n){
  for(const kind of ['labels','wicks']){
   const action=area.locator('[data-pp-pdf='+kind+']');
   assert.ok(await action.isVisible()&&await action.isEnabled());
   assert.ok((await action.textContent()).endsWith('· '+n));
  }
 }
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(panel,view,anchor=panel,jump){
   const key=view+'-'+width+'-'+scale;
   await anchor.evaluate((el,state)=>{
    if(state==='ficha')el.scrollIntoView({block:'start'});
    else{
     const bar=document.querySelector('.topbar');
     const top=bar&&['sticky','fixed'].includes(getComputedStyle(bar).position)?bar.offsetHeight+12:12;
     window.scrollBy(0,el.getBoundingClientRect().top-top);
    }
   },view);
   const stats=await panel.evaluate(host=>{
    const box=e=>e.getBoundingClientRect(),frame=box(host);
    // O Chromium pode devolver dimensões de descendentes num <details> fechado.
    const visible=[...host.querySelectorAll('*')].filter(e=>
     !e.closest('.pp-order:not([open]) .pp-rows')&&box(e).width&&box(e).height);
    const bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('select,input')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    const controls=visible.filter(e=>e.matches('button,select,summary,label.pp-line'));
    if(host.id==='preparationPackV1')controls.push(document.getElementById('ppOpenV1'));
    const height=selector=>visible.find(e=>e.matches(selector))?.offsetHeight;
    const font=selector=>parseFloat(getComputedStyle(host.querySelector(selector)).fontSize);
    return {width:host.clientWidth,height:host.scrollHeight,summary:height('.pp-summary'),order:height('.pp-order summary'),
     line:height('label.pp-line'),labels:height('.pp-order .pp-output')||height('.pp-output'),
     actions:height('.pp-order .pp-actions')||height('.pp-actions'),
     noteFont:font('.pp-note'),buttonFont:font('[data-pp-pdf=labels]'),
     min:Math.min(...controls.map(e=>Math.min(box(e).height,box(e).width))),
     overflow:Math.max(host.scrollWidth-host.clientWidth,-frame.left,frame.right-innerWidth),
     issues:bad.map(e=>e.className||e.tagName)};
   });
   console.log(key,JSON.stringify({...stats,...jump}));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    if(view==='resumo')assert.ok(jump.gap>=0&&jump.h3Top<900,key);
    assert.ok(stats.noteFont>=13*scale/100&&stats.buttonFont>=13*scale/100,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);
   }
  }
  await p.evaluate(()=>go('production'));
  await button.click();
  await order.waitFor();
  await p.evaluate(()=>document.fonts.ready);
  // Medir o salto original antes de ajustar o enquadramento das capturas.
  const jump=await daily.locator('h3').evaluate(title=>{
   const bar=document.querySelector('.topbar'),position=getComputedStyle(bar).position;
   const frame=bar.getBoundingClientRect(),floating=['sticky','fixed'].includes(position);
   const h3Top=title.getBoundingClientRect().top,barBottom=floating?Math.max(0,frame.bottom):0;
   return {h3Top,barPosition:position,barHeight:floating?frame.height:0,barBottom,gap:h3Top-barBottom};
  });
  assert.deepEqual(await daily.locator('.pp-summary strong').allTextContents(),['2','2','0','1']);
  assert.equal(await daily.locator('.pp-order').count(),2);
  assert.match(await daily.locator('.pp-order').last().innerText(),/Pronta/);
  if(!process.env.AE_TEST_BASELINE)assert.equal(await daily.locator('.pp-progress').last().innerText(),'0 / 1 conferido');
  const dayLabels=daily.locator(':scope > div > .pp-output');
  await labels(dayLabels,3);
  assert.equal(await daily.locator('.pp-order[open]').count(),0);
  await check(daily,'resumo',daily,jump);
  await order.locator('summary').click();
  assert.match(await order.locator('.pp-sync').innerText(),/Vistos temporários/);
  const product=await line.textContent();
  for(const fragment of ['pétalas de flores','Verde sálvia','Marfim','Lavanda'])assert.ok(product.includes(fragment));
  assert.equal(await order.locator('label.pp-line').count(),3);
  assert.ok(!await line.locator('input').isChecked());
  await line.click();
  assert.ok(await line.locator('input').isChecked());
  assert.equal(await order.locator('.pp-progress').innerText(),'1 / 3 conferidos');
  await check(daily,'conferir',order);
  const area=order.locator('.pp-output'),format=area.locator('select');
  await labels(area,2);
  assert.equal(await format.inputValue(),'50');
  await format.selectOption('52');assert.equal(await format.inputValue(),'52');
  await check(daily,'etiquetas',area);
  await p.evaluate(()=>{go('orders');showOrder('ENS-001')});
  await detail.locator(':scope > summary').click();
  const first=detail.locator('label.pp-line').first();
  await first.waitFor();
  assert.ok(await first.locator('input').isChecked());
  assert.equal(await detail.locator('select').inputValue(),'52');
  await labels(detail,2);
  await check(detail,'ficha');
  await first.click();assert.ok(!await first.locator('input').isChecked());
  assert.equal(await detail.locator('.pp-progress').innerText(),'0 / 3 conferidos');
  await detail.locator('select').selectOption('50');
  await p.evaluate(()=>document.getElementById('orderDialog').close());
  assert.equal(await snapshot(),before);
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 32 estados, duas encomendas, personalização, vistos temporários e formatos de etiqueta sem gravar ou gerar PDF');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
