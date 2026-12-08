'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {createServer}=require('../portability/server.cjs');
const env={AE_ENV:'isolated',AE_BACKOFFICE_ORIGIN:'https://admin.example.test',AE_CATALOG_ORIGIN:'https://catalog.example.test',AE_SUPABASE_URL:'https://api.example.test',AE_APPROVED_ISOLATED_API_ORIGIN:'https://api.example.test',AE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fake_test'};
async function fixture(fn){
 const server=createServer(env);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{
  const request=(path,method='GET')=>new Promise((resolve,reject)=>{
   const req=http.request({hostname:'127.0.0.1',port:server.address().port,path,method,agent:false},res=>{
    let body='';res.setEncoding('utf8');res.on('data',c=>body+=c);res.on('end',()=>{try{resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(body)})}catch(e){reject(e)}});
   });
   req.setTimeout(3000,()=>req.destroy(Error('Local HTTP test timeout')));req.on('error',reject);req.end();
  });
  await fn(request);
 }finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))}
}
test('portable HTTP service starts with synthetic configuration and reports not ready',()=>fixture(async request=>{
 const r=await request('/healthz');assert.equal(r.status,200);assert.equal(r.body.environment,'isolated');assert.equal(r.body.ready,false);assert.equal(r.body.externalServices,'disabled');
 assert.equal(r.headers['cache-control'],'no-store');assert.equal(r.headers['x-content-type-options'],'nosniff');assert.doesNotMatch(JSON.stringify(r.body),/sb_publishable_|api\.example/);
 const post=await request('/healthz','POST');assert.equal(post.status,405);assert.equal(post.headers.allow,'GET');
}));
test('all retired endpoints remain retired for both old and current clients',()=>fixture(async request=>{
 for(const path of ['/api/delivery-estimates','/api/intelligence-worker','/api/digital-insights-ai','/api/product-description-ai','/api/social-ai']){
  for(const method of ['GET','POST'])assert.equal((await request(path,method)).status,410,path);
 }
}));
test('external integrations cannot execute during isolation',()=>fixture(async request=>{
 for(const path of ['/api/email-sync','/api/social-meta-status','/api/social-meta-publish']){
  const r=await request(path,'POST');assert.equal(r.status,503);assert.equal(r.body.error,'ISOLATED_PREVIEW_EXTERNAL_SERVICE_DISABLED');
 }
 assert.equal((await request('/unknown')).status,404);
}));
test('server refuses production or incomplete configuration before binding a port',()=>{
 assert.throws(()=>createServer({...env,AE_ENV:'production'}),/Only isolated/);
 assert.throws(()=>createServer({...env,AE_SUPABASE_URL:''}),/required/);
});
