'use strict';
// Códigos promocionais e raspadinhas na ficha da encomenda. Apenas dados fictícios e ficheiros locais.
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
 await p.evaluate(()=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};queueOrderBusinessSyncV1757=()=>{};
  // Nunca contactar os destinatários nem abrir uma aplicação externa.
  window.open=()=>{throw Error('Abertura externa inesperada')};
  sendEmailReplyPayloadV179=async()=>{throw Error('Envio inesperado')};
  const item={code:'V01',name:'Vela de ensaio',qty:2,price:10,cost:4};
  const order={id:'ENS-01',_rid:'ens-01',status:'Pronta',client:'Cliente de ensaio',clientId:'F1',
   source:'manual',paid:0,deliveryMethod:'local_pickup',delivery:'2027-01-08',created:'2027-01-03',items:[item]};
  const gift={...structuredClone(order),id:'ENS-02',_rid:'ens-02',campaignPromo:{code:'VELA-AABBCCDDEE11'},discountTotal:0,
   promoCustomBenefit:{label:'Oferta de uma vela pequena',instructions:'Juntar à encomenda numa caixa de oferta.',status:'pending'}};
  db.orders=[order,gift];db.clients=[{id:'F1',name:order.client}];db.products=[{...item,category:'Vela'}];
  db.productionRuns=[];db.cash=[];db.purchases=[];db.stockMoves=[];
  go('orders');showOrder('ENS-01');
  // Simular apenas a disponibilidade do serviço de leitura. O navegador permanece isolado.
  Object.defineProperty(navigator,'onLine',{value:true,configurable:true});
  const calls=window.promoReadCalls=[];
  function unexpected(){calls.push('inesperado');throw Error('Operação fora do ensaio de leitura')}
  syncSingleOrderToCloud=syncOrderBusinessStateV1757=unexpected;
  ensureCloudSession=async()=>({id:'ENS-UTILIZADOR'});
  initCloudClient=()=>({
   async rpc(name,args){
    if(name!=='artessencia_promo_checkout_v1'||args.p_action!=='preview'||args.p_order!=='ens-01'||args.p_code!=='VELA-ABCD12345678')unexpected();
    calls.push('validar');
    return {data:{ok:true,application:{prize:{label:'Desconto de 10 %'},total:18}}};
   },
   from(table){
    if(table!=='ae_promo_codes_v1')unexpected();
    return {select(columns){
     if(columns!=='code,state')unexpected();
     return {async eq(column,id){
      if(column!=='origin_order_id'||id!=='ENS-01')unexpected();
      calls.push('consultar');
      return {data:[{code:'LUZ-001122334455',state:'delivered'},{code:'LUZ-66778899AABB',state:'used'}]};
     }};
    }};
   }
  });
 });
 p.setDefaultTimeout(15000);
 p.on('dialog',async q=>{errors.push('Confirmação inesperada');await q.dismiss()});
 p.on('popup',()=>errors.push('Janela externa'));p.on('download',()=>errors.push('Transferência inesperada'));
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const dlg=p.locator('#orderDialog'),section=dlg.locator('#aeOrderPromotionsV1');
 await section.waitFor();
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.clients,db.products,db.stock,db.stockMoves,db.productionRuns,db.cash,db.purchases,localStorage.getItem(KEY)]));
 const before=await snapshot(),button=name=>section.getByRole('button',{name,exact:true});
 const code=section.getByLabel('Código promocional ou voucher de campanha da encomenda',{exact:true});
 const cards=section.getByLabel('Raspadinhas entregues nesta encomenda',{exact:true});
 const checkBase=!!process.env.AE_TEST_BASELINE;
 async function open(id){
  await p.evaluate(id=>{document.getElementById('orderDialog').close();showOrder(id)},id);
  await section.waitFor();await p.locator('#orderDetail[data-order-id="'+id+'"]').waitFor();
 }
 const expected=[];
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(view){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(()=>{document.activeElement?.blur();return document.fonts.ready});
   const stats=await section.evaluate((root,view)=>{
    const $=s=>root.querySelector(s),box=e=>e.getBoundingClientRect(),dlg=root.closest('dialog');
    const head=dlg.querySelector(':scope > .card > div:first-child');
    const code=$('input[aria-label^="Código promocional"]'),cards=$('input[aria-label^="Raspadinhas"]');
    const buttons=[...root.querySelectorAll('button')],associate=buttons.find(b=>b.textContent.includes('Associar raspadinhas'));
    const top=box(head).bottom+9,room=Math.min(box(dlg).bottom,innerHeight)-top-18;
    const offer=[...root.querySelectorAll('p')].find(e=>e.textContent.includes('Por preparar'));
    const confirm=buttons.find(b=>b.textContent.includes('Confirmar oferta preparada'));
    const last=view==='oferta'?Math.max(box(offer).bottom,box(confirm).bottom):box(root).bottom;
    const shift=['raspadinhas','oferta'].includes(view)&&last>box(root).top+room?
     Math.max(box($('h3')).bottom-box(root).top+2,last-box(root).top-room):0;
    dlg.scrollTop+=box(root).top-top+shift;
    const visible=[...root.querySelectorAll('*')].filter(e=>box(e).width&&box(e).height);
    const controls=visible.filter(e=>e.matches('button,input,textarea,select,summary'));
    const frame=box(root),bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('input,select,textarea')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    const font=e=>parseFloat(getComputedStyle(e).fontSize);
    const status=[...root.querySelectorAll('[role=status]')].find(e=>e.textContent.trim());
    const focus=view==='oferta'?[offer,confirm]:view==='raspadinhas'?[cards,associate,status,buttons.find(b=>b.textContent.includes('Ver raspadinhas'))]:[];
    const inView=focus.every(e=>box(e).top>=box(head).bottom-1&&box(e).bottom<=Math.min(box(dlg).bottom,innerHeight)+1);
    return {inView,width:root.clientWidth,height:root.offsetHeight,codeWidth:code.offsetWidth,cardsWidth:cards.offsetWidth,
     inputFont:Math.min(font(code),font(cards)),buttonFont:Math.min(...buttons.map(font)),statusFont:status?font(status):0,
     cardsFirst:box(cards).top<=box(associate).top,min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(0,root.scrollWidth-root.clientWidth,-frame.left,frame.right-innerWidth,frame.right-box(dlg).right),
     issues:bad.map(e=>e.id||e.className||e.tagName)};
   },view);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:86});
   assert.ok(stats.inView,key);
   if(!checkBase){
    assert.ok(stats.min>=44,key);assert.ok(stats.inputFont>=16*scale/100&&stats.buttonFont>=14*scale/100,key);
    assert.ok(stats.cardsFirst,key);assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);
   }
  }
  await open('ENS-01');
  assert.equal(await code.getAttribute('maxlength'),'24');
  assert.ok(await button('Aplicar à encomenda').isVisible());
  await code.fill('VELA-ABCD12345678');await check('codigo');
  await button('Validar código').click();expected.push('validar');
  assert.match(await section.innerText(),/Desconto de 10 %.*18,00\s*€/);
  await check('validacao');
  await open('ENS-01');
  await button('Ver raspadinhas associadas').click();expected.push('consultar');
  assert.match(await section.innerText(),/LUZ-001122334455.*Entregue/);
  assert.match(await section.innerText(),/LUZ-66778899AABB.*Utilizado/);
  await cards.fill('LUZ-112233445566');await check('raspadinhas');
  await open('ENS-02');
  assert.match(await section.innerText(),/VELA-AABBCCDDEE11/);
  assert.match(await section.innerText(),/Por preparar/);
  assert.ok(await button('Confirmar oferta preparada').isVisible());
  assert.equal(await button('Aplicar à encomenda').count(),0);
  await check('oferta');
  assert.deepEqual(await p.evaluate(()=>window.promoReadCalls),expected);
  assert.ok(await snapshot()===before,'A consulta alterou os dados');
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);await ctx.close();
 console.log('PASS 32 estados, código, validação, raspadinhas e oferta, sem gravações nem ligações externas');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,
  args:['--disable-dev-shm-usage','--lang=pt-PT','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
  env:{...process.env,LANG:'pt_PT.UTF-8',LANGUAGE:'pt_PT',LC_ALL:'pt_PT.UTF-8'}});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
