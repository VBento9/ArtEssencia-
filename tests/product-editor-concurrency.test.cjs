'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{test}=require('node:test');
const src=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const block=(a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i);return src.slice(i,j)};
const memory=new Map(),localStorage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const context=new Function('localStorage',`
const relClone=x=>JSON.parse(JSON.stringify(x));
let db={products:[]};
function productSyncStateV19107(){}
${block('function stableStringify(v){','function dataFingerprint(v)')}
${block('const PRODUCT_PENDING_V19102=','\n')}
${block('function pendingProductEditsV19102(', 'function save(scope=')}
${block('function productEditorDraftV1(','function productCodeKeyV147(')}
${block('function productMergeV19107(','function productSyncStatesV19107(')}
return {productEditorDraftV1,productMergeV19107,trackLocalProductEditsV19102,pendingProductEditsV19102,clearConfirmedProductEditsV19102,set:p=>db.products=p};
`)(localStorage);
const a={code:'ENS-A',_rid:'ens-id',price:7.5,name:'Original',other:{note:'old'}};
const b={...a,price:9};
const draft=(fields,current=b)=>context.productEditorDraftV1(a,current,fields);
test('same-field stale editor detects conflict with both values',()=>{const r=draft({price:8});assert.deepEqual(r.conflicts.map(x=>[x.path,x.base,x.local,x.remote]),[[['price'],7.5,8,9]]);assert.equal(r.merged.price,8)});
test('unchanged form field retains newer Cloud price',()=>{const r=draft({price:7.5,name:'Local'});assert.equal(r.conflicts.length,0);assert.equal(r.merged.price,9);assert.equal(r.merged.name,'Local')});
test('independent remote field is preserved',()=>{const r=draft({price:8},{...a,other:{note:'new'}});assert.equal(r.conflicts.length,0);assert.equal(r.merged.other.note,'new');assert.equal(r.merged.price,8)});
test('identical edits do not conflict',()=>assert.equal(draft({price:9}).conflicts.length,0));
test('changed identity is rejected',()=>assert.throws(()=>draft({price:8},{...b,_rid:'different'})));
test('queue uses opening base, not newer live list',()=>{memory.clear();context.set([draft({price:8}).merged]);context.trackLocalProductEditsV19102(JSON.stringify({products:[b]}),{code:'ENS-A',base:a});const q=context.pendingProductEditsV19102()['ENS-A'];assert.equal(q.base.price,7.5);assert.equal(q.editorSaveV1,true);assert.equal(context.productMergeV19107(q.base,{...a,price:8},b).conflicts.length,1)});
test('existing pending base is preserved and editor marker survives rebase',()=>{memory.clear();context.set([{...a,price:8}]);context.trackLocalProductEditsV19102(JSON.stringify({products:[a]}));context.set([{...a,price:8.5}]);context.trackLocalProductEditsV19102(JSON.stringify({products:[{...a,price:8}]}),{code:'ENS-A',base:{...a,price:8}});assert.equal(context.pendingProductEditsV19102()['ENS-A'].base.price,7.5);context.clearConfirmedProductEditsV19102([{data:{...a,price:8}}]);const q=context.pendingProductEditsV19102()['ENS-A'];assert.equal(q.base.price,8);assert.equal(q.editorSaveV1,true)});
test('existing field resolver supports local or Cloud choice',()=>{assert.equal(context.productMergeV19107(a,{...a,price:8},b,{'["price"]':'local'}).merged.price,8);assert.equal(context.productMergeV19107(a,{...a,price:8},b,{'["price"]':'remote'}).merged.price,9)});
test('opening captured and cleared with editor mode; side effects after confirmed write',()=>{assert.match(src,/productEditorOpeningBaseV1=editing\?relClone\(p\):null/);assert.match(src,/save\('products',\{code,base:opening\}\)/);const save=block('function saveProduct(){','function editProduct(code)');assert.doesNotMatch(save,/syncProductEditionAvailabilityV12618\(|finalizePendingProductImageV1806\(true\)/);const sync=block('async function syncPendingProductsIndependentV19104(','function relUuid(');assert.ok(sync.indexOf('A Cloud não confirmou o conteúdo do produto')<sync.indexOf('syncProductEditionAvailabilityV12618(snapshot)'))});
