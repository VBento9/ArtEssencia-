'use strict';
// Pagamentos na ficha da encomenda. Apenas dados fictícios e ficheiros locais.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..'));
const output=process.env.AE_TEST_SCREENSHOTS;
const origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
async function run(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
 await ctx.setOffline(true);
 await ctx.clock.setFixedTime(new Date('2027-01-05T12:00:00Z'));
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
  const loc=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!loc.startsWith(root+path.sep)||!fs.existsSync(loc)||!fs.statSync(loc).isFile())return r.abort();
  return r.fulfill({body:fs.readFileSync(loc),contentType:mime[path.extname(loc)]||'application/octet-stream'});
 });
 const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(60000);
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(origin,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
 const history=[
  {id:'EP1',date:'2027-01-03',type:'payment',source:'quote',amount:10,method:'Transferência'},
  {id:'EP2',date:'2027-01-04T17:30:00Z',type:'payment',amount:15,method:'MB Way'},
  {id:'EP3',date:'2027-01-05T10:15:00Z',type:'correction',amount:-5,method:'MB Way'}
 ];
 const cases=[
  {id:'ENS-01',view:'movimentos',paid:2000,method:'MB Way',rows:history},
  {id:'ENS-02',view:'antiga',paid:1200,method:'Transferência',rows:[]},
  {id:'ENS-03',view:'montantes',paid:1234567,method:'Transferência',rows:[
   {id:'EP4',date:'2026-07-12T23:25:00Z',amount:12300,method:'Transferência bancária'},
   {id:'EP5',date:'2026-07-15T17:40:00+01:00',type:'correction',amount:45.67,method:'Multibanco'}]},
  {id:'ENS-04',view:'erro',paid:2000,method:'MB Way',rows:[{...history[0],amount:20}]},
  {id:'ENS-05',view:'pendente',paid:2000,method:'MB Way',pending:true,rows:history}
 ];
 await p.evaluate(cases=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};queueOrderBusinessSyncV1757=()=>{};
  // Nunca contactar os destinatários nem abrir uma aplicação externa.
  window.open=()=>{throw Error('Abertura externa inesperada')};
  sendEmailReplyPayloadV179=async()=>{throw Error('Envio inesperado')};
  const item={code:'V01',name:'Vela de ensaio',qty:1,price:48.50,cost:4};
  db.orders=cases.map(({id,paid,method,rows,pending})=>({
   id,status:'Confirmada',paymentHistory:rows,...(pending?{promoReconciliationPending:{newOrder:true}}:{}),client:'Cliente de ensaio',clientId:'F1',source:'manual',payment:method,paid:paid/100,
   deliveryMethod:'local_pickup',delivery:'2027-01-05',created:'2027-01-03',
   items:[{...item,price:paid>10000?15200:48.50}]
  }));
  db.clients=[{id:'F1',name:'Cliente de ensaio'}];db.products=[{...item,category:'Vela'}];
  db.productionRuns=[];db.cash=[];db.purchases=[];db.stockMoves=[];
  go('orders');showOrder(cases[0].id);
 },cases);
 p.setDefaultTimeout(15000);
 p.on('dialog',async q=>{errors.push('Confirmação inesperada');await q.dismiss()});
 p.on('popup',()=>errors.push('Janela externa'));p.on('download',()=>errors.push('Transferência inesperada'));
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const section=p.locator('#orderDetail details[data-section="Pagamentos"]');
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.cash,db.clients,db.products,db.stock,db.stockMoves,db.productionRuns,localStorage.getItem(KEY)]));
 const before=await snapshot(),baseline=!!process.env.AE_TEST_BASELINE;
 if(output)fs.mkdirSync(output,{recursive:true});
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  for(const {id,view,paid,method,rows,pending} of cases){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(id=>{orderDialog.close();showOrder(id)},id);
   await p.locator('#orderDetail[data-order-id="'+id+'"] details[data-section="Pagamentos"]').waitFor();
   await section.evaluate(el=>{el.open=true});
   const field=section.locator('#detailNewPaid'),select=section.locator('#detailPayMethod');
   const review=section.locator('[onclick^="registerOrderPayment("]'),correct=section.locator('[onclick^="correctOrderPaid("]');
   assert.equal(await select.inputValue(),method,key);
   assert.deepEqual(await select.locator('option').allTextContents(),['Dinheiro','MB Way','Transferência','Outro']);
   assert.equal(await section.locator('button:visible').count(),pending?0:3,key);
   assert.equal(await field.isEnabled(),!pending,key);
   assert.equal(await select.isEnabled(),!pending,key);
   assert.equal(await correct.isVisible(),!pending,key);
   if(view==='erro'){
    await field.fill('50');await review.click();
    assert.equal(await field.getAttribute('aria-invalid'),'true');
    assert.match(await section.locator('#detailNewPaidError').innerText(),/28,50\s*€/);
    assert.equal(await p.locator('#orderReceiptReview').count(),0);
   }
   if(!baseline){
    assert.equal(await section.locator('label[for="detailPayMethod"]').innerText(),'Meio de pagamento');
    assert.equal(await section.locator('label[for="detailNewPaid"]').count(),1);
    const list=section.locator('.receipt-list li');
    assert.equal(await list.count(),rows.length,key);
    const fmt=n=>(Math.abs(n)).toFixed(2).replace('.',',')+'€';
    const compact=s=>s.replace(/\s/g,'');
    assert.equal(compact(await section.locator('.receipt-correction strong').innerText()),pending?'Aconfirmar':fmt(paid/100),key);
    for(const [i,row] of rows.slice().reverse().entries()){
     const li=list.nth(i);
     assert.equal(await li.locator('.receipt-method').innerText(),row.method);
     assert.equal(compact(await li.locator('.receipt-amount').innerText()),(row.amount>0?'+':'−')+fmt(row.amount),key);
     assert.equal(await li.locator('.receipt-kind').innerText(),row.type==='correction'?'Correção':row.source==='quote'?'Sinal do orçamento':'Recebimento');
    }
    if(view==='movimentos')assert.deepEqual(await section.locator('.receipt-date').allTextContents(),['05/01/2027 · 10:15','04/01/2027 · 17:30','03/01/2027']);
    if(view==='montantes')assert.deepEqual(await section.locator('.receipt-date').allTextContents(),['15/07/2026 · 17:40','13/07/2026 · 00:25']);
    if(view==='antiga')assert.equal(await section.locator('.receipt-empty').innerText(),'Sem movimentos detalhados.');
   }
   await p.evaluate(async()=>{document.activeElement?.blur();await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
   const stats=await section.evaluate(root=>{
    const dlg=root.closest('dialog'),rect=e=>e.getBoundingClientRect();
    const head=dlg.querySelector(':scope > .card > div:first-child');
    // Abrir os blocos seguintes para poder alinhar o início da secção nas capturas.
    for(const el of dlg.querySelectorAll('details[data-section="Histórico de estados"],details[data-section="Anulação / eliminação"]'))el.open=true;
    dlg.scrollTop+=rect(root).top-rect(head).bottom-8;
    const frame=rect(root),visible=[...root.querySelectorAll('*:not(option)')].filter(el=>rect(el).width&&rect(el).height);
    const bad=visible.filter(el=>rect(el).left<frame.left-1||rect(el).right>frame.right+1||
     (!el.matches('input,select')&&el.clientWidth&&el.scrollWidth>el.clientWidth+1));
    const controls=visible.filter(el=>el.matches('summary,input,select,button'));
    const lines=el=>{const r=document.createRange();r.selectNodeContents(el);return new Set([...r.getClientRects()].filter(b=>b.width>0).map(b=>Math.round(b.top))).size};
    const font=selector=>parseFloat(getComputedStyle(root.querySelector(selector)).fontSize);
    return {width:root.offsetWidth,height:root.offsetHeight,offset:Math.round(frame.top-rect(head).bottom),
     min:Math.min(...controls.map(el=>el.offsetHeight)),input:font('input'),select:font('select'),button:font('button.primary'),
     value:font('.receipt-amount,.receipt-correction strong,.soft-note'),lines:[...root.querySelectorAll('.receipt-amount,.receipt-correction strong')].map(lines),
     issues:bad.map(el=>el.className||el.tagName),overflow:Math.max(0,dlg.scrollWidth-dlg.clientWidth),bottom:Math.ceil(frame.bottom)};
   });
   console.log(key,JSON.stringify(stats));
   if(!baseline){
    assert.deepEqual(stats.issues,[],key);assert.equal(stats.overflow,0,key);assert.ok(stats.min>=44,key);
    assert.ok(stats.lines.every(n=>n===1),key);assert.ok(Math.min(stats.input,stats.select,stats.value)>=16*scale/100,key);
    assert.ok(stats.button>=14*scale/100,key);
   }
   if(output){
    // Medir a 900 px e, se preciso, aumentar apenas a altura para incluir a secção completa.
    if(stats.bottom>900){
     await p.setViewportSize({width,height:stats.bottom+120});
     await section.evaluate(root=>{const dlg=root.closest('dialog');dlg.scrollTop+=root.getBoundingClientRect().top-dlg.querySelector(':scope > .card > div:first-child').getBoundingClientRect().bottom-8});
    }
    assert.ok(await section.evaluate(root=>{
     const head=root.closest('dialog').querySelector(':scope > .card > div:first-child');
     return root.getBoundingClientRect().bottom<=innerHeight+1&&root.getBoundingClientRect().top>=head.getBoundingClientRect().bottom-1;
    }),key+' fora da captura');
    // A captura do elemento por si só pode recentrá-lo por baixo do cabeçalho fixo.
    const clip=await section.boundingBox();
    await p.screenshot({path:path.join(output,key+'.png'),clip,animations:'disabled'});
    if(stats.bottom>900)await p.setViewportSize({width,height:900});
   }
   if(view==='erro'){
    await field.fill('');assert.equal(await field.getAttribute('aria-invalid'),null);
    await section.locator('[onclick^="resetOrderFieldsV2("]').click();
    assert.equal(await section.evaluate(el=>el.open),false);
   }
   assert.equal(await snapshot(),before,'A consulta alterou dados em '+key);
  }
  await sheet.evaluate(el=>el.remove());
 }
 if(!baseline){
  const check=await p.evaluate(()=>{
   const root=document.createElement('div');
   root.innerHTML=orderPaymentHistoryHtmlV1([{amount:'-1,20',type:'correction',localDate:'2027-01-02',method:'<b>Teste</b>'},
    {date:'2027-02-31',amount:'texto'},{amount:null},{amount:0},{amount:-0.1-0.2,type:'correction'}]);
   return {markup:!!root.querySelector('b'),amounts:[...root.querySelectorAll('.receipt-amount')].map(el=>el.textContent.replace(/\s/g,'')),text:root.textContent};
  });
  assert.equal(check.markup,false);assert.match(check.text,/<b>Teste<\/b>/);assert.match(check.text,/02\/01\/2027/);
  assert.match(check.text,/Data por confirmar/);assert.match(check.text,/Meio por confirmar/);
  assert.deepEqual(check.amounts,['−0,30€','0,00€','Aconfirmar','Aconfirmar','−1,20€']);
 }
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('PASS 40 estados de Pagamentos, sem gravações. Dados fictícios locais.');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,
  args:['--disable-dev-shm-usage','--lang=pt-PT','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  env:{...process.env,LANG:'pt_PT.UTF-8',LANGUAGE:'pt_PT',LC_ALL:'pt_PT.UTF-8'}});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
