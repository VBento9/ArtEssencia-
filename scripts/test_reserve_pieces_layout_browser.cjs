'use strict';
// Reserva em memória com estilos do Backoffice, sem conta Cloud nem acessos externos.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {init}=require('../tests/ready-orders-browser.cjs');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..'));
const output=process.env.AE_TEST_SCREENSHOTS;
const baseline=process.env.AE_TEST_BASELINE==='1';
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=read('index.html');
const toolbar=html.slice(html.indexOf('<section id="orders"'),html.indexOf('<section class="card orders-flow-card'));
const styles=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').match(/<style\b[^>]*>[\s\S]*?<\/style>|<link\b[^>]*rel="stylesheet"[^>]*>/gi).join('\n');
const origin='https://ensaio.invalid';
async function run(browser){
 const ctx=await browser.newContext({locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||r.request().method()!=='GET')return r.abort();
  if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+styles+
   '<body><div class="app"><div class="main">'+toolbar.replace('class="screen"','class="screen active"')+'</section></div></div></body></html>'});
  const f=path.resolve(root,'.'+u.pathname);
  if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!/[.](css|woff2?)$/.test(f))return r.abort();
  return r.fulfill({path:f});
 });
 const p=await ctx.newPage(),errors=[];
 p.setDefaultTimeout(5000);
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(origin);
 await p.addScriptTag({content:init});
 for(const f of ['fragrance-ledger.js','ready-orders-v1.js'])await p.addScriptTag({content:read(f)});
 await p.evaluate(()=>{
  window.euro=n=>n.toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
  db.products[0].name='Vela em lata';
  db.products[1].name='Conjunto de duas velas perfumadas com flores de cera';
  standard.push({code:'LT',name:'Figo e flor de lótus',id:'fig',physical:1,reserved:1,free:0});
  window.readyStockInventory=()=>new Map([
   ['LT',{physical:8,reserved:2,available:6}],['AN',{physical:2,reserved:1,available:1}],['CX',{physical:1,reserved:0,available:1}]
  ]);
  window.readyStockNotesV1=()=>new Map([['LT','Em lojas · 4 unidades']]);
 });
 const original=await p.evaluate(()=>JSON.stringify(db));
 const d=p.locator('#readyOrderV1');
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  await p.locator('#readyOrderOpenV1').click();
  await p.selectOption('#roClient',{index:1});
  await p.fill('#roDate','2098-01-02');
  await p.selectOption('[data-ro=code]','LT');
  await p.click('#roComparison summary');
  await p.evaluate(()=>document.fonts.ready);
  async function check(view,anchor){
   const key=view+'-'+width+'-'+scale;
   const stats=await d.evaluate((dlg,selector)=>{
    const $=s=>dlg.querySelector(s),rect=e=>e.getBoundingClientRect();
    const header=$('header');
    dlg.scrollTop=0;
    if(selector)dlg.scrollTop=rect($(selector)).top-rect(dlg).top-rect(header).height-10;
    const elements=[...dlg.querySelectorAll('input,button,select,textarea,summary,li,div,strong,p,label,section,fieldset,footer,header')].filter(e=>e.getClientRects().length);
    const bad=elements.filter(e=>rect(e).left<rect(dlg).left-1||rect(e).right>rect(dlg).right+1||
     (!e.matches('select,input,textarea')&&e.scrollWidth>e.clientWidth+1&&e.clientWidth));
    const sizes=elements.filter(e=>e.matches('button,input,textarea,select,summary')).map(e=>rect(e).height);
    return {width:dlg.clientWidth,height:dlg.scrollHeight,lines:Math.round(rect($('#roLines')).height),
     min:Math.min(...sizes),overflow:dlg.scrollWidth-dlg.clientWidth,issues:bad.map(e=>e.id||e.className||e.tagName)};
   },anchor);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!baseline){
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);
   }
  }
  assert.match(await p.textContent('#roComparison'),/Livre 6 no inventário/);
  assert.match(await p.textContent('#roComparison'),/Figo e flor de lótus · 0/);
  assert.match(await p.textContent('[data-ro=balance]'),/Livre 2 para reserva/);
  if(!baseline){
   assert.match(await p.textContent('.ro-option.ro-empty'),/Figo e flor de lótus · 0/);
   assert.match(await p.textContent('.ro-unavailable'),/Ficha indisponível/);
   assert.equal(await p.locator('[data-ro=aroma] option').count(),2);
  }
  await check('consulta','#roComparison');
  await p.click('#roComparison summary');
  await p.click('#roMake');
  await p.locator('[data-ro=code]').nth(1).selectOption('LT');
  await check('artigos','#roLines');
  const qty=p.locator('[data-ro=qty]').first();
  await qty.fill('3');
  assert.match(await p.textContent('.ro-error'),/excede o stock livre de 2/);
  await check('limite','#roLines');
  await qty.fill('1');
  await p.selectOption('#roPaid','part');
  await p.fill('#roPaidValue','2.50');
  await p.selectOption('#roMethod','MB Way');
  assert.match(await p.textContent('#roSummary'),/Total 25,00.*Recebido 2,50.*Falta 22,50/);
  if(!baseline){
   const amounts=await p.locator('#roSummary b').allTextContents();
   assert.deepEqual(amounts.map(v=>v.split(/\s/)[0]),['25,00','2,50','22,50']);
  }
  await check('pagamento','#roFields > h3');
  await p.click('#roRefresh');
  assert.equal(await p.locator('[data-ro=aroma]').first().evaluate(s=>s.selectedOptions[0].text),'Lavanda');
  await p.click('[data-mode=make] button');
  assert.equal(await p.locator('.ro-line').count(),1);
  assert.ok(await p.locator('#roMore').evaluate(e=>e===document.activeElement));
  await p.click('#roClose');
  await d.waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>JSON.stringify(db)),original);
  assert.ok(await p.evaluate(()=>!updates.length&&calls.every(x=>x.name==='artessencia_ready_options_v1')));
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 32 estados, reserva simulada, atualização e cancelamento sem gravação');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
