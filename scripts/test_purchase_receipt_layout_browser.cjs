'use strict';
// Receção de compras e escolha do movimento de Caixa. Apenas dados fictícios e ficheiros locais.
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
  const wax='Cera vegetal de soja para velas em recipiente',wick='Pavio de algodão com suporte metálico';
  const supplier='Ateliê do Vale';
  db.stock=[{name:wax,unit:'g',qty:200,min:100,unitCost:.01,preferredSupplier:supplier},
   {name:wick,unit:'un',qty:4,min:5,unitCost:.2,preferredSupplier:supplier}];
  db.purchases=[{id:'COMP-001',item:wax,qty:50,total:.50,unitCost:.01,baseUnit:'g',supplier,status:'ordered',
   date:'2026-12-28',expectedReceiptV1:'2026-12-31',cashId:null},
   {id:'COMP-002',item:wick,qty:18,total:3.60,unitCost:.2,baseUnit:'un',supplier,status:'ordered',
    date:'2026-12-27',method:'Transferência',cashId:'PAGO-002',receiptProofV1:true}];
  db.cash=[{id:'PAGO-ENS',type:'Despesa',date:'2026-12-28',value:.50,method:'MB Way',source:'manual',
   desc:'Ateliê de ensaio · Cera de soja em recipiente · Referência de teste P1000'},
   {id:'PAGO-002',purchaseId:'COMP-002',type:'Despesa',date:'2026-12-27',value:3.60,method:'Transferência',
    source:'purchase',desc:'Ateliê do Vale · Pavios de algodão com suporte metálico · Referência de teste P1001'}];
  db.clients=[];db.orders=[];db.products=[];db.productionRuns=[];db.stockMoves=[];db.quotes=[];db.costMeta={};
  go('purchases');
  document.getElementById('purchaseSupplier').value='Rascunho de ensaio';
 });
 p.on('dialog',async d=>{errors.push('Confirmação inesperada');await d.dismiss()});
 p.on('download',()=>errors.push('Transferência inesperada'));
 p.setDefaultTimeout(12000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.clients,db.orders,db.purchases,db.cash,db.stock,db.stockMoves,
  db.products,db.costMeta,db.productionRuns,localStorage.getItem(KEY)]));
 const before=await snapshot(),dlg=p.locator('#purchaseReceiptV1');
 const amount=dlg.locator('#receiptQtyV1'),money=dlg.locator('#receiptMoneyV1'),choice=dlg.locator('#receiptChoiceV1');
 const submit=dlg.locator('button[type=submit]'),status=dlg.locator('[role=status]');
 async function open(id){
  await p.locator('#purchasesBody button[onclick*="receivePurchaseV135"][onclick*="'+id+'"]').click();
  await dlg.waitFor();
 }
 async function cancel(){
  await dlg.getByRole('button',{name:'Cancelar',exact:true}).click();
  await dlg.waitFor({state:'detached'});
  assert.equal(await p.locator('#purchaseSupplier').inputValue(),'Rascunho de ensaio');
  assert.ok(await snapshot()===before,'Compras, stock, Caixa ou armazenamento alterados');
 }
 async function selection(value){
  assert.equal(await money.inputValue(),value);
  if(process.env.AE_TEST_BASELINE)return;
  assert.equal(await choice.count(),1);
  if(!value||value==='new')assert.ok(await choice.isHidden());
  else{
   assert.ok(await choice.isVisible());
   assert.equal(await choice.textContent(),await money.evaluate(s=>s.selectedOptions[0].textContent));
  }
 }
 for(const width of [320,390,800,1440])for(const scale of [100,125]){
  await p.setViewportSize({width,height:900});
  const sheet=await p.addStyleTag({content:'html:root{font-size:'+scale+'%!important}'});
  async function check(view){
   const key=view+'-'+width+'-'+scale;
   await p.evaluate(()=>document.fonts.ready);
   const stats=await dlg.evaluate(host=>{
    host.scrollTop=0;
    const field=host.querySelector('#receiptMoneyV1'),input=host.querySelector('#receiptQtyV1');
    const chosen=host.querySelector('#receiptChoiceV1'),ctx=document.createElement('canvas').getContext('2d');
    ctx.font=getComputedStyle(field).font;
    const box=e=>e.getBoundingClientRect(),frame=box(host);
    const visible=[...host.querySelectorAll('*:not(option)')].filter(e=>box(e).width&&box(e).height);
    const controls=visible.filter(e=>e.matches('button,input,select'));
    const bad=visible.filter(e=>box(e).left<frame.left-1||box(e).right>frame.right+1||
     (!e.matches('input,select')&&e.clientWidth&&e.scrollWidth>e.clientWidth+1));
    return {width:host.clientWidth,height:host.scrollHeight,viewport:host.clientHeight,
     inputFont:parseFloat(getComputedStyle(input).fontSize),selectFont:parseFloat(getComputedStyle(field).fontSize),
     available:field.clientWidth,text:Math.ceil(ctx.measureText(field.selectedOptions[0].textContent).width),
     choice:chosen?.offsetHeight||0,min:Math.min(...controls.map(e=>Math.min(box(e).width,box(e).height))),
     overflow:Math.max(host.scrollWidth-host.clientWidth,-frame.left,frame.right-innerWidth),
     issues:bad.map(e=>e.id||e.className||e.tagName)};
   });
   console.log(key,JSON.stringify(stats));
   if(output)await p.screenshot({path:path.join(output,key+'.jpg'),quality:83});
   if(!process.env.AE_TEST_BASELINE){
    assert.ok(stats.inputFont>=16*scale/100&&stats.selectFont>=16*scale/100,key);
    assert.equal(stats.overflow,0,key);assert.deepEqual(stats.issues,[],key);assert.ok(stats.min>=44,key);
   }
  }
  await open('COMP-001');
  assert.equal(await amount.inputValue(),'50');
  assert.ok(await money.isEnabled()&&await submit.isDisabled());await selection('');
  await money.selectOption('PAGO-ENS');await selection('PAGO-ENS');
  assert.ok(await submit.isEnabled());
  assert.match(await status.innerText(),/Sem nova saída/);
  await check('existente');
  // Uma edição da quantidade exige que o utilizador volte a escolher o movimento.
  await amount.fill('20');await selection('');assert.ok(await submit.isDisabled());
  await money.selectOption('PAGO-ENS');await selection('PAGO-ENS');
  await amount.fill('51');await selection('');assert.ok(await submit.isDisabled());
  assert.ok((await status.innerText()).length>0);
  await amount.fill('0');assert.ok(await submit.isDisabled());
  await amount.fill('20');await selection('');assert.ok(await submit.isDisabled());
  await money.selectOption('new');await selection('new');
  assert.ok(await submit.isEnabled());assert.match(await status.innerText(),/30\s*g/);assert.match(await status.innerText(),/0,20/);
  await check('parcial');
  await cancel();
  await open('COMP-002');
  assert.equal(await amount.inputValue(),'18');
  assert.ok(await money.isDisabled()&&await submit.isEnabled());
  assert.equal(await money.locator('option').count(),1);await selection('PAGO-002');
  assert.match(await status.innerText(),/Sem nova saída/);
  await check('paga');
  await amount.fill('1.5');assert.ok(await submit.isDisabled());
  await amount.fill('9');await selection('PAGO-002');
  assert.ok(await money.isDisabled()&&await submit.isEnabled());
  await cancel();
  await sheet.evaluate(e=>e.remove());
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
 console.log('PASS 24 estados, saída existente, receção parcial, compra paga, quantidades inválidas e cancelamento sem gravação');
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
