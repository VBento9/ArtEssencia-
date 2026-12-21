// Read-only offline planner for existing public cover photos.
// Input: JSON array of metadata rows {source_url,size_bytes,active,thumbnail_v1}.
// No Supabase credentials, requests, image reads, uploads, deletes or DB writes.
// Usage: node scripts/plan-public-photo-thumbnails.cjs metadata.json
// Self-test: node scripts/plan-public-photo-thumbnails.cjs --self-test
'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const HOSTS=new Set(['ihtsonqnnlrxvorfrarl.supabase.co','thqhyetvxledlgjdtmzp.supabase.co']);
const PREFIX='/storage/v1/object/public/artessencia-shop/';
const MAX_COUNT=5,MAX_READ=8*1024*1024,MAX_THUMB=80*1024;
function validSource(value){
 if(typeof value!=='string')return null;
 try{
  const u=new URL(value);
  if(u.protocol!=='https:'||!HOSTS.has(u.host)||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(PREFIX)||!/\.(?:jpeg|jpg|png|webp)$/i.test(u.pathname))return null;
  if(u.href!==value)return null;
  return u;
 }catch{return null}
}
function validDerivative(item,source){
 if(!item||item.source_url!==source.href||typeof item.url!=='string')return false;
 try{
  const u=new URL(item.url);
  return u.protocol==='https:'&&u.host===source.host&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname!==source.pathname&&u.pathname.slice(0,u.pathname.lastIndexOf('/')+1)===source.pathname.slice(0,source.pathname.lastIndexOf('/')+1)&&/^thumb-v1-[a-zA-Z0-9_-]+\.webp$/.test(u.pathname.split('/').pop());
 }catch{return false}
}
function plan(rows,{projectHost,maxCount=MAX_COUNT,maxReadBytes=MAX_READ}={}){
 if(!Array.isArray(rows))throw Error('Expected array of metadata');
 if(!HOSTS.has(projectHost))throw Error('Explicit project host required');
 if(!Number.isSafeInteger(maxCount)||maxCount<1||maxCount>MAX_COUNT||!Number.isSafeInteger(maxReadBytes)||maxReadBytes<1||maxReadBytes>MAX_READ)throw Error('Batch limits exceeded');
 const groups=new Map(),ignored={inactive:0,invalidSource:0,otherProject:0,unknownSize:0,conflictingSize:0,alreadyReferenced:0,small:0,legacyPath:0};
 for(const row of rows){
  if(row?.active!==true){ignored.inactive++;continue}
  const u=validSource(row.source_url);if(!u){ignored.invalidSource++;continue}
  if(u.host!==projectHost){ignored.otherProject++;continue}
  const key=u.href;
  let g=groups.get(key);if(!g){g={url:u,rows:[],sizes:new Set(),invalidSize:false,referenced:false};groups.set(key,g)}
  g.rows.push(row);
  const bytes=typeof row.size_bytes==='number'?row.size_bytes:typeof row.size_bytes==='string'&&/^[0-9]+$/.test(row.size_bytes)?Number(row.size_bytes):NaN;
  if(!Number.isSafeInteger(bytes)||bytes<=0)g.invalidSize=true;else g.sizes.add(bytes);
  if(validDerivative(row.thumbnail_v1,u))g.referenced=true;
 }
 const candidates=[];
 for(const [url,g] of groups){
  if(g.invalidSize){ignored.unknownSize++;continue}
  if(g.sizes.size!==1){ignored.conflictingSize++;continue}
  // Existing published reference must be inspected separately, not overwritten.
  if(g.referenced){ignored.alreadyReferenced++;continue}
  const bytes=[...g.sizes][0];
  if(bytes<=MAX_THUMB){ignored.small++;continue}
  // Existing legacy paths are preserved for a separate ownership/reference review.
  const rel=g.url.pathname.slice(PREFIX.length);
  if(!/^[^/]+\/products\/[^/]+\/cover-[0-9]+\.(?:jpg|jpeg|png|webp)$/i.test(rel)){ignored.legacyPath++;continue}
  candidates.push({source_url:url,size_bytes:bytes,public_references:g.rows.length});
 }
 candidates.sort((a,b)=>b.size_bytes-a.size_bytes||(a.source_url<b.source_url?-1:a.source_url>b.source_url?1:0));
 const selected=[],deferred=[];let readBytes=0;
 for(const row of candidates){
  if(selected.length>=maxCount||readBytes+row.size_bytes>maxReadBytes){deferred.push(row);continue}
  selected.push(row);readBytes+=row.size_bytes;
 }
 return {mode:'metadata-only',projectHost,maxCount,maxReadBytes,selected,readBytes,maxDerivativeBytes:selected.length*MAX_THUMB,deferred,ignored,executionAuthorized:false};
}
function selfTest(){
 const host='thqhyetvxledlgjdtmzp.supabase.co',base='https://'+host+PREFIX+'fixture/products/TEST/';
 const row=(id,bytes,extra={})=>({source_url:base+'cover-'+id+'.jpg',size_bytes:bytes,active:true,...extra});
 const m=1024*1024;
 const rows=[row(1,4*m),row(1,4*m),row(2,3*m),row(3,2*m),row(4,70000),row(5,2*m,{active:false}),row(6,'unknown'),row(7,2*m),row(7,3*m),row(8,2*m,{thumbnail_v1:{source_url:base+'cover-8.jpg',url:base+'thumb-v1-8.webp'}}),row(9,m,{source_url:base+'legacy.jpg'}),row(10,m,{source_url:base+'cover-10.jpg?token=x'}),row(11,m,{source_url:base.replace(host,'ihtsonqnnlrxvorfrarl.supabase.co')+'cover-11.jpg'})];
 const result=plan(rows,{projectHost:host});
 assert.deepEqual(result.selected.map(x=>x.size_bytes),[4*m,3*m]);
 assert.equal(result.selected[0].public_references,2);
 assert.equal(result.readBytes,7*m);
 assert.equal(result.deferred.length,1);
 assert.deepEqual(result.ignored,{inactive:1,invalidSource:1,otherProject:1,unknownSize:1,conflictingSize:1,alreadyReferenced:1,small:1,legacyPath:1});
 assert.equal(result.executionAuthorized,false);
 assert.equal(plan(Array.from({length:8},(_,i)=>row(20+i,100000)),{projectHost:host}).selected.length,5);
 assert.throws(()=>plan(rows,{projectHost:host,maxCount:6}));
 assert.throws(()=>plan(rows,{projectHost:host,maxReadBytes:9*m}));
 assert.throws(()=>plan(rows));
 console.log('PASS: offline metadata plan, deduplication, source validation, existing-reference protection, count and byte limits');
}
if(require.main===module){
 if(process.argv[2]==='--self-test')selfTest();
 else{
  const [file,projectHost]=process.argv.slice(2);
  if(!file||!projectHost)throw Error('Usage: node scripts/plan-public-photo-thumbnails.cjs metadata.json PROJECT_HOST');
  console.log(JSON.stringify(plan(JSON.parse(fs.readFileSync(file,'utf8')),{projectHost}),null,2));
 }
}
module.exports={plan};
