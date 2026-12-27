const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function storeSlugV1421('),end=html.indexOf('function changedRelationalRowsV19100',start);
assert.ok(start>=0&&end>start);
const source=html.slice(start,end);
function make(context){vm.createContext(context);vm.runInContext(source,context);return context.syncStoreCatalogV1421}
const stable=x=>x===undefined?'undefined':x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const p=(code,extra={})=>({_rid:'id-'+code,code,name:code,category:'Velas',price:10,shopVisible:true,...extra});
const cat={id:'cat-1',slug:'velas',name:'Velas',active:true};
const row=(x,extra={})=>({backoffice_product_id:x._rid,code:x.code,name:x.name,slug:(x.code+'-'+x.name).toLowerCase(),description:'',category_id:x.shopVisible?cat.id:null,price_online:x.price,image_url:null,active:!!x.shopVisible,available:!!x.shopVisible,customizable:false,personalization:{public_info:{materials:'',care:'',safety:'',gallery:[]},pricing:{mode:'fixed'}},...extra});
function fixture(products,remote,extraCats=[]){
 const calls=[],tables={store_categories:[structuredClone(cat),...structuredClone(extraCats)],store_products:structuredClone(remote)};
 const client={from(table){
  let action='select',columns='',filters=[],payload;
  const q={select(c){columns=c;return q},ilike(k,v){filters.push(r=>String(r[k]).toLowerCase()===v.toLowerCase());q.scope=[v];return q},or(v){const codes=v.split(',').map(x=>x.slice('code.ilike.'.length).toLowerCase());filters.push(r=>codes.includes(String(r.code).toLowerCase()));q.scope=codes;return q},eq(k,v){filters.push(r=>r[k]===v);return q},in(k,v){filters.push(r=>v.includes(r[k]));return q},upsert(v){action='upsert';payload=v;return q},update(v){action='update';payload=v;return q},maybeSingle(){q.single=true;return q},
   then(resolve,reject){try{
    const selected=tables[table].filter(r=>filters.every(f=>f(r)));
    calls.push({table,action,columns,scope:q.scope||null,rows:selected.length});
    if(action==='select')return resolve({data:structuredClone(selected),error:null});
    if(action==='upsert'){const key=table==='store_products'?'code':'slug';let target=tables[table].find(r=>r[key]===payload[key]);if(!target){target={id:'new-'+payload[key]};tables[table].push(target)}Object.assign(target,structuredClone(payload));return resolve({data:q.single?structuredClone(target):null,error:null})}
    for(const target of selected)Object.assign(target,structuredClone(payload));return resolve({data:null,error:null});
   }catch(e){reject(e)}}
  };return q;
 }};
 const context={cloudClient:client,db:{products},productArchivedV1803:p=>!!p.archivedV1803,stableStringify:stable,candleCareTextV1853:()=>'',candleSafetyTextV1853:()=>'',productThumbnailForSourceV1:()=>null,productIsCustomizableV1773:()=>false,productPublicDescriptionV1762:()=>'',cloudLogMsg:()=>{},cloudErrText:e=>e.message};
 const run=make(context);
 return {calls,tables,run:(codes=null,confirmed=null)=>run({id:'ens'},codes?new Set(codes):null,confirmed)};
}
test('one unchanged product reads one row and skips orphan sweep: 2 instead of 4 reads',async()=>{
 const a=p('ENS-A'),b=p('ENS-B'),f=fixture([a,b],[row(a),row(b)]);
 await f.run(['ENS-A'],[a]);assert.equal(f.calls.length,2);assert.equal(f.calls[1].rows,1);assert.deepEqual(f.calls[1].scope,['ENS-A']);assert.ok(f.calls.every(c=>c.action==='select'));
});
test('price change preserves remote personalization and unrelated product',async()=>{
 const a=p('ENS-A'),b=p('ENS-B'),prior=row(a);prior.personalization.extra={keep:true};
 const f=fixture([{...a,price:12},b],[prior,row(b)]);
 await f.run(['ENS-A'],[{...a,price:12}]);assert.equal(f.tables.store_products[0].price_online,12);assert.equal(f.tables.store_products[0].personalization.extra.keep,true);assert.equal(f.tables.store_products[1].price_online,10);assert.ok(f.calls.some(c=>c.columns==='category_id'));
});
test('new hidden draft stays hidden and does not change unrelated active product',async()=>{
 const a=p('ENS-A',{shopVisible:false}),b=p('ENS-B'),f=fixture([a,b],[row(b)]);
 await f.run(['ENS-A'],[a]);const saved=f.tables.store_products.find(r=>r.code==='ENS-A');assert.equal(saved.active,false);assert.equal(saved.available,false);assert.equal(f.tables.store_products.find(r=>r.code==='ENS-B').active,true);assert.equal(f.tables.store_categories[0].active,true);
});
test('unpublish last visible product checks fresh remote membership and disables orphan',async()=>{
 const a=p('ENS-A'),f=fixture([{...a,shopVisible:false}],[row(a)]);
 await f.run(['ENS-A'],[{...a,shopVisible:false}]);assert.equal(f.tables.store_products[0].active,false);assert.equal(f.tables.store_categories[0].active,false);
});
test('multi-code literal scope reads only selected rows',async()=>{
 const a=p('ENS-A'),b=p('ENS-B'),c=p('ENS-C'),f=fixture([a,b,c],[row(a),row(b),row(c)]);
 await f.run(['ENS-A','ENS-C'],[a,c]);assert.equal(f.calls[1].rows,2);assert.equal(f.calls.length,2);
});
test('legacy wildcard code falls back to original full read',async()=>{
 const a=p('ENS_A'),b=p('ENS-B'),f=fixture([a,b],[row(a),row(b)]);
 await f.run(['ENS_A'],[a]);assert.equal(f.calls[1].scope,null);assert.equal(f.calls[1].rows,2);
});
test('explicit full reconciliation retains fresh global orphan sweep',async()=>{
 const a=p('ENS-A'),f=fixture([a],[row(a)],[{id:'empty',slug:'empty',name:'Empty',active:true}]);
 await f.run();assert.equal(f.tables.store_categories.find(c=>c.id==='empty').active,false);
});
test('missing scoped product does not scan or mutate catalog',async()=>{
 const a=p('ENS-A'),f=fixture([a],[row(a)]);await f.run(['UNKNOWN'],[]);assert.equal(f.calls.length,0);
});
