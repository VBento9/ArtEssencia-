'use strict';
// On-demand CLI probe. Never runs at startup or through a public HTTP route.
const {readPortableConfig}=require('./config.cjs');
const ISOLATED='https://thqhyetvxledlgjdtmzp.supabase.co';
async function probe(env,request=fetch){
 const c=readPortableConfig(env);
 if(env.AE_ENABLE_DATABASE_PROBE!=='1'||c.api!==ISOLATED)throw Error('Explicit approved isolated database required');
 async function check(path){
  try{
   const r=await request(c.api+path,{method:'GET',headers:{apikey:c.publishableKey},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
   // Do not store, log or return response data.
   if(r.body)await r.body.cancel();
   return r.ok?'ok':r.status===401||r.status===403?'denied':'unavailable';
  }catch{return 'unavailable'}
 }
 const auth=await check('/auth/v1/health');
 const catalog=auth==='ok'?await check('/rest/v1/rpc/store_public_navigation_v1'):'not_checked';
 return {environment:'isolated',auth,catalog,readOnly:true,ready:auth==='ok'&&catalog==='ok'};
}
if(require.main===module)probe(process.env).then(r=>{console.log(JSON.stringify(r));if(!r.ready)process.exitCode=1}).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={probe};
