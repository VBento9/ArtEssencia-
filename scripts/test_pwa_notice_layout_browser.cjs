'use strict';
// Versão instalada e avisos de instalação e atualização · 1.9.365. Dados exclusivamente fictícios, sem rede.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..')),origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const current=JSON.parse(fs.readFileSync(path.join(root,'version.json'),'utf8')).app;
const output=process.env.AE_TEST_SCREENSHOTS;
async function run(browser){
 const width=390;let update=false;
 const context=await browser.newContext({viewport:{width,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
 await context.clock.install({time:new Date('2026-12-29T11:59:00Z')});
 await context.clock.pauseAt(new Date('2026-12-29T12:00:00Z'));
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
  if(u.pathname==='/version.json')return r.fulfill({json:{channel:'artessencia-backoffice-stable',app:update?'1.9.999':current}});
  const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
  return r.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
 });
 const p=await context.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 // Simular a confirmação da versão instalada, sem atualizar a aplicação ou criar cópias.
 await p.addInitScript(version=>sessionStorage.setItem('artessencia_pwa_expected_version_v1948',version),current);
 await p.goto(origin);
 await context.clock.runFor(950);
 await p.evaluate(()=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};
  Object.assign(db,{orders:[],clients:[],products:[],stock:[],cash:[],quotes:[]});
  go('dashboard');
 });
 const snapshot=()=>p.evaluate(()=>JSON.stringify([db.orders,db.clients,db.products,db.stock,db.cash,db.quotes]));
 const initial=await snapshot();
 const notice=p.getByText('ArtEssencia atualizada para a versão '+current+'.',{exact:true});
 await notice.waitFor({timeout:6000});
 const measure=async mode=>{
  for(const w of [320,390,800,1440]){
   await p.setViewportSize({width:w,height:900});
   for(const size of [100,125]){
    const style=await p.addStyleTag({content:'html:root{font-size:'+size+'% !important} *{animation:none!important;transition:none!important;scroll-behavior:auto!important}'});
    const result=await p.evaluate(()=>{
     window.scrollTo(0,0);
     const q=s=>document.querySelector(s);
     const installed=Array.from(document.querySelectorAll('body > [role=status]')).find(el=>el.textContent.startsWith('ArtEssencia atualizada'));
     const banner=q('#ae-update-available')||installed;
     const bar=q('.ae-ux-quickbar').getBoundingClientRect();
     const overlap=bar.height&&banner?Math.max(0,Math.round(banner.getBoundingClientRect().bottom-bar.top)):0;
     const extra=Math.max(document.documentElement.scrollWidth-innerWidth,...[banner,q('#installBanner'),q('.topbar')].filter(Boolean).map(e=>e.scrollWidth-e.clientWidth));
     const version=parseFloat(getComputedStyle(q('#ae-visible-app-version')).fontSize);
     const small=Array.from(document.querySelectorAll('#installBtn,#installBanner button,#ae-update-available button')).filter(b=>b.offsetHeight&&b.offsetHeight<44).length;
     const hint=q('.art-search-hint');
     const split=!!hint.offsetWidth&&hint.clientHeight>2*parseFloat(getComputedStyle(hint).fontSize)+6;
     return {extra,overlap,version,small,split,banner:!!banner};
    });
    console.log(mode,w,size,JSON.stringify(result));
    assert.equal(result.banner,mode==='instalada'||mode==='atualizar');
    if(!process.env.AE_TEST_ROOT){
     assert.equal(result.overlap,0);
     assert.ok(result.extra<=1);
     assert.equal(result.small,0);
     assert.equal(result.split,false);
     assert.ok(result.version>=13*size/100);
    }
    if(output)await p.screenshot({path:path.join(output,mode+'-'+w+'-'+size+'.jpg'),quality:83,type:'jpeg'});
    await style.evaluate(e=>e.remove());
   }
  }
 };
 await measure('instalada');
 await context.clock.runFor(5000);
 assert.equal(await notice.count(),0);
 await measure('cabecalho');
 await p.evaluate(()=>window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true})));
 assert.ok(await p.locator('#installBanner').isVisible());
 await measure('instalar');
 update=true;
 await p.evaluate(()=>window.dispatchEvent(new Event('online')));
 await p.locator('#ae-update-available').waitFor({timeout:6000});
 await measure('atualizar');
 assert.equal(await p.locator('#ae-update-available').count(),1);
 assert.ok(await snapshot()===initial);
 assert.deepEqual(errors,[]);
 console.log('PASS',current,'32 combinações sem gravações nas coleções de teste');
 await context.close();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
