'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'catalog-navigation-admin-v1.js'),'utf8');
const api=require(path.join(root,'catalog-navigation-v1.js'));
const seed=require(path.join(root,'catalog-navigation-seed-v1.js'));
const clone=x=>JSON.parse(JSON.stringify(x));
const config={taxonomy:seed.initialTaxonomy(),legacy_rules:seed.initialRules()};
const empty={present:false,value:null};
const wax={present:true,value:{category_id:'aromas',subcategory_id:'aromas-wax-melts'}};
const candle={present:true,value:{category_id:'velas',subcategory_id:'velas-decorativas'}};
function harness(){
 const calls=[],storage=new Map(),elements=new Map();let rows=[],saved=null,feed=[],fail=false,conflict=false,dirty=false,hydrations=0,confirm=true,reverted=null,revertFailure=false,coverageFailure=false;
 function element(tag){return {tag,value:'',checked:false,children:[],textContent:'',append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(){}}}
 for(const id of ['catalogNavigationListV1','catalogNavigationStatusV1','catalogClassifyStatusV1','catalogClassifyRowsV1','catalogClassifyCategoryV1','catalogClassifySubcategoryV1','catalogClassifySearchV1','catalogClassifyRecoveryV1','catalogClassifyCoverageV1','catalogClassifyOnlyMissingV1','catalogClassifySelectionV1'])elements.set(id,element('div'));
 const c={rpc:async(name,args)=>{
  calls.push({name,args:clone(args??{})});
  if(name==='artessencia_catalog_navigation_admin_v1')return {data:clone(saved)};
  if(name==='artessencia_read_reverted_catalog_navigation_admin_v1')return {data:clone(reverted)};
  if(name==='artessencia_revert_catalog_navigation_admin_v1'){
   if(revertFailure)return {error:new Error('network')};
   if(!require('node:util').isDeepStrictEqual(clone(saved),clone(args.p_expected)))return {error:new Error('conflict')};
   reverted=clone(saved);saved=null;return {data:{reverted:true,draft:clone(reverted)}};
  }
  if(name==='store_public_catalog_v1')return coverageFailure?{error:new Error('coverage network')}:{data:{products:clone(feed)}};
  if(name==='artessencia_save_catalog_navigation_admin_v1'){saved=clone(args.p_navigation);return {data:saved}}
  if(name==='artessencia_save_catalog_classifications_v1'){
   if(fail)return {error:new Error('network')};
   if(conflict)return {error:{code:'40001',message:'Produto alterado noutra sessão.'}};
   return {data:args.p_changes.map((x,i)=>({id:x.id,before:x.before,after:x.after,updated_at:'2026-12-07T16:30:0'+i+'Z'}))};
  }
  throw Error('Unexpected RPC '+name);
 },from(){return {select(){return this},eq(){return this},order(){return this},range:async()=>({data:clone(rows)})}}};
 const ctx={window:null,ArtEssenciaCatalogNavigationV1:api,ArtEssenciaCatalogNavigationSeedV1:seed,
 document:{readyState:'loading',getElementById:id=>elements.get(id)||null,createElement:element,addEventListener(){}},
 navigator:{onLine:true},cloudUser:{id:'fixture-owner'},initCloudClient:()=>c,ensureCloudSession:async()=>true,
 cloudBusy:false,cloudPushRunning:false,productSyncBusyV19104:false,productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,
 cloudMeta:()=>({dirty,conflict:false}),REL_DIRTY:'dirty',REL_TABLES:{products:'products'},
 hasPendingProductEditsV19102:()=>false,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))},
 stableStringify:function stable(x){return x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}'},
 confirm:()=>confirm,relationalHydrateCore:async(...a)=>{assert.deepEqual(a,[false,false]);hydrations++;return true},
 renderCloudUI(){},cloudPushPending:false,cloudStartupDone:false,cloudHydrating:false,scheduleCloudPushV1860(){},
 setTimeout,console};
 ctx.window=ctx;
 const marker='root.ArtEssenciaNavigationAdminV1={';
 assert.ok(source.includes(marker));
 vm.runInNewContext(source.replace(marker,'root.testHooks={load,save,loadBatch,applyBatch,fieldState,batchConfig,verifyInitialCoverage,checkCoverage,renderBatchRows,recoveryRead,recoveryWrite,revertNavigation};'+marker),ctx);
 return {hooks:ctx.testHooks,calls,storage,elements,setRows:v=>rows=v,setFeed:v=>feed=v,setCoverageFailure:v=>coverageFailure=v,setSaved:v=>saved=v,setFail:v=>fail=v,setConflict:v=>conflict=v,setDirty:v=>dirty=v,setConfirm:v=>confirm=v,setReverted:v=>reverted=v,setRevertFailure:v=>revertFailure=v,getSaved:()=>clone(saved),hydrations:()=>hydrations,status:()=>elements.get('catalogClassifyStatusV1').textContent};
}
const row={id:'fixture-a',data:{code:'TEST-A',name:'Fictício',price:12,stock:7,editionIds:['edition-a','edition-b']},updated_at:'2026-12-07T16:00:00Z'};
const change={id:row.id,expected_updated_at:row.updated_at,before:empty,after:wax};
const key='ae_catalog_classification_recovery_v1_fixture-owner';
test('loading initial proposal exposes category options without publishing',async()=>{const h=harness();await h.hooks.load();assert.equal(h.hooks.batchConfig().taxonomy.categories.length,4);assert.equal(h.elements.get('catalogClassifyCategoryV1').children.length,5);assert.equal(h.calls.length,2)});
test('initial publication blocked when a public product has no mapping',async()=>{const h=harness();await h.hooks.load();h.setFeed([{code:'TEST-A'}]);await h.hooks.save();assert.equal(h.calls.filter(x=>x.name==='artessencia_save_catalog_navigation_admin_v1').length,0)});
test('initial publication requires confirmation',async()=>{const h=harness();await h.hooks.load();h.setFeed([{catalog_navigation:wax.value}]);h.setConfirm(false);await h.hooks.save();assert.equal(h.calls.filter(x=>x.name==='artessencia_save_catalog_navigation_admin_v1').length,0)});
test('classification before publication only sends dedicated RPC, records exact absent value and uses safe hydration',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();await h.hooks.applyBatch([change]);const call=h.calls.find(x=>x.name==='artessencia_save_catalog_classifications_v1');assert.ok(call);assert.equal(call.args.p_expected_navigation,null);assert.deepEqual(call.args.p_changes,[change]);assert.equal(h.hydrations(),1);assert.deepEqual(JSON.parse(h.storage.get(key)).changes[0].after,empty);assert.equal(h.calls.length,3)});
test('confirmed reversal sends absent field not empty explicit override',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();await h.hooks.applyBatch([change]);const undo=JSON.parse(h.storage.get(key)).changes;await h.hooks.applyBatch(undo,true);assert.deepEqual(h.calls.at(-1).args.p_changes[0].after,empty)});
test('dirty cloud refuses classification without write',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();h.setDirty(true);await h.hooks.applyBatch([change]);assert.equal(h.calls.length,2);assert.equal(h.storage.has(key),false)});
test('uncertain receipt persists and blocks retry',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();h.setFail(true);await h.hooks.applyBatch([change]);assert.equal(JSON.parse(h.storage.get(key)).state,'pending');await h.hooks.applyBatch([change]);assert.equal(h.calls.length,3)});
test('readback of unchanged revision reconciles failed write',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();h.setFail(true);await h.hooks.applyBatch([change]);await h.hooks.loadBatch();assert.equal(JSON.parse(h.storage.get(key)).state,'confirmed');assert.equal(JSON.parse(h.storage.get(key)).changes,null)});
test('corrupt recovery record blocks writes',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();h.storage.set(key,'{broken');await h.hooks.applyBatch([change]);assert.equal(h.calls.length,2);assert.equal(h.storage.get(key),'{broken')});
test('published hierarchy uses saved config and no draft',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();await h.hooks.applyBatch([change]);assert.equal(h.calls.at(-1).args.p_draft_navigation,null);assert.deepEqual(h.calls.at(-1).args.p_expected_navigation,config)});
test('distinct missing, null and explicit blank states',()=>{const h=harness();assert.deepEqual(clone(h.hooks.fieldState({})),empty);assert.deepEqual(clone(h.hooks.fieldState({catalogNavigationV1:null})),{present:true,value:null});assert.deepEqual(clone(h.hooks.fieldState({catalogNavigationV1:{category_id:null,subcategory_id:null}})),{present:true,value:{category_id:null,subcategory_id:null}})});

test('revert uses dedicated RPC and retains confirmed draft',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();await h.hooks.revertNavigation();assert.equal(h.getSaved(),null);assert.deepEqual(clone(h.hooks.batchConfig()),config);assert.equal(h.calls.at(-1).name,'artessencia_revert_catalog_navigation_admin_v1');assert.deepEqual(h.calls.at(-1).args.p_expected,config);assert.equal(h.hydrations(),0)});
test('revert requires explicit confirmation',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();h.setConfirm(false);await h.hooks.revertNavigation();assert.equal(h.calls.length,1);assert.deepEqual(h.getSaved(),config)});
test('revert blocked with pending classification',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();h.storage.set(key,JSON.stringify({state:'pending',changes:[change]}));await h.hooks.revertNavigation();assert.equal(h.calls.length,1);assert.deepEqual(h.getSaved(),config)});
test('revert failure requires authoritative reload before retry',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();h.setRevertFailure(true);await h.hooks.revertNavigation();assert.equal(h.hooks.batchConfig(),null);await h.hooks.revertNavigation();await h.hooks.save();assert.equal(h.calls.length,2);await h.hooks.load();assert.deepEqual(clone(h.hooks.batchConfig()),config)});
test('reverted custom taxonomy recovered from Cloud on new session',async()=>{const h=harness();const custom=clone(config);custom.taxonomy.categories[0].label='Velas fictícias';h.setReverted(custom);await h.hooks.load();assert.deepEqual(clone(h.hooks.batchConfig()),custom);assert.equal(h.getSaved(),null)});
test('republishing recovered hierarchy repeats coverage check',async()=>{const h=harness();h.setReverted(config);await h.hooks.load();h.setFeed([{}]);await h.hooks.save();assert.equal(h.getSaved(),null);h.setFeed([{catalog_navigation:wax.value}]);await h.hooks.save();assert.deepEqual(h.getSaved(),config)});

test('undo and redo have distinct labels, persisted across reloads',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();await h.hooks.applyBatch([change]);const button=h.elements.get('catalogClassifyRecoveryV1');assert.equal(button.textContent,'Desfazer último lote');assert.equal(JSON.parse(h.storage.get(key)).action,'undo');await h.hooks.applyBatch(JSON.parse(h.storage.get(key)).changes,true);assert.equal(button.textContent,'Refazer último lote');assert.equal(JSON.parse(h.storage.get(key)).action,'redo');await h.hooks.loadBatch();assert.equal(button.textContent,'Refazer último lote');await h.hooks.applyBatch(JSON.parse(h.storage.get(key)).changes,true);assert.equal(button.textContent,'Desfazer último lote')});
test('confirmed SQLSTATE 40001 does not leave uncertain receipt or allow stale retry',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();h.setConflict(true);await h.hooks.applyBatch([change]);assert.equal(JSON.parse(h.storage.get(key)).state,'confirmed');assert.equal(JSON.parse(h.storage.get(key)).changes,null);assert.match(h.status(),/Conflito/);const count=h.calls.length;await h.hooks.applyBatch([change]);assert.equal(h.calls.length,count);h.setConflict(false);h.setRows([{...row,updated_at:'2026-12-07T18:24:00Z'}]);await h.hooks.loadBatch();await h.hooks.applyBatch([{...change,expected_updated_at:'2026-12-07T18:24:00Z'}]);assert.equal(h.calls.length,count+1);assert.equal(JSON.parse(h.storage.get(key)).action,'undo')});
test('unknown network failure retains pending recovery and disables reversal',async()=>{const h=harness();await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();await h.hooks.applyBatch([change]);h.setFail(true);await h.hooks.applyBatch(JSON.parse(h.storage.get(key)).changes,true);assert.equal(JSON.parse(h.storage.get(key)).state,'pending');assert.equal(JSON.parse(h.storage.get(key)).previousAction,'undo');assert.equal(h.elements.get('catalogClassifyRecoveryV1').disabled,true)});

test('coverage check identifies missing public references without a write',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();h.setFeed([{code:'ENS-OK',catalog_navigation:wax.value},{code:'ENS-MISSING',name:'Produto fictício'}]);await h.hooks.checkCoverage();assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/1\/2/);assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/ENS-MISSING/);assert.equal(h.calls.at(-1).name,'store_public_catalog_v1');assert.equal(h.calls.length,2);assert.equal(h.storage.size,0)});
test('coverage check reports complete coverage without a write',async()=>{const h=harness();h.setSaved(config);await h.hooks.load();h.setFeed([{catalog_navigation:wax.value}]);await h.hooks.checkCoverage();assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/1\/1/);assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/Nenhum produto sem categoria/);assert.equal(h.calls.length,2)});

test('unclassified filter keeps hidden selections explicit and retains checkbox focus',async()=>{
 const h=harness();h.setSaved(config);await h.hooks.load();
 h.setRows([row,{...row,id:'fixture-b',data:{...row.data,code:'TEST-B',catalogNavigationV1:wax.value}}]);await h.hooks.loadBatch();
 const host=h.elements.get('catalogClassifyRowsV1'),counter=h.elements.get('catalogClassifySelectionV1');
 assert.equal(host.children.length,2);
 const second=host.children[1].children[0];second.checked=true;second.onchange();
 assert.equal(host.children[1].children[0],second);assert.match(counter.textContent,/2 referência.*1 selecionada/);
 h.elements.get('catalogClassifyOnlyMissingV1').checked=true;h.hooks.renderBatchRows();
 assert.equal(host.children.length,1);assert.match(host.children[0].children[1].textContent,/TEST-A/);
 assert.match(counter.textContent,/1 referência.*1 selecionada.*1 fora do filtro/);
 h.elements.get('catalogClassifySearchV1').value='inexistente';h.hooks.renderBatchRows();
 assert.match(host.children[0].textContent,/Nenhuma referência/);assert.match(counter.textContent,/0 referência/);
});
test('confirmed classification refreshes an existing coverage result',async()=>{
 const h=harness();h.setSaved(config);await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();
 h.setFeed([{code:'TEST-A'}]);await h.hooks.checkCoverage();
 assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/0\/1/);
 h.setFeed([{code:'TEST-A',catalog_navigation:wax.value}]);await h.hooks.applyBatch([change]);
 assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/1\/1/);
 assert.equal(h.calls.filter(x=>x.name==='store_public_catalog_v1').length,2);
 assert.equal(h.calls.filter(x=>x.name==='artessencia_save_catalog_classifications_v1').length,1);
 assert.equal(JSON.parse(h.storage.get(key)).state,'confirmed');
});
test('coverage refresh failure does not invalidate a confirmed classification',async()=>{
 const h=harness();h.setSaved(config);await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();
 h.setFeed([{code:'TEST-A'}]);await h.hooks.checkCoverage();
 h.setCoverageFailure(true);await h.hooks.applyBatch([change]);
 assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/Classificação guardada. Cobertura por confirmar/);
 assert.match(h.status(),/Classificação confirmada na Cloud/);
 assert.equal(JSON.parse(h.storage.get(key)).state,'confirmed');assert.equal(h.hydrations(),1);
});
test('known classification conflict invalidates the displayed coverage',async()=>{
 const h=harness();h.setSaved(config);await h.hooks.load();h.setRows([row]);await h.hooks.loadBatch();await h.hooks.checkCoverage();
 h.setConflict(true);await h.hooks.applyBatch([change]);
 assert.match(h.elements.get('catalogClassifyCoverageV1').textContent,/Cobertura desatualizada/);
 assert.equal(JSON.parse(h.storage.get(key)).state,'confirmed');
});
