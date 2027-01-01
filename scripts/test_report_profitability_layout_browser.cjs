'use strict';
// Relatórios e rentabilidade por encomenda. Apenas dados fictícios e ficheiros locais.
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
  db.orders=Array.from({length:12},(_,i)=>({id:'ENS-'+(100+i),delivery:'2026-12-27',created:'2026-12-27',
   status:i===11?'Cancelado':i===10?'Em produção':'Entregue',client:'Cliente fictício',
   items:[{name:'Peça de ensaio',qty:1,price:i===0?12222:7,cost:i===1?undefined:10}]}));
  db.purchases=[];db.cash=[];db.stockMoves=[];go('reports');
 });
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 await p.locator('#reportMonthV1927').fill('2026-12');
 await p.getByRole('button',{name:'Aplicar período',exact:true}).click();
 const panel=p.locator('#reports.active #orderProfitabilityV1'),controls=panel.locator('.op-controls');
 const select=controls.locator('select'),range=panel.locator('[role=status]');
 const prev=controls.getByRole('button',{name:'Anterior',exact:true}),next=controls.getByRole('button',{name:'Seguinte',exact:true});
 const rows=panel.locator('.ae-opv1'),first=rows.first(),summary=first.locator('summary');
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.cash,db.purchases,db.stockMoves,
  db.stock,db.products,db.productionRuns,localStorage.getItem(KEY)]));
 const before=await snapshot(),compact=s=>s.replace(/\s/g,'');
 const ids=()=>rows.locator('summary b').allTextContents();
 const page1=Array.from({length:8},(_,i)=>'ENS-'+(100+i));
 const align=()=>panel.evaluate(el=>{
  const bar=document.querySelector('.topbar');
  const top=bar&&['sticky','fixed'].includes(getComputedStyle(bar).position)?bar.offsetHeight+12:12;
  window.scrollBy(0,el.getBoundingClientRect().top-top);
 });
 async function expand(sale,profit,margin){
  await align();await summary.click();
  const body=first.locator('.op-body');
  await body.waitFor();
  assert.deepEqual((await body.locator('.op-total dd').allTextContents()).map(compact),[sale,'10,00€']);
  const result=compact(await body.locator('.op-bottom').textContent());
  assert.ok(result.includes(profit)&&result.includes(margin),result);
 }
 await panel.locator(':scope > summary').click();await first.waitFor();
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(view){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(()=>document.fonts.ready);await align();
   const stats=await panel.evaluate(host=>{
    const $=s=>host.querySelector(s),box=e=>e.getBoundingClientRect(),frame=box(host);
    const font=s=>parseFloat(getComputedStyle($(s)).fontSize);
    const visible=[...host.querySelectorAll('*:not(option)')].filter(e=>
     !e.closest('details:not([open]) > :not(summary)')&&box(e).width&&box(e).height);
    const controls=visible.filter(e=>e.matches('button,select,summary'));
    const [prev,next]=[...host.querySelectorAll('.op-controls button')].map(box);
    const issues=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('select')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1)).map(e=>e.id||e.className||e.tagName);
    // A legenda pode ocupar duas linhas. Medir apenas o texto do montante.
    const amounts=visible.filter(e=>e.matches('dd')).map(e=>{
     const range=document.createRange();range.selectNodeContents(e);
     const rects=[...range.getClientRects()].filter(r=>r.width>0),cell=box(e);
     if(rects.some(r=>r.left<cell.left-1||r.right>cell.right+1))issues.push('dd');
     return {width:Math.ceil(range.getBoundingClientRect().width),available:e.clientWidth,
      lines:new Set(rects.map(r=>Math.round(r.top))).size};
    });
    return {width:host.clientWidth,height:host.scrollHeight,controls:$('.op-controls').offsetHeight,
     card:$('.ae-opv1').offsetHeight,resultFont:font('.op-result'),selectFont:font('select'),noteFont:font('small'),
     paired:Math.abs(prev.top-next.top)<1,min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(host.scrollWidth-host.clientWidth,-frame.left,frame.right-innerWidth),issues,amounts};
   });
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    assert.ok(stats.min>=44,key);assert.ok(stats.paired,key);assert.ok(stats.selectFont>=16*scale/100,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);
    assert.ok(stats.resultFont>=16*scale/100&&stats.noteFont>=13*scale/100,key);
    assert.ok(stats.amounts.every(a=>a.lines===1),key);
   }
  }
  assert.equal(await select.inputValue(),'delivered');
  assert.deepEqual(await ids(),page1);assert.match(await range.innerText(),/1–8 de 10/);
  assert.ok(await prev.isDisabled()&&await next.isEnabled());
  const results=(await rows.locator('.op-result').allTextContents()).map(compact);
  assert.deepEqual(results.slice(0,3),['12212,00€·99,9%','N/D','-3,00€·-42,9%']);
  assert.equal(await rows.locator('.op-loss').count(),6);
  if(!process.env.AE_TEST_BASELINE)assert.equal(await rows.locator('.op-missing').textContent(),'N/D');
  await check('lista');
  await next.click();assert.deepEqual(await ids(),['ENS-108','ENS-109']);
  assert.match(await range.innerText(),/9–10 de 10/);assert.ok(await prev.isEnabled()&&await next.isDisabled());
  await align();await prev.click();assert.deepEqual(await ids(),page1);
  await expand('12222,00€','12212,00€','99,9%');
  await check('detalhe');
  await select.selectOption('open');
  assert.deepEqual(await ids(),['ENS-110']);assert.match(await range.innerText(),/1–1 de 1/);
  assert.ok(await prev.isDisabled()&&await next.isDisabled());
  assert.equal(compact(await first.locator('.op-loss').textContent()),'-3,00€·-42,9%');
  await expand('7,00€','-3,00€','-42,9%');
  await check('aberto');
  await select.selectOption('delivered');assert.deepEqual(await ids(),page1);
  assert.equal(await panel.locator('.ae-opv1[open]').count(),0);
  assert.ok(await snapshot()===before,'A consulta alterou os dados');
  await sheet.evaluate(e=>e.remove());
 }
 await align();await panel.locator(':scope > summary').click();
 assert.ok(await p.locator('#reports.active').isVisible());
 assert.ok(await snapshot()===before,'O fecho alterou os dados');
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('PASS 24 estados, paginação, entregues e em aberto, lucro, custos, N/D e prejuízo sem alterações aos dados');
}
(async()=>{ const b=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM,args:['--disable-dev-shm-usage']});try{await run(b)}finally{await b.close()} })().catch(e=>{console.error(e);process.exitCode=1})
