'use strict';
// Produtos acabados, contagem por local e pré-visualização de transferências. Todos os recursos são respostas locais.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const root=path.resolve(process.env.AE_TEST_ROOT||path.join(__dirname,'..'));
const output=process.env.AE_TEST_SCREENSHOTS;
const origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
// Usar o formato já aceite pelo validador de miniaturas. O navegador interceta estes endereços antes da rede.
const folder='https://thqhyetvxledlgjdtmzp.supabase.co/storage/v1/object/public/artessencia-shop/ensaio-local/';
const names=['Vela alta de ensaio','Conjunto de duas velas perfumadas com flores de cera','Lembrança em caixa kraft','Peça sem fotografia','Vela com imagem indisponível','Arranjo de demonstração'];
const products=names.map((name,i)=>{
 const source=folder+'cover-'+i+'.jpg',thumb=folder+'thumb-v1-'+i+'.webp';
 return {code:'ENSAIO-'+(i+1),name,category:i===1?'Conjuntos':'Velas',price:[12.5,35,3.8,9.95,15,1250.99][i],manufactured:true,
  ...(i===3?{}:{shopImageUrl:source}),...([0,1,4,5].includes(i)?{shopThumbnailV1:{url:thumb,source_url:source}}:{})};
});
const productionRuns=products.map((p,i)=>({kind:'ready_stock',mode:'already',date:'2026-12-27',id:'LOTE-'+i,
 products:[{code:p.code,name:p.name,qty:i+2}],fragranceSelectionV1:[{id:'AROMA-'+i,name:'Aroma de teste',qty:i+2}]}));
productionRuns[0].products[0].qty=15;
productionRuns[0].fragranceSelectionV1[0].qty=15;
productionRuns.push({kind:'ready_stock',mode:'damage',date:'2026-12-28',id:'AJUSTE',reason:'Quebra de ensaio',
 products:[{code:products[0].code,name:products[0].name,qty:1}]});
const orders=[
 {id:'ENCOMENDA-A',status:'Em preparação',items:[{code:products[0].code,qty:2,fulfillment:'ready',readyStockTracked:true}]},
 {id:'VD-ENSAIO',source:'direct_sale',created:'2026-12-28',status:'Entregue',items:[{code:products[3].code,qty:5,readyStockTracked:true}]}
];
const shops=[{id:'ponto-a',name:'Atelier de ensaio',items:[{code:products[0].code,qty:3,signature:'0/-1/0'}]},
 {id:'ponto-b',name:'Segundo ponto de ensaio',items:[],consignment:true}];
const fixture={products,productionRuns,stock:[],clients:[],orders,cash:[],quotes:[]};
function sample(wide){
 const candle='<path d="M22 18Q10 15 22 1Q34 15 22 18" fill="#c88337"/><rect x="4" y="21" width="36" height="73" rx="7" fill="#8a5e48"/><rect x="7" y="41" width="30" height="28" rx="1" fill="#f3e5c7"/><path d="M17 60Q13 48 27 48Q26 61 17 60" fill="#46634c"/>';
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+(wide?134:44)+'" height="96">'+candle+(wide?'<g transform="translate(46 0)">'+candle+'</g><g transform="translate(90 0)">'+candle+'</g>':'')+'</svg>';
}
async function run(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
 await ctx.clock.setFixedTime(new Date('2026-12-29T12:00:00Z'));
 const images=[];
 await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.href.startsWith(folder)){
   images.push(u.href.slice(folder.length));
   if(/-4\./.test(u.href))return r.fulfill({status:404,body:''});
   return r.fulfill({contentType:'image/svg+xml',body:sample(/-1\./.test(u.href))});
  }
  if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
  const loc=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!loc.startsWith(root+path.sep)||!fs.existsSync(loc)||!fs.statSync(loc).isFile())return r.abort();
  return r.fulfill({body:fs.readFileSync(loc),contentType:mime[path.extname(loc)]||'application/octet-stream'});
 });
 const p=await ctx.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(origin);
 await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
 await p.evaluate(f=>{
  document.getElementById('authGateV1880')?.remove();
  if(!finishAppUnlockV19135())throw Error('Ensaio bloqueado');
  scheduleCloudPushV1860=()=>{};Object.assign(db,f);go('sale');
  window.fullReadConfirmedV1=()=>true;
  window.aeStockReadPendingV1=window.stockReadActiveV1=()=>false;
  document.getElementById('dashboardReadV1').dataset.confirmed='true';
 },fixture);
 const data=()=>p.evaluate(keys=>JSON.stringify(keys.map(k=>db[k])),Object.keys(fixture));
 const before=await data();
 p.setDefaultTimeout(9000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 const d=p.locator('#readyStockDialog'),find=id=>d.locator('#'+id);
 await p.evaluate(list=>{db.settings.readyShopsV1=list},shops);
 const saved=()=>p.evaluate(()=>JSON.stringify(db.settings.readyShopsV1));
 const initial=await saved();
 async function capture(name,focus){
  const stats=await d.evaluate(async (dialog,focus)=>{
   const photos=[...dialog.querySelectorAll('#readyList img')].filter(el=>el.offsetWidth);
   await Promise.all(photos.map(img=>img.decode().catch(()=>{})));
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const header=dialog.querySelector('header'),target=focus&&dialog.querySelector(focus);
   dialog.scrollTop=target?dialog.scrollTop+target.getBoundingClientRect().top-dialog.getBoundingClientRect().top-header.offsetHeight-10:0;
   const visible=s=>[...dialog.querySelectorAll(s)].filter(el=>el.offsetWidth&&el.offsetHeight);
   const fields=visible('button,input:not([type=checkbox]),select,summary');
   const nodes=visible('section,nav,summary,details,button,label,p,.rs-line,.ready-balances,#rsEffect');
   const images=visible('#readyList img');
   return {overflow:Math.max(document.documentElement.scrollWidth-innerWidth,dialog.scrollWidth-dialog.clientWidth,...nodes.map(x=>x.scrollWidth-x.clientWidth)),
    small:fields.filter(n=>n.offsetHeight<44).map(n=>n.id||n.tagName),images:images.length,
    bad:images.filter(img=>!img.naturalWidth||getComputedStyle(img).objectFit!=='contain').length,
    height:dialog.scrollHeight,list:dialog.querySelector('#readyList').scrollHeight};
  },focus);
  console.log(name,JSON.stringify(stats));
  if(!process.env.AE_TEST_ROOT){
   assert.ok(stats.overflow<=2&&!stats.small.length&&!stats.bad,name);
   if(name.startsWith('inventario-'))assert.equal(stats.images,4);
  }
  if(output)await p.screenshot({path:path.join(output,name+'.jpg'),quality:83,type:'jpeg'});
 }
 for(const width of [320,390,800,1440]){
  await p.setViewportSize({width,height:900});
  for(const size of [100,125]){
   const style=await p.addStyleTag({content:'html:root{font-size:'+size+'% !important}'});
   const key='-'+width+'-'+size;
   await p.evaluate(()=>openReadyStock(true));
   await d.waitFor();
   const summaries=find('readyList').locator('summary');
   await find('readyFilter').fill('');
   await find('readyAvailability').selectOption('');
   assert.equal(await summaries.count(),6);
   assert.equal(await summaries.first().locator('.ready-balances').textContent(),'Físico 14 · Reservado 2 · Livre 12 no inventário');
   await capture('inventario'+key);
   await summaries.first().press('Enter');
   assert.match(await find('readyList').innerText(),/Quebra de ensaio/);
   await capture('historico'+key,'#readyList details[open]');
   await summaries.first().press('Space');
   assert.equal(await find('readyList').locator('[open]').count(),0);
   await find('readyAvailability').selectOption('no');
   assert.equal(await summaries.count(),1);
   await summaries.first().click();
   assert.match(await find('readyList').innerText(),/Venda VD-ENSAIO/);
   await find('readyAvailability').selectOption('yes');
   assert.equal(await summaries.count(),5);
   await find('readyFilter').fill('ENSAIO-2');
   assert.equal(await summaries.count(),1);
   await capture('pesquisa'+key);
   await find('readyFilter').fill('sem-correspondencia');
   assert.match(await find('readyList').innerText(),/Sem produtos acabados/);
   await find('readyFilter').fill('');
   await find('readyAvailability').selectOption('');
   await find('readyRegisterTab').click();
   await find('readyProduct').selectOption('ENSAIO-1');
   await find('readyMode').selectOption('damage');
   await find('readyQty').fill('1');
   await find('readyReason').fill('Peça lascada no ensaio');
   assert.ok(await find('readySubmit').isDisabled());
   await capture('movimento'+key);
   await find('readyConfirm').check();
   assert.ok(await find('readySubmit').isEnabled());
   await find('readyConfirm').uncheck();
   await find('rsTab').click();
   const total=await find('rsTotal').innerText();
   await find('rsPrices').uncheck();
   assert.doesNotMatch(await find('rsTotal').innerText(),/PVP/);
   await find('rsPrices').check();
   assert.equal(await find('rsTotal').innerText(),total);
   await capture('lojas'+key);
   await find('rsSearch').fill('ENSAIO-2');
   assert.equal(await d.locator('#rsRows .rs-line:visible').count(),1);
   assert.equal(await find('rsTotal').innerText(),total);
   await find('rsSearch').fill('');
   await d.locator('#rsTransfer summary').click();
   await find('rsProduct').selectOption('ENSAIO-1');
   await find('rsQty').fill('99');
   assert.ok(await find('rsMove').isDisabled());
   await find('rsQty').fill('2');
   assert.ok(await find('rsMove').isEnabled());
   assert.match(await find('rsEffect').innerText(),/Total inalterado · 12 un./);
   await capture('transferir'+key,'#rsTransfer');
   p.once('dialog',q=>q.accept());
   await find('rsCancel').click();
   await find('rsLocation').selectOption('ponto-a');
   await capture('contagem'+key,'#rsSearch');
   await find('readyClose').click();
   await d.waitFor({state:'hidden'});
   assert.equal(await saved(),initial);
   assert.ok(await data()===before);
   await style.evaluate(el=>el.remove());
   console.log('PASS',width,size);
  }
 }
 assert.deepEqual(errors,[]);
 await ctx.close();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
