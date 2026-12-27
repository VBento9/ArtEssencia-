'use strict';
// Ensaio integral no navegador, só com dados fictícios e sem chamadas externas.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'..',process.env.AE_TEST_BUILD==='1'?'public':'.');
const source=file=>fs.readFileSync(path.join(dir,file),'utf8');
const uuid='1234aabc-1234-4321-8123-456789012345';
const html=source('index.html').replace(/https:\/\/[a-z0-9]+\.supabase\.co/g,'https://data.invalid')
 .replace(/sb_publishable_[a-zA-Z0-9_-]+/g,'sb_publishable_simulacao')
 +'<script>window.cloudStartup=async()=>{window.syncStarted=true;await new Promise(()=>{})}</script>';
const sdk=`(()=>{
 const user={id:'11111111-2222-4333-8444-555555555555',email:'exemplo@example.invalid'};
 const session={user,expires_at:Math.floor(Date.now()/1000)+3600};
 const {uuid,status,kind}=window.sim;
 const item={version:1,quantity:2,product_ref:'DEMO-1',price_mode:'fixed',unit_price:6,colors:[],fragrance:''};
 const order={request_id:uuid,user_id:user.id,status,customer_name:'Cliente fictício',phone:'',email:'',products:['DEMO-1'],
   personalization:{request_kind:'catalog_contact',intent:'order',requested_order:{version:2,items:[item]},...(status==='converted'?{linked_order_id:'DEMO-001'}:{})},
   created_at:'2026-01-02T08:30:00Z',event_date:'2099-12-01',notes:'Exemplo'};
 if(kind==='info')order.personalization={request_kind:'catalog_contact',intent:'information'};
 if(kind==='quote')order.personalization={};
 if(kind==='mixed')order.personalization.requested_order.items.push({...item,price_mode:'quote',unit_price:null});
 if(kind==='foreign')order.user_id='outra-conta';
 const fixtures=[order];
 if(kind==='old')for(let i=0;i<101;i++)fixtures.unshift({...order,request_id:'historico-'+i,status:'converted'});
 const writes=window.writes=[],reads=window.reads=[],calls=window.calls=[];
 const deny=op=>{writes.push(op);throw Error('Tentativa de escrita em ensaio')};
 function query(table){
  let rows=table==='artessencia_shop_event_requests'?structuredClone(fixtures):[],filters=[],one=false;
  const field=(r,k)=>k.includes('->>')?r.personalization?.[k.split('->>')[1]]:r[k];
  const q={
   select(){return q},order(){return q},
   eq(k,v){filters.push([k,v]);rows=rows.filter(r=>field(r,k)===v);return q},
   neq(k,v){rows=rows.filter(r=>field(r,k)!==v);return q},
   in(k,v){rows=rows.filter(r=>v.includes(field(r,k)));return q},
   or(v){if(v.includes('neq.catalog_contact'))rows=rows.filter(r=>r.personalization?.request_kind!=='catalog_contact');return q},
   limit(n){rows=rows.slice(0,n);return q},
   range(a,b){rows=rows.slice(a,b+1);return q},
   maybeSingle(){one=true;return q},single(){one=true;return q},abortSignal(){return q},
   then(resolve,reject){
    reads.push({table,filters,n:rows.length});
    if(kind==='failure'&&table==='artessencia_shop_event_requests')return Promise.resolve({data:null,error:{message:'Offline'}}).then(resolve,reject);
    if(kind==='switch'&&table==='artessencia_shop_event_requests')cloudUser={id:'outra-conta'};
    return Promise.resolve({data:one?rows[0]||null:rows,error:null}).then(resolve,reject);
   }
  };
  for (const verb of ['insert','delete','update','upsert'])q[verb]=()=>deny(verb);
  return q;
 }
 const client={from:query,rpc:async(name)=>{
  calls.push(name);if(!/^artessencia_(?:catalog_communication_history_v3|get_|list_|read_|check_|load_)/.test(name))deny(name);
  return {data:[],error:null}
 },auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),
 signInWithPassword:async()=>({data:{session,user}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};
 window.supabase={createClient:()=>client};
})();`;
async function scenario(browser,mode,status,kind="order",locked=false){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:393,height:852},isMobile:true,hasTouch:true});
 const page=await ctx.newPage(),errors=[],blocked=[];
 page.setDefaultTimeout(10000);
 page.on('pageerror',err=>errors.push(err.message));
 await page.addInitScript(sim=>window.sim=sim,{uuid,status,kind});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname;
  if(r.request().method()!=='GET'){blocked.push([r.request().method(),u.host,p]);return r.abort()}
  if(u.hostname==='cdn.jsdelivr.net'&&p.includes('supabase-js@'))return r.fulfill({contentType:'application/javascript',body:sdk});
  if(u.hostname!=='backoffice.invalid')return r.abort();
  if(p==='/')return r.fulfill({contentType:'text/html',body:html});
  if(r.request().resourceType()==='image')return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"/>'});
  if(/^\/[a-zA-Z0-9./_-]+\.(?:css|js|json)$/.test(p)&&!p.includes('..')&&fs.existsSync(dir+p))
    return r.fulfill({contentType:p.endsWith('.js')?'application/javascript':p.endsWith('.css')?'text/css':'application/json',body:source(p.slice(1))});
  if(/\.(css|js)$/.test(p))errors.push('Falta '+p);
  return r.abort();
 });
 const state=()=>page.evaluate(()=>({
  active:document.querySelector('.screen.active')?.id,lock:!unlocked||document.querySelector('.app')?.inert,
  toast:document.querySelector('#toast')?.textContent,
  tab:document.querySelector('#catalogOrderInboxSectionV1 [aria-pressed=true]')?.textContent,
  order:document.querySelector('#catalogOrderInboxV1')?.innerText.includes('1234AABC'),
  contact:document.querySelector('#catalogDirectInboxV1')?.innerText.includes('1234AABC'),
  event:document.querySelector('#eventRequestsV1276')?.innerText.includes('Cliente fictício'),
  modal:document.querySelector('dialog[open]')?.id,
  orderCount:db.orders.length,quoteCount:db.quotes.length,writes:window.writes,
  reads:window.reads?.filter(x=>x.table==='artessencia_shop_event_requests'),calls:window.calls
 }));
 try{
  const notify=()=>page.evaluate(id=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'ArtEssencia_PUSH_EVENT_REQUEST',id}})),uuid);
  await page.goto('https://backoffice.invalid/?teste=sim'+(mode==='url'?'&pushEventRequest='+uuid:'')+'#original',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.syncStarted);
  if(locked){
   if(mode==='message')await notify();
   await page.waitForTimeout(300);
   const before=await state();
   assert.equal(before.lock,true);assert.equal(before.active,'dashboard');
   assert.equal(before.reads.some(q=>q.filters.some(([k])=>k==='request_id')),false);
  }
  await page.locator('#cloudUnlockPasswordV19135').fill('inventada');
  await page.locator('#unlockCloudButtonV19135').tap();
  await page.waitForFunction(()=>unlocked&&!document.querySelector('.app').inert);
  if(kind==='editing')await page.evaluate(()=>{
   go('quotes');document.getElementById('quoteClient').value='Rascunho';
  });
  const initial=await state();
  if(mode==='message'&&!locked)await notify();
  if(kind==='switch'){
   await page.waitForFunction(()=>cloudUser?.id==='outra-conta');
  }else if(['foreign','failure','editing'].includes(kind)){
   await page.waitForFunction(()=>/localizar|edição/.test(document.querySelector('#toast').textContent));
  }else if(kind==='quote'){
   await page.waitForFunction(()=>document.querySelector('#eventRequestsV1276').innerText.includes('Cliente fictício'));
  }else await page.waitForFunction(()=>document.querySelector('#orders.active,#quotes.active'));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const s=await state();
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.deepEqual(s.writes,[]);
  assert.equal(s.lock,false);assert.equal(s.orderCount,initial.orderCount);assert.equal(s.quoteCount,initial.quoteCount);
  if(kind==='editing'){
   assert.equal(s.active,'quotes');assert.equal(await page.locator('#quoteClient').inputValue(),'Rascunho');
   assert.equal(s.event,false);assert.equal(s.contact,false);
  }else if(['foreign','failure','switch'].includes(kind)){
   assert.equal(s.active,'dashboard');assert.equal(s.order,false);assert.equal(s.contact,false);assert.equal(s.event,false);
  }else if(kind==='quote'||kind==='info'){
   assert.equal(s.active,'quotes');assert.equal(s.order,false);
   assert.equal(s.contact,kind==='info');assert.equal(s.event,kind==='quote');
  }else{
   assert.equal(s.active,'orders');
   assert.ok(s.tab.startsWith({new:'Pendentes',reviewing:'Em análise',converted:'Confirmadas',dismissed:'Recusadas'}[status]));
   assert.equal(s.order,true);assert.equal(s.contact,false);assert.equal(s.event,false);
   assert.equal(s.modal,undefined);assert.doesNotMatch(s.toast,/orçamento/i);
   assert.match(await page.locator('#catalogOrderInboxV1 article').first().innerText(),/1234AABC/);
   assert.ok(s.reads.some(q=>q.n&&q.filters.some(([k,v])=>k==='user_id'&&v==='11111111-2222-4333-8444-555555555555')));
   if(kind==='old')assert.ok(s.reads.some(q=>q.filters.some(([k,v])=>k==='request_id'&&v===uuid)));
  }
  console.log('OK',kind,mode,status,locked?'bloqueado':'',s.active);
  assert.equal(new URL(page.url()).searchParams.has('pushEventRequest'),false);
  assert.equal(new URL(page.url()).searchParams.get('teste'),'sim');
  assert.equal(new URL(page.url()).hash,'#original');
 }catch(e){console.error('ERRO',kind,mode,status,e.message,errors,blocked);process.exitCode=1}
 finally{await ctx.close()}
}
async function testCatalogNotifications(browser){
 for(const status of ['new','reviewing','converted','dismissed'])for(const mode of ['url','message'])
  await scenario(browser,mode,status,'order',status==='new');
 for(const kind of ['quote','info','mixed','old','foreign','failure','switch','editing'])
  await scenario(browser,'message','new',kind);
}
module.exports=testCatalogNotifications;
if(require.main===module)(async()=>{
 const browser=await chromium.launch({headless:true});
 try{await testCatalogNotifications(browser)}
 finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
