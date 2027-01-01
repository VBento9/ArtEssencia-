'use strict';
// Extrato de conta e repartição de pagamentos. Apenas dados fictícios e ficheiros locais.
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
  db.clients=[{id:'CLI-A',name:'Ana de Oliveira · Ensaio',email:'ana.ensaio@example.invalid'},
   {id:'CLI-B',name:'Cliente de controlo',email:'controlo@example.invalid'}];
  db.settings.businessPhone='900 000 000';db.settings.iban='PT00 0000 0000 0000 0000 0000 0';
  const order=(id,status,price,paid,delivery,i=0)=>({id,status,paid,delivery,created:'2026-12-15',source:'manual',
   clientId:db.clients[i].id,client:db.clients[i].name,email:db.clients[i].email,notes:'Nota interna de ensaio',
   paymentHistory:paid?[{amount:paid,method:'Dinheiro',date:'2026-12-16'}]:[],
   items:[{name:'Vela de ensaio',qty:1,price,cost:4}]});
  db.orders=[order('ENS-001','Entregue',25.01,10,'2026-12-18'),order('ENS-002','Entregue',12,0,'2026-12-21'),
   order('ENS-003','Pronta',18,0,'2026-12-29'),order('ENS-004','Em produção',30,20,'2026-12-31'),
   order('OUT-001','Entregue',777,0,'2026-12-20',1)];
  db.quotes=[];db.cash=[];db.stock=[];db.products=[];db.productionRuns=[];
  go('clients');
 });
 p.on('dialog',async d=>{errors.push('Confirmação inesperada');await d.dismiss()});
 p.on('download',()=>errors.push('Transferência inesperada'));
 p.on('popup',()=>errors.push('Janela externa inesperada'));
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.clients,db.orders,db.quotes,db.cash,db.stock,db.products,db.productionRuns,localStorage.getItem(KEY)]));
 const before=await snapshot(),dlg=p.locator('#aeStatement'),form=dlg.locator('#aeBatchPayment');
 const button=name=>dlg.getByRole('button',{name,exact:true});
 const part=n=>form.locator('[aria-label="Parcela ENS-00'+n+'"]');
 const amount=form.locator('#aePaymentAmount'),method=form.locator('#aePaymentMethod');
 const allocations=()=>form.locator('input[aria-label^="Parcela "]').evaluateAll(fields=>fields.map(x=>x.value));
 const selected=()=>form.locator('input[type=checkbox]').evaluateAll(fields=>fields.map(x=>x.checked));
 const submit=button('Confirmar pagamento');
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(view){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(()=>document.fonts.ready);
   const stats=await dlg.evaluate((d,state)=>{
    d.scrollTop=state==='parcelas'?d.scrollHeight:0;
    const box=e=>e.getBoundingClientRect(),frame=box(d);
    if(state==='selecao'){
     const header=[...d.children].find(e=>getComputedStyle(e).position==='sticky'&&getComputedStyle(e).top!=='auto');
     d.scrollTop=Math.max(0,box(d.querySelector('#aeBatchPayment')).top-(header?box(header).bottom:frame.top)-12);
    }
    const visible=[...d.querySelectorAll('*')].filter(e=>box(e).width&&box(e).height);
    const controls=visible.filter(e=>e.matches('button,input,select,textarea')).map(e=>
     e.matches('input[type=checkbox]')?e.labels[0]||e:e);
    const bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('input,select,textarea')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    const field=d.querySelector('#aePaymentAmount');
    return {width:d.clientWidth,height:d.scrollHeight,viewport:d.clientHeight,
     inputFont:field?parseFloat(getComputedStyle(field).fontSize):undefined,
     min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(d.scrollWidth-d.clientWidth,-frame.left,frame.right-innerWidth),
     issues:bad.map(e=>e.id||e.className||e.tagName)};
   },view);
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    if(view!=='extrato')assert.ok(stats.inputFont>=16*scale/100,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);
   }
  }
  await p.locator('#clientsCards [data-statement-client="CLI-A"]').click();
  await dlg.waitFor();
  assert.match(await dlg.innerText(),/55,01/);
  assert.doesNotMatch(await dlg.innerText(),/OUT-001|Nota interna de ensaio/);
  await check('extrato');
  if(!process.env.AE_TEST_BASELINE){
   const entry=dlg.locator('.statement-pay');
   assert.match(await entry.innerText(),/55,01/);
   assert.ok(await entry.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest('dialog').getBoundingClientRect().bottom));
  }
  const only=dlg.getByLabel('Só entregues',{exact:true});
  await only.check();
  if(!process.env.AE_TEST_BASELINE)assert.match(await dlg.locator('.statement-pay').innerText(),/27,01/);
  assert.match(await dlg.innerText(),/27,01/);
  assert.doesNotMatch(await dlg.innerText(),/ENS-003|ENS-004/);
  await only.uncheck();
  await button('Registar pagamento').click();
  await form.waitFor();
  assert.ok(await only.isHidden());
  assert.equal(await dlg.locator('[hidden]:visible').count(),0);
  await button('Entregues').click();
  assert.deepEqual(await selected(),[true,true,false,false]);
  assert.ok(await part(3).isDisabled()&&await part(4).isDisabled());
  await button('Metade').click();
  assert.equal(await amount.inputValue(),'13,51');
  assert.deepEqual(await allocations(),['13,51','0,00','0,00','0,00']);
  await check('selecao');
  await button('Total').click();
  assert.equal(await amount.inputValue(),'27,01');
  await button('Limpar seleção').click();
  assert.deepEqual(await selected(),[false,false,false,false]);assert.ok(await submit.isDisabled());
  await button('Todas').click();
  await button('Total').click();
  assert.equal(await amount.inputValue(),'55,01');
  assert.deepEqual(await allocations(),['15,01','12,00','18,00','10,00']);
  await button('Metade').click();
  assert.equal(await amount.inputValue(),'27,51');
  const half=['15,01','12,00','0,50','0,00'];
  assert.deepEqual(await allocations(),half);assert.ok(await submit.isDisabled());
  await method.selectOption('MB Way');assert.ok(await submit.isEnabled());
  await part(1).fill('16,00');assert.ok(await submit.isDisabled());
  await button('Repartir automaticamente').click();
  assert.deepEqual(await allocations(),half);assert.ok(await submit.isEnabled());
  await part(1).fill('13,01');assert.ok(await submit.isDisabled());
  await part(2).fill('11,50');await part(3).fill('3,00');
  assert.deepEqual(await allocations(),['13,01','11,50','3,00','0,00']);
  assert.ok(await submit.isEnabled());assert.equal(await method.inputValue(),'MB Way');
  assert.match(await form.innerText(),/27,50/);
  await check('parcelas');
  await button('Voltar ao extrato').click();
  await form.waitFor({state:'detached'});
  assert.ok(await only.isVisible());
  assert.match(await dlg.innerText(),/55,01/);
  await button('Fechar').click();
  await dlg.waitFor({state:'detached'});
  assert.ok(await snapshot()===before,'Coleções ou armazenamento alterados');
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 24 estados, extrato, entregues, metade, total, repartição manual e automática, regresso e fecho sem gravação ou envio');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
