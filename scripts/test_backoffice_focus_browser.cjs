'use strict';
// Actual page, scripts and CSS in a clean Chromium context; every request is intercepted.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const longText='Registo fictício\n'+'FICTICIO-'.repeat(90)+'\nFim do registo';
const light='rgb(255, 220, 173)',dark='rgb(11, 114, 133)';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.AE_TEST_CHROMIUM?{executablePath:process.env.AE_TEST_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}: {})});
 try{
  for(const width of [1440,1024,800,650,390,320]){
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
   const focus=async(locator,expected)=>{
    await p.keyboard.press('Tab');await locator.focus();
    const f=await locator.evaluate(e=>{const s=getComputedStyle(e);return {active:document.activeElement===e,visible:e.matches(':focus-visible'),style:s.outlineStyle,width:s.outlineWidth,color:s.outlineColor}});
    assert.ok(f.active&&f.visible&&f.style==='solid'&&parseFloat(f.width)>=2,JSON.stringify({width,f}));
    if(expected)assert.equal(f.color,expected,JSON.stringify({width,f}));
    return f.color;
   };
   if(width>=651){
    const nav=p.locator('#nav button[data-page="dashboard"]');
    if(!await nav.isVisible())await p.locator('#aeTabletMenu').click();
    await focus(nav,light);
    const summary=p.locator('#nav details summary:visible').first();if(await summary.count())await focus(summary,light);
    await p.keyboard.press('Control+k');
    const input=p.locator('#aeModulePaletteInput');await input.waitFor();await focus(input,dark);
    const current=p.locator('#aeModulePaletteResults .is-current').first();await focus(current,light);
    await p.emulateMedia({forcedColors:'active'});const high=await focus(current);assert.notEqual(high,light);await p.emulateMedia({forcedColors:'none'});
    await p.keyboard.press('Escape');assert.equal(await input.isVisible(),false);
   }else{
    const modules=p.locator('.ae-ux-quickbar button').last();await focus(modules,dark);await p.keyboard.press('Enter');
    const panel=p.locator('dialog.ae-ux-module-panel');await panel.waitFor();await focus(panel.locator('input'),dark);
    await focus(panel.locator('button[aria-current="page"]'),light);
    await p.keyboard.press('Escape');assert.equal(await panel.isVisible(),false);
    assert.equal(await modules.evaluate(e=>document.activeElement===e),true);
   }
   for(const id of ['clientDetailDialog','clientCommunicationDialogV172','emailDetailDialogV177']){
    const d=p.locator('#'+id);await d.evaluate(e=>e.showModal());await focus(d.getByRole('button',{name:'Fechar',exact:true}),dark);await d.evaluate(e=>e.close());
   }
   for(const [screen,selector] of [['cloud','#cloudLog'],['backup','#backupPreview']]){
    await p.evaluate(({screen,selector,longText})=>{go(screen);document.querySelector(selector).textContent=longText},{screen,selector,longText});
    const el=p.locator(selector);await el.waitFor();
    const dimensions=await el.evaluate(e=>{const s=getComputedStyle(e);return {width:e.clientWidth,scroll:e.scrollWidth,whiteSpace:s.whiteSpace,wrap:s.overflowWrap,sectionOverflow:e.closest('.screen').scrollWidth-e.closest('.screen').clientWidth}});
    assert.ok(dimensions.width>0&&dimensions.scroll<=dimensions.width+2&&dimensions.sectionOverflow<=2&&dimensions.whiteSpace==='pre-wrap'&&dimensions.wrap==='anywhere',JSON.stringify({width,screen,dimensions}));
   }
   console.log('PASS',width,'px: foco, janelas, Cloud e Backup');await context.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
