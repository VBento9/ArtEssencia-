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
   await goScreen('settings');const before=await data();
   await metrics('#settings .settings-hero p',13,1);
   await metrics('#settings #operatingModeBadgeV1420',13,1);
   await metrics('#settings .pricing-method-pill-v1748',13,1);
   await metrics('#settings #aprecoImportBadgeV1753',13,1);
   await metrics('#aprecoImportSummaryV1753 span',13,4);
   await metrics('#aprecoImportSummaryV1753 strong',18,4);
   await metrics('#settings .apreco-import-note-v1753',13,1);
   await metrics('#settings .apreco-import-card-v1753 .btn',14,3,true);
   assert.deepEqual(await p.locator('#aprecoImportSummaryV1753 strong').allTextContents(),['165','294','238','39']);
   assert.equal(await p.locator('#operatingModeTestBtnV1420').count(),1);
   assert.equal(await p.locator('#operatingModeBusinessBtnV1420').count(),1);
   await fit('settings');
   await goScreen('specialEditions');
   await metrics('#specialEditions .special-hero p',13,1);
   await metrics('#specialEditions .special-hero-actions > .btn',14,2,true);
   await metrics('#specialEditions > .btnrow:first-child > .btn',14,1,true);
   await metrics('#specialEditions .special-kpi span',13,4);
   await metrics('#specialEditions .special-kpi small',13,4);
   await metrics('#specialEditions .special-kpi strong',18,4);
   assert.equal(await p.locator('#specialEditions .special-kpi').count(),4);
   assert.equal(await p.locator('#specialEditionName').count(),1);
   await fit('specialEditions');
   // Back navigation only. No Cloud refresh, import, edit, publish, or PDF sharing.
   await p.locator('#specialEditions > .btnrow:first-child > .btn').click();
   await p.locator('#catalogDigital.active').waitFor();
   await goScreen('catalogs');
   await metrics('#catalogs .catalog-dashboard p',13,1);
   await metrics('#catalogs .catalog-document-card p',13,2);
   await metrics('#catalogs .catalog-actions-v1731 .btn',14,6);
   await fit('catalogs');
   assert.equal(await data(),before);
   console.log('PASS',width,'px: configuração, importação, edições especiais e descrição de PDFs');await context.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
