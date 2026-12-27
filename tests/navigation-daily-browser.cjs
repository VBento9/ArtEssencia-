'use strict';
// Menu e estilos do Backoffice, sem iniciar a aplicação, sessão ou ligações externas.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html');
const styles=source=>[...source.matchAll(/<style(?: [^>]*)?>([\s\S]*?)<\/style>/g)].map(s=>s[1]);
const style=[...styles(html.slice(0,html.indexOf('<body'))),read('backoffice-visual.css'),
 ...styles(html.slice(html.indexOf('<style id="artessencia-v1-overrides">'))),read('tablet-navigation.css')];
const start=html.indexOf('function installNavKeyboard()'),end=html.indexOf('function updateTopDateTimeV1906()',start);
assert.ok(start>0&&end>start,'Bloco de navegação ausente');
const menu=html.slice(start,end);
const destinations='dashboard sale orders quotes production costs technicalLibrary stock purchases cash funds clients email digitalStats reports quantityPricing products commercialCalendar catalogDigital publication homepage specialEditions visualCatalogs catalogs socialAI campaigns delivery legal settings cloud backup'.split(' ').sort();
const stub=`
window.opened=[];
function go(page){opened.push(page);aeUXOpenNavGroup(page);aeUXRecordPage(page)}
`;
const actions=html.match(/<div class="dashboard-actions">[\s\S]*?<\/div>/)[0];
const markup='<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div class="app"><aside class="sidebar"><div class="nav" id="nav"></div></aside><main class="main"><div class="page-heading"><h1 id="pageTitle">Ensaio</h1></div><section id="dashboard" class="screen active">'+actions+'</section></main></div></body></html>';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  for(const width of [320,390,800,1280]){
   const mobile=width<=650;
   const page=await browser.newPage({viewport:{width,height:width===320?640:816},locale:'pt-PT',hasTouch:width<1000,isMobile:mobile});
   const errors=[];
   page.setDefaultTimeout(3000);
   page.on('pageerror',err=>errors.push(err.message));
   await page.route('**/*',r=>r.request().url()==='https://ensaio.invalid/'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
   await page.goto('https://ensaio.invalid/');
   await page.evaluate(sheets=>{for(const css of sheets){const sheet=document.createElement('style');sheet.textContent=css;document.head.append(sheet)}},style);
   await page.addScriptTag({content:stub+menu});
   await page.addScriptTag({content:read('tablet-navigation.js')});
   assert.deepEqual(errors,[]);
   const nav=page.locator('#nav button[data-page]');
   assert.deepEqual(await nav.evaluateAll(bs=>bs.map(b=>b.dataset.page).sort()),destinations);
   const names=await nav.locator('.nav-label').allTextContents();
   const panel=page.locator('.ae-ux-module-panel'),opener=page.locator('.ae-ux-quickbar button').last();
   const search=page.locator(mobile?'.ae-ux-module-panel input':'.ae-ux-nav-search');
   const choices=page.locator(mobile?'.ae-ux-module-list button:visible':'#nav button[data-page]:visible');
   async function open(){
    if(mobile&&!await panel.isVisible()){
     await opener.click();
     assert.ok(await search.evaluate(el=>document.activeElement===el),'Foco no campo de pesquisa');
     assert.deepEqual((await choices.allTextContents()).sort(),[...names].sort());
    }else if(!mobile)await search.focus();
   }
   await open();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Sem deslocação lateral na página');
   const container=page.locator(mobile?'.ae-ux-module-panel-inner':'#nav');
   assert.ok(await container.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Sem deslocação lateral no menu');
   await search.fill('zzzz-sem-correspondencia');
   assert.equal(await choices.count(),0);
   assert.ok(await container.getByText('Sem resultados.',{exact:false}).isVisible());
   await search.press('Enter');
   assert.deepEqual(await page.evaluate(()=>opened),[]);
   await search.fill('receber');
   assert.ok(await choices.count()>1);
   // Uma pesquisa ambígua não deve abrir a primeira correspondência.
   await search.press('Enter');
   assert.deepEqual(await page.evaluate(()=>opened),[]);
   await search.fill('');
   assert.ok(await choices.count()>0);
   await search.fill('reservar');
   await search.press('Escape');
   assert.deepEqual(await page.evaluate(()=>opened),[]);
   if(mobile&&await panel.isVisible())await search.press('Escape');
   if(mobile){
    await panel.waitFor({state:'hidden'});
    assert.ok(await opener.evaluate(el=>document.activeElement===el),'Devolver foco ao fechar');
   }else assert.equal(await search.inputValue(),'');
   const expected=[];
   for(const [term,title,id] of [['reservar','Encomendas','orders'],['fragrancias','Biblioteca de Fragrâncias','technicalLibrary'],['receber materiais','Compras','purchases']]){
    await open();
    await search.fill(term);
    assert.equal(await choices.count(),1,term);
    assert.ok((await choices.textContent()).includes(title),title);
    await search.press('Enter');
    expected.push(id);
    assert.deepEqual(await page.evaluate(()=>opened),expected);
    assert.equal(await search.inputValue(),'');
    if(mobile){
     assert.ok(!await panel.isVisible());
     assert.equal(await page.evaluate(()=>document.activeElement.id),'pageTitle');
    }
   }
   await page.addScriptTag({content:read('module-search-shortcut.js')});
   await page.evaluate(()=>document.getElementById('aeJumpModule').click());
   const results=page.locator('#aeModulePaletteResults [role=option]');
   assert.equal(await results.count(),31);
   const jump=page.locator('#aeModulePaletteInput');
   await jump.fill('receber materiais');
   assert.equal(await results.count(),1);
   await jump.press('Enter');expected.push('purchases');
   assert.deepEqual(await page.evaluate(()=>opened),expected);
   const shortcuts=page.locator('#dashboard .dashboard-actions button');
   assert.equal(await shortcuts.count(),10);
   await page.evaluate(()=>{window.ReadyOrdersV1={open:()=>opened.push('ready')}});
   const ready=shortcuts.filter({hasText:'Reservar peças'});
   await ready.click();
   await shortcuts.filter({hasText:'Compras'}).click();
   await page.evaluate(()=>{delete window.ReadyOrdersV1});
   await ready.click();
   assert.deepEqual(await page.evaluate(()=>opened),[...expected,'ready','purchases','orders']);
   assert.deepEqual(errors,[]);
   await page.close();
   console.log('PASS',width,'px · 31 módulos, pesquisa por tarefa, foco e teclado');
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
