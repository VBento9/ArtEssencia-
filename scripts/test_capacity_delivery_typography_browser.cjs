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
   await p.evaluate(()=>go('catalogDigital'));
   const calendar=p.locator('#shopCapacityAgenda .capacity-calendar');await calendar.waitFor();
   const kpis=p.locator('.delivery-calendar-pro .capacity-kpi-card span');
   assert.ok(await kpis.count()>=4);
   for(const selector of ['.capacity-weekdays b','.capacity-count','.capacity-state','.capacity-remaining']){
    const nodes=calendar.locator(selector);assert.ok(await nodes.count()>0,selector);
    const sizes=await nodes.evaluateAll(es=>es.map(e=>({font:parseFloat(getComputedStyle(e).fontSize),overflow:e.scrollWidth-e.clientWidth})));
    assert.ok(sizes.every(x=>x.font>=13&&x.overflow<=2),JSON.stringify({width,selector,sizes}));
   }
   const grid=await calendar.evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth,columns:getComputedStyle(e.querySelector('.capacity-days')).gridTemplateColumns.split(/\s+/).length,section:e.closest('.screen').scrollWidth-e.closest('.screen').clientWidth}));
   assert.equal(grid.columns,7);assert.ok(grid.section<=2);if(width<=390)assert.ok(grid.scroll>grid.client);
   // Open a day without saving or changing the agenda.
   const before=await p.evaluate(()=>JSON.stringify(db));
   await calendar.locator('.capacity-day-pro').first().click();await p.locator('.capacity-overlay').waitFor();
   assert.ok(await p.locator('.capacity-modal').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
   await p.locator('.capacity-modal').getByRole('button',{name:'Fechar',exact:true}).click();
   assert.equal(await p.locator('.capacity-overlay').count(),0);
   assert.equal(await p.evaluate(()=>JSON.stringify(db)),before);
   await p.evaluate(()=>go('delivery'));
   const delivery=p.locator('#delivery .delivery-v33');await delivery.waitFor();
   for(const id of ['setPickupEnabled','setLocalFee','setPostalPrefixes','setLeadDays'])assert.equal(await delivery.locator('#'+id).isDisabled(),true);
   const sizes=await delivery.locator('.delivery-v33-cardhead strong,.delivery-v33-fields .field label').evaluateAll(es=>es.filter(e=>e.getBoundingClientRect().width>0).map(e=>parseFloat(getComputedStyle(e).fontSize)));
   assert.ok(sizes.length>10&&sizes.every(n=>n>=14),JSON.stringify({width,sizes}));
   assert.ok(await p.locator('#delivery').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
   await p.evaluate(()=>go('homepage'));
   for(const id of ['homeEditorialEnabledV184','homeCatalogNoticeEnabledV1904','homeCatalogInstallNoteEnabledV1904']){
    const check=p.locator('#'+id);await check.waitFor();
    const m=await check.evaluate(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height,overflow:e.closest('label').scrollWidth-e.closest('label').clientWidth,checked:e.checked}));
    assert.ok(m.width>=18&&m.width<=24&&m.height>=18&&m.height<=24&&m.overflow<=2,JSON.stringify({width,id,m}));
    // Do not invoke change handlers. Check state and accessibility of original control.
    assert.equal(await check.isChecked(),m.checked);
   }
   assert.ok(await p.locator('#homepage').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
   console.log('PASS',width,'px: capacidade, entrega e opções da Homepage');await context.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
