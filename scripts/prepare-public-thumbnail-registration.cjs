// Prepare an unpublished registration plan for existing public cover derivatives.
// Never contacts storage, changes records, uploads, overwrites or deletes an object.
// Both metadata snapshots contain {product_id,source_url,size_bytes,active,thumbnail_v1,source_version}.
// source_version must be the same nonempty storage version/ETag before and after conversion.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {validateBatch}=require('./convert-public-photo-thumbnails.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const SHA=/^[a-f0-9]{64}$/;
function snapshot(rows,source){
 if(!Array.isArray(rows))throw Error('Missing metadata snapshot');
 const matched=rows.filter(r=>r?.source_url===source);
 if(!matched.length)throw Error('Source no longer referenced');
 const ids=new Set(),versions=new Set(),sizes=new Set();
 for(const r of matched){
  if(r.active!==true||typeof r.product_id!=='string'||!r.product_id.trim()||ids.has(r.product_id))throw Error('Inactive, missing or duplicate product reference');
  if(r.thumbnail_v1!==null)throw Error('Thumbnail already present or unknown');
  if(typeof r.source_version!=='string'||!r.source_version.trim())throw Error('Missing source version');
  if(!Number.isSafeInteger(r.size_bytes)||r.size_bytes<=0)throw Error('Missing source size');
  ids.add(r.product_id);versions.add(r.source_version);sizes.add(r.size_bytes);
 }
 if(versions.size!==1||sizes.size!==1)throw Error('Conflicting source metadata');
 return {ids:[...ids].sort(),version:[...versions][0],size:[...sizes][0]};
}
async function prepare(batch,converted,before,after,existingPaths,readDerivative){
 const rows=validateBatch(batch);
 if(converted?.mode!=='local-only'||converted.published!==false||converted.projectHost!==batch.projectHost||converted.readBytes!==batch.readBytes||!Array.isArray(converted.results)||converted.results.length!==rows.length)throw Error('Invalid conversion manifest');
 if(!Array.isArray(existingPaths)||existingPaths.some(x=>typeof x!=='string'))throw Error('Storage inventory required');
 const existing=new Set(existingPaths),seen=new Set(),actions=[],skipped=[];
 for(const row of rows){
  const source=row.source_url;
  const matches=converted.results.filter(r=>r?.source_url===source);
  if(matches.length!==1)throw Error('Missing or duplicate conversion result');
  const r=matches[0];
  if(!SHA.test(r.source_sha256||''))throw Error('Missing source checksum');
  const a=snapshot(before,source),b=snapshot(after,source);
  if(JSON.stringify(a)!==JSON.stringify(b)||a.size!==row.size_bytes||a.ids.length!==row.public_references)throw Error('Source or references changed; replan');
  if(r.status==='skipped'){skipped.push({source_url:source,reason:'Encoder declined'});continue}
  if(r.status!=='converted'||!SHA.test(r.sha256||'')||r.local_file!==hash(source)+'.webp'||!Number.isSafeInteger(r.bytes)||r.bytes<12||r.bytes>80*1024||r.bytes>=row.size_bytes*.75||!Number.isInteger(r.width)||!Number.isInteger(r.height)||Math.min(r.width,r.height)<1||Math.max(r.width,r.height)>480)throw Error('Invalid derivative metadata');
  const data=await readDerivative(r.local_file,r.bytes);
  if(!Buffer.isBuffer(data)||data.length!==r.bytes||hash(data)!==r.sha256||data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP')throw Error('Derivative checksum or format mismatch');
  const u=new URL(source),filename=u.pathname.split('/').pop(),stamp=filename.match(/^cover-([0-9]+)\./i)?.[1];
  if(!stamp)throw Error('Unsupported source path');
  const target=new URL(u.href);target.pathname=u.pathname.slice(0,u.pathname.lastIndexOf('/')+1)+'thumb-v1-'+stamp+'.webp';
  const objectPath=decodeURIComponent(target.pathname.slice('/storage/v1/object/public/artessencia-shop/'.length));
  if(existing.has(objectPath)||seen.has(objectPath)||target.href===source)throw Error('Target object collision');
  seen.add(objectPath);
  actions.push({bucket:'artessencia-shop',object_path:objectPath,local_file:r.local_file,bytes:r.bytes,sha256:r.sha256,content_type:'image/webp',upsert:false,source_sha256:r.source_sha256,expected_source_version:a.version,expected_source_size:a.size,expected_products:a.ids,expected_thumbnail:null,thumbnail_v1:{source_url:source,url:target.href}});
 }
 return {mode:'registration-plan-only',projectHost:batch.projectHost,executionAuthorized:false,published:false,originalsMustRemain:true,actions,skipped,maxUploadBytes:actions.reduce((s,x)=>s+x.bytes,0)};
}
async function main(){
 const [batchFile,manifestFile,beforeFile,afterFile,inventoryFile,outputDir,registrationFile]=process.argv.slice(2);
 if(!registrationFile)throw Error('Usage: prepare-public-thumbnail-registration.cjs PLAN MANIFEST BEFORE AFTER INVENTORY DERIVATIVE_DIR OUTPUT_JSON');
 const json=async f=>JSON.parse(await fs.readFile(f,'utf8'));
 const result=await prepare(await json(batchFile),await json(manifestFile),await json(beforeFile),await json(afterFile),await json(inventoryFile),async(name,size)=>{
  const fd=await fs.open(path.join(outputDir,name),require('node:fs').constants.O_RDONLY|require('node:fs').constants.O_NOFOLLOW);
  try{const st=await fd.stat();if(!st.isFile()||st.size!==size)throw Error('Derivative file changed');const b=Buffer.alloc(size),r=await fd.read(b,0,size,0);if(r.bytesRead!==size)throw Error('Derivative read incomplete');return b}finally{await fd.close()}
 });
 await fs.writeFile(registrationFile,JSON.stringify(result,null,2),{flag:'wx'});
 console.log(JSON.stringify({planned:result.actions.length,maxUploadBytes:result.maxUploadBytes,published:false}));
}
async function selfTest(){
 const host='thqhyetvxledlgjdtmzp.supabase.co',source='https://'+host+'/storage/v1/object/public/artessencia-shop/fixture/products/TEST/cover-123.jpg';
 const {plan}=require('./plan-public-photo-thumbnails.cjs');
 const row={product_id:'fixture-a',source_url:source,size_bytes:100000,active:true,thumbnail_v1:null,source_version:'fixture-v1'};
 const rows=[row,{...row,product_id:'fixture-b'}],batch=plan(rows,{projectHost:host});
 const bytes=Buffer.from('RIFF0000WEBPtest'),manifest={mode:'local-only',projectHost:host,published:false,readBytes:100000,results:[{source_url:source,status:'converted',source_sha256:hash('source'),local_file:hash(source)+'.webp',sha256:hash(bytes),bytes:bytes.length,width:480,height:360}]};
 const run=(after=rows,inventory=[],read=async()=>bytes,m=manifest)=>prepare(batch,m,rows,after,inventory,read);
 const p=await run();assert.equal(p.actions.length,1);assert.equal(p.actions[0].upsert,false);assert.equal(p.published,false);assert.equal(p.executionAuthorized,false);assert.deepEqual(p.actions[0].expected_products,['fixture-a','fixture-b']);assert.equal(p.actions[0].thumbnail_v1.source_url,source);assert.notEqual(p.actions[0].thumbnail_v1.url,source);assert.match(p.actions[0].object_path,/\/thumb-v1-[0-9]+\.webp$/);
 await assert.rejects(run([{...row,source_version:'changed'},rows[1]]));
 await assert.rejects(run([row]));
 await assert.rejects(run([{...row,thumbnail_v1:{}},rows[1]]));
 await assert.rejects(run([{...row,source_version:null},rows[1]]));
 await assert.rejects(run(rows,[p.actions[0].object_path]));
 await assert.rejects(run(rows,[],async()=>Buffer.from('RIFF0000WEBPbad!')));
 await assert.rejects(run(rows,[],async()=>bytes,{...manifest,results:[{...manifest.results[0],local_file:'../bad.webp'}]}));
 console.log('PASS: offline registration plan, shared references, source versions, checksums, target collisions, no overwrite or publication');
}
if(require.main===module)(process.argv[2]==='--self-test'?selfTest():main()).catch(e=>{console.error(e);process.exitCode=1});
module.exports={prepare};
