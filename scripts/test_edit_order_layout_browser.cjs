'use strict';
// Edição de encomendas existentes. Apenas dados fictícios e ficheiros locais.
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
  db.orders=[{id:'ENSAIO-01',client:'Cliente de ensaio',clientId:'F-1',status:'Pedido',source:'manual',paid:6,discountTotal:2,
   created:'2026-12-29',delivery:'2027-01-05',payment:'Dinheiro',paymentHistory:[{amount:6,method:'Dinheiro'}],notes:'Nota de teste',
   items:[{code:'V01',name:'Vela em lata',qty:2,price:10,cost:4}]}];
  db.clients=[{id:'F-1',name:'Cliente de ensaio'}];
  db.products=[{code:'V01',name:'Vela em lata',price:10,cost:4,category:'Vela'},
   {code:'V02',name:'Vela com flores de cera e inscrição personalizada',price:7,cost:2,category:'Vela',
    personalizationV1773:{colors:{max:2,labels:['Base','Detalhes'],palette:[{name:'Azul'},{name:'Branco'}]},
    fragrance:{enabled:true,required:false,options:['Lavanda']}}},
   ...['Vela em copo','Vela de flores','Vela decorativa','Vela pequena','Vela em caixa','Vela com tampa'].map((name,i)=>({code:'V1'+i,name,price:6+i,cost:3,category:'Vela'}))];
  db.productionRuns=[];db.packaging=[{name:'Caixa',cost:1}];
  go('orders');showOrder('ENSAIO-01');
 });
 p.on('dialog',q=>q.accept());
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.products,db.clients,db.productionRuns,db.packaging,db.cash]));
 const before=await snapshot(),add=p.locator('.ae-order-add-dialog-v19160'),edit=p.locator('.ae-order-price-dialog-v19168');
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(d,view){
   const key=view+'-'+width+'-'+scale;
   const stats=await d.evaluate((dlg,state)=>{
    const $=s=>dlg.querySelector(s),box=e=>e.getBoundingClientRect();
    const body=$('.ae-order-add-body-v19160'),results=$('.ae-order-add-results-v19160');
    if(body)body.scrollTop=state==='pesquisa'?0:body.scrollHeight;
    if(results)results.scrollTop=0;
    dlg.scrollTop=state==='aviso'?dlg.scrollHeight:0;
    const elements=[...dlg.querySelectorAll('button,input:not([type=checkbox]),textarea,select,.ae-order-price-ack-v19168,article,form,div,p,label,header,strong,small,h2,h3,span')].filter(e=>e.getClientRects().length);
    const bad=elements.filter(e=>box(e).left<box(dlg).left-1||box(e).right>box(dlg).right+1||
     (!e.matches('select,input,textarea')&&e.scrollWidth>e.clientWidth+1&&e.clientWidth));
    const sizes=elements.filter(e=>e.matches('button,input,textarea,select,.ae-order-price-ack-v19168')).map(e=>box(e).height);
    const confirm=$('[data-ae-order-confirm-v19160],button[type=submit]');
    const footer=$('.ae-order-add-footer-v19160');
    return {width:dlg.clientWidth,height:dlg.scrollHeight,body:body?.clientHeight,content:body?.scrollHeight,results:results?.clientHeight,
     card:$('article')?.offsetHeight,footer:footer?.offsetHeight,button:box(confirm).bottom<=Math.min(innerHeight,box(dlg).bottom)+1,
     min:Math.min(...sizes),overflow:dlg.scrollWidth-dlg.clientWidth,issues:bad.map(e=>e.className||e.tagName)};
   },view);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);assert.ok(stats.button,key);
   }
  }
  await p.click('[data-existing-order-add-v19160]');
  await add.locator('[data-ae-order-search-v19160]').fill('Vela');
  await p.evaluate(()=>document.fonts.ready);
  await check(add,'pesquisa');
  await add.locator('[data-ae-order-search-v19160]').fill('V02');
  await add.getByRole('button',{name:/Vela com flores/}).click();
  const line=add.locator('article'),save=add.locator('[data-ae-order-confirm-v19160]');
  await line.locator('input').fill('0');assert.ok(await save.isDisabled());
  await line.locator('input').fill('2');
  for(const [i,name] of ['Azul','Branco','Lavanda'].entries())await line.locator('select').nth(i).selectOption(name);
  await line.locator('textarea').fill('Inscrição de ensaio');
  assert.match(await add.locator('[data-ae-order-total-v19160]').innerText(),/Novo total 32,00/);
  assert.ok(await save.isEnabled());
  await check(add,'personalizar');
  await add.locator('[data-ae-order-cancel-v19160]').click();
  await add.waitFor({state:'detached'});
  await p.click('[data-order-price-edit-v19168]');
  const fields=edit.locator('input[type=text]'),submit=edit.locator('[type=submit]');
  await fields.first().fill('9,00');
  await fields.last().fill('Ajuste acordado para a encomenda');
  assert.ok(await submit.isDisabled());
  await edit.locator('[type=checkbox]').check();
  assert.ok(await submit.isEnabled());
  assert.match(await edit.locator('.ae-order-price-preview-v19168').textContent(),/16,00/);
  await check(edit,'preco');
  await fields.first().fill('3,00');
  assert.ok(await submit.isDisabled());
  assert.match(await edit.locator('[role=alert]').textContent(),/abaixo do valor já recebido/);
  await check(edit,'aviso');
  await edit.getByRole('button',{name:'Cancelar'}).click();
  await edit.waitFor({state:'detached'});
  assert.equal(await snapshot(),before);
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 32 estados, personalização e preço, cancelamento sem alterações');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
