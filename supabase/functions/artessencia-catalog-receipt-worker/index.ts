import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { buildCatalogReceipt } from "../_shared/catalog-order-receipt.mjs";
import { buildCatalogConfirmation } from "../_shared/catalog-order-confirmation.mjs";
import { processCatalogReceipt, sendCatalogReceipt } from "../_shared/catalog-receipt-worker.mjs";

// No browser access; dedicated scheduler secret plus explicit enable flag.
// The deployment must remain disabled until separately approved.
const env=(key:string)=>Deno.env.get(key)??"";
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({ok:false,error:"method_not_allowed"},405);
 const secret=env("ARTESSENCIA_RECEIPT_WORKER_SECRET");
 if(!secret||req.headers.get("X-ArtEssencia-Worker-Secret")!==secret)return json({ok:false,error:"unauthorized"},401);
 if(env("ARTESSENCIA_RECEIPT_WORKER_ENABLED")!=="true")return json({ok:false,error:"disabled"},503);
 const url=env("SUPABASE_URL"),key=env("SUPABASE_SERVICE_ROLE_KEY");
 const config={apiKey:env("RESEND_API_KEY"),from:env("ARTESSENCIA_EMAIL_FROM"),replyTo:env("ARTESSENCIA_EMAIL_REPLY_TO")};
 if(!url||!key||!config.apiKey||!config.from||!config.replyTo)return json({ok:false,error:"not_configured"},503);
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const counts={sent:0,retry:0,review:0};
 try{
  // Bounded work per invocation; the database leases serialize concurrent workers.
  for(let i=0;i<3;i++){
   const {data:job,error}=await admin.rpc("artessencia_claim_catalog_receipt_v1");
   if(error)throw Error("claim_failed");
   if(!job)break;
   const result=await processCatalogReceipt(job,{
    build:job.kind==='confirmation'?buildCatalogConfirmation:job.kind==='receipt'?buildCatalogReceipt:()=>{throw Error('unknown_kind');},
    authorize:async(receipt:any)=>{const {data,error}=await admin.rpc("artessencia_authorize_catalog_send_v1",{p_request:job.request_id,p_lease:job.lease_token,p_recipient:receipt.to});if(error)throw Error("authorization_failed");return data===true;},
    send:(receipt:any)=>sendCatalogReceipt(receipt,config,fetch,AbortSignal.timeout(15000)),
    settle:async(args:any)=>{const {data,error}=await admin.rpc("artessencia_settle_catalog_receipt_v1",args);if(error)throw Error("settle_failed");return data===true;}
   });
   counts[result as keyof typeof counts]++;
  }
  return json({ok:true,...counts});
 }catch{return json({ok:false,error:"worker_failed",...counts},500);}
});
