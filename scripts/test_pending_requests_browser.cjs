'use strict';
// Backoffice completo, com respostas sintéticas e todas as ligações externas bloqueadas.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const fixture=require('../tests/pending-requests-fixture.cjs');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.AE_TEST_CHROMIUM,args:['--disable-dev-shm-usage']});
 try{
 for(const width of (process.argv.length>2?process.argv.slice(2).map(Number):[390,320,800,1440])){
 const ctx=await browser.newContext({viewport:{width,height:900},timezoneId:'Europe/Lisbon',locale:'pt-PT',serviceWorkers:'block'});
 await ctx.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url()),f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/')||!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.abort();
  return r.fulfill({body:fs.readFileSync(f),contentType:mime[path.extname(f)]||'application/octet-stream'});
 });
 const p=await ctx.newPage(),errors=[];
 p.setDefaultTimeout(7000);
 p.on('pageerror',e=>{errors.push(e.message);console.error(String(e))});
 p.on('dialog',d=>d.accept());
 await p.goto(origin);
 await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
 await p.addScriptTag({content:fixture.toString()});
 await p.evaluate(()=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};
  db.products=['Vela em lata de ensaio','Ceras perfumadas para queimador','Arranjo de flores de cera'].map((name,i)=>({name,code:'PR-0'+i,price:8+i,cost:2,category:'Exemplo'}));
  go('dashboard');
  const sample=sampleRequests(db.products,productionLisbonTodayV1());
  window.sample=sample;
  cloudUser=sample.user;cloudClient=sample;cloudStartupDone=true;
  cloudMeta=()=>({verified:true});operationalLocalPendingV1949=()=>false;
  nextManualOrderId=async()=>'AS-2026-0001';
  cloudPullNow=async()=>{
   if(sample.fail==='pull')return false;
   for(const {kind,doc} of sample.documents){
    const target=kind==='order'?db.orders:db.quotes;
    if(!target.some(d=>d._rid===doc._rid))target.push(doc);
   }
   return true;
  };
 });
 const snap=()=>p.evaluate(()=>JSON.stringify([db.orders,db.quotes,db.clients,db.cash,db.stock,db.productionRuns,db.stockMoves]));
 const act=a=>p.locator('[data-pr="'+a+'"]').first().click();
 const field=(k,v)=>p.locator('#prEdit [name="'+k+'"]').fill(v);
 const expectText=async(s,t)=>{await p.locator(s).filter({hasText:t}).first().waitFor()};
 const layout=async name=>{
  for(const size of [100,125]){
   const tag=await p.addStyleTag({content:'html:root{font-size:'+size+'%!important}'});
   const issues=await p.evaluate(()=>{
    const d=document.getElementById('aePendingRequests'),box=d.getBoundingClientRect();
    const bad=box.left<0||box.right>innerWidth+1||d.scrollWidth>d.clientWidth+2?['dialog']:[];
    for(const e of d.querySelectorAll('button,input,textarea,select,dd,p,summary,h2,.pr-record span')){
     const r=e.getBoundingClientRect();if(!r.width)continue;
     if(r.right>box.right+1||r.left<box.left-1||e.matches('button')&&r.height<43||!e.matches('input,textarea,select')&&e.scrollWidth>e.clientWidth+2&&e.clientWidth)
      bad.push([e.tagName,e.className,e.textContent.slice(0,30),r.width,e.scrollWidth,e.clientWidth]);
    }
    return bad;
   });
   assert.deepEqual(issues,[],JSON.stringify({name,size,width,issues}));await tag.evaluate(e=>e.remove());
  }
  if(process.env.AE_SAMPLE_DIR)await p.screenshot({path:path.join(process.env.AE_SAMPLE_DIR,name+width+'.png')});
 };
 try{
 await p.locator('#aeTodayRequests').click();await expectText('#prCount','3 pedidos');
 const before=await snap();
 await layout('list');
 assert.match(await p.locator('.pr-record').first().textContent(),/Em atraso/);
 await p.locator('#prQuery').fill('fragRancia');assert.equal(await p.locator('.pr-record').count(),1);
 await p.locator('#prQuery').fill('');
 await act('filters');await layout('filters');await p.locator('#prDue').selectOption('now');assert.equal(await p.locator('.pr-record').count(),2);
 await p.locator('#prDue').selectOption('all');await p.locator('#prSort').selectOption('action');
 assert.match(await p.locator('.pr-record').first().textContent(),/Confirmar a quantidade/);
 await act('new');await field('client','Ensaio de <texto>');await layout('edit');
 await act('cancel');assert.equal(await p.evaluate(()=>sample.requests.size),3);
 await act('new');await field('client','Cliente <teste>');await act('add');await act('remove');
 const submit=()=>p.locator('#prEdit button[type=submit]').click();
 await p.evaluate(()=>sample.fail='write');await submit();await expectText('#prMessage','por verificar');
 assert.equal(await p.locator('[name=client]').filter({visible:true}).first().inputValue(),'Cliente <teste>');
 await p.evaluate(()=>sample.fail='');await submit();await expectText('#prTitle','Cliente <teste>');
 await act('edit');await field('nextAction','Confirmar telefone');
 await p.evaluate(()=>{const row=[...sample.requests.values()].at(-1);row.revision++;row.data.nextAction='Edição concorrente'});
 await submit();await expectText('#prMessage','noutro dispositivo');await act('verify');await expectText('#prBody','Edição concorrente');
 await act('archive');await act('restore');await act('edit');
 await field('contact','900000007');await field('desiredDate','2027-01-21');await field('personalization','Embalagem com laço');
 await field('notes','Cartão de oferta');await field('nextAction','Verificar personalização');await field('followUp','2027-01-01');
 await p.selectOption('#prEdit [name=status]','ready');await submit();await act('order');await expectText('#prBody','Adiciona pelo menos');
 assert.equal(await p.locator('#prConfirm').count(),0);
 await act('edit');await p.locator('#prLines input').first().fill('PR-01');await p.locator('#prLines input').last().fill('3');
 await submit();await layout('detail');await act('order');await layout('review');
 await act('cancel');assert.equal(await snap(),before);
 await act('order');
 const confirm=async()=>{
  for(const x of await p.locator('#prConfirm input').all())await x.check();
  await p.locator('#prConfirm button[type=submit]').click();
 };
 await p.evaluate(()=>db.products[1].price++);await confirm();await expectText('#prMessage','mudaram');
 assert.equal(await p.evaluate(()=>sample.documents.length),0);
 await p.evaluate(()=>sample.fail='reply');await confirm();await expectText('#prMessage','por verificar');
 await p.evaluate(()=>sample.fail='');await act('verify');await expectText('#prBody','AS-2026-0001');
 assert.equal(await p.locator('[data-pr=order]').count(),0);
 assert.equal(await p.evaluate(()=>sample.documents.length),1);
 await layout('converted');
 await act('back');await act('filters');await p.locator('#prState').selectOption('ready');await act('show');
 await act('quote');await layout('quote');await p.evaluate(()=>sample.fail='pull');await confirm();
 await expectText('#prMessage','Sincroniza o Backoffice');await p.evaluate(()=>sample.fail='');
 assert.equal(await p.evaluate(()=>sample.documents.length),2);
 assert.equal(await snap(),before);
 await act('destination');await p.locator('#quotes.active').waitFor();
 assert.equal(await p.locator('#quotes .qh-toolbar-1965 input').inputValue(),'ORC-2026-0001');
 await p.evaluate(()=>go('orders'));await p.locator('#aeOpenPendingRequests').click();await act('filters');await p.locator('#prState').selectOption('converted');
 assert.equal(await p.locator('.pr-record').count(),2);
 await p.locator('.pr-record').filter({hasText:'AS-2026-0001'}).click();await act('destination');
 await p.locator('#orderDialog[open]').waitFor();
 await p.evaluate(()=>{document.querySelector('#orderDialog').close()});
 await p.locator('#aeOpenPendingRequests').click();await act('new');await p.evaluate(()=>suspendManualOrderV1());
 assert.equal(await p.locator('#aePendingRequests[open]').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS',width,'100/125%, filtros, edição, arquivo, falhas, conversão e destinos');
 }catch(e){console.error((await p.locator('#aePendingRequests').allTextContents()).join(' ').slice(0,650));throw e}
 await ctx.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
