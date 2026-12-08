'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readPortableConfig,browserConfig}=require('../portability/config.cjs');
const env=()=>({AE_ENV:'isolated',AE_BACKOFFICE_ORIGIN:'https://admin.example.test',AE_CATALOG_ORIGIN:'https://catalog.example.test',AE_SUPABASE_URL:'https://api.example.test',AE_APPROVED_ISOLATED_API_ORIGIN:'https://api.example.test',AE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fake_test',SERVICE_ROLE_KEY:'never-export-this'});
test('one API configuration supplies two independent web applications',()=>{
 const c=readPortableConfig(env()),a=browserConfig(c,'backoffice'),b=browserConfig(c,'catalog');
 assert.equal(a.url,b.url);assert.equal(a.key,b.key);assert.notEqual(a.origin,b.origin);
 assert.ok(Object.isFrozen(c));assert.ok(!JSON.stringify([a,b]).includes('never-export-this'));
});
test('missing configuration and production mode fail closed',()=>{
 assert.throws(()=>readPortableConfig({}),/Only isolated/);
 assert.throws(()=>readPortableConfig({...env(),AE_ENV:'production'}),/Only isolated/);
 assert.throws(()=>readPortableConfig({...env(),AE_SUPABASE_URL:''}),/required/);
});
test('rejects credentials in URL, HTTP, paths and duplicated origins',()=>{
 for(const url of ['http://api.example.test','https://user:pass@api.example.test','https://api.example.test/path','https://api.example.test/?a=b','https://api.example.test/#x'])assert.throws(()=>readPortableConfig({...env(),AE_SUPABASE_URL:url}),/HTTPS origin/);
 assert.throws(()=>readPortableConfig({...env(),AE_CATALOG_ORIGIN:env().AE_BACKOFFICE_ORIGIN}),/separate/);
});
test('rejects production and former hosting origins, mismatched API and secret keys',()=>{
 for(const api of ['https://ihtsonqnnlrxvorfrarl.supabase.co','https://catalogo.artessenciatlier.pt','https://old.vercel.app'])assert.throws(()=>readPortableConfig({...env(),AE_SUPABASE_URL:api,AE_APPROVED_ISOLATED_API_ORIGIN:api}),/forbidden/);
 assert.throws(()=>readPortableConfig({...env(),AE_APPROVED_ISOLATED_API_ORIGIN:'https://other.example.test'}),/mismatch/);
 assert.throws(()=>readPortableConfig({...env(),AE_SUPABASE_PUBLISHABLE_KEY:'sb_secret_fake'}),/Public client key/);
 assert.throws(()=>browserConfig(readPortableConfig(env()),'unknown'),/Unknown/);
});
