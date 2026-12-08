const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('let productReadCacheV19231=null;');
const end=html.indexOf('async function receiveProductsV19107()',start);
assert.ok(start>=0&&end>start,'product cache implementation exists');
const source=html.slice(start,end);
function fixture(){
 let rows=[{id:'a',updated_at:'1',data:{code:'A',value:1}},{id:'b',updated_at:'1',data:{code:'B',value:2}}];
 const calls=[];
 let fail=false, race=false, blocked=false;
 const client={from(table){
  let columns,user,ids,range;
  const q={select(c){columns=c;return q},eq(k,v){assert.equal(k,'user_id');user=v;return q},order(){return q},range(a,b){range=[a,b];return q},in(k,v){ids=v;return q},
  then(resolve,reject){
   calls.push({columns,user,ids,range});
   if(fail)return Promise.resolve({error:new Error('offline')}).then(resolve,reject);
   if(race&&ids){race=false;rows=rows.map(r=>ids.includes(r.id)?{...r,updated_at:'3'}:r)}
   let data=rows.filter(r=>!ids||ids.includes(r.id));
   if(range)data=data.slice(range[0],range[1]+1);
   if(columns==='id,updated_at')data=data.map(({id,updated_at})=>({id,updated_at}));
   return Promise.resolve({data:structuredClone(data),error:null}).then(resolve,reject);
  }};return q}};
 const context={cloudClient:client,cloudUser:{id:'test'},REL_TABLES:{products:'products'},productionBlockedV1926:()=>blocked,hasRestorePendingV12645:()=>false,relClone:structuredClone};
 vm.createContext(context);vm.runInContext(source,context);
 return {calls,read:(opts)=>context.readProductRowsV19231(context.cloudUser.id,opts),setRows:r=>{rows=r},getRows:()=>rows,setFail:v=>{fail=v},setRace:v=>{race=v},setBlocked:v=>{blocked=v},context};
}
test('initial read is full; stable revision index avoids full product transfer',async()=>{
 const f=fixture();await f.read();const rows=await f.read();assert.equal(rows.length,2);
 assert.deepEqual(f.calls.map(c=>c.columns),['*','id,updated_at']);
});
test('only changed and new IDs are fetched; deleted IDs are omitted',async()=>{
 const f=fixture();await f.read();f.setRows([{id:'b',updated_at:'2',data:{value:22}},{id:'c',updated_at:'1',data:{value:3}}]);
 const result=await f.read();assert.deepEqual(Array.from(result,r=>r.id),['b','c']);assert.equal(result[0].data.value,22);
 assert.deepEqual(Array.from(f.calls[2].ids),['b','c']);
});
test('local mutations of returned objects do not poison confirmed cache',async()=>{
 const f=fixture();const first=await f.read();first[0].data.value=999;const next=await f.read();assert.equal(next[0].data.value,1);
});
test('force and changed session perform full reads',async()=>{
 const f=fixture();await f.read();await f.read({force:true});f.context.cloudUser={id:'other'};await f.read();
 assert.deepEqual(f.calls.map(c=>c.columns),['*','*','*']);assert.equal(f.calls[2].user,'other');
});
test('changed revision during targeted read falls back to full read',async()=>{
 const f=fixture();await f.read();f.setRows(f.getRows().map(r=>r.id==='a'?{...r,updated_at:'2'}:r));f.setRace(true);
 const rows=await f.read();assert.equal(rows[0].updated_at,'3');assert.deepEqual(f.calls.map(c=>c.columns),['*','id,updated_at','*','*']);
});
test('failed request does not replace previous cache; blocked reads reject',async()=>{
 const f=fixture();await f.read();f.setFail(true);await assert.rejects(f.read(),/offline/);f.setFail(false);await f.read();f.setBlocked(true);await assert.rejects(f.read(),/Sessão Cloud alterada/);
 assert.deepEqual(f.calls.map(c=>c.columns),['*','id,updated_at','id,updated_at']);
});
