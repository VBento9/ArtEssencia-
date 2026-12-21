// Offline generation of guarded association and inverse SQL. No network or DB connection.
'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const {validateRegistration}=require('./execute-public-photo-batch.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function prepareRows(plan,receipt,products,objects,host){
 const actions=validateRegistration(plan,host);
 if(receipt?.mode!=='uploaded-unregistered'||receipt.projectHost!==host||receipt.published!==false||receipt.completed!==true||!UUID.test(receipt.owner||'')||!Array.isArray(receipt.results)||receipt.results.length!==actions.length)throw Error('Verified upload receipt required');
 if(!Array.isArray(products)||!Array.isArray(objects))throw Error('Fresh product and storage snapshots required');
 const selected=new Set(),rows=[];
 for(const a of actions){
  const source=a.thumbnail_v1.source_url,sourcePath=new URL(source).pathname.split('/artessencia-shop/')[1];
  if(a.object_path.split('/')[0]!==receipt.owner)throw Error('Owner mismatch');
  const matches=receipt.results.filter(x=>x.object_path===a.object_path);
  if(matches.length!==1||matches[0].status!=='verified'||matches[0].sha256!==a.sha256||matches[0].bytes!==a.bytes||!equal(matches[0].thumbnail_v1,a.thumbnail_v1))throw Error('Upload receipt mismatch');
  const src=objects.filter(x=>x.name===sourcePath),dst=objects.filter(x=>x.name===a.object_path);
  if(src.length!==1||dst.length!==1)throw Error('Missing or ambiguous storage object');
  const orig=src[0],thumb=dst[0];
  if(orig.bucket_id!=='artessencia-shop'||thumb.bucket_id!=='artessencia-shop'||orig.owner_id!==receipt.owner||thumb.owner_id!==receipt.owner||orig.version!==a.expected_source_version||Number(orig.size_bytes)!==a.expected_source_size||Number(thumb.size_bytes)!==a.bytes||thumb.mimetype!=='image/webp'||typeof thumb.version!=='string'||!thumb.version.trim())throw Error('Storage snapshot mismatch');
  const refs=products.filter(p=>p.image_url===source&&p.active===true&&p.available===true);
  if(!equal(refs.map(p=>p.id).sort(),[...a.expected_products].sort()))throw Error('Public reference set changed');
  const entries=[];
  for(const p of refs){
   if(!UUID.test(p.id)||selected.has(p.id)||typeof p.updated_at!=='string'||!Number.isFinite(Date.parse(p.updated_at))||!object(p.personalization))throw Error('Invalid product snapshot');
   const info=p.personalization.public_info;
   if(!object(info)||Object.hasOwn(info,'thumbnail_v1'))throw Error('Existing or ambiguous thumbnail field; inspect separately');
   selected.add(p.id);
   entries.push({id:p.id,updated_at:p.updated_at,before:p.personalization,after:{...p.personalization,public_info:{...info,thumbnail_v1:a.thumbnail_v1}}});
  }
  rows.push({source_url:source,source_path:sourcePath,source_version:orig.version,source_bytes:a.expected_source_size,target_path:a.object_path,target_version:thumb.version,target_bytes:a.bytes,owner:receipt.owner,thumbnail:a.thumbnail_v1,products:entries});
 }
 return rows;
}
function sqlTemplate(){/*
DO $photo$
DECLARE batch jsonb:=convert_from(decode('__PAYLOAD__','hex'),'UTF8')::jsonb;
 item jsonb; entry jsonb; r public.store_products%rowtype; actual_ids jsonb; expected_ids jsonb;
 old_feed jsonb; expected_feed jsonb; new_feed jsonb; want jsonb; prior jsonb; n integer;
 undo boolean:=__UNDO__;
BEGIN
 IF jsonb_typeof(batch)<>'array' OR jsonb_array_length(batch) NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
 PERFORM pg_advisory_xact_lock(281207,328);
 LOCK TABLE public.store_products IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 old_feed:=public.store_public_catalog_v1();
 expected_feed:=old_feed;
 FOR item IN SELECT value FROM jsonb_array_elements(batch) LOOP
  IF NOT undo THEN
   IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='artessencia-shop' AND o.name=item->>'source_path' AND o.version=item->>'source_version' AND o.owner_id=item->>'owner' AND o.metadata->>'size'=item->>'source_bytes' FOR SHARE) THEN RAISE EXCEPTION 'Original changed'; END IF;
   IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='artessencia-shop' AND o.name=item->>'target_path' AND o.version=item->>'target_version' AND o.owner_id=item->>'owner' AND o.metadata->>'size'=item->>'target_bytes' AND o.metadata->>'mimetype'='image/webp' FOR SHARE) THEN RAISE EXCEPTION 'Derivative changed'; END IF;
  END IF;
  SELECT coalesce(jsonb_agg(p.id::text ORDER BY p.id::text),'[]'::jsonb) INTO actual_ids FROM public.store_products p WHERE p.image_url=item->>'source_url' AND p.active AND p.available;
  SELECT coalesce(jsonb_agg(x->>'id' ORDER BY x->>'id'),'[]'::jsonb) INTO expected_ids FROM jsonb_array_elements(item->'products') x;
  IF actual_ids IS DISTINCT FROM expected_ids THEN RAISE EXCEPTION 'Product references changed'; END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(item->'products') LOOP
   prior:=CASE WHEN undo THEN entry->'after' ELSE entry->'before' END;
   want:=CASE WHEN undo THEN entry->'before' ELSE entry->'after' END;
   SELECT * INTO STRICT r FROM public.store_products WHERE id=(entry->>'id')::uuid FOR UPDATE;
   IF r.image_url IS DISTINCT FROM item->>'source_url' OR r.personalization IS DISTINCT FROM prior OR (NOT undo AND r.updated_at IS DISTINCT FROM (entry->>'updated_at')::timestamptz) THEN RAISE EXCEPTION 'Product changed; stop without overwriting'; END IF;
   UPDATE public.store_products SET personalization=want,updated_at=clock_timestamp() WHERE id=r.id;
   GET DIAGNOSTICS n=ROW_COUNT;
   IF n<>1 OR NOT EXISTS(SELECT 1 FROM public.store_products p WHERE p.id=r.id AND p.personalization=want AND (to_jsonb(p)-'personalization'-'updated_at')=(to_jsonb(r)-'personalization'-'updated_at')) THEN RAISE EXCEPTION 'Unexpected collateral change'; END IF;
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(expected_feed->'products') p WHERE p->>'id'=entry->>'id') THEN RAISE EXCEPTION 'Product no longer publicly visible'; END IF;
   expected_feed:=jsonb_set(expected_feed,'{products}',(SELECT jsonb_agg(CASE WHEN p->>'id'=entry->>'id' THEN CASE WHEN undo THEN p#-'{personalization,public_info,thumbnail_v1}' ELSE jsonb_set(p,'{personalization,public_info,thumbnail_v1}',item->'thumbnail',true) END ELSE p END ORDER BY ord) FROM jsonb_array_elements(expected_feed->'products') WITH ORDINALITY AS x(p,ord)));
  END LOOP;
 END LOOP;
 new_feed:=public.store_public_catalog_v1();
 IF new_feed IS DISTINCT FROM expected_feed THEN RAISE EXCEPTION 'Public feed differs beyond approved thumbnail change'; END IF;
END
$photo$;
*/}
function makeSQL(rows,host,undo){
 if(!['ihtsonqnnlrxvorfrarl.supabase.co','thqhyetvxledlgjdtmzp.supabase.co'].includes(host))throw Error('Explicit project required');
 const payload=Buffer.from(JSON.stringify(rows),'utf8').toString('hex');
 const template=sqlTemplate.toString().split('/*')[1].split('*/')[0];
 return '-- UNEXECUTED: '+host+' / '+(undo?'REVERT ASSOCIATION':'REGISTER ASSOCIATION')+'\n'+template.replace('__PAYLOAD__',payload).replace('__UNDO__',undo?'true':'false');
}
async function main(){
 const [planFile,receiptFile,productsFile,objectsFile,host,outputDir]=process.argv.slice(2);
 if(!outputDir)throw Error('Usage: prepare-thumbnail-association-sql.cjs PLAN RECEIPT PRODUCTS OBJECTS HOST OUTPUT_DIR');
 const json=async f=>JSON.parse(await fs.readFile(f,'utf8'));
 const rows=prepareRows(await json(planFile),await json(receiptFile),await json(productsFile),await json(objectsFile),host);
 await fs.mkdir(outputDir);
 await fs.writeFile(path.join(outputDir,'register.sql'),makeSQL(rows,host,false),{flag:'wx'});
 await fs.writeFile(path.join(outputDir,'revert.sql'),makeSQL(rows,host,true),{flag:'wx'});
 await fs.writeFile(path.join(outputDir,'README.txt'),'Unexecuted SQL. Inspect both scripts and verify the exact project through the database connector before execution. Register only after compatible Backoffice and Catalogue releases are authorized. Do not retry on uncertain receipt. Revert changes associations only, preserving both files. No automatic application.\n',{flag:'wx'});
 console.log(JSON.stringify({planned:rows.length,products:rows.reduce((n,r)=>n+r.products.length,0),executed:false}));
}
function selfTest(){
 const host='thqhyetvxledlgjdtmzp.supabase.co',owner='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
 const sourcePath=owner+'/products/TEST/cover-123.jpg',targetPath=sourcePath.replace('cover-123.jpg','thumb-v1-123.webp');
 const base='https://'+host+'/storage/v1/object/public/artessencia-shop/',source_url=base+sourcePath,thumbnail_v1={source_url,url:base+targetPath};
 const a={bucket:'artessencia-shop',object_path:targetPath,local_file:crypto.createHash('sha256').update(source_url).digest('hex')+'.webp',bytes:1000,sha256:'a'.repeat(64),content_type:'image/webp',upsert:false,source_sha256:'b'.repeat(64),expected_source_version:'source-v1',expected_source_size:100000,expected_products:[id],expected_thumbnail:null,thumbnail_v1};
 const plan={mode:'registration-plan-only',projectHost:host,executionAuthorized:false,published:false,originalsMustRemain:true,actions:[a],maxUploadBytes:a.bytes};
 const receipt={mode:'uploaded-unregistered',projectHost:host,owner,completed:true,published:false,results:[{object_path:targetPath,thumbnail_v1,sha256:a.sha256,bytes:a.bytes,status:'verified'}]};
 const products=[{id,image_url:source_url,active:true,available:true,updated_at:'2026-12-07T10:00:00Z',personalization:{public_info:{description:"fixture ' $photo$"},colors:{max:1}}}];
 const objects=[{bucket_id:'artessencia-shop',name:sourcePath,owner_id:owner,version:'source-v1',size_bytes:100000,mimetype:'image/jpeg'},{bucket_id:'artessencia-shop',name:targetPath,owner_id:owner,version:'target-v1',size_bytes:1000,mimetype:'image/webp'}];
 const rows=prepareRows(plan,receipt,products,objects,host);
 assert.equal(rows.length,1);assert.deepEqual(rows[0].products[0].before,products[0].personalization);assert.deepEqual(rows[0].products[0].after.public_info.thumbnail_v1,thumbnail_v1);
 assert.throws(()=>prepareRows(plan,{...receipt,completed:false},products,objects,host));
 assert.throws(()=>prepareRows(plan,receipt,[],objects,host));
 assert.throws(()=>prepareRows(plan,receipt,products,[{...objects[0],version:'changed'},objects[1]],host));
 assert.throws(()=>prepareRows(plan,receipt,products,[objects[0]],host));
 assert.throws(()=>prepareRows(plan,receipt,[{...products[0],personalization:{public_info:{thumbnail_v1:{}}}}],objects,host));
 const forward=makeSQL(rows,host,false),reverse=makeSQL(rows,host,true);
 assert.match(forward,/undo boolean:=false/);assert.match(reverse,/undo boolean:=true/);
 assert.ok(!forward.includes(products[0].personalization.public_info.description));
 assert.match(forward,/Public feed differs beyond approved thumbnail change/);
 assert.doesNotMatch(forward,/\bDELETE FROM\b|\bUPDATE storage\./i);
 console.log('PASS: offline association and inverse generation, exact snapshots, verified receipt, no storage mutation');
}
if(require.main===module)(process.argv[2]==='--self-test'?Promise.resolve().then(selfTest):main()).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={prepareRows,makeSQL};
