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
   const measure=async(locator,minimum=14)=>{
    await locator.waitFor();
    const m=await locator.evaluate(e=>{const s=getComputedStyle(e);return {size:parseFloat(s.fontSize),height:e.getBoundingClientRect().height,overflow:e.scrollWidth-e.clientWidth}});
    assert.ok(m.size>=minimum&&m.height>=43.99&&m.overflow<=2,JSON.stringify({width,m,text:await locator.innerText()}));
   };
   const go=async screen=>{await p.evaluate(screen=>go(screen),screen);await p.locator('#'+screen+'.active').waitFor()};
   const data=()=>p.evaluate(()=>JSON.stringify(db));
   const fit=async screen=>assert.ok(await p.locator('#'+screen).evaluate(e=>e.scrollWidth<=e.clientWidth+2),'Overflow '+screen+' '+width);
   await go('dashboard');
   const shortcuts=p.locator('#dashboard .dashboard-actions .dashboard-action');
   assert.equal(await shortcuts.count(),10);
   for(const action of await shortcuts.all()){
    const m=await action.evaluate(e=>({h:e.clientHeight,w:e.clientWidth,scroll:e.scrollWidth,title:parseFloat(getComputedStyle(e.querySelector('b')).fontSize),note:parseFloat(getComputedStyle(e.querySelector('small')).fontSize)}));
    assert.ok(m.h>=44&&m.w>0&&m.scroll<=m.w+2&&m.title>=14&&m.note>=13,JSON.stringify({width,m}));
   }
   await fit('dashboard');
   for(const [screen,toolbar,form,back] of [['purchases','#aePurchasesToolbar','.purchase-form-card','Ver histórico'],['clients','#aeClientsToolbar','.clients-form-card','Ver clientes']]){
    await go(screen);const before=await data(),bar=p.locator(toolbar);
    for(const button of await bar.locator('button').all())await measure(button);
    const open=bar.getByRole('button',{name:'Abrir formulário',exact:true});
    if(await p.locator(form).isVisible())await bar.getByRole('button',{name:back,exact:true}).click();
    await open.click();assert.equal(await open.getAttribute('aria-expanded'),'true');assert.equal(await p.locator(form).isVisible(),true);
    await bar.getByRole('button',{name:back,exact:true}).click();assert.equal(await p.locator(form).isVisible(),false);assert.equal(await data(),before);
    await fit(screen);
   }
   await go('clients');await measure(p.locator('#aeOpenClientList'));await go('products');
   await measure(p.locator('#aeOpenProductGrid'));await measure(p.locator('.ae-bulk-trigger'));
   await fit('products');
   await go('orders');await measure(p.locator('#ordersFlow .orders-flow-clear'));
   const before=await data();await p.locator('#ordersFlow .orders-flow-step').first().click();
   assert.notEqual(await p.locator('#orderFilter').inputValue(),'');
   await p.locator('#ordersFlow .orders-flow-clear').click();assert.equal(await p.locator('#orderFilter').inputValue(),'');assert.equal(await data(),before);await fit('orders');
   await go('email');const email=p.locator('#emailComposeToggleV1715');await measure(email);
   const body=p.locator('#emailComposeBodyV1715');if(await body.isVisible())await email.click();await email.click();assert.equal(await body.isVisible(),true);await email.click();assert.equal(await body.isVisible(),false);await fit('email');
   for(const [screen,selector] of [['sale','.sale-totalbox-v1727'],['quotes','.quotes-totalbox-v1730']]){
    await go(screen);const totals=p.locator('#'+screen+' '+selector);await totals.waitFor();
    const prior=await data();
    const metrics=await totals.evaluate(e=>{
     const rows=[...e.querySelectorAll('.mini')];return rows.map(r=>{const v=r.querySelector('strong'),label=r.querySelector('span'),original=v.textContent;
      v.textContent='123 456,78 €';const m={label:parseFloat(getComputedStyle(label).fontSize),value:parseFloat(getComputedStyle(v).fontSize),numeric:getComputedStyle(v).fontVariantNumeric,overflow:r.scrollWidth-r.clientWidth};v.textContent=original;return m;});
    });
    assert.ok(metrics.length>=4&&metrics.every(x=>x.label>=13&&x.value>=16&&x.numeric.includes('tabular-nums')&&x.overflow<=2),JSON.stringify({width,screen,metrics}));
    assert.equal(await data(),prior);await fit(screen);
   }
   console.log('PASS',width,'px: atalhos operacionais, abrir/fechar e resumos de venda e orçamento');await context.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
