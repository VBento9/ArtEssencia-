'use strict';
// Ensaio local. Não abre serviços externos nem usa contas reais.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const base=path.resolve(__dirname,'..',process.env.AE_TEST_BUILD==='1'?'public':'.');
const html=fs.readFileSync(path.join(base,'index.html'),'utf8')
 .replace(/https:\/\/[a-z0-9]+\.supabase\.co/g,'https://data.invalid')
 .replace(/sb_publishable_[a-zA-Z0-9_-]+/g,'sb_publishable_simulacao')
 +'<script>window.cloudStartup=async()=>{window.syncStarted=true;await new Promise(()=>{})}</script>';
const sdk=`
const testUser={id:'conta-ficticia',email:'exemplo@example.invalid'};
window.calls=0;window.sessions=0;window.identities=0;
const identity=new Promise(resolve=>window.releaseIdentity=resolve);
const sessionReady=new Promise(resolve=>window.releaseSession=resolve);
window.supabase={createClient:()=>({rpc:async()=>({data:[]}),auth:{
 getSession:async()=>{window.sessions++;if(window.slowSession)await sessionReady;return ({data:{session:window.noSession?null:{user:testUser,expires_at:Math.floor(Date.now()/1000)+3600}}})},
 getUser:async()=>{window.identities++;await identity;if(window.failed)throw Error('offline');return {data:{user:window.mismatch?{id:'conta-distinta'}:testUser}}},
 signInWithPassword:async({email,password})=>{
  window.calls++;
  if(window.slowSignIn)await new Promise(resolve=>window.releaseSignIn=resolve);
  if(email!==testUser.email||password!=='exemplo-ficticio')return {error:Error('credenciais inválidas')};
  return {data:{user:testUser,session:{user:testUser}}};
 },
 onAuthStateChange:fn=>{window.notifyAuth=fn;return {data:{subscription:{unsubscribe(){}}}}}
}})};
`;
async function scenario(browser,name){
 const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width:393,height:852},isMobile:true,hasTouch:true});
 const page=await ctx.newPage();
 const errors=[],missing=[];
 page.on('pageerror',e=>errors.push(String(e).slice(0,200)));
 page.setDefaultTimeout(4500);
 let releaseImage;
 const slowImage=new Promise(resolve=>releaseImage=resolve);
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url()),p=u.pathname;
  if(u.hostname==='cdn.jsdelivr.net'&&p.includes('supabase-js@'))return r.fulfill({contentType:'application/javascript',body:sdk});
  if(u.hostname!=='backoffice.invalid')return r.abort();
  if(p==='/')return r.fulfill({contentType:'text/html',body:html});
  if(r.request().resourceType()==='image'){
   if(name==='imagem'&&p.endsWith('brand-artessencia-transparente.svg'))await slowImage;
   return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"/>'});
  }
  if(/^\/[a-zA-Z0-9./_-]+\.(?:css|js|json)$/.test(p)&&!p.includes('..')&&fs.existsSync(base+p))return r.fulfill({path:base+p});
  if(/\.(css|js)$/.test(p))missing.push(p);
  return r.abort();
 });
 const state=()=>page.evaluate(()=>({
  active:typeof unlocked!=='undefined'&&unlocked,
  inert:document.querySelector('.app')?.inert,
  lock:!!document.querySelector('#lockScreen')?.offsetWidth,
  gate:!!document.querySelector('#authGateV1880')?.offsetWidth,
  logo:!!document.elementFromPoint(innerWidth/2,innerHeight/2)?.closest('#brandSplashV1778'),
  calls:window.calls,sessions:window.sessions,identities:window.identities,sync:!!window.syncStarted,
  message:document.querySelector('#lockErrorV19135')?.textContent,
  loading:document.readyState
 }));
 try{
  await page.addInitScript(name=>{
   window.slowSession=name==='rápida';window.failed=name==='falha';window.noSession=name.startsWith('nova');window.mismatch=name==='outra';
   window.slowSignIn=name==='saída'||name==='nova-saída';
   if(name==='dono'||name==='pin-dono'||name==='rascunho'){
    const owner=name==='rascunho'?'conta-ficticia':'outra-conta';
    localStorage.setItem('artessencia_v1_cloud_meta',JSON.stringify({dirty:true,pendingOwnerV1:owner}));
    sessionStorage.setItem('artessencia:manual-draft:v1:'+owner,JSON.stringify({owner,values:{saleNotes:'Exemplo'}}));
   }
  },name);
  await page.goto('https://backoffice.invalid/',{waitUntil:'domcontentloaded'});
  const field=page.locator('#cloudUnlockPasswordV19135'),button=page.locator('#unlockCloudButtonV19135');
  if(name.startsWith('nova')){
   await page.locator('#authGateEmailV1880').fill('exemplo@example.invalid');
   await page.locator('#authGatePasswordV1880').fill('exemplo-ficticio');
   await page.locator('#authGateButtonV1880').tap();
   if(name==='nova-saída'){
    await page.waitForFunction(()=>window.releaseSignIn!==undefined);
    await page.locator('#authGatePasswordV1880').press('Enter');
    await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.releaseSignIn()});
   }
   assert.equal(await page.locator('#authGateButtonV1880').isEnabled(),true);
  }else{
   await page.waitForFunction(()=>window.sessions>0);
   const early=['falha','rápida','identidade','outra','cancelar','editar','dono','pin-dono','pin'].includes(name);
   if(!early){await page.evaluate(()=>{window.releaseSession();window.releaseIdentity()});await page.waitForFunction(()=>window.syncStarted)}
   if(name==='editor')await page.evaluate(()=>window.resumeManualOrderV1=()=>{throw Error('ensaio de retoma')});
   if(name.startsWith('pin')){
    await page.evaluate(async()=>{
     localStorage.setItem(SEC,JSON.stringify({pinHash:await hashPin('3456')}));
     refreshLockMethodsV19135();
    });
    await page.locator('#pinInput').fill('3456');
    await page.locator('#pinButton').tap();
    await page.waitForFunction(()=>document.querySelector('#pinInput').value==='');
    assert.equal((await state()).inert,true);
   }else{
    await field.fill(name==='erro'?'exemplo-errado':'exemplo-ficticio');
    if(name==='identidade')await field.press('Enter');
    else await button.tap();
   }
   if(early){
    assert.equal((await state()).calls,0);
    if(name==='rápida'){
     await field.press('Enter');
     assert.equal(await button.isDisabled(),true);
    }
    if(name==='cancelar')await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    if(name==='editar')await field.fill('outra-chave');
    await page.evaluate(()=>{window.releaseSession();window.releaseIdentity()});
   }
   if(name==='saída'){
    await page.waitForFunction(()=>window.releaseSignIn!==undefined);
    await page.evaluate(()=>{window.dispatchEvent(new Event('pagehide'));window.releaseSignIn()});
   }
  }
  await page.waitForFunction(()=>!document.querySelector('#unlockCloudButtonV19135').disabled);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const s=await state();
  if(['falha','nova-saída','cancelar','outra','saída','editar','erro','dono','pin-dono'].includes(name)){
   assert.equal(s.active,false);assert.equal(s.inert,true);
   assert.equal(s.calls,['nova-saída','saída','erro'].includes(name)?1:0);
   if(['falha','nova-saída','outra','dono','pin-dono'].includes(name))assert.equal(s.gate,true);
   if(name==='editar')assert.equal(await field.inputValue(),'outra-chave');
   if(name==='erro')assert.equal(await field.inputValue(),'');
  }else{
   assert.equal(s.calls,name==='pin'?0:1);assert.equal(s.active,true);assert.equal(s.inert,false);
   assert.equal(s.lock||s.gate||s.logo,false);
   assert.equal(s.sync,true);
   if(name==='imagem')assert.notEqual(s.loading,'complete');
   if(name==='editor')assert.match(await page.locator('#toast').innerText(),/rascunho/i);
   if(name!=='editor'){
    const search=page.locator('#globalSearchV142');
    await search.tap();
    assert.equal(await search.evaluate(el=>document.activeElement===el),true);
   }
  }
  if(name==='rascunho'||name.endsWith('dono')){
   const owner=name==='rascunho'?'conta-ficticia':'outra-conta';
   const saved=await page.evaluate(owner=>[cloudMeta().dirty,cloudMeta().pendingOwnerV1,JSON.parse(sessionStorage.getItem('artessencia:manual-draft:v1:'+owner))?.values.saleNotes],owner);
   assert.deepEqual(saved,[true,owner,'Exemplo']);
  }
  assert.equal(s.sessions,1);assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);
  console.log('OK',name);
 }catch(e){console.error('FALHOU',name,e.message,(await state()),errors,missing);process.exitCode=1}
 finally{releaseImage();await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const name of (process.argv.length>2?process.argv.slice(2):['rápida','identidade','imagem','editor','saída','cancelar','outra','nova','erro','editar','pin','pin-dono','dono','rascunho','falha','nova-saída']))await scenario(browser,name)}
 finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
