'use strict';
// Actual page, scripts and CSS in a clean Chromium context; every request is intercepted.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.AE_TEST_CHROMIUM?{executablePath:process.env.AE_TEST_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 try{
  for(const width of [1440,800,390,320]){
   const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
    const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
    return r.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
   });
   const p=await context.newPage();
   await p.goto(origin);await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar'));
   await p.evaluate(()=>{document.getElementById('authGateV1880')?.remove();finishAppUnlockV19135();scheduleCloudPushV1860=()=>{};go('dashboard')});
   const goScreen=async screen=>{await p.evaluate(screen=>go(screen),screen);await p.locator('#'+screen+'.active').waitFor()};
   const data=()=>p.evaluate(()=>JSON.stringify(db));
   const metrics=async (selector,minimum,count,action=false)=>{
    const nodes=p.locator(selector+':visible');
    assert.ok(await nodes.count()>=count,selector+' '+width);
    const sizes=await nodes.evaluateAll(es=>es.map(e=>({font:parseFloat(getComputedStyle(e).fontSize),
      height:e.getBoundingClientRect().height,overflow:e.scrollWidth-e.clientWidth,text:e.textContent.trim()})));
    assert.ok(sizes.every(x=>x.font>=minimum&&x.overflow<=2&&(!action||x.height>=43.99)),JSON.stringify({width,selector,sizes}));
   };
   const fit=async screen=>assert.ok(await p.locator('#'+screen).evaluate(e=>e.scrollWidth<=e.clientWidth+2),'Overflow '+screen+' '+width);
   await goScreen('delivery');
   const before=await data();
   const delivery=p.locator('#delivery');
   for(const id of ['setPickupEnabled','setLocalFee','setPostalPrefixes','setLeadDays'])assert.equal(await delivery.locator('#'+id).isDisabled(),true);
   await metrics('#delivery .delivery-v33-card > p.soft-note',13,2);
   await metrics('#delivery .delivery-v33-card > small',13,2);
   await metrics('#delivery .delivery-estimate-row > strong',14,6);
   await metrics('#delivery .delivery-estimate-row .delivery-estimate-result',13,6);
   // Deterministic isolated closed date fixture; no real dates or underlying settings changed.
   await p.evaluate(()=>{deliveryClosureIsClosed=iso=>iso.endsWith('-01');renderDeliveryClosurePicker()});
   const quick=p.locator('#deliveryQuickClosureBox');
   assert.equal(await quick.locator('.delivery-quickclose-day.closed').count(),1);
   const closed=await quick.locator('.delivery-quickclose-day.closed').evaluate(e=>{
    const ps=getComputedStyle(e,'::after');return {size:parseFloat(ps.fontSize),whiteSpace:ps.whiteSpace,content:ps.content,overflow:e.scrollWidth-e.clientWidth};
   });
   assert.ok(closed.size>=11&&closed.whiteSpace==='normal'&&closed.content.includes('Fechado')&&closed.overflow<=2,JSON.stringify({width,closed}));
   await metrics('#delivery .delivery-quickclose-head strong',14,1);
   await metrics('#delivery .delivery-quickclose small',13,3);
   await metrics('#delivery .delivery-quickclose-week span',13,7);
   await metrics('#delivery .delivery-quickclose-nav .btn',14,2,true);
   await metrics('#delivery .delivery-quickclose-actions .btn',14,3,true);
   const daySizes=await quick.locator('.delivery-quickclose-day:not(.empty)').evaluateAll(es=>es.map(e=>({font:parseFloat(getComputedStyle(e).fontSize),height:e.getBoundingClientRect().height,width:e.getBoundingClientRect().width,overflow:e.scrollWidth-e.clientWidth})));
   assert.ok(daySizes.length>=28&&daySizes.every(x=>x.font>=14&&x.height>=43.99&&x.width>=24&&x.overflow<=2),JSON.stringify({width,daySizes}));
   assert.equal(await quick.locator('.delivery-quickclose-days').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(/\s+/).length),7);
   await quick.locator('.delivery-quickclose-day:not(.empty):not(.closed)').first().click();
   assert.equal(await quick.locator('.delivery-quickclose-chip').count(),1);
   await quick.locator('.delivery-quickclose-nav .btn').last().click();
   assert.equal(await quick.locator('.delivery-quickclose-chip').count(),1);
   await quick.getByRole('button',{name:'Limpar seleção',exact:true}).click();
   assert.equal(await quick.locator('.delivery-quickclose-chip').count(),0);
   assert.equal(await data(),before);await fit('delivery');
   // Only open and close expandable documentation; never run operations.
   await goScreen('products');
   const adv=p.locator('#productAdvancedToolsV1854');
   await metrics('#productAdvancedToolsV1854 > summary small',13,1);
   await metrics('#productAdvancedToolsV1854 > summary strong',14,1);
   await adv.locator('summary').click();assert.equal(await adv.evaluate(e=>e.open),true);
   await adv.locator('summary').click();assert.equal(await adv.evaluate(e=>e.open),false);
   await fit('products');
   await goScreen('legal');await metrics('#legal .legal-section-head-v1286 .badge',13,3);await fit('legal');
   await goScreen('quantityPricing');await metrics('#quantityPricing .quantity-pricing-hero-v1750 small',13,1);await fit('quantityPricing');
   await goScreen('costs');await metrics('#costs #recipeSaveStateV143 small',13,1);await fit('costs');
   await goScreen('cloud');await metrics('#cloud #pushStatusV12625',13,1);await fit('cloud');
   await goScreen('catalogDigital');
   await metrics('#catalogDigital .catalog-center-section-head-v1733 .badge',13,2);
   await fit('catalogDigital');
   assert.equal(await data(),before);
   console.log('PASS',width,'px: avisos, estimativas, calendário de encerramento, seleção e estados');await context.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
