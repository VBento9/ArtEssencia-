'use strict';
// Entrega e pagamento e saldo após entrega na ficha da encomenda. Apenas dados fictícios e ficheiros locais.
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
 const p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(origin);
 await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
 // Montantes em cêntimos para validar a apresentação sem reutilizar os cálculos da aplicação.
 const cases=[
  {id:'ENS-01',view:'parcial',status:'Pronta',total:4850,paid:1500,method:'MB Way'},
  {id:'ENS-02',view:'saldo',status:'Entregue',total:6500,paid:2500,method:'Transferência'},
  {id:'ENS-03',view:'paga',status:'Pronta',total:2890,paid:2890,method:'Dinheiro'},
  {id:'ENS-04',view:'montantes',status:'Pronta',total:1234567,paid:200000,method:'Outro'}
 ];
 await p.evaluate(cases=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};queueOrderBusinessSyncV1757=()=>{};
  // Nunca contactar os destinatários nem abrir uma aplicação externa.
  window.open=()=>{throw Error('Abertura externa inesperada')};
  sendEmailReplyPayloadV179=async()=>{throw Error('Envio inesperado')};
  const item={code:'V01',name:'Vela de ensaio',qty:1,price:48.50,cost:4};
  db.orders=cases.map(({id,status,total,paid,method})=>({
   id,status,client:'Cliente de ensaio',clientId:'F1',source:'manual',payment:method,paid:paid/100,
   deliveryMethod:'local_pickup',delivery:'2027-01-05',created:'2027-01-03',
   ...(status==='Entregue'?{deliveredAt:'2027-01-05T11:00:00Z'}:{}),items:[{...item,price:total/100}]
  }));
  db.clients=[{id:'F1',name:'Cliente de ensaio'}];db.products=[{...item,category:'Vela'}];
  db.productionRuns=[];db.cash=[];db.purchases=[];db.stockMoves=[];
  go('orders');showOrder(cases[0].id);
 },cases);
 p.setDefaultTimeout(15000);
 p.on('dialog',async q=>{errors.push('Confirmação inesperada');await q.dismiss()});
 p.on('popup',()=>errors.push('Janela externa'));p.on('download',()=>errors.push('Transferência inesperada'));
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const dlg=p.locator('#orderDialog'),section=dlg.locator('.ae-order-detail-primary:has(#orderDeliveryPaymentSection)');
 await section.waitFor();
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.clients,db.products,db.stock,db.stockMoves,db.productionRuns,db.cash,db.purchases,localStorage.getItem(KEY)]));
 const before=await snapshot(),checkBase=!!process.env.AE_TEST_BASELINE;
 const select=section.locator('#deliveryPayMethod'),title=section.locator('#orderDeliveryPaymentSection');
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  for(const {id,view,status,total,paid,method} of cases){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(id=>{document.getElementById('orderDialog').close();showOrder(id)},id);
   await p.locator('#orderDetail[data-order-id="'+id+'"]').waitFor();await section.waitFor();
   assert.equal(await title.innerText(),status==='Entregue'?'Saldo após entrega':'Entrega e pagamento',key);
   if(view==='saldo'){
    const completion=dlg.locator('[data-section="Conclusão"]');
    assert.equal(await completion.count(),checkBase?1:0,key);
    assert.match(await (checkBase?completion:section).innerText(),/05\/01\/2027 · 11:00/,key);
   }
   const amounts=[total,paid,total-paid].map(n=>(n/100).toFixed(2).replace('.',',')+'€');
   const expected=view==='paga'?['confirmOrderDeliveryV2']:view==='saldo'?['registerOrderPayment']:['settleOrderAndDeliver','deliverWithBalance'];
   const buttons=section.locator('button:visible');
   assert.equal(await buttons.count(),expected.length,key);
   for(const action of expected){
    const button=section.locator('button[onclick^="'+action+'("]');
    assert.ok(await button.isVisible()&&await button.isEnabled(),key+' '+action);
    const handler=await button.getAttribute('onclick');
    assert.ok(handler.includes("'"+id+"'"),key);
    if(action==='registerOrderPayment')assert.equal(await button.getAttribute('data-full-balance'),'1');
   }
   assert.equal(await select.count(),view==='paga'?0:1,key);
   if(view!=='paga'){
    assert.equal(await select.inputValue(),method,key);
    assert.deepEqual(await select.locator('option').allTextContents(),['Dinheiro','MB Way','Transferência','Outro']);
    assert.ok((await buttons.first().textContent()).replace(/\s/g,'').includes(amounts[2]),key);
   }
   await p.evaluate(()=>{document.activeElement?.blur();return document.fonts.ready});
   const stats=await section.evaluate((root,baseline)=>{
    const $=s=>root.querySelector(s),box=e=>e.getBoundingClientRect(),dlg=root.closest('dialog');
    const head=dlg.querySelector(':scope > .card > div:first-child');
    // Abrir as duas secções de consulta abaixo para alinhar o painel no topo,
    // mesmo quando a ficha fechada não teria espaço para deslocação.
    for(const n of dlg.querySelectorAll('details[data-section="Dados da encomenda"],details[data-section="Pagamentos"]'))n.open=true;
    dlg.scrollTop+=box(root).top-box(head).bottom-9;
    const visible=[...root.querySelectorAll('*:not(option)')].filter(e=>box(e).width&&box(e).height);
    const controls=visible.filter(e=>e.matches('button,input,textarea,select,summary'));
    const frame=box(root),bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('input,select,textarea')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    const font=e=>parseFloat(getComputedStyle(e).fontSize);
    const values=baseline?[...root.querySelectorAll('.soft-note strong')].map(e=>e.nextSibling):
     [...root.querySelectorAll('.delivery-payment-totals strong')];
    const lines=values.map(e=>{
     const r=document.createRange();r.selectNodeContents(e);
     if(e.nodeType===Node.TEXT_NODE){
      const value=e.textContent;
      r.setStart(e,value.search(/\d/));r.setEnd(e,value.indexOf('€')+1);
     }
     return new Set([...r.getClientRects()].filter(t=>t.width>0).map(t=>Math.round(t.top))).size;
    });
    const buttonFont=Math.min(...visible.filter(e=>e.matches('button')).map(font));
    const input=$('#deliveryPayMethod');
    return {offset:Math.round(frame.top-box(head).bottom),width:root.clientWidth,height:root.offsetHeight,inputFont:input?font(input):null,buttonFont,
     valueFont:Math.min(...values.map(e=>font(e.nodeType===Node.TEXT_NODE?e.parentElement:e))),
     amounts:values.map(e=>e.textContent.replace(/[\s·]/g,'')),maxLines:Math.max(...lines),lines,
     inView:frame.top>=box(head).bottom-1&&frame.bottom<=Math.min(box(dlg).bottom,innerHeight)+1,
     min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(0,root.scrollWidth-root.clientWidth,-frame.left,frame.right-innerWidth,frame.right-box(dlg).right),
     issues:bad.map(e=>e.id||e.className||e.tagName)};
   },checkBase);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:86});
   assert.deepEqual(stats.amounts,amounts,key);assert.ok(stats.inView,key);
   if(!checkBase){
    assert.ok(stats.valueFont>=16*scale/100,key);assert.ok(stats.min>=44,key);assert.ok(stats.buttonFont>=14*scale/100,key);
    if(view!=='paga')assert.ok(stats.inputFont>=16*scale/100,key);
    assert.deepEqual(stats.lines,[1,1,1],key);assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);
   }
   if(view==='saldo'){
    const reviewKey='revisao-'+width+'-'+scale;
    await section.locator('[data-full-balance]').click();
    const review=p.locator('#orderReceiptReview');
    await review.waitFor();
    assert.match(await review.locator('[data-entry]').innerText(),/40,00\s*€.*Transferência/);
    assert.match(await review.locator('[data-balance]').innerText(),/0,00\s*€/);
    const info=await review.evaluate(node=>{
     const buttons=[...node.querySelectorAll('button')],bounds=node.getBoundingClientRect();
     const font=el=>parseFloat(getComputedStyle(el).fontSize);
     const cancel=buttons.find(b=>b.textContent.trim()==='Cancelar');
     const range=document.createRange();range.selectNodeContents(cancel);
     const cancelLines=new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top))).size;
     return {width:node.clientWidth,height:node.offsetHeight,cancelLines,buttonFont:Math.min(...buttons.map(font)),
      valueFont:font(node.querySelector('[data-entry]')),min:Math.min(...buttons.map(b=>b.offsetHeight)),
      overflow:Math.max(0,...[node,...node.querySelectorAll('*')].map(e=>e.scrollWidth-e.clientWidth)),
      inView:bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight};
    });
    console.log(reviewKey,JSON.stringify(info));
    if(output)await p.screenshot({path:path.join(output,reviewKey+'.jpg'),quality:86});
    if(!checkBase){
     assert.equal(info.cancelLines,1,reviewKey);
     assert.ok(info.inView&&info.min>=44&&info.overflow===0,reviewKey);
     assert.ok(info.buttonFont>=14*scale/100&&info.valueFont>=16*scale/100,reviewKey);
    }
    await review.getByRole('button',{name:'Cancelar',exact:true}).click();
    await review.waitFor({state:'detached'});
   }
   assert.ok(await snapshot()===before,'A consulta ou o cancelamento alterou os dados');
  }
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('PASS 40 estados, pagamento parcial, saldo após entrega, revisão, pagamento integral e montantes elevados, sem gravações nem ligações externas');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,
  args:['--disable-dev-shm-usage','--lang=pt-PT','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  env:{...process.env,LANG:'pt_PT.UTF-8',LANGUAGE:'pt_PT',LC_ALL:'pt_PT.UTF-8'}});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
