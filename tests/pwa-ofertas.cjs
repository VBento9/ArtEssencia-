'use strict';
// Com Chromium e Playwright. Apenas HTML e dados fictícios, sem ligação externa.
// node tests/pwa-ofertas.cjs · BO_ROOT opcional. --reproduce para observar a versão anterior.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(process.env.BO_ROOT||path.join(__dirname,'..'));
const update=process.env.UPDATE_JS||'pwa-update.js';
const read=f=>fs.readFileSync(path.resolve(root,f),'utf8');
const strict=!process.argv.includes('--reproduce');
const src='https://bo-atualizacao.invalid';
const setup=simulate=>{
 const app={products:[{code:'TST-1',title:'Amostra de cera'}]};
 window.KEY='teste';window.db=app;localStorage.setItem(KEY,JSON.stringify(app));
 Object.defineProperty(navigator,'onLine',{get:()=>true});
 window.calls={writes:0,backups:0,local:0,exits:0};
 if(simulate==='backup')db.products[0].title='Edição local';
 window.cloudPushPending=simulate==='sync';
 window.backupBlob=()=>new Blob([JSON.stringify(db)],{type:'application/json'});
 window.backupFileName=()=>'exemplo.json';
 window.downloadBlob=()=>calls.backups++;
 window.save=()=>{localStorage.setItem(KEY,JSON.stringify(db));calls.local++;return true};
 window.cloudUser={id:'titular'};window.unlocked=true;
 window.localAccountMismatchV1=()=>false;
 window.ARTESSENCIA_SUPABASE_V1421={url:'https://cloud.example.invalid',key:'ficticia'};
 window.cloudCfg=()=>ARTESSENCIA_SUPABASE_V1421;window.isolatedPreviewConfig=null;
 const state={owner:'titular',revision:{exists:true,stamp:'1',ideas:[]},navigation:null,
  products:[{id:'p1',code:'TST-1',name:'Amostra',stamp:'1',category:null,material:'Cera',unique:true,reason:''}]};
 const client={auth:{getUser:async()=>({data:{user:cloudUser}})},rpc:async name=>{
   if(name==='artessencia_offers_editor_v1')return {data:structuredClone(state)};
   calls.writes++;
   if(simulate==='saving')return new Promise(()=>{});
   if(simulate==='conflict')return {error:{code:'40001'}};
   throw Error('Resposta perdida');
 }};
 window.initCloudClient=()=>client;
 window.cloudChannel=null;
 window.cloudClient={auth:{signOut:async()=>{calls.exits++}}};
 window.setCloudMeta=window.cloudLogMsg=window.renderCloudUI=window.configureLock=()=>{};
 window.authGateShowV1880=()=>{unlocked=false;document.getElementById('authGateV1880').hidden=false};
 window.fetch=async url=>{
  if(String(url).startsWith('/version.json?'))return new Response(JSON.stringify({channel:'artessencia-backoffice-stable',app:'9.0.0'}),{status:200});
  throw Error('Operação fora do ensaio');
 };
};
// Limita o HTML executado ao editor e ao comando de saída real, sem iniciar a aplicação.
function logoutControls(){
 const html=require(path.join(root,'scripts/ofertas-integracao.cjs'))(read('index.html'));
 const start=html.indexOf('async function cloudDisconnect()');
 const end=html.indexOf('async function ensureCloudSession()',start);
 const button=html.match(/<button[^>]*onclick="cloudDisconnect\(\)"[^>]*>[^<]*<\/button>/);
 assert.ok(start>=0&&end>start&&button,'Falta o comando de saída do Backoffice.');
 return button[0]+'<script>'+html.slice(start,end)+'</script>';
}
function pageSource(simulate){
 const script=s=>'<script>'+s+'</script>';
 const jsBackup=read(update),header='<meta name="artessencia-version" content="1.0.0">';
 const fragment=read('scripts/ofertas-editor.html');
 // O script de atualização é carregado antes do editor nativo na composição.
 return '<!doctype html><html lang="pt-PT"><head><meta charset="utf-8">'+header+'</head><body>'+
  '<div id="authGateV1880" hidden></div><div id="lockScreen" hidden></div>'+fragment+
  script('('+setup.toString()+')('+JSON.stringify(simulate)+');')+
  (simulate==='logout'?logoutControls():'')+
  script(jsBackup)+script(read('catalog-offers-v1.js'))+script(read('catalog-offers-cloud-v1.js'))+'</body></html>';
}
async function run(browser,mode){
 const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'pt-PT'});
 const pg=await ctx.newPage();pg.setDefaultTimeout(4000);
 let consent=false;
 const notifications=[],errors=[],network=[];
 pg.on('pageerror',err=>errors.push(err.message));
 pg.on('dialog',async dialog=>{
   notifications.push(dialog.type());
   if(dialog.type()==='beforeunload'||(mode==='logout'&&!consent))await dialog.dismiss();else await dialog.accept();
 });
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==src){network.push(u.origin);return r.abort()}
  if(u.searchParams.has('ae_update'))return r.fulfill({contentType:'text/html',body:'<p>Outro documento</p>'});
  return r.fulfill({contentType:'text/html',body:pageSource(mode)});
 });
 try{
   await pg.goto(src);
   await pg.waitForSelector('#ae-update-available');
   await pg.click('#catalogGiftOpen');
   await pg.waitForSelector('#oe-results [data-action=add]');
   if(mode==='backup')await pg.locator('#ae-update-available button').nth(1).click();
   if(mode!=='clean')await pg.click('#oe-results [data-action=add]');
   if(['saving','conflict','uncertain'].includes(mode)){
    await pg.click('#catalogGiftSave');await pg.waitForFunction(()=>calls.writes===1);
    if(mode==='conflict')await pg.waitForSelector('#oe-compare');
    if(mode==='uncertain'){
     await pg.waitForSelector('#catalogGiftStatus[data-state=error]');
     // Mesmo tendo voltado à seleção inicial, a gravação anterior continua por confirmar.
     await pg.click('#catalogGiftRows [data-action=remove]');
    }
   }
   if(mode==='logout'){
    await pg.click('button[onclick="cloudDisconnect()"]');
    const before=await pg.evaluate(()=>({exits:calls.exits,owner:cloudUser?.id,hidden:document.getElementById('oe-editor').hidden}));
    console.log(mode,JSON.stringify({notifications,...before}));
    if(strict){
     assert.deepEqual(notifications,['confirm']);
     assert.deepEqual(before,{exits:0,owner:'titular',hidden:false});
     await pg.waitForSelector('#catalogGiftRows [data-code="TST-1"]');
     consent=true;await pg.click('button[onclick="cloudDisconnect()"]');
     await pg.waitForFunction(()=>calls.exits===1&&!cloudUser&&!unlocked);
     await pg.waitForSelector('#catalogGiftRows [data-code="TST-1"]',{state:'hidden'});
     assert.deepEqual(notifications,['confirm','confirm']);
    }
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);return;
   }
   if(mode==='lock'){
    await pg.evaluate(()=>{cloudUser=null;unlocked=false;document.getElementById('authGateV1880').hidden=false});
    await pg.waitForSelector('#oe-editor',{state:'hidden'});
    await pg.evaluate(()=>{cloudUser={id:'titular'};unlocked=true;document.getElementById('authGateV1880').hidden=true});
    await pg.waitForSelector('#oe-editor');await pg.waitForSelector('#catalogGiftRows [data-code="TST-1"]');
   }
   assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   const first=pg.locator('#ae-update-available button').first();
   if(mode==='backup'){
    await pg.locator('#ae-update-available button').nth(2).click({noWaitAfter:true});
   }else await first.click({noWaitAfter:true});
   if(mode==='clean'){
    await pg.waitForURL(/ae_update/);console.log('Sem alterações → navegação permitida');return;
   }
   await pg.waitForFunction(()=>{
    const box=document.getElementById('ae-update-available');
    return box?.querySelector('button').disabled||/ofertas|ocasiões|sugestões/i.test(box?.querySelector('[data-ae-update-status]').textContent);
   });
   const report=await pg.evaluate(()=>({calls,cloudPushPending,buttonDisabled:document.getElementById('ae-update-available').querySelector('button').disabled,
     status:document.querySelector('[data-ae-update-status]').textContent,
     proposed:sessionStorage.getItem('artessencia_pwa_expected_version_v1948'),rows:document.querySelectorAll('#catalogGiftRows [data-code]').length}));
   console.log(mode,JSON.stringify({notifications,...report}));
   assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
   assert.equal(report.rows,mode==='uncertain'?0:1);
   assert.equal(report.cloudPushPending,mode==='sync');
   if(strict){
    assert.deepEqual(notifications,[]);
    assert.equal(report.proposed,null);
    assert.equal(report.buttonDisabled,false);
    assert.equal(report.calls.local,0);
    assert.equal(report.calls.writes,['saving','conflict','uncertain'].includes(mode)?1:0);
    assert.match(report.status,/ofertas|ocasiões|sugestões/i);
    assert.equal(report.calls.backups,mode==='backup'?1:0);
    if(mode==='draft'){
     await pg.click('#catalogGiftRows [data-action=remove]');
     await first.click({noWaitAfter:true});await pg.waitForURL(/ae_update/);
     assert.deepEqual(notifications,[]);
    }
   }
 }finally{await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{for(const mode of ['clean','draft','backup','sync','saving','conflict','uncertain','lock','logout'])await run(browser,mode)}
 finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
