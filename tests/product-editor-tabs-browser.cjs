'use strict';
// node tests/product-editor-tabs-browser.cjs . [--antes|--preco|--conflito]
// Chromium e Playwright. Só ficheiros locais, dados de ensaio e armazenamento descartável.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(process.argv[2] || '.');
const mode=process.argv[3] || 'independentes';
assert.ok(['independentes','--antes','--preco','--conflito'].includes(mode));
const baseline=mode==='--antes';
const source = fs.readFileSync(path.join(root,'index.html'),'utf8');
const html = source
  .replace(/^const ARTESSENCIA_SUPABASE_V1421=.*$/m, "const ARTESSENCIA_SUPABASE_V1421={url:'',key:''};")
  .replace(/<script [^>]*src="https?:[^"]+"[^>]*><\/script>/g, '')
  .replace('setTimeout(authGateStartupV1880,250);', '');
assert.ok(html.includes("ARTESSENCIA_SUPABASE_V1421={url:'',key:''}"));
const owner = '00000000-0000-4000-8000-000000000033';
const products = ['Ensaio Alfa','Ensaio Beta'].map((name,i)=>({
  code:'FIC-'+(i+1),_rid:'00000000-1000-4000-8000-00000000000'+(i+1),name,price:i?16:12.5,
  category:'Outros',shopVisible:false,manufactured:false,active:true,productionType:'other',
  shopDescription:'Artigo fictício '+(i+1),catalogGroupV191:'velas-recipiente',
  catalogSubgroupV191:'copos',editionIds:[],seasonalTagsV1761:[],seasonalTagsManualV1761:true
}));
const names = p=>p.map(x=>x.name);
const os=require('node:os');
// A pasta temporária e o perfil Chromium são descartados em cada prova.
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'artessencia-tabs-'));
const file=path.join(temp,'ensaio.html');
// O servidor fictício usa chaves próprias e só aceita pedidos de Produtos.
// Os dois separadores partilham a origem, mas não recebem notificações.
function init(products,owner,mode) {
 const errors=[];
 window.addEventListener('storage',e=>e.stopImmediatePropagation(),true);
 window.addEventListener('error',e=>errors.push(String(e.message)+' '+e.lineno));
 window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
 window.addEventListener('securitypolicyviolation',e=>{
  if(e.effectiveDirective==='connect-src')errors.push('Pedido bloqueado '+String(e.blockedURI).split('?')[0].split('/').pop());
 });
 window.fetch=async (url,opt={})=>{
  const u=new URL(String(url),location.href);
  if(u.protocol==='file:'&&u.pathname.endsWith('/version.json')&&(!opt.method||opt.method==='GET'))
   return new Response(JSON.stringify({version:document.querySelector('[name="artessencia-version"]').content}));
  errors.push('Pedido inesperado '+u.pathname.split('/').pop());throw Error('Rede indisponível no ensaio');
 };
 window.confirm=()=>false;
 const tab=location.search.slice(1);
 const local=k=>JSON.parse(localStorage.getItem('mock-'+k)||'null');
 const store=(k,v)=>localStorage.setItem('mock-'+k,JSON.stringify(v));
 const wait=async k=>{for(let i=0;i<500;i++){if(local(k))return;await new Promise(r=>setTimeout(r,25))}throw Error('Tempo esgotado em '+k)};
 const stop=err=>{document.title='ERRO '+err+' '+(err.stack||'')+' '+JSON.stringify(errors)};
 const check=(v,msg)=>{if(!v)throw Error(msg)};
 const names=p=>p.map(x=>x.name);
 const summary=()=>({memory:names(db.products),persisted:names(JSON.parse(localStorage.getItem(KEY)).products),
  queue:Object.keys(pendingProductEditsV19102()),server:names(local('rows').map(x=>x.data)),writes:local('writes'),
  errors:errors.slice()});
 if(tab==='A'&&localStorage.length)throw Error('O ensaio exige um perfil de navegador vazio');
 if(!localStorage.getItem('artessencia_v9_app_state')){
  localStorage.setItem('artessencia_v9_app_state',JSON.stringify({products,
   productRecipes:Object.fromEntries(products.map(p=>[p.code,[]])),stock:[],orders:[],settings:{operatingMode:'test'}}));
  localStorage.setItem('artessencia_v1_cloud_meta',JSON.stringify({verified:true,localOwnerV1:owner}));
 }
 function mock({table,filters,key,values,payload}) {
  try {
   check(table==='artessencia_v1_products','Tabela inesperada');
   check(filters.user_id===owner,'Conta inesperada');
   const rows=local('rows');
   if(!payload){
    check(key==='data->>code','Leitura inesperada');
    return {data:rows.filter(r=>values.includes(r.data.code)),error:null};
   }
   const row=rows.find(r=>r.id===filters.id);
   check(row&&row.data.code===payload.data.code,'Identidade errada');
   check(row.updated_at===filters.updated_at,'Revisão errada');
   store('writes',[...local('writes'),[tab,payload.data.code,payload.data.name]]);
   row.data=structuredClone(payload.data);row.updated_at=payload.updated_at;
   store('rows',rows);
   return {data:row,error:null};
  }catch(e){errors.push(e.message);throw e}
 }
 async function edit(code,value,selector='#prodName'){
  const button=document.querySelector('#products button[onclick*="editProduct("][onclick*="'+code+'"]');
  check(button,'Falta botão de edição');
  button.click();
  const field=document.querySelector(selector);
  check(document.querySelector('#prodCode').value===code,'Referência errada');
  field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));
  document.querySelector('#productSaveBtnV145').click();
  const state=document.querySelector('#productSaveStateV145');
  for(let i=0;i<120&&!state.matches('.saved,.error');i++)await new Promise(r=>setTimeout(r,25));
  if(tab==='B'&&mode==='--conflito'){
   check(state.matches('.error'),'Falta aviso de conflito');
   check(field.value===value,'Edição do separador B perdida');
   check(/noutro separador/.test(state.innerText),'Mensagem pouco clara');
   store('warning',state.querySelector('strong').innerText);
  }else check(state.matches('.saved'),'Erro ao guardar '+code+' '+state.innerText);
 }
 async function run(){
  check(typeof window.saveProduct==='function','Formulário indisponível');
  window.scheduleCloudPushV1860=window.scheduleCloudForegroundV19231=()=>{};
  window.syncStoreCatalogV1421=window.syncProductPublicCharacteristicsV1820=
   window.syncProductEditionAvailabilityV12618=async()=>true;
  window.loadProductEditionsV1245=async()=>[];
  cloudUser={id:owner};cloudStartupDone=true;cloudHydrating=false;
  window.authGateHideV1880();
  window.finishAppUnlockV19135();
  window.go('products');
  cloudClient={from(table){
   const req={table,filters:{}};
   return {select(){return this},eq(k,v){req.filters[k]=v;return this},
    update(payload){req.payload=payload;return this},
    in(key,values){return mock({...req,key,values})},
    maybeSingle(){return mock(req)}};
  }};
  if(tab==='A'){
   // A cópia comum inicial já contém os valores por omissão da interface.
   localStorage.setItem(KEY,JSON.stringify(db));
   store('rows',db.products.map(data=>({id:data._rid,data,updated_at:'2026-01-01T10:00:00.000000+00:00'})));
   store('writes',[]);
   await wait('readyB');
   await edit('FIC-1','Alfa atualizado');
   const queueA=summary().queue;
   check(await syncPendingProductsIndependentV19104(),'A não sincronizou');
   store('first',JSON.parse(localStorage.getItem(KEY)).products[0]);
   store('afterA',{...summary(),queueA});
  }else if(tab==='B'){
   store('readyB',true);
   await wait('afterA');
   const stale=summary();
   if(mode==='--conflito')await edit('FIC-1','Rascunho do segundo separador');
   else if(mode==='--preco')await edit('FIC-1','23.75','#prodPrice');
   else await edit('FIC-2','Beta atualizado');
   const saved=summary();
   check(await syncPendingProductsIndependentV19104(),'B não sincronizou');
   store('afterB',{stale,saved,...summary()});
   document.title='B_PRONTO';
  }else {
   await wait('afterB');
   const data=JSON.parse(localStorage.getItem(KEY)).products;
   const result={price:db.products[0].price,warning:local('warning'),afterA:local('afterA'),afterB:local('afterB'),reopened:summary(),
    aligned:stableStringify(data)===stableStringify(local('rows').map(r=>r.data)),
    unchanged:stableStringify(data[0])===stableStringify(local('first'))};
   document.title='RESULT '+JSON.stringify(result);
  }
 }
 window.addEventListener('load',()=>setTimeout(()=>run().catch(stop),100));
}
function prepare(){
 const initTag='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' file:; style-src \'unsafe-inline\' file:; img-src file: data:; connect-src \'none\'; worker-src \'none\'"><script>('+String(init)+')('+JSON.stringify(products)+','+JSON.stringify(owner)+','+JSON.stringify(mode)+');</script>';
 fs.writeFileSync(file,html.replace('<head>',()=>'<head>'+initTag));
 for(const name of fs.readdirSync(root)){
  if(/^[a-zA-Z0-9._-]+\.(js|css|png|svg|ico)$/.test(name))fs.copyFileSync(path.join(root,name),path.join(temp,name));
 }
 if(fs.existsSync(path.join(root,'promotions')))fs.cpSync(path.join(root,'promotions'),path.join(temp,'promotions'),{recursive:true});
}
function verify(width,res){
 const a=res.afterA,b=res.afterB,fresh=res.reopened;
 const first=['Alfa atualizado','Ensaio Beta'];
 const conflict=mode==='--conflito',price=mode==='--preco';
 const expected=(conflict||price)?first:[baseline?'Ensaio Alfa':'Alfa atualizado','Beta atualizado'];
 const expectedB=conflict?[]:price?['FIC-1']:baseline?['FIC-1','FIC-2']:['FIC-2'];
 console.log(JSON.stringify({mode,width,warning:res.warning,price:res.price,before:names(products),memoryB:b.stale.memory,afterA:a.server,
  queueB:b.saved.queue,writes:b.writes,local:b.persisted,server:b.server,
  reopened:fresh.memory,pending:fresh.queue,errors:[...a.errors,...b.errors,...fresh.errors]}));
 for(const s of [a,b.stale,b.saved,b,fresh])assert.deepEqual(s.errors,[]);
 assert.deepEqual(a.queueA,['FIC-1']);
 assert.deepEqual(a.queue,[]);
 assert.deepEqual(a.server,first);
 assert.deepEqual(a.persisted,first);
 assert.deepEqual(b.stale.persisted,first);
 assert.deepEqual(b.stale.memory,names(products));
 assert.deepEqual(b.saved.queue,expectedB);
 assert.deepEqual(b.writes.map(([t,c])=>t+'-'+c),['A-FIC-1',...expectedB.map(code=>'B-'+code)]);
 assert.deepEqual(b.saved.persisted,expected);
 assert.deepEqual(b.persisted,expected);
 assert.deepEqual(b.server,expected);
 assert.deepEqual(fresh.memory,expected);
 assert.deepEqual(fresh.queue,[]);
 assert.equal(res.aligned,true);
 assert.equal(res.unchanged,!baseline&&!price);
 assert.equal(res.price,price?23.75:products[0].price);
 if(conflict)assert.match(res.warning,/noutro separador/);
}
async function chromiumRun(browser,width){
 const {pathToFileURL}=require('node:url');
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width,height:900}});
 try{
  await context.routeWebSocket('**/*',ws=>ws.close());
  await context.route('**/*',r=>r.request().url().startsWith(pathToFileURL(temp).href+'/')?r.continue():r.abort());
  const open=async key=>{
   const page=await context.newPage();
   await page.goto(pathToFileURL(file).href+'?'+key);
   return page;
  };
  const a=await open('A'),b=await open('B');
  await b.waitForFunction(()=>/^(B_PRONTO|ERRO)/.test(document.title),{},{timeout:20000});
  if((await a.title()).startsWith('ERRO'))throw Error(await a.title());
  assert.equal(await b.title(),'B_PRONTO');
  const fresh=await open('R');
  await fresh.waitForFunction(()=>/^(RESULT|ERRO)/.test(document.title),{},{timeout:20000});
  const result=await fresh.title();
  assert.ok(result.startsWith('RESULT '),result);
  verify(width,JSON.parse(result.slice(7)));
 }finally{await context.close()}
}
(async()=>{
 prepare();
 const browser=await require('playwright').chromium.launch({executablePath:process.env.CHROMIUM || undefined,headless:true,args:['--disable-background-networking']});
 try{for(const width of [1280,390])await chromiumRun(browser,width)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
