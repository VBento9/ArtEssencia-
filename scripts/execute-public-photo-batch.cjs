// Explicit, bounded staging of public cover copies and authenticated upload of
// verified derivatives. Never edits the database, overwrites, deletes or retries.
// No credentials in arguments or output. The live CLI requires exact host,
// explicit approval flags, and a user access token held in the local environment.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {validateBatch}=require('./convert-public-photo-thumbnails.cjs');
const PREFIX='/storage/v1/object/public/artessencia-shop/';
const HOSTS=new Set(['ihtsonqnnlrxvorfrarl.supabase.co','thqhyetvxledlgjdtmzp.supabase.co']);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const SHA=/^[a-f0-9]{64}$/;
function scope(host,expected,approved){
 if(!HOSTS.has(host)||host!==expected||approved!==true)throw Error('Explicit matching project and operation approval required');
}
function sourcePath(url,host){
 const u=new URL(url);
 if(u.href!==url||u.protocol!=='https:'||u.host!==host||u.username||u.password||u.search||u.hash||!u.pathname.startsWith(PREFIX))throw Error('Unexpected public source');
 const relative=u.pathname.slice(PREFIX.length);
 if(!/^[A-Za-z0-9_-]+\/products\/[A-Za-z0-9_.-]+\/cover-[0-9]+\.(jpg|jpeg|png|webp)$/i.test(relative)||relative.split('/').some(x=>x==='.'||x==='..'))throw Error('Unsupported or ambiguous source path');
 return relative;
}
function mime(p){return /\.png$/i.test(p)?'image/png':/\.webp$/i.test(p)?'image/webp':'image/jpeg'}
async function readBounded(url,expected,expectedMime,fetcher){
 const response=await fetcher(url,{method:'GET',redirect:'error',headers:{Accept:expectedMime},signal:AbortSignal.timeout(45000)});
 if(response.status!==200||response.url!==url||!response.body)throw Error('Public object response not confirmed');
 const type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 const length=response.headers.get('content-length');
 if(type!==expectedMime||(length!==null&&(!/^[0-9]+$/.test(length)||Number(length)!==expected))) {await response.body.cancel();throw Error('Object metadata changed');}
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>expected)throw Error('Read budget exceeded');chunks.push(Buffer.from(value))}
  if(total!==expected)throw Error('Object size changed');
 }finally{try{await reader.cancel()}catch{}reader.releaseLock()}
 return {bytes:Buffer.concat(chunks,total),etag:response.headers.get('etag')||null};
}
async function stage(batch,{host,approved,fetcher=fetch,write,record}){
 scope(batch.projectHost,host,approved);
 const rows=validateBatch(batch),receipt={mode:'original-copies',projectHost:host,readBytes:0,completed:false,results:[]};
 // Prevalidate the entire batch before making any request.
 const paths=rows.map(r=>sourcePath(r.source_url,host));
 for(let i=0;i<rows.length;i++){
  const r=rows[i],p=paths[i],filename=hash(r.source_url)+'.'+p.split('.').pop().toLowerCase();
  const entry={source_url:r.source_url,local_file:filename,expected_bytes:r.size_bytes,status:'pending'};
  receipt.results.push(entry);await record(receipt);
  const object=await readBounded(r.source_url,r.size_bytes,mime(p),fetcher);
  receipt.readBytes+=object.bytes.length;
  if(receipt.readBytes>batch.maxReadBytes)throw Error('Batch byte limit exceeded');
  await write(filename,object.bytes);
  Object.assign(entry,{status:'verified',sha256:hash(object.bytes),etag:object.etag});
  await record(receipt);
 }
 receipt.completed=true;await record(receipt);return receipt;
}
function validateRegistration(p,host){
 if(p?.mode!=='registration-plan-only'||p.projectHost!==host||p.executionAuthorized!==false||p.published!==false||p.originalsMustRemain!==true||!Array.isArray(p.actions)||p.actions.length<1||p.actions.length>5)throw Error('Invalid registration plan');
 let sum=0;const paths=new Set(),sources=new Set();
 for(const a of p.actions){
  const source=a.thumbnail_v1?.source_url,original=sourcePath(source,host);
  const dest=original.replace(/cover-([0-9]+)\.(jpg|jpeg|png|webp)$/i,'thumb-v1-$1.webp');
  const expectedURL='https://'+host+PREFIX+dest;
  if(a.bucket!=='artessencia-shop'||a.object_path!==dest||a.thumbnail_v1.url!==expectedURL||a.upsert!==false||a.content_type!=='image/webp'||a.local_file!==hash(source)+'.webp'||!SHA.test(a.sha256||'')||!SHA.test(a.source_sha256||'')||!Number.isSafeInteger(a.bytes)||a.bytes<12||a.bytes>80*1024||!Number.isSafeInteger(a.expected_source_size)||a.expected_source_size<=80*1024||a.bytes>=a.expected_source_size*.75||typeof a.expected_source_version!=='string'||!a.expected_source_version.trim()||!Array.isArray(a.expected_products)||!a.expected_products.length||new Set(a.expected_products).size!==a.expected_products.length||a.expected_products.some(x=>typeof x!=='string'||!x.trim())||a.expected_thumbnail!==null||paths.has(dest)||sources.has(source))throw Error('Invalid upload action');
  paths.add(dest);sources.add(source);sum+=a.bytes;
 }
 if(sum!==p.maxUploadBytes||sum>5*80*1024)throw Error('Upload budget mismatch');
 return p.actions;
}
async function uploadPrepared(p,{host,approved,owner,readDerivative,upload,fetcher=fetch,record}){
 scope(p.projectHost,host,approved);
 const actions=validateRegistration(p,host),receipt={mode:'uploaded-unregistered',projectHost:host,owner,completed:false,published:false,results:[]};
 // Validate every local derivative and ownership before the first upload.
 if(typeof owner!=='string'||!owner)throw Error('Authenticated storage owner required');
 const buffers=[];
 for(const a of actions){
  if(a.object_path.split('/')[0]!==owner)throw Error('Object path belongs to another owner');
  const b=await readDerivative(a.local_file,a.bytes);
  if(!Buffer.isBuffer(b)||b.length!==a.bytes||hash(b)!==a.sha256||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP')throw Error('Derivative integrity check failed');
  buffers.push(b);
 }
 for(let i=0;i<actions.length;i++){
  const a=actions[i],entry={object_path:a.object_path,thumbnail_v1:a.thumbnail_v1,sha256:a.sha256,bytes:a.bytes,status:'pending'};
  receipt.results.push(entry);await record(receipt);
  // No upsert. If acknowledgement is uncertain, stop; never retry or delete.
  await upload(a.object_path,buffers[i]);
  const check=await readBounded(a.thumbnail_v1.url,a.bytes,'image/webp',fetcher);
  if(hash(check.bytes)!==a.sha256)throw Error('Uploaded derivative checksum mismatch');
  entry.status='verified';await record(receipt);
 }
 receipt.completed=true;await record(receipt);return receipt;
}
async function authenticatedStorage(host,key,token,fetcher=fetch){
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key||'')||typeof token!=='string'||!token)throw Error('Local publishable key and genuine user access token required');
 // Reject service credentials; actual identity is verified by Auth and Storage.
 let claims;try{claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'))}catch{throw Error('Invalid user session')}
 if(claims.role!=='authenticated'||typeof claims.sub!=='string'||!claims.sub)throw Error('Only authenticated user sessions are allowed');
 const authHeaders={apikey:key,Authorization:'Bearer '+token};
 const res=await fetcher('https://'+host+'/auth/v1/user',{headers:authHeaders,redirect:'error',signal:AbortSignal.timeout(15000)});
 if(res.status!==200)throw Error('User session was not confirmed');
 const user=await res.json();if(user.id!==claims.sub)throw Error('User identity mismatch');
 return {owner:user.id,upload:async(objectPath,bytes)=>{
  const u='https://'+host+'/storage/v1/object/artessencia-shop/'+objectPath.split('/').map(encodeURIComponent).join('/');
  const r=await fetcher(u,{method:'POST',redirect:'error',headers:{...authHeaders,'Content-Type':'image/webp','Cache-Control':'max-age=3600','x-upsert':'false'},body:bytes,signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw Error('Storage upload not confirmed (HTTP '+r.status+'); inspect receipt before any retry');
  await r.body?.cancel();
 }};
}
async function localReader(root,name,size){
 const fd=await fs.open(path.join(root,name),require('node:fs').constants.O_RDONLY|require('node:fs').constants.O_NOFOLLOW);
 try{const st=await fd.stat();if(!st.isFile()||st.size!==size)throw Error('Local derivative changed');const b=Buffer.alloc(size);const r=await fd.read(b,0,size,0);if(r.bytesRead!==size)throw Error('Local derivative incomplete');return b}finally{await fd.close()}
}
async function main(){
 const [operation,planFile,host,flag,dir,receiptFile]=process.argv.slice(2);
 if(!receiptFile||!HOSTS.has(host)||!['stage','upload'].includes(operation)||flag!==(operation==='stage'?'--confirm-read':'--confirm-upload'))throw Error('Usage: execute-public-photo-batch.cjs stage|upload PLAN HOST --confirm-read|--confirm-upload DIRECTORY RECEIPT');
 const p=JSON.parse(await fs.readFile(planFile,'utf8'));scope(p.projectHost,host,true);
 // Exclusive receipt creation prevents accidental replay of a partially completed run.
 if(operation==='stage')validateBatch(p);else validateRegistration(p,host);
 const fd=await fs.open(receiptFile,'wx');await fd.close();
 const record=async receipt=>{const tmp=receiptFile+'.next';await fs.writeFile(tmp,JSON.stringify(receipt,null,2),{flag:'wx'});await fs.rename(tmp,receiptFile)};
 if(operation==='stage'){
  await fs.mkdir(dir);
  const r=await stage(p,{host,approved:true,write:(n,b)=>fs.writeFile(path.join(dir,n),b,{flag:'wx'}),record});
  console.log(JSON.stringify({staged:r.results.length,readBytes:r.readBytes,published:false}));
 }else{
  const c=await authenticatedStorage(host,process.env.AE_PHOTO_PUBLISHABLE_KEY,process.env.AE_PHOTO_USER_ACCESS_TOKEN);
  const root=await fs.realpath(dir);
  const r=await uploadPrepared(p,{host,approved:true,...c,readDerivative:(n,b)=>localReader(root,n,b),record});
  console.log(JSON.stringify({uploaded:r.results.length,published:false}));
 }
}
async function selfTest(){
 const host='thqhyetvxledlgjdtmzp.supabase.co',source='https://'+host+PREFIX+'fixture/products/TEST/cover-123.jpg';
 const {plan}=require('./plan-public-photo-thumbnails.cjs'),original=Buffer.alloc(100000),derivative=Buffer.from('RIFF0000WEBPtest'),batch=plan([{active:true,source_url:source,size_bytes:original.length}],{projectHost:host});
 let calls=0;const response=(url,b,type)=>({status:200,url,headers:new Headers({'content-type':type,'content-length':String(b.length),'etag':'fixture'}),body:new Response(b).body});
 const writes=[],records=[],fetcher=async url=>{calls++;return response(url,original,'image/jpeg')};
 const adapter={host,approved:true,fetcher,write:async(n,b)=>writes.push([n,b]),record:async r=>records.push(JSON.parse(JSON.stringify(r)))};
 await assert.rejects(stage(batch,{...adapter,approved:false}));assert.equal(calls,0);
 const staged=await stage(batch,adapter);assert.equal(staged.readBytes,100000);assert.equal(staged.completed,true);assert.equal(writes.length,1);assert.equal(records[0].results[0].status,'pending');
 await assert.rejects(stage(batch,{...adapter,fetcher:async url=>response(url,Buffer.alloc(1),'image/jpeg')}));
 const action={bucket:'artessencia-shop',object_path:'fixture/products/TEST/thumb-v1-123.webp',local_file:hash(source)+'.webp',bytes:derivative.length,sha256:hash(derivative),content_type:'image/webp',upsert:false,source_sha256:hash(original),expected_source_version:'v1',expected_source_size:original.length,expected_products:['fixture-product'],expected_thumbnail:null,thumbnail_v1:{source_url:source,url:source.replace('cover-123.jpg','thumb-v1-123.webp')}};
 const p={mode:'registration-plan-only',projectHost:host,executionAuthorized:false,published:false,originalsMustRemain:true,actions:[action],maxUploadBytes:derivative.length};
 let uploads=0;const u={host,approved:true,owner:'fixture',readDerivative:async()=>derivative,upload:async()=>{uploads++},fetcher:async url=>response(url,derivative,'image/webp'),record:async r=>records.push(JSON.parse(JSON.stringify(r)))};
 await assert.rejects(uploadPrepared(p,{...u,owner:'wrong'}));assert.equal(uploads,0);
 await assert.rejects(uploadPrepared(p,{...u,readDerivative:async()=>Buffer.alloc(derivative.length)}));assert.equal(uploads,0);
 const result=await uploadPrepared(p,u);assert.equal(result.completed,true);assert.equal(result.published,false);assert.equal(uploads,1);
 await assert.rejects(uploadPrepared(p,{...u,upload:async()=>{uploads++;throw Error('network')}}));assert.equal(uploads,2);assert.equal(records.at(-1).results[0].status,'pending');
 console.log('PASS: bounded original staging, explicit approval, verified derivative upload, no overwrite, no retry, no publication');
}
if(require.main===module)(process.argv[2]==='--self-test'?selfTest():main()).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={stage,uploadPrepared,validateRegistration,readBounded};
