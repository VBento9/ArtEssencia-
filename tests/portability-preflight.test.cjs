'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {inventory,run}=require('../portability/preflight.cjs');
test('inventory reports locations but never prints keys or file contents',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ae-portable-'));
 try{
  fs.writeFileSync(path.join(root,'index.html'),'const endpoint="https://example.supabase.co";\nconst key="fake-test-key";\nconst provider=process.env.VERCEL_ENV;');
  fs.writeFileSync(path.join(root,'.env'),'PRIVATE_TEST_VALUE=ignore');
  fs.mkdirSync(path.join(root,'node_modules'));fs.writeFileSync(path.join(root,'node_modules','x.js'),'process.env.VERCEL_ENV');
  const result=inventory(root);
  assert.deepEqual(result.files,[{file:'index.html',matches:{vercel:[3],supabase:[1],environment:[3]}}]);
  assert.ok(!JSON.stringify(result).includes('fake-test-key'));
  assert.ok(!JSON.stringify(result).includes('PRIVATE_TEST_VALUE'));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('both source directories must contain the expected build scripts',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ae-portable-'));
 try{
  assert.throws(()=>run(root,root),/index.html missing/);
  const a=path.join(root,'backoffice'),b=path.join(root,'catalog');
  for(const [dir,script] of [[a,'build_backoffice_preview.cjs'],[b,'build_catalog_preview.cjs']]){
   fs.mkdirSync(path.join(dir,'scripts'),{recursive:true});fs.writeFileSync(path.join(dir,'index.html'),'');fs.writeFileSync(path.join(dir,'scripts',script),'');
  }
  assert.equal(run(a,b).mode,'read-only-source-inventory');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
