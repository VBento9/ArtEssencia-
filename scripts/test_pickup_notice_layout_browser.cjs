'use strict';
// Aviso de levantamento na ficha da encomenda. Apenas dados fictícios e ficheiros locais.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..'));
const output=process.env.AE_TEST_SCREENSHOTS;
const origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
async function run(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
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
 await p.evaluate(()=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};queueOrderBusinessSyncV1757=()=>{};
  // Nunca contactar os destinatários nem abrir uma aplicação externa.
  window.open=()=>{throw Error('Abertura externa inesperada')};
  sendEmailReplyPayloadV179=async()=>{throw Error('Envio inesperado')};
  const api=window.ArtEssenciaOrderPickupNotice;
  const item={code:'V01',name:'Vela de ensaio',qty:1,price:10,cost:4};
  const o={id:'ENS-01',status:'Pronta',client:'Cliente de ensaio',clientId:'F1',source:'manual',paid:0,
   deliveryMethod:'local_pickup',delivery:'2027-01-08',created:'2027-01-03',items:[item]};
  const add=(event,data,at)=>{o.pickupNoticeV1=api.record(o,event,data,at)};
  add('notice_confirmed',{channel:'Email'},'2027-01-03T11:30:00Z');
  const waiting=structuredClone(o);
  add('appointment_confirmed',{place:'Ateliê de ensaio',date:'2027-01-06',time:'14:30'},'2027-01-03T13:15:00Z');
  add('reset',{},'2027-01-04T10:00:00Z');
  add('notice_confirmed',{channel:'WhatsApp Business'},'2027-01-04T10:15:00Z');
  add('appointment_confirmed',{place:'Ateliê de ensaio · Entrada do jardim',date:'2027-01-08',time:'16:00'},'2027-01-05T11:15:00Z');
  db.orders=[waiting,{...o,id:'ENS-02'}];db.clients=[{id:'F1',name:o.client,phone:'+351 000 000 000',email:'levantamento.ensaio@example.invalid'}];
  db.products=[{...item,category:'Vela'}];db.productionRuns=[];db.cash=[];db.purchases=[];db.stockMoves=[];
  go('orders');showOrder('ENS-01');
 });
 p.setDefaultTimeout(12000);
 const confirms=[];
 p.on('dialog',async q=>{confirms.push(q.message());await q.dismiss()});
 p.on('popup',()=>errors.push('Janela externa'));p.on('download',()=>errors.push('Transferência inesperada'));
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const dlg=p.locator('#orderDialog'),section=dlg.locator('[data-pickup-notice="v1"]');
 await section.waitFor();
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.clients,db.products,db.stock,db.stockMoves,db.productionRuns,db.cash,db.purchases,localStorage.getItem(KEY)]));
 const before=await snapshot(),button=name=>section.getByRole('button',{name,exact:true});
 const trigger=section.getByRole('button',{name:/^Avisar cliente/}),history=section.locator('details');
 const draft=section.locator('textarea'),track=section.locator('input[type=date]');
 const checkBase=!!process.env.AE_TEST_BASELINE;
 async function open(id){
  await p.evaluate(id=>{document.getElementById('orderDialog').close();showOrder(id)},id);
  await section.waitFor();await p.locator('#orderDetail[data-order-id="'+id+'"]').waitFor();
 }
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(view){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(()=>document.fonts.ready);
   const stats=await section.evaluate((root,view)=>{
    const $=s=>root.querySelector(s),box=e=>e.getBoundingClientRect(),dlg=root.closest('dialog');
    const trigger=$('button[aria-expanded]'),message=$('textarea'),history=$('details'),head=dlg.querySelector(':scope > .card > div:first-child');
    const anchor={agendamento:root,historico:history,mensagem:trigger,contacto:message.closest('label')}[view];
    dlg.scrollTop+=box(anchor).top-box(head).bottom-9;
    const visible=[...root.querySelectorAll('*:not(option)')].filter(e=>box(e).width&&box(e).height&&!e.closest('details:not([open]) > :not(summary)'));
    const controls=visible.filter(e=>e.matches('button,input,textarea,select,summary'));
    const frame=box(root),bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('input,select,textarea')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    const font=e=>parseFloat(getComputedStyle(e).fontSize);
    const sameLine=(a,b)=>Math.abs(box(a).bottom-box(b).bottom)<2;
    const columns=box($('input[type=date]')).width>0&&sameLine($('input[type=date]'),$('input[type=time]'));
    return {columns,width:root.clientWidth,height:root.offsetHeight,trigger:Math.round(box(trigger).top-frame.top),
     triggerHeight:trigger.offsetHeight,history:history.offsetHeight,summary:history.querySelector('summary').offsetHeight,
     inputFont:font($('input[type=date]')),buttonFont:font(trigger),message:message.offsetHeight,
     msgFont:font(message),min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(0,root.scrollWidth-root.clientWidth,-frame.left,frame.right-innerWidth,frame.right-box(dlg).right),
     issues:bad.map(e=>e.id||e.className||e.tagName)};
   },view);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:86});
   if(!checkBase){
    if(width>=800)assert.equal(stats.columns,true,key);
    if(view==='agendamento')assert.ok(stats.trigger<100,key);
    assert.ok(stats.min>=44,key);assert.ok(stats.inputFont>=16*scale/100&&stats.buttonFont>=14*scale/100,key);
    if(stats.message)assert.ok(stats.msgFont>=16*scale/100,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);
   }
  }
  await open('ENS-01');
  assert.match(await section.innerText(),/A aguardar resposta/);
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  await section.locator('input[type=text]:visible').first().fill('Ateliê de ensaio');
  await track.fill('2027-01-08');await section.locator('input[type=time]').fill('16:00');
  await section.locator('select').selectOption('Email');
  await p.evaluate(()=>document.activeElement?.blur());await check('agendamento');
  await button('Confirmar agendamento').click();assert.match(confirms.shift(),/cliente acordou/);
  await trigger.click();assert.equal(await trigger.getAttribute('aria-expanded'),'true');
  await draft.waitFor();assert.ok(await section.getByLabel('Local de levantamento',{exact:true}).evaluate(e=>e===document.activeElement));assert.match(await draft.inputValue(),/ENS-01/);
  const fields=section.locator('div:has(> label > textarea) input[type=text]');
  await fields.nth(0).fill('Ateliê de ensaio');
  await fields.nth(1).fill('sexta-feira às 16h');await fields.nth(2).fill('sábado às 11h');
  await button('Atualizar mensagem').click();
  const msg=await draft.inputValue();assert.match(msg,/sexta-feira às 16h ou sábado às 11h/);
  assert.match(msg,/Ateliê de ensaio/);assert.match(await fields.last().inputValue(),/ENS-01/);
  await p.evaluate(()=>document.activeElement?.blur());await check('mensagem');
  await check('contacto');
  await draft.fill('Rascunho de ensaio');await button('Atualizar mensagem').click();
  assert.match(confirms.shift(),/Substituir/);assert.equal(await draft.inputValue(),'Rascunho de ensaio');
  await trigger.click();assert.ok(await draft.isHidden());await trigger.click();
  assert.equal(await draft.inputValue(),'Rascunho de ensaio');assert.equal(await track.inputValue(),'2027-01-08');
  await open('ENS-02');
  assert.ok(await button('Registar aviso enviado').isDisabled());
  await history.locator('summary').click();await history.locator('li').first().waitFor();
  assert.equal(await history.locator('li').count(),5);
  assert.match(await history.locator('li').first().innerText(),/Entrada do jardim/);
  if(!checkBase)assert.match(await history.locator('li').first().innerText(),/Levantamento a 08\/01\/2027 às 16:00/);
  await check('historico');
  await button('Voltar a combinar').click();assert.match(confirms.shift(),/Desmarcar/);
  assert.deepEqual(confirms,[]);assert.ok(await snapshot()===before,'A consulta ou o cancelamento alterou os dados');
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('PASS 32 estados, agendamento, histórico, proposta, contactos e cancelamentos sem envio nem gravação');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage','--lang=pt-PT'],env:{...process.env,LANG:'pt_PT.UTF-8',LANGUAGE:'pt_PT',LC_ALL:'pt_PT.UTF-8'}});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
