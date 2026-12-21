// Provider transport and retry decisions. Testable without network.
export async function processCatalogReceipt(job,deps){
 const settle=async(outcome,providerId=null,error=null)=>{
  if(!await deps.settle({p_request_id:job.request_id,p_lease_token:job.lease_token,p_outcome:outcome,p_provider_id:providerId,p_error:error}))throw Error("stale_or_unsettled_lease");
  return outcome;
 };
 let receipt;
 try{
  receipt=deps.build(job.snapshot);
  if(receipt.requestId!==job.request_id)throw Error("snapshot_mismatch");
  const sendNo=job.send_no??1;
  if(!Number.isInteger(sendNo)||sendNo<1||sendNo>3)throw Error("invalid_send_no");
  if(sendNo>1)receipt={...receipt,idempotencyKey:receipt.idempotencyKey+"/resend/"+sendNo};
 }
 catch{return settle("review",null,"invalid_snapshot");}
 // Fail closed on stale authorization or unavailable authorization service.
 if(typeof deps.authorize!=="function")throw Error("missing_send_authorization");
 if(await deps.authorize(receipt)!==true)return settle("review",null,"send_no_longer_authorized");
 let response,data;
 try{response=await deps.send(receipt);data=await response.json().catch(()=>({}));}
 catch{return settle("retry",null,"provider_network_or_timeout");}
 if(response.ok){
  if(typeof data?.id!=="string"||!data.id.trim())return settle("retry",null,"provider_missing_id");
  return settle("sent",data.id);
 }
 if(response.status===409&&(data?.name??data?.error)==="concurrent_idempotent_requests")return settle("retry",null,"provider_concurrent_request");
 if(response.status===429||response.status===408||response.status>=500)return settle("retry",null,"provider_http_"+response.status);
 return settle("review",null,"provider_http_"+response.status);
}
export async function sendCatalogReceipt(receipt,config,fetchImpl,signal){
 const esc=s=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const html='<!doctype html><html lang="pt"><body style="margin:0;background:#f7f1ec;font-family:Arial,sans-serif;color:#4c332c"><main style="max-width:640px;margin:auto;padding:24px"><div style="background:white;border:1px solid #eaded6;border-radius:12px;padding:24px"><h1 style="font-family:Georgia,serif;font-size:26px">ArtEssencia</h1><div style="white-space:pre-wrap;line-height:1.6">'+esc(receipt.text)+'</div></div></main></body></html>';
 return fetchImpl("https://api.resend.com/emails",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+config.apiKey,"Idempotency-Key":receipt.idempotencyKey},body:JSON.stringify({from:config.from,to:[receipt.to],subject:receipt.subject,text:receipt.text,html,reply_to:config.replyTo}),signal});
}
