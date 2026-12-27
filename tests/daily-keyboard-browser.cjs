'use strict';
// Chromium real com área visível simulada. Cada página usa os dados fictícios do respetivo ensaio.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const ready=require('./ready-orders-browser.cjs'),receipt=require('./receipt-browser.cjs');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html');
const fit=html.slice(html.indexOf('function aeFitEditorV1('),html.indexOf('function aeEditErrorV1('));
assert.ok(fit.includes('function aeFitEditorV1('));
const cases=[
 {name:'Reserva',css:ready.css,markup:receipt.markup.replace('<section id="purchases"','<section id="orders"')
   .replace('</section>','<div class="orders-new-wrap-v1728"></div></section>'),
  scripts:[ready.init,read('fragrance-ledger.js'),read('ready-orders-v1.js')],
  open:page=>page.locator('#readyOrderOpenV1').click(),
  field:'#roNotes',value:'Ensaio',close:'#roClose',
  unchanged:()=>updates.length===0&&calls.every(c=>c.name==='artessencia_ready_options_v1')},
 {name:'Receção',css:receipt.css,markup:receipt.markup,scripts:[receipt.fixture+receipt.purchases],
  open:page=>page.evaluate(()=>receivePurchaseV135('P1')),
  field:'#receiptQtyV1',value:'4',close:'#purchaseReceiptV1 button[type=button]',
  unchanged:()=>saves===0&&db.stock[0].qty===2&&db.cash.length===1&&db.purchases[0].status==='ordered'}
];
async function viewport(page,height,offsetTop,event='resize'){
 await page.evaluate(async({height,offsetTop,event})=>{
  Object.defineProperties(visualViewport,{height:{value:height,configurable:true},offsetTop:{value:offsetTop,configurable:true}});
  visualViewport.dispatchEvent(new Event(event));
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 },{height,offsetTop,event});
}
async function check(page,test){
 const state=await page.evaluate(({field,close})=>{
  const d=document.querySelector('dialog[open]'),input=document.querySelector(field),button=document.querySelector(close);
  const a=input.getBoundingClientRect(),b=button.getBoundingClientRect(),box=d.getBoundingClientRect();
  const top=visualViewport.offsetTop,bottom=top+visualViewport.height;
  return {focus:document.activeElement===input,visible:box.top>=top-1&&box.bottom<=bottom+1,
   field:a.top>=box.top&&a.bottom<=box.bottom&&input.contains(document.elementFromPoint(a.x+a.width/2,a.y+a.height/2)),
   action:b.top>=top&&b.bottom<=bottom&&b.height>=44,
   separate:b.bottom<=a.top||a.bottom<=b.top,width:d.scrollWidth<=d.clientWidth+1&&box.left>=-1&&box.right<=innerWidth+1,
   accessible:button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
 },{field:test.field,close:test.close});
 assert.deepEqual(state,{focus:true,visible:true,field:true,action:true,separate:true,width:true,accessible:true},
  test.name+' · '+page.viewportSize().width+' px · '+JSON.stringify(state));
}
module.exports=async function testKeyboard(browser){
 for(const [width,height,visible] of [[320,640,280],[390,844,350],[800,1100,490],[844,390,220]]){
  for(const test of cases){
   const page=await browser.newPage({viewport:{width,height},locale:'pt-PT',hasTouch:true,isMobile:true,serviceWorkers:'block'});
   const errors=[];
   try{
    page.setDefaultTimeout(5000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>r.request().url()==='https://ensaio.invalid/'?
     r.fulfill({contentType:'text/html',body:test.markup}):r.abort());
    await page.goto('https://ensaio.invalid/');
    for(const content of test.css)await page.addStyleTag({content});
    for(const content of [fit,...test.scripts])await page.addScriptTag({content});
    const dialog=page.locator('dialog'),field=page.locator(test.field);
    await test.open(page);
    await field.fill(test.value);
    await viewport(page,visible,0);
    await check(page,test);
    await viewport(page,visible,32,'scroll');
    await check(page,test);
    await viewport(page,height,0);
    assert.equal(await field.inputValue(),test.value);
    assert.equal(await dialog.evaluate(d=>d.hasAttribute('data-ae-short')),height<480);
    if(width===800)await page.setViewportSize({width,height:visible});
    await viewport(page,visible,0);
    await check(page,test);
    await page.locator(test.close).tap();
    await dialog.waitFor({state:'detached'});
    if(width===800)await page.setViewportSize({width,height});
    await viewport(page,height,0);
    await test.open(page);
    await dialog.waitFor({state:'visible'});
    assert.notEqual(await field.inputValue(),test.value);
    await page.locator(test.close).tap();
    await dialog.waitFor({state:'detached'});
    assert.equal(await page.evaluate(test.unchanged),true);
    assert.deepEqual(errors,[]);
    console.log('PASS',test.name,width,'px · teclado, deslocação, fecho e reabertura sem gravar');
   }finally{await page.close()}
  }
 }
};
