'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {probe}=require('../portability/database-probe.cjs');
const api='https://thqhyetvxledlgjdtmzp.supabase.co';
const env={AE_ENV:'isolated',AE_BACKOFFICE_ORIGIN:'https://admin.example.test',AE_CATALOG_ORIGIN:'https://catalog.example.test',AE_SUPABASE_URL:api,AE_APPROVED_ISOLATED_API_ORIGIN:api,AE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fake_test',AE_ENABLE_DATABASE_PROBE:'1'};
test('probe uses only two approved GET requests and discards bodies',async()=>{
 const calls=[];let discarded=0;
 const r=await probe(env,async(url,options)=>{
  calls.push({url,options});return {ok:true,status:200,body:{cancel:async()=>{discarded++}}};
 });
 assert.deepEqual(calls.map(x=>x.url),[api+'/auth/v1/health',api+'/rest/v1/rpc/store_public_navigation_v1']);
 for(const {options} of calls){assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.apikey,env.AE_SUPABASE_PUBLISHABLE_KEY);assert.ok(!options.body)}
 assert.equal(discarded,2);assert.deepEqual(r,{environment:'isolated',auth:'ok',catalog:'ok',readOnly:true,ready:true});assert.doesNotMatch(JSON.stringify(r),/sb_publishable_/);
});
test('probe rejects missing opt-in or unapproved hosts without network requests',async()=>{
 const never=()=>{throw Error('Network must not be used')};
 await assert.rejects(probe({...env,AE_ENABLE_DATABASE_PROBE:'0'},never),/Explicit approved/);
 await assert.rejects(probe({...env,AE_SUPABASE_URL:'https://other.example.test',AE_APPROVED_ISOLATED_API_ORIGIN:'https://other.example.test'},never),/Explicit approved/);
});
test('auth denial stops the catalog request and does not report readiness',async()=>{
 let count=0;const r=await probe(env,async()=>{count++;return {ok:false,status:403}});
 assert.equal(count,1);assert.equal(r.auth,'denied');assert.equal(r.catalog,'not_checked');assert.equal(r.ready,false);
});
test('network failure is reported without exposing error details',async()=>{
 const r=await probe(env,async()=>{throw Error('private-example')});
 assert.equal(r.auth,'unavailable');assert.equal(r.ready,false);assert.doesNotMatch(JSON.stringify(r),/private-example/);
});
