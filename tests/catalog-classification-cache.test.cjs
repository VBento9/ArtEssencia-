'use strict';
// node --test tests/catalog-classification-cache.test.cjs
// Usa o SW real em memória. Não inicia servidor, não descarrega o SDK e não instala uma PWA.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.basename(__dirname)==='tests'?path.dirname(__dirname):process.cwd();
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const html=read('index.html'),source=read('sw.js');
const origin='https://backoffice.invalid';
const revision='?rev=lote191-1';
const admin='/catalog-navigation-admin-v1.js',bulk='/catalog-classification-bulk-v192.js';
const files=[admin,bulk,'/catalog-classification-bulk-v192.css'];
const current=new Map(files.map(file=>[file+revision,read(file.slice(1))]));
const address=req=>new URL(typeof req==='string'?req:req.url,origin);
const key=req=>{const u=address(req);return u.pathname+u.search};
const old=file=>'versão anterior de '+file;

function worker(){
 const events={},storage=new Map(),network=[],preloaded=[];
 const blocked=new Set();
 // Apenas o HTML e os três recursos em teste precisam de existir no checkout.
 function asset(req){
  const url=address(req),id=key(req);
  if(url.origin!==origin||blocked.has(id))throw Error('Rede indisponível: '+id);
  if(url.pathname==='/'||url.pathname==='/index.html')return html;
  return current.get(id)??'recurso auxiliar simulado';
 }
 function bucket(name){
  if(!storage.has(name))storage.set(name,new Map());
  return storage.get(name);
 }
 const caches={
  keys:async()=>[...storage.keys()],
  delete:async name=>storage.delete(name),
  open:async name=>{
   const entries=bucket(name);
   return {
    async addAll(requests){
     // Uma falha em qualquer entrada impede a gravação parcial de addAll.
     const staged=Array.from(requests,r=>[key(r),asset(r)]);
     for(const [id,body] of staged){preloaded.push(id);entries.set(id,body)}
    },
    async match(req,opts={}){
     for(const [id,body] of entries){
      if(opts.ignoreSearch?address(id).pathname===address(req).pathname:id===key(req))
       return new Response(body);
     }
    },
    async put(req,response){entries.set(key(req),await response.text())}
   };
  }
 };
 const context=vm.createContext({
  URL,Response,caches,
  fetch:async(req,options)=>{
   network.push({url:key(req),cache:options?.cache});
   return new Response(asset(req));
  },
  self:{location:{origin},clients:{claim:async()=>{}},skipWaiting(){},
   addEventListener(type,fn){events[type]=fn}}
 });
 vm.runInContext(source,context,{filename:'sw.js'});
 const cacheName=vm.runInContext('CACHE',context);
 const previous='artessencia-backoffice-0.0.1';
 assert.notEqual(cacheName,previous);
 // Há duas situações reais: mudança de versão e reutilização do nome da cache.
 for(const name of [previous,cacheName]){
  for(const file of files)bucket(name).set(file,old(file));
 }
 bucket('outra-aplicacao').set('/test','preservar');
 async function lifecycle(type){
  const tasks=[];
  events[type]({waitUntil:p=>tasks.push(p)});
  assert.ok(tasks.length,type+' deve aguardar a operação');
  await Promise.all(tasks);
 }
 async function request(url,mode='same-origin'){
  let task;
  events.fetch({request:{method:'GET',url:address(url).href,mode},respondWith:p=>{task=p}});
  assert.ok(task,'O SW deve tratar '+url);
  return task;
 }
 return {storage,previous,cacheName,preloaded,blocked,network,request,
  install:()=>lifecycle('install'),activate:()=>lifecycle('activate')};
}

test('O HTML e a pré-cache incluem uma só referência a cada recurso, sempre com a mesma revisão',async()=>{
 const refs=Array.from(html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["'][^>]*>/gi),m=>address(m[1]));
 const sw=worker();
 await sw.install();
 for(const file of files){
  const urls=refs.filter(u=>u.pathname===file);
  assert.deepEqual(urls.map(u=>u.href),[origin+file+revision]);
  assert.deepEqual(sw.preloaded.filter(id=>address(id).pathname===file),[file+revision]);
 }
 assert.equal((html.match(/\bid=["']catalogClassificationProgressV191["']/g)||[]).length,1);
});

test('Uma falha de rede não deixa a cache sem revisão fornecer o botão anterior ao HTML novo',async()=>{
 const sw=worker();
 const page=await sw.request('/','navigate');
 assert.ok(await page.text()===html);
 for(const file of files){
  sw.blocked.add(file);
  sw.blocked.add(file+revision);
  assert.equal(await (await sw.request(file)).text(),old(file),'a entrada anterior existe');
  assert.equal((await sw.request(file+revision)).type,'error','não misturar revisões de '+file);
 }
});

test('Se a instalação falhar num dos três recursos, nenhum deles é instalado parcialmente',async()=>{
 for(const file of files){
  const sw=worker();
  sw.blocked.add(file+revision);
  await assert.rejects(sw.install(),/Rede indisponível/);
  for(const id of files){
   assert.equal(sw.storage.get(sw.cacheName).has(id+revision),false);
   assert.equal(sw.storage.get(sw.previous).get(id),old(id));
  }
 }
});

test('A instalação completa recupera a revisão certa sem rede e inicializa um único diálogo',async()=>{
 const sw=worker();
 await sw.install();
 await sw.activate();
 assert.ok(!sw.storage.has(sw.previous));
 assert.equal(sw.storage.get('outra-aplicacao').get('/test'),'preservar');
 sw.blocked.add('/?ae_update=1');
 const page=await sw.request('/?ae_update=1','navigate');
 assert.ok(await page.text()===html,'recuperar o index.html da instalação');
 const cached=new Map();
 for(const [url,body] of current){
  sw.blocked.add(url);
  const response=await sw.request(url);
  assert.equal(response.status,200);
  cached.set(url,await response.text());
  assert.ok(cached.get(url)===body,'conteúdo incorreto em '+url);
  assert.deepEqual(sw.network.at(-1),{url,cache:'no-store'});
 }
 // Os scripts são os fornecidos pelo SW. O DOM reduzido só observa a montagem do botão.
 const buttons=[],dialogs=[],ids=new Map();
 ids.set('catalogClassificationProgressV191',{insertAdjacentElement(_,button){buttons.push(button)}});
 const document={readyState:'complete',getElementById:id=>ids.get(id)||null,
  createElement:tag=>({tag}),head:{appendChild(){}},
  body:{append(el){
   ids.set(el.id,el);
   if(el.tag==='dialog')dialogs.push(el);
   for(const [,id] of (el.innerHTML||'').matchAll(/\bid="([^"]+)"/g))ids.set(id,{id});
  }}
 };
 const context=vm.createContext({document});
 vm.runInContext('window=globalThis',context);
 vm.runInContext(cached.get(admin+revision),context,{filename:admin});
 assert.equal(typeof context.ArtEssenciaNavigationAdminV1.loadForBatch,'function');
 assert.equal(typeof context.ArtEssenciaNavigationAdminV1.isGroupsMode,'function');
 const script=cached.get(bulk+revision);
 assert.match(script,/artessencia_save_catalog_groups_v191/);
 assert.doesNotMatch(script,/\bsave\s*\(\s*['"]products['"]/);
 for(let i=0;i<2;i++)vm.runInContext(script,context,{filename:bulk});
 assert.equal(buttons.length,1);
 assert.equal(buttons[0].textContent,'Classificar em lote');
 assert.equal(typeof buttons[0].onclick,'function');
 assert.deepEqual(dialogs.map(x=>x.id),['bulkDialog192']);
});

test('Depois de uma falta de rede, a leitura seguinte atualiza apenas o URL com revisão',async()=>{
 const sw=worker();
 for(const [url,body] of current){
  sw.blocked.add(url);
  assert.equal((await sw.request(url)).type,'error');
  sw.blocked.delete(url);
  assert.ok(await (await sw.request(url)).text()===body);
  sw.blocked.add(url);
  assert.ok(await (await sw.request(url)).text()===body);
  const file=address(url).pathname;
  assert.equal(sw.storage.get(sw.cacheName).get(file),old(file));
 }
});
