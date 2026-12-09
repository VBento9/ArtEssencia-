'use strict';
// Manual integration test: authenticated isolated project only. Never run from CI with production credentials.
// Supply genuine access tokens from two independently authenticated sessions of the authorized test owner.
// No user impersonation, service-role key, JWT fabrication, RLS change or real product data.
const assert=require('node:assert/strict');
const URL_BASE='https://thqhyetvxledlgjdtmzp.supabase.co';
const key=process.env.AE_ISOLATED_PUBLISHABLE_KEY;
const tokenA=process.env.AE_ISOLATED_TOKEN_A,tokenB=process.env.AE_ISOLATED_TOKEN_B;
const fixtureId=process.env.AE_ISOLATED_CLASSIFICATION_FIXTURE_ID;
const fixtureCode=process.env.AE_ISOLATED_CLASSIFICATION_FIXTURE_CODE;
assert.ok(key&&tokenA&&tokenB&&tokenA!==tokenB,'Two genuine isolated sessions and a publishable key are required');
assert.match(fixtureId||'',/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
assert.match(fixtureCode||'',/^ENS-CLASS-/);
assert.equal(process.env.AE_ISOLATED_RUN,'YES');
const canonical=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canonical).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
const equal=(a,b)=>assert.equal(canonical(a),canonical(b));
async function request(path,token,body){
 const r=await fetch(URL_BASE+path,{method:body===undefined?'GET':'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await r.json();
 if(!r.ok){const e=new Error('Isolated API rejected operation: '+r.status+' '+(data.code||''));e.code=data.code;throw e}
 return data;
}
const rpc=(name,t,p={})=>request('/rest/v1/rpc/'+name,t,p);
const product=async t=>{
 const rows=await request('/rest/v1/artessencia_v1_products?select=*&id=eq.'+fixtureId,t);
 assert.equal(rows.length,1,'Fixture is not visible under existing RLS');
 assert.equal(rows[0].data.code,fixtureCode);
 assert.ok(/^ENS-CLASS-/.test(rows[0].data.code));
 return rows[0];
};
const field=p=>({present:Object.hasOwn(p.data,'catalogNavigationV1'),value:p.data.catalogNavigationV1??null});
const strip=p=>{const x=structuredClone(p);delete x.updated_at;delete x.data.catalogNavigationV1;return x};
const editions=async t=>{
 const rows=await request('/rest/v1/artessencia_shop_special_editions?select=*&order=id.asc',t);
 const linked=rows.filter(e=>Array.isArray(e.data?.products)&&e.data.products.some(p=>p?.id===fixtureId));
 assert.ok(linked.length>=2,'Fixture must already be linked to two fictitious editions');
 // All linked editions must be visibly designated as test fixtures.
 for(const e of linked)assert.match(String(e.data?.name||e.data?.title||e.name||e.title||''),/^ENS-CLASS-/);
 return linked;
};
const projection=async t=>{
 const x=await rpc('store_public_catalog_v1',t);
 return {...x,products:x.products.map(p=>{const v={...p};delete v.catalog_navigation;return v})};
};
async function main(){
 const [a,b]=await Promise.all([request('/auth/v1/user',tokenA),request('/auth/v1/user',tokenB)]);
 assert.equal(a.id,b.id);assert.equal(a.app_metadata?.artessencia_promo_test,true);assert.equal(b.app_metadata?.artessencia_promo_test,true);
 assert.equal(await rpc('artessencia_catalog_navigation_is_owner_v1',tokenA),true);
 assert.equal(await rpc('artessencia_catalog_navigation_is_owner_v1',tokenB),true);
 const nav=await rpc('artessencia_catalog_navigation_admin_v1',tokenA);
 assert.ok(nav,'Run against a confirmed isolated taxonomy; activation/reversal needs separate fixtures');
 const original=await product(tokenA);assert.equal(original.user_id,a.id);
 const originalEditions=await editions(tokenA),originalFeed=await projection(tokenA);
 const before=field(original);
 const options=nav.taxonomy.categories.filter(c=>c.enabled).flatMap(c=>c.subcategories.filter(s=>s.enabled).map(s=>({category_id:c.id,subcategory_id:s.id})));
 const target=options.find(v=>canonical(v)!==canonical(before.value));
 assert.ok(target,'No distinct enabled classification available');
 const after={present:true,value:target};
 const changes=[{id:fixtureId,expected_updated_at:original.updated_at,before,after}];
 const save=(t,c)=>rpc('artessencia_save_catalog_classifications_v1',t,{p_expected_navigation:nav,p_draft_navigation:null,p_changes:c});
 let receipt;
 try{
  receipt=await save(tokenA,changes);assert.equal(receipt.length,1);equal(receipt[0].before,before);equal(receipt[0].after,after);
  const remote=await product(tokenB);equal(field(remote),after);equal(strip(remote),strip(original));
  equal(await editions(tokenB),originalEditions);equal(await projection(tokenB),originalFeed);
  await assert.rejects(save(tokenB,changes),e=>e.code==='40001');
  console.log('PASS: independent save, second session readback, preserved product/edition/public data, stale revision rejected');
 }finally{
  if(receipt?.length===1){
   const current=await product(tokenB);
   // Never overwrite a concurrent change during cleanup.
   assert.equal(current.updated_at,receipt[0].updated_at);equal(field(current),after);
   await save(tokenB,[{id:fixtureId,expected_updated_at:current.updated_at,before:after,after:before}]);
   const restored=await product(tokenA);equal(field(restored),before);equal(strip(restored),strip(original));
   equal(await editions(tokenA),originalEditions);equal(await projection(tokenA),originalFeed);
   console.log('PASS: exact reversal and unchanged linked editions');
  }else{
   console.error('No confirmed receipt: inspect isolated fixture before any retry; no automatic recovery attempted.');
  }
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
