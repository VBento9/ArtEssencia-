import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY=Deno.env.get("SUPABASE_ANON_KEY")||"";
// The catalog already publishes this project-scoped public key. Never accept arbitrary keys.
const PUBLISHABLE_KEY="sb_publishable_bBAzr698eotgn-QCq0kKWQ_szVceK5x";
const ALLOWED_KEYS=new Set([ANON_KEY,PUBLISHABLE_KEY].filter(Boolean));
const PUBLIC_KEY="BMvPptH_8gZwiV3S6TAxSQ4Q6tqdDZh-R_w8U81_m7TUO1krB_AOVOJ5AUeMifxlDktG7671U_DcVkCLfqGmYsI";
const PRIVATE_KEY=Deno.env.get("VAPID_PRIVATE_KEY")||"";
const SUBJECT=Deno.env.get("VAPID_SUBJECT")||"https://catalogo.artessenciatlier.pt/";
const admin=createClient(SUPABASE_URL,SERVICE_ROLE,{auth:{persistSession:false,autoRefreshToken:false}});
const CORS={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"apikey, authorization, x-client-info, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS"
};
const ALLOWED_PUSH_HOSTS=new Set(["fcm.googleapis.com","web.push.apple.com","updates.push.services.mozilla.com","push.services.mozilla.com"]);
function json(data:any,status=200){return new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json","Cache-Control":"no-store"}})}
function allowedEndpoint(value:string){try{const u=new URL(String(value||""));return u.protocol==="https:"&&ALLOWED_PUSH_HOSTS.has(u.hostname.toLowerCase())}catch{return false}}
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(req.method!=="POST")return json({ok:false,error:"Method not allowed"},405);
  if(!ALLOWED_KEYS.has(req.headers.get("apikey")||""))return json({ok:false,error:"Unauthorized"},401);
  try{
    const body=await req.json().catch(()=>({}));
    const requestId=String(body?.request_id||"").trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))return json({ok:false,error:"Invalid request"},400);

    const {data:r,error:rErr}=await admin.from("artessencia_shop_event_requests")
      .select("request_id,user_id,customer_name,event_type,event_date,unidade_qty,personalization,created_at,updated_at,status")
      .eq("request_id",requestId).maybeSingle();
    if(rErr)throw rErr;
    if(!r)return json({ok:false,error:"Request not found"},404);
    const source=String(r.personalization?.source||"");
    if(source!=="catalog"||!r.user_id)return json({ok:false,error:"Invalid source"},403);
    if(r.personalization?.push_notified_at)return json({ok:true,already_sent:true});
    const created=Date.parse(String(r.created_at||""));
    if(!Number.isFinite(created)||Date.now()-created>60*60*1000)return json({ok:false,error:"Request expired"},409);
    if(!PRIVATE_KEY){console.warn("event request push: missing VAPID configuration");return json({ok:false,error:"Push not configured"},503)}
    if(r.status!=="new")return json({ok:true,skipped:true});
    const priorAttempt=Date.parse(String(r.personalization?.push_attempt_at||""));
    if(Number.isFinite(priorAttempt)&&Date.now()-priorAttempt<120000)return json({ok:true,in_progress:true});

    const {data:rows,error:sErr}=await admin.from("artessencia_push_subscriptions")
      .select("id,endpoint,p256dh,auth").eq("user_id",r.user_id).eq("active",true);
    if(sErr)throw sErr;
    if(!rows?.length)return json({ok:true,sent:0,failed:0,warning:"No active admin subscriptions"});

    webpush.setVapidDetails(SUBJECT,PUBLIC_KEY,PRIVATE_KEY);
    // Compare-and-set prevents a browser and the database webhook from both sending.
    const attemptAt=new Date().toISOString();
    const attemptMeta={...(r.personalization||{}),push_attempt_at:attemptAt};
    const {data:claim,error:claimErr}=await admin.from("artessencia_shop_event_requests")
      .update({personalization:attemptMeta,updated_at:attemptAt})
      .eq("request_id",requestId).eq("user_id",r.user_id).eq("updated_at",r.updated_at).eq("status","new")
      .select("request_id").maybeSingle();
    if(claimErr)throw claimErr;
    if(!claim)return json({ok:true,in_progress:true});
    const qty=Number(r.unidade_qty)||0;
    const details=[r.event_type||"Pedido de orçamento",qty?qty+" un.":"",r.event_date||""].filter(Boolean).join(" · ");
    // O título segue a intenção registada, mesmo com promoção ou preço por confirmar.
    const contact=r.personalization?.request_kind==="catalog_contact";
    const title=!contact?"Novo pedido de orçamento":
      r.personalization?.intent==="order"?"Nova encomenda do Catálogo":"Novo contacto do Catálogo Digital";
    const payload=JSON.stringify({
      type:"event_request",
      request_id:requestId,
      title,
      body:(r.customer_name||"Cliente")+" · "+details,
      url:"https://art-essencia.vercel.app/?pushEventRequest="+encodeURIComponent(requestId)
    });
    let sent=0,failed=0;
    for(const row of rows){
      try{
        if(!allowedEndpoint(row.endpoint)){failed++;console.warn("event request push: unsupported endpoint host");continue}
        await webpush.sendNotification({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},payload);
        sent++;
      }catch(e){
        failed++;
        const status=(e as any)?.statusCode;
        console.warn("event request push: provider failure",Number(status)||0);
        if(status===404||status===410)await admin.from("artessencia_push_subscriptions").update({active:false,updated_at:new Date().toISOString()}).eq("id",row.id);
      }
    }
    const finishedAt=new Date().toISOString();
    const {error:finishErr}=await admin.from("artessencia_shop_event_requests").update({
      personalization:{...attemptMeta,push_sent:sent,push_failed:failed,...(sent>0?{push_notified_at:finishedAt}:{})},
      updated_at:finishedAt
    }).eq("request_id",requestId).eq("user_id",r.user_id).eq("updated_at",attemptAt);
    if(finishErr)console.warn("event request push: could not record delivery");
    console.info("event request push result",JSON.stringify({sent,failed}));
    return json({ok:true,sent,failed});
  }catch(e){
    console.error("event request push",e);
    return json({ok:false,error:"internal_error"},500);
  }
});