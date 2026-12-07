'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const sources=['catalog-navigation-v1.js','catalog-navigation-seed-v1.js','catalog-navigation-admin-v1.js'].map(name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8'));
async function fixture(){
 const elements={};
 function el(tag){return {tag,value:'',checked:false,disabled:false,children:[],textContent:'',append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},addEventListener(e,fn){this[e]=fn}}}
 for(const id of ['catalogNavigationStatusV1','catalogNavigationListV1','catalogNavigationAddV1','catalogNavigationSaveV1','catalogNavigationLoadV1','prodNavigationCategoryV1','prodNavigationSubcategoryV1'])elements[id]=el('div');
 const copy=x=>JSON.parse(JSON.stringify(x));
 let saved=null,fail=false;
 const storage=new Map();
 const ctx={navigator:{onLine:true},cloudBusy:false,cloudPushRunning:false,productSyncBusyV19104:false,productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,cloudMeta:()=>({dirty:false,conflict:false}),REL_DIRTY:'dirty',hasPendingProductEditsV19102:()=>false,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))},document:{getElementById:id=>elements[id],createElement:el,readyState:'complete'},crypto:{randomUUID:()=> 'f57e3d6c-0011-4fe5-a171-9132dd12f222'},cloudUser:{id:'synthetic'},ensureCloudSession:async()=>true,confirm:()=>true,initCloudClient:()=>({rpc:async(name,args)=>{
  if(fail)return {error:{message:'simulated outage'}};
  if(name==='store_public_catalog_v1')return {data:{products:[]}};
  if(name==='artessencia_read_reverted_catalog_navigation_admin_v1')return {data:null};
  if(name==='artessencia_catalog_navigation_admin_v1')return {data:saved?copy(saved):null};
  if(name==='artessencia_save_catalog_navigation_admin_v1'){
   if(JSON.stringify(args.p_expected)!==JSON.stringify(saved))return {error:{message:'conflict'}};
   saved=copy(args.p_navigation);return {data:copy(saved)};
  }
  throw Error('unexpected RPC');
 }})};
 ctx.window=ctx;
 vm.createContext(ctx);
 for(const source of sources)vm.runInContext(source,ctx);
 const api=ctx.ArtEssenciaNavigationAdminV1,cat=elements.prodNavigationCategoryV1,sub=elements.prodNavigationSubcategoryV1;
 await api.load();
 return {ctx,api,cat,sub,elements,save:()=>elements.catalogNavigationSaveV1.onclick(),saved:()=>copy(saved),fail:v=>fail=v,rename:label=>{const input=elements.catalogNavigationListV1.children[0].children[1].children[0];input.value=label;input.change()}};
}
const existing={catalogNavigationV1:{category_id:'velas',subcategory_id:'velas-decorativas'}};
async function ready(){const f=await fixture();await f.save();return f}
test('initial proposal does not enable unconfirmed selectors',async()=>{const f=await fixture();assert.equal(f.cat.disabled,true);assert.equal(f.saved(),null)});
test('initial save enables selectors and stores four groups',async()=>{const f=await ready();assert.equal(f.cat.disabled,false);assert.equal(f.saved().taxonomy.categories.length,4)});
test('existing assignment is displayed read-only and omitted from technical save',async()=>{const f=await ready();f.api.fill(existing);assert.equal(f.cat.value,'velas');assert.equal(f.sub.value,'velas-decorativas');assert.equal(f.cat.disabled,true);assert.equal(f.sub.disabled,true);assert.equal(Object.keys(f.api.read()).length,0)});
test('new product category change resets subgroup and offers compatible subgroups',async()=>{const f=await ready();f.api.fill(null);f.cat.value='velas';f.cat.onchange();f.sub.value='velas-decorativas';f.sub.onchange();f.cat.value='aromas';f.cat.onchange();assert.equal(f.sub.value,'');assert.ok(f.sub.children.some(x=>x.value==='aromas-wax-melts'))});
test('selected subgroup for a new product included in save payload',async()=>{const f=await ready();f.api.fill(null);f.cat.value='aromas';f.cat.onchange();f.sub.value='aromas-wax-melts';f.sub.onchange();assert.equal(f.api.read().catalogNavigationV1.subcategory_id,'aromas-wax-melts')});
test('new product does not inherit classification',async()=>{const f=await ready();f.api.fill(existing);f.api.fill(null);assert.equal(f.cat.value,'');assert.equal(Object.keys(f.api.read()).length,0)});
test('explicit clearing for a new product remains distinct from untouched classification',async()=>{const f=await ready();f.api.fill(null);f.cat.value='velas';f.cat.onchange();f.cat.value='';f.cat.onchange();assert.equal(f.api.read().catalogNavigationV1.category_id,null)});
test('failed save preserves server configuration and reports error',async()=>{const f=await ready();const before=f.saved();f.fail(true);f.rename('Alteração fictícia');await f.save();assert.deepEqual(f.saved(),before);assert.match(f.elements.catalogNavigationStatusV1.textContent,/^Não guardado/)});
test('retry saves edited draft',async()=>{const f=await ready();f.fail(true);f.rename('Alteração fictícia');await f.save();f.fail(false);await f.save();assert.equal(f.saved().taxonomy.categories[0].label,'Alteração fictícia')});
test('draft survives adding subcategories before change fires', async () => {
 const {elements}=await fixture();
 const last=()=>elements.catalogNavigationListV1.children.at(-1);
 const edit=(field,value)=>{
  const input=field.children[0];
  if(typeof value==='boolean') input.checked=value;
  else input.value=value;
  input.input?.();
 };
 elements.catalogNavigationAddV1.onclick();
 edit(last().children[1],'Validação 326');
 edit(last().children[2],'81');
 edit(last().children[3],false);
 last().children.at(-1).onclick();
 assert.equal(last().children[1].children[0].value,'Validação 326');
 assert.equal(Number(last().children[2].children[0].value),81);
 assert.equal(last().children[3].children[0].checked,false);
 edit(last().children[4].children[0],'Primeira');
 last().children.at(-1).onclick();
 assert.equal(last().children[4].children[0].children[0].value,'Primeira');
});

const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function installBrowse(f){
 const start=html.indexOf('const CATALOG_FAMILIES_V191='),end=html.indexOf('function updateCatalogSubgroupsV191(',start);
 assert.ok(start>=0&&end>start);
 vm.runInContext(html.slice(start,end),f.ctx);
 return {label:p=>f.ctx.catalogBrowseCardLabelV1(p),assignment:p=>f.ctx.catalogBrowseAssignmentV1(p),families:()=>f.ctx.catalogBrowseFamiliesV1()};
}
test('confirmed hierarchy drives product cards and overrides legacy grouping',async()=>{
 const b=installBrowse(await ready());
 assert.equal(b.label({...existing,catalogGroupV191:'wax-melts',catalogSubgroupV191:'tabletes'}),'Velas · Decorativas');
 assert.equal(b.label({catalogNavigationV1:{category_id:'aromas',subcategory_id:'aromas-wax-melts'}}),'Aromas e queimadores · Wax melts');
});
test('legacy mapping matches public catalogue without changing product',async()=>{
 const b=installBrowse(await ready()),p={catalogGroupV191:'wax-melts',catalogSubgroupV191:'tabletes',price:6.5};
 const before=JSON.stringify(p);
 assert.equal(b.label(p),'Aromas e queimadores · Wax melts');
 assert.equal(JSON.stringify(p),before);
});
test('explicit clearing and invalid assignments never revert to legacy',async()=>{
 const b=installBrowse(await ready());
 for(const category_id of [null,'nonexistent']){
  const p={catalogGroupV191:'wax-melts',catalogNavigationV1:{category_id,subcategory_id:null}};
  assert.equal(b.assignment(p),null);
  assert.equal(b.label(p),'Categoria comercial por definir');
 }
});
test('unconfirmed explicit assignment is shown as pending synchronization',async()=>{
 const b=installBrowse(await fixture());
 assert.equal(b.label(existing),'Classificação comercial por sincronizar');
 assert.equal(b.label({catalogGroupV191:'wax-melts'}),'Wax melts');
});
test('renamed and disabled categories update browse view only after save',async()=>{
 const f=await ready(),b=installBrowse(f),row=f.elements.catalogNavigationListV1.children[0];
 f.rename('Velas de teste');
 assert.equal(b.label(existing),'Velas · Decorativas');
 await f.save();
 assert.equal(b.label(existing),'Velas de teste · Decorativas');
 const checkbox=f.elements.catalogNavigationListV1.children[0].children[3].children[0];
 checkbox.checked=false;checkbox.change();
 await f.save();
 assert.equal(b.assignment(existing),null);
 assert.ok(!b.families().some(x=>x.id==='velas'));
});
test('search, commercial counts and row filters consume the unified assignment',()=>{
 assert.ok(html.includes('p?.category,catalogBreadcrumbV191(p)'));
 assert.ok(html.includes("catalogBrowseAssignmentV1(p)?.category_id||'none'"));
 assert.ok(html.includes('const assignment=catalogBrowseAssignmentV1(p);'));
 assert.ok(html.includes('assignment?.category_id===browseGroup'));
 assert.ok(html.includes('assignment.subcategory_id===browseSub'));
 assert.ok(html.includes('escapeHtml(catalogBrowseCardLabelV1(p))'));
});

test('stale technical editor cannot overwrite independently updated classification',async()=>{const f=await ready();const product={...existing,name:'Fictício',price:12,editionIds:['a','b']};f.api.fill(product);product.catalogNavigationV1={category_id:'aromas',subcategory_id:'aromas-wax-melts'};f.cat.value='velas';f.cat.onchange();f.sub.value='velas-recipiente';f.sub.onchange();const payload=f.api.read();assert.equal(Object.keys(payload).length,0);Object.assign(product,{name:'Fictício atualizado',...payload});assert.equal(product.catalogNavigationV1.category_id,'aromas');assert.equal(product.catalogNavigationV1.subcategory_id,'aromas-wax-melts');assert.equal(product.price,12);assert.deepEqual(product.editionIds,['a','b'])});
