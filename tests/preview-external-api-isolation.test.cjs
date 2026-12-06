'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test');
const paths=["api/email-sync.js","api/social-meta-publish.js","api/social-meta-status.js","api/delivery-estimates.js"];
for(const path of paths)for(const environment of ['preview','production'])test(path+' '+environment,async()=>{
 const source=fs.readFileSync(path,'utf8').replace(/^import .*?;\s*$/gm,'').replace('export default async function handler','async function handler');
 const factory=new Function('process','fetch','require','module',source+'\nreturn typeof handler==="function"?handler:module.exports;');
 let calls=0,status=0,body;
 const forbidden=()=>{calls++;throw Error('external network attempted')};
 const handler=factory({env:{VERCEL_ENV:environment,VERCEL_GIT_COMMIT_REF:environment==='preview'?'feature/launch-engine-admin-20261206':'main'}},forbidden,()=>({getVercelOidcToken:forbidden}),{exports:{}});
 const res={setHeader(){return this},status(x){status=x;return this},json(x){body=x;return this},end(x){body=typeof x==='string'?JSON.parse(x):x;return this}};
 await handler({method:path.endsWith('social-meta-status.js')?'GET':'POST',headers:{},body:{}},res);
 assert.equal(calls,0);
 assert.equal(status,environment==='preview'?503:401);
 if(environment==='preview')assert.equal(body.error,'ISOLATED_PREVIEW_EXTERNAL_SERVICE_DISABLED');
});
