'use strict';
// O teste cria um cliente efémero e interceta todas as leituras públicas.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const assemble=require('../scripts/ofertas-integracao.cjs');
const adapter=read('catalog-offers-cloud-v1.js');

test('Integração · um editor na posição original, sem elementos do ensaio',()=>{
 const original=read('index.html');
 const html=assemble(original);
 for(const id of ['oe-editor','catalogGiftCard','catalogGiftOpen','catalogGiftSave','oe-plaster-open','oe-saved'])
  assert.equal(html.split('id="'+id+'"').length,2,id);
 assert(!html.includes('id="catalogGiftAdd"'));
 assert(html.includes('id="oe-plaster-open" hidden'));
 assert(html.includes('catalog-navigation-admin-v1.js?rev=ofertas-1'));
 assert(html.includes('catalog-classification-bulk-v192.js?rev=ofertas-1'));
 assert(!/ae_ofertas_ensaio_|offerFixture|id="trialPanel"/.test(html));
 assert.throws(()=>assemble(html));
 assert.throws(()=>assemble(original.replace('id="catalogGiftCard"','id="outro"')));
 assert(!/supabase\.co|sb_publishable_|\.vercel\.app/.test(adapter));
 const build=read('scripts/build_backoffice_preview.cjs');
 assert(build.includes("process.env.VERCEL_GIT_COMMIT_REF === 'main' && process.env.AE_CATALOG_OFFERS_V1 === '1'"));
});

function setup(code=adapter){
 const cfg={url:'https://cloud.example.invalid',key:'ficticia'};
 const owner='editor',nodes={},calls=[],controls={};
 const el=id=>nodes[id]??={dataset:{},getAttribute(){},setAttribute(){},querySelector:el};
 const state={owner,revision:{exists:true,stamp:'v1',ideas:[]},navigation:null,products:[
  {id:'p1',code:'SIM-001',name:'Amostra',stamp:'e1',category:null,material:'Cera',unique:true,reason:''},
  {id:'p2',code:'SIM-002',name:'Oculto',stamp:'e2',category:null,material:'Resina',unique:true,reason:'Inativo'}
 ]};
 const client={
  auth:{getUser:async()=>({data:{user:{id:owner}}})},
  rpc:async(name,args)=>{
   calls.push(name);
   if(name==='artessencia_save_offers_v1'){
    if(controls.conflict)return {error:{code:'40001'}};
    assert.deepEqual(Object.keys(args.p_groups),['Para agradecer']);
    assert.equal(args.p_groups['Para agradecer'].join(),'SIM-001');
    assert.equal(args.p_plaster.length,0);
    state.revision={exists:true,stamp:'v2',ideas:[{code:'SIM-001',label:'Para agradecer',enabled:true}]};
    if(controls.lost)throw Error('Resposta perdida');
   }else assert.equal(name,'artessencia_offers_editor_v1');
   return {data:structuredClone(state)};
  }
 };
 const context={
  document:{getElementById:el,addEventListener(){}},addEventListener(){},
  TextEncoder,crypto:require("node:crypto").webcrypto,
  MutationObserver:class{observe(){}},structuredClone,AbortSignal,
  cloudCfg:()=>cfg,ARTESSENCIA_SUPABASE_V1421:cfg,initCloudClient:()=>client,
  cloudUser:{id:owner},unlocked:true,isolatedPreviewConfig:null,localAccountMismatchV1:()=>false,
  createOffersEditorV1(api){controls.api=api;return {setMode(){},applyLatest(){}}},
  previewOfferDraftV1(data){controls.draft=data},
  fetch:async(url,options)=>{
   assert.equal(options.credentials,'omit');
   assert.equal(options.headers.apikey,cfg.key);
   assert(!options.headers.authorization);
   assert(url.startsWith(cfg.url+'/rest/v1/rpc/'));
   const sources={
    store_public_content_v3:{homepage:{catalogGiftIdeasV1:state.revision.ideas}},
    store_public_navigation_v1:state.navigation,
    store_public_catalog_v1:{categories:controls.categories,products:[
     {code:'SIM-001',backoffice_product_id:'p1',price_validated:false,price_direct:30,...controls.row}]}
   };
   const name=url.split('/').pop();
   assert(Object.hasOwn(sources,name));
   return {ok:true,json:async()=>structuredClone(sources[name])};
  }
 };
 context.window=context;
 vm.runInNewContext(code,context);
 return {controls,context,calls,state,nodes,open:()=>el('catalogGiftOpen').onclick(),writes:()=>calls.filter(x=>x.startsWith('artessencia_save')).length};
}
test('Sessão · abrir exige a conta correta e o destino configurado',async()=>{
 for(const denied of [{unlocked:false},{cloudUser:{id:'outro'}},{isolatedPreviewConfig:{}},{localAccountMismatchV1:()=>true}]){
  const t=setup();Object.assign(t.context,denied);
  await t.open();assert.equal(t.controls.api,undefined);assert.equal(t.calls.length,0);
 }
});
test('Rascunho · exclui ocultos e preserva o preço por confirmar',async()=>{
 const t=setup();assert.equal(t.calls.length,0);await t.open();
 const api=t.controls.api,draft=api.load();
 assert.equal(api.products[0].confirmed,false);
 draft.groups.obrigado=['SIM-001'];
 await api.preview(draft,'obrigado');
 assert.equal(t.controls.draft.items[0].priceLabel,'Preço a confirmar');
 draft.groups.obrigado.push('SIM-002');
 await assert.rejects(api.save(draft),/sugestões/);
 draft.groups.obrigado=[];
 draft.plaster=['SIM-001'];
 await assert.rejects(api.save(draft),/gesso/);
 t.context.cloudUser=null;
 await assert.rejects(api.save(draft),/sessão/);
 assert.equal(t.writes(),0);
});
test('Gravação · uma resposta perdida não duplica o pedido',async()=>{
 const t=setup();await t.open();const api=t.controls.api,draft=api.load();
 draft.groups.obrigado=['SIM-001'];t.controls.lost=true;
 await assert.rejects(api.save(draft),/perdida/);
 assert(api.pending());
 const result=await api.save(draft);
 assert.equal(result.groups.obrigado.join(),'SIM-001');
 assert(!api.pending());assert.equal(t.writes(),1);
});
test('Concorrência · um conflito exige revisão antes de outra gravação',async()=>{
 const t=setup();await t.open();const api=t.controls.api,draft=api.load();
 draft.groups.obrigado=['SIM-001'];t.controls.conflict=true;
 await assert.rejects(api.save(draft),{code:'40001'});
 await assert.rejects(api.save(draft),{code:'40001'});
 assert.equal(t.writes(),1);
 const latest=await api.review();await api.adopt(latest);
 assert(!api.pending());assert.equal(t.writes(),1);
});

test('Gesso · oculto com ou sem taxonomia e sem alterar associações anteriores',async()=>{
 for(const [enabled,capability] of [[false,true],[true,false],[true,undefined],[true,true]]){
  const t=setup();
  t.state.navigation={taxonomy:{categories:[{id:'gesso',enabled}]}};
  t.state.canClassifyPlaster=capability;
  t.state.products.push({id:'p3',code:'SIM-003',name:'Antiga',stamp:'e3',category:null,materialAlt:'Gesso',unique:true,reason:''});
  t.state.revision.ideas=[{label:'Casa nova',code:'SIM-003',enabled:true}];
  await t.open();
  const api=t.controls.api,draft=api.load();
  assert(t.nodes['oe-plaster-open'].hidden);
  assert(!api.products.some(p=>p.code==='SIM-003'));
  assert.equal(draft.groups.casa.length,0);
  await assert.rejects(api.preview(draft,'gesso'),/indisponível/);
  draft.plaster=['SIM-003'];
  await assert.rejects(api.save(draft),/gesso/);
  draft.plaster=[];draft.groups.obrigado=['SIM-003'];
  await assert.rejects(api.save(draft),/sugestões/);
  assert.equal(t.writes(),0);
 }
});
test('Aprovação · oito listas fictícias, ordem, referência e data',async()=>{
 const cards=require('../scripts/ofertas-ensaio/amostra.json').cards;
 const ids=cards.map(c=>c.id);
 const mock=Object.fromEntries(ids.map((id,i)=>[id,['TST-'+i,'TST-'+(i+8)]]));
 const date='2026-12-21';
 const body=JSON.stringify([date,cards.map(c=>[(c.group==='Lembrancinhas'?'Lembrancinhas · ':'')+c.label,mock[c.id]])]);
 const digest=require('node:crypto').createHash('sha256').update(body).digest('hex');
 const t=setup(adapter.replace(/'[0-9a-f]{64}'/,"'"+digest+"'"));
 await t.open();
 const approved=t.controls.api.approved;
 assert(await approved(date,mock));
 assert(!await approved('2026-12-20',mock));
 mock.casa.reverse();
 assert(!await approved(date,mock));
 mock.casa.reverse();
 mock.aniversario[0]='OUTRA';
 assert(!await approved(date,mock));
 assert.equal(t.writes(),0);
});

test('Instalação · a cache do editor contém as duas revisões antes da primeira abertura',async()=>{
 const original=read('sw.js'),source=assemble.worker(original);
 const html=assemble(read('index.html'));
 const scripts=html.match(/(?:catalog-navigation-admin-v1|catalog-classification-bulk-v192)\.js\?rev=ofertas-1/g);
 assert.equal(scripts.length,2);
 const origin='https://app.example.invalid',events={},keys=new Set(),names=new Set();
 const url=r=>new URL(typeof r==='string'?r:r.url,origin).href;
 const cache={
  addAll:async paths=>paths.forEach(p=>keys.add(url(p))),
  match:async r=>keys.has(url(r))?new Response('local'):undefined
 };
 const env={
  self:{location:{origin},skipWaiting(){},addEventListener:(name,fn)=>{events[name]=fn}},
  URL,Response,caches:{open:async name=>{names.add(name);return cache}},
  fetch:async()=>{throw Error('Sem rede')}
 };
 vm.runInNewContext(source,env);
 let task;
 events.install({waitUntil:p=>{task=p}});
 await task;
 for(const file of scripts){
  assert(keys.has(url(file)));
  const response=await new Promise(resolve=>events.fetch({
   request:{mode:'cors',method:'GET',url:url(file)},respondWith:resolve
  }));
  assert.equal(await response.text(),'local');
 }
 assert.deepEqual([...names],[original.match(/const CACHE='([^']+)'/)[1]+'-ofertas-1']);
 assert.equal(read('sw.js'),original);
 assert.throws(()=>assemble.worker(source));
 assert.throws(()=>assemble.worker(original.replace('catalog-navigation-admin-v1.js','inexistente.js')));
 assert(read('scripts/build_backoffice_preview.cjs').includes("require('./ofertas-integracao.cjs').worker(worker)"));
});

test('Gesso · o material e a categoria são revistos na pré-visualização e na confirmação',async()=>{
 for(const row of [{category_id:55},{category_id:98},{catalog_navigation:{subcategory_id:'pecas-gesso'}},
   {characteristics:{material:'Gesso'}},{public_characteristics:{material_container:'Plaster'}},
   {personalization:{public_info:{characteristics:{material:'Gypsum'}}}}]){
  const t=setup();await t.open();
  const api=t.controls.api,draft=api.load();draft.groups.obrigado=['SIM-001'];
  t.controls.categories=[{id:'55',name:'Peças em gesso'}];t.controls.row=row;
  await api.preview(draft,'obrigado');assert.equal(t.controls.draft.items.length,0);
  assert.equal(t.writes(),0);
  await assert.rejects(api.save(draft),/Catálogo/);
  assert.equal(t.writes(),1);assert(api.pending());
  t.controls.categories.push({id:56,name:'Cerâmica'});
  t.controls.row={category_id:56,characteristics:{material:'Pó de cerâmica'}};
  const verified=await api.save(draft);assert.equal(verified.groups.obrigado.join(),'SIM-001');
  assert.equal(t.writes(),1);assert(!api.pending());
 }
});
