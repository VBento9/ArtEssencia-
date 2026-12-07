// Offline conversion of an explicitly selected batch of local original copies.
// No cloud adapter, credentials, HTTP requests, uploads or modifications to source files.
// Usage: node scripts/convert-public-photo-thumbnails.cjs PLAN.json INPUT_DIR OUTPUT_DIR
// INPUT_DIR contains <sha256 of exact source_url>.{jpg,jpeg,png,webp}.
// Output contains independent WebP files and an unpublished manifest.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {spawnSync,spawn}=require('node:child_process');
const os=require('node:os');
const {plan}=require('./plan-public-photo-thumbnails.cjs');
const MAX_COUNT=5,MAX_READ=8*1024*1024,MAX_THUMB=80*1024;
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
function validateBatch(batch){
 if(batch?.mode!=='metadata-only'||batch.executionAuthorized!==false||!Array.isArray(batch.selected)||batch.selected.length>MAX_COUNT||!Number.isSafeInteger(batch.maxReadBytes)||batch.maxReadBytes<1||batch.maxReadBytes>MAX_READ||!Number.isSafeInteger(batch.maxCount)||batch.maxCount<1||batch.maxCount>MAX_COUNT||batch.selected.length>batch.maxCount)throw Error('Invalid offline batch');
 const rows=batch.selected.map(x=>({...x,active:true}));
 const checked=plan(rows,{projectHost:batch.projectHost,maxCount:batch.maxCount,maxReadBytes:batch.maxReadBytes});
 if(checked.selected.length!==rows.length||checked.readBytes!==batch.readBytes||checked.readBytes>MAX_READ||checked.deferred.length||new Set(rows.map(r=>r.source_url)).size!==rows.length)throw Error('Batch metadata mismatch');
 // Replanning a deduplicated batch validates bytes and URLs, not reference counts.
 // Keep the original, validated reference count for registration of shared covers.
 const referenceCounts=new Map();
 for(const row of rows){
  if(!Number.isSafeInteger(row.public_references)||row.public_references<1)throw Error('Invalid public reference count');
  referenceCounts.set(row.source_url,row.public_references);
 }
 return checked.selected.map(row=>({...row,public_references:referenceCounts.get(row.source_url)}));
}
function mimeFor(ext){return ext==='png'?'image/png':ext==='webp'?'image/webp':'image/jpeg'}
async function executeOffline(batch,{read,encode,write}){
 const rows=validateBatch(batch),results=[];let readBytes=0;
 for(const row of rows){
  const key=hash(row.source_url),ext=new URL(row.source_url).pathname.split('.').pop().toLowerCase();
  const original=await read(key+'.'+ext,row.size_bytes);
  if(!Buffer.isBuffer(original)||original.length!==row.size_bytes)throw Error('Original copy size changed; stop and replan');
  readBytes+=original.length;
  if(readBytes>batch.maxReadBytes||readBytes>MAX_READ)throw Error('Read budget exceeded');
  const before=hash(original);
  const out=await encode(original,mimeFor(ext));
  if(hash(original)!==before)throw Error('Encoder modified original buffer');
  if(!out){results.push({source_url:row.source_url,status:'skipped',source_sha256:before});continue}
  const b=out.bytes;
  if(!Buffer.isBuffer(b)||b.length<12||b.length>MAX_THUMB||b.length>=original.length*.75||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP'||!Number.isInteger(out.width)||!Number.isInteger(out.height)||Math.min(out.width,out.height)<1||Math.max(out.width,out.height)>480)throw Error('Encoder returned invalid derivative');
  const filename=key+'.webp';
  await write(filename,b);
  results.push({source_url:row.source_url,status:'converted',source_sha256:before,local_file:filename,sha256:hash(b),bytes:b.length,width:out.width,height:out.height});
 }
 return {mode:'local-only',projectHost:batch.projectHost,readBytes,published:false,results};
}
async function chromiumEncoder(){
 const chrome=['google-chrome','google-chrome-stable','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);
 if(!chrome)throw Error('Preinstalled Chromium required');
 const src=await fs.readFile(path.join(__dirname,'../index.html'),'utf8');
 const fn=src.match(/async function makePublicProductThumbnailV1\(file\)\{[\s\S]*?\n\}\n/)?.[0];
 if(!fn)throw Error('Production encoder missing');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ae-offline-thumb-'));
 const child=spawn(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--disable-default-apps','--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+path.join(dir,'profile'),'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
 let seq=0,buf='',closed=false;const pending=new Map();
 function fail(e){closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(e)}pending.clear()}
 child.once('error',fail);child.once('exit',c=>fail(Error('Chromium exited '+c)));
 child.stdio[3].on('error',fail);child.stdio[4].on('error',fail);child.stdio[4].setEncoding('utf8');
 child.stdio[4].on('data',chunk=>{buf+=chunk;let end;while((end=buf.indexOf('\0'))>=0){const raw=buf.slice(0,end);buf=buf.slice(end+1);if(!raw)continue;let m;try{m=JSON.parse(raw)}catch(e){fail(e);return}const p=pending.get(m.id);if(!p)continue;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}});
 function send(method,params={},sessionId){return new Promise((resolve,reject)=>{if(closed)return reject(Error('Browser closed'));const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout '+method))},60000);pending.set(id,{resolve,reject,timer});child.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0')})}
 async function close(){fail(Error('Finished'));child.kill();await new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)return resolve();const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
 try{
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  // No network access from the conversion target.
  await send('Network.enable',{},sessionId);
  await send('Network.setBlockedURLs',{urls:['http://*','https://*']},sessionId);
  return {close,encode:async(bytes,mime)=>{
   const expression='(async()=>{'+fn+';const input=new File([Uint8Array.from(atob('+JSON.stringify(bytes.toString('base64'))+'),c=>c.charCodeAt(0))],"fixture",{type:'+JSON.stringify(mime)+'});const b=await makePublicProductThumbnailV1(input);if(!b)return null;const t=await createImageBitmap(b);const a=new Uint8Array(await b.arrayBuffer());let s="";for(const v of a)s+=String.fromCharCode(v);const out={base64:btoa(s),width:t.width,height:t.height};t.close();return out})()';
   const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
   if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));
   const v=r.result?.value;return v?{bytes:Buffer.from(v.base64,'base64'),width:v.width,height:v.height}:null;
  }};
 }catch(e){await close();throw e}
}
async function main(){
 const [planFile,inputDir,outputDir]=process.argv.slice(2);
 if(!planFile||!inputDir||!outputDir)throw Error('Usage: convert-public-photo-thumbnails.cjs PLAN.json INPUT_DIR OUTPUT_DIR');
 const batch=JSON.parse(await fs.readFile(planFile,'utf8'));validateBatch(batch);
 const inputRoot=await fs.realpath(inputDir);
 // New output directory only. Never overwrite prior output or source copies.
 await fs.mkdir(outputDir);
 const outputRoot=await fs.realpath(outputDir);
 const browser=await chromiumEncoder();
 try{
  const result=await executeOffline(batch,{
   read:async(name,expected)=>{const p=path.join(inputRoot,name),h=await fs.open(p,require('node:fs').constants.O_RDONLY|require('node:fs').constants.O_NOFOLLOW);try{const st=await h.stat();if(!st.isFile()||st.size!==expected)throw Error('Local copy missing or changed');const b=Buffer.alloc(expected),{bytesRead}=await h.read(b,0,expected,0);if(bytesRead!==expected||(await h.stat()).size!==expected)throw Error('Local copy changed during read');return b}finally{await h.close()}},
   encode:browser.encode,
   write:(name,b)=>fs.writeFile(path.join(outputRoot,name),b,{flag:'wx'})
  });
  await fs.writeFile(path.join(outputRoot,'unpublished-manifest.json'),JSON.stringify(result,null,2),{flag:'wx'});
  console.log(JSON.stringify({converted:result.results.filter(r=>r.status==='converted').length,readBytes:result.readBytes,published:false}));
 }finally{await browser.close()}
}
async function selfTest(){
 const host='thqhyetvxledlgjdtmzp.supabase.co',source_url='https://'+host+'/storage/v1/object/public/artessencia-shop/fixture/products/TEST/cover-123.jpg';
 const batch=plan([{active:true,source_url,size_bytes:100000}],{projectHost:host});
 const bytes=Buffer.alloc(100000),derivative=Buffer.from('RIFF0000WEBPtest'),written=[];
 const adapter={read:async()=>Buffer.from(bytes),encode:async()=>({bytes:derivative,width:480,height:360}),write:async(n,b)=>written.push({n,b})};
 const r=await executeOffline(batch,adapter);
 assert.equal(r.published,false);assert.equal(r.readBytes,100000);assert.equal(r.results[0].status,'converted');assert.equal(written.length,1);
 await assert.rejects(executeOffline({...batch,readBytes:2},adapter));
 await assert.rejects(executeOffline(batch,{...adapter,read:async()=>Buffer.alloc(99)}));
 await assert.rejects(executeOffline(batch,{...adapter,encode:async()=>({bytes:derivative,width:481,height:1})}));
 const s=await executeOffline(batch,{...adapter,encode:async()=>null});assert.equal(s.results[0].status,'skipped');
 console.log('PASS: offline executor batch validation, source-size protection, derivative limits and no publication');
}
if(require.main===module)(process.argv[2]==='--self-test'?selfTest():main()).catch(e=>{console.error(e);process.exitCode=1});
module.exports={executeOffline,validateBatch};
