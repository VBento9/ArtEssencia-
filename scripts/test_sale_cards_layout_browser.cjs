'use strict';
// Catálogo do ponto de venda e cartões do Dashboard. Todos os recursos são respostas locais.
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
function sale(cancelled){
 const items=(cancelled?[2]:[1,2,3]).map(i=>{
  const {code,name,price}=products[i];
  return {code,name,price,qty:i===1?2:1,readyStockTracked:true,cost:1};
 });
 const paid=items.reduce((sum,i)=>sum+i.qty*i.price,0);
 return {id:cancelled?'VD-ENSAIO-001':'VD-ENSAIO-002',created:cancelled?'2026-12-27':'2026-12-28',
  source:'direct_sale',payment:cancelled?'Dinheiro':'MB Way',items,paid:cancelled?0:paid,
  status:cancelled?'Cancelado':'Entregue',...(cancelled?{readyRestocked:true,voidedAt:'2026-12-28T15:00:00Z'}:{}),
  readyLocationV1:items.map(i=>({id:'local-teste',name:'Atelier de ensaio',code:i.code,qty:i.qty}))};
}
const orders=[sale(true),sale(false)];
for(const item of orders[1].items){
 const run=productionRuns.find(r=>r.products[0].code===item.code);
 run.products[0].qty+=item.qty;
 run.fragranceSelectionV1[0].qty+=item.qty;
}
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
  scheduleCloudPushV1860=()=>{};Object.assign(db,f);go('dashboard');
  window.fullReadConfirmedV1=()=>true;
  window.aeStockReadPendingV1=window.stockReadActiveV1=()=>false;
  document.getElementById('dashboardReadV1').dataset.confirmed='true';
 },fixture);
 const data=()=>p.evaluate(keys=>JSON.stringify(keys.map(k=>db[k])),Object.keys(fixture));
 const before=await data();
 p.setDefaultTimeout(9000);
 await p.addStyleTag({content:'*{scroll-behavior:auto!important;transition:none!important;animation:none!important}'});
 await p.locator('#aeNavMore').click();
 await p.locator('[data-nv-go=sales]').click();
 const sales=p.locator('#aeSales'),pos=p.locator('#directSalePOS');
 await sales.locator('select').selectOption('all');
 await sales.locator('.vs-item').first().waitFor();
 async function measure(name,view,cards){
  await view.evaluate(async e=>{
   await Promise.all([...e.querySelectorAll('img')].map(img=>img.decode().catch(()=>{})));
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   if(e.matches('dialog')){e.scrollTop=0;e.querySelector('#posProducts').scrollTop=0}
   else {
    const top=document.querySelector('.topbar');
    window.scrollTo(0,Math.max(0,scrollY+e.getBoundingClientRect().top-(['fixed','sticky'].includes(getComputedStyle(top).position)?top.offsetHeight:0)-12));
   }
  });
  const result=await view.evaluate((e,selector)=>{
   const items=[...e.querySelectorAll(selector)],pics=items.flatMap(el=>[...el.querySelectorAll('img')]);
   const bad=pics.filter(el=>!el.naturalWidth).length;
   const cover=pics.filter(el=>getComputedStyle(el).objectFit!=='contain').length;
   const overflow=Math.max(document.documentElement.scrollWidth-innerWidth,e.scrollWidth-e.clientWidth,...items.map(x=>x.scrollWidth-x.clientWidth));
   const small=items.filter(x=>x.offsetHeight<44).length;
   const area=e.querySelector('#posProducts')||e.querySelector('.vs-grid');
   return {items:items.length,images:pics.length,bad,cover,overflow,small,height:area.scrollHeight};
  },cards);
  console.log(name,JSON.stringify(result));
  assert.ok(result.items>0&&result.overflow<=2&&!result.small);
  if(!process.env.AE_TEST_ROOT)assert.ok(!result.bad&&!result.cover);
  if(output)await p.screenshot({path:path.join(output,name+'.jpg'),quality:83,type:'jpeg'});
  return result;
 }
 async function panel(name,selector){
  const stats=await pos.evaluate((top,selector)=>{
   const area=document.querySelector(selector);
   const fields=[...area.querySelectorAll('button,select')].filter(el=>el.offsetWidth);
   const elements=[area,...area.querySelectorAll('strong,small,p,li,button,span,h3')].filter(el=>el.clientWidth);
   const overflow=Math.max(document.documentElement.scrollWidth-innerWidth,top.scrollWidth-top.clientWidth,...elements.map(el=>el.scrollWidth-el.clientWidth));
   const small=fields.filter(el=>el.offsetHeight<44).length;
   const offset=area.getBoundingClientRect().top-top.getBoundingClientRect().top-top.querySelector('header').offsetHeight;
   top.scrollTop=selector==='[data-pos-list]'?0:top.scrollTop+offset-12;
   return {overflow,small,height:area.offsetHeight};
  },selector);
  console.log(name,JSON.stringify(stats));
  if(!process.env.AE_TEST_ROOT)assert.ok(stats.overflow<=2&&!stats.small);
  if(output)await p.screenshot({path:path.join(output,name+'.jpg'),quality:83,type:'jpeg'});
 }
 const total=async expected=>assert.equal((await pos.locator('#posTotal').innerText()).replace(/\s/g,''),expected+'€');
 for(const width of [320,390,800,1440]){
  await p.setViewportSize({width,height:900});
  for(const size of [100,125]){
   const style=await p.addStyleTag({content:'html:root{font-size:'+size+'% !important}'});
   const key='-'+width+'-'+size;
   const summary=await measure('vendas'+key,sales,'.vs-item');
   assert.equal(summary.items,6);
   assert.equal(summary.images,3);
   await sales.locator('[data-v-native]').click();
   await pos.waitFor();
   const all=await measure('venda'+key,pos,'.pos-product');
   assert.equal(all.items,6);
   if(!process.env.AE_TEST_ROOT)assert.equal(all.images,4);
   await pos.locator('#posSearch').fill('ENSAIO-3');
   const single=await measure('pesquisa'+key,pos,'.pos-product');
   assert.equal(single.items,1);
   assert.equal(single.images,1);
   await pos.locator('.pos-product').click();
   await total('3,80');
   await pos.locator('.pos-line button[aria-label^="Adicionar uma unidade"]').click();
   await total('7,60');
   await pos.locator('#posSearch').fill('');
   await pos.locator('#posCategory').selectOption('Conjuntos');
   assert.equal(await pos.locator('.pos-product').count(),1);
   await pos.locator('.pos-product').click();
   await total('42,60');
   await panel('carrinho'+key,'.pos-checkout');
   for(let i=0;i<3;i++)await pos.locator('.pos-line button[aria-label^="Retirar uma unidade"]').first().click();
   await total('0,00');
   await pos.locator('#posCategory').selectOption('');
   await pos.locator('[data-pos-history]').click();
   const paid=pos.locator('.pos-record[data-status=Entregue]'),cancelled=pos.locator('.pos-record[data-status=Cancelado]');
   assert.match(await paid.innerText(),/Paga/);
   assert.match(await cancelled.innerText(),/Anulada/);
   assert.equal(await cancelled.locator('button.danger').count(),0);
   for(const item of orders[1].items)assert.ok((await paid.textContent()).includes(item.qty+' × '+item.name));
   await panel('historico'+key,'[data-pos-list]');
   await paid.locator('button.danger').click();
   const refund=paid.locator('.pos-refund'),accept=refund.locator('button.danger');
   assert.ok(await accept.isDisabled());
   await refund.locator('select').selectOption('yes');
   assert.ok(await accept.isDisabled());
   await panel('devolucao'+key,'.pos-refund');
   await refund.locator('input').check();
   assert.ok(await accept.isEnabled());
   await refund.locator('select').selectOption('no');
   assert.match(await refund.locator('[role=status]').innerText(),/mantém-se/);
   await refund.locator('.pos-cancel').click();
   assert.equal(await refund.count(),0);
   await pos.locator('[data-pos-new]').click();
   await pos.locator('[data-pos-close]').click();
   await pos.waitFor({state:'hidden'});
   assert.ok(await data()===before);
   await style.evaluate(el=>el.remove());
   console.log('PASS',width,size);
  }
 }
 assert.deepEqual(errors,[]);
 console.log('Imagens simuladas',Array.from(new Set(images)));
 await ctx.close();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.AE_TEST_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
 try{await run(browser)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
