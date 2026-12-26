'use strict';
// Mesmo formulário sob os estilos reais do Backoffice, apenas com dados em memória.
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html');
const sheets=source=>[...source.matchAll(/<style(?: [^>]*)?>([\s\S]*?)<\/style>/g)].map(m=>m[1]);
const css=[...sheets(html.slice(0,html.indexOf('<body'))),read('backoffice-visual.css'),
 ...sheets(html.slice(html.indexOf('<style id="artessencia-v1-overrides">'))),read('tablet-navigation.css'),read('ready-orders-v1.css')];
const toolbar=html.slice(html.indexOf('<section id="orders"'),html.indexOf('<section class="card orders-flow-card'));
const sample=read('tests/ready-orders-ui.test.cjs');
const init=sample.slice(sample.indexOf('const uuid='),sample.indexOf('const tick='))+
 sample.slice(sample.indexOf('const standard='),sample.indexOf('async function setup'))+
 'const w=window;'+sample.slice(sample.indexOf(' const calls='),sample.indexOf(' w.eval('));
module.exports={init,css};
if(require.main===module)(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  for(const width of [320,390,1280]){
   const page=await browser.newPage({viewport:{width,height:width<360?680:850},locale:'pt-PT',hasTouch:width<600,isMobile:width<600});
   page.setDefaultTimeout(4500);const errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   await page.route('**/*',r=>r.request().url()==='https://ensaio.invalid/'?r.fulfill({contentType:'text/html',
    body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div class="app"><div class="main">'+toolbar.replace('class="screen"','class="screen active"')+'</section></div></div>'}):r.abort());
   await page.goto('https://ensaio.invalid/');
   await page.evaluate(styles=>{for(const text of styles){const tag=document.createElement('style');tag.textContent=text;document.head.append(tag)}},css);
   await page.addScriptTag({content:init});
   for(const f of ['fragrance-ledger.js','ready-orders-v1.js'])await page.addScriptTag({content:read(f)});
   await page.locator('#readyOrderOpenV1').click();
   await page.locator('#roClient').selectOption({index:1});
   await page.locator('#roDate').fill('2098-01-02');
   await page.locator('[data-ro=code]').selectOption('LT');
   assert.match(await page.locator('[data-ro=balance]').textContent(),/Livre 2/);
   assert.ok(await page.locator('#readyOrderV1').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().width<=innerWidth));
   assert.ok(await page.locator('#readyOrderV1 button').first().evaluate(b=>b.getBoundingClientRect().height>=44));
   assert.ok(await page.locator('#readyOrderV1').evaluate(d=>getComputedStyle(d).position==='fixed'));
   await page.locator('#roMake').click();
   await page.locator('[data-ro=code]').nth(1).selectOption('LT');
   await page.locator('#roPaid').selectOption('part');
   await page.locator('#roPaidValue').fill('2.50');
   await page.locator('#roMethod').selectOption('MB Way');
   assert.match(await page.locator('#roSummary').textContent(),/Falta 22.50/);
   await page.locator('#roSubmit').click();
   assert.equal(await page.evaluate(()=>updates.length),1);
   assert.deepEqual(errors,[]);await page.close();console.log('PASS',width,'px · reserva mista e pagamento parcial');
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
