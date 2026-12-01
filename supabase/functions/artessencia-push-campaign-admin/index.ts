import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL=Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PUBLIC_KEY="BMvPptH_8gZwiV3S6TAxSQ4Q6tqdDZh-R_w8U81_m7TUO1krB_AOVOJ5AUeMifxlDktG7671U_DcVkCLfqGmYsI";
const PRIVATE_KEY=Deno.env.get("VAPID_PRIVATE_KEY")||"";
const SUBJECT=Deno.env.get("VAPID_SUBJECT")||"https://catalogo.artessenciatlier.pt/";


const ALLOWED_PUSH_HOSTS=new Set([
  "fcm.googleapis.com",
  "web.push.apple.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com"
]);
function isAllowedPushEndpoint(value:string){
  try{
    const u=new URL(String(value||""));
    return u.protocol==="https:"&&ALLOWED_PUSH_HOSTS.has(u.hostname.toLowerCase());
  }catch{return false}
}

const CORS={
  "Access-Control-Allow-Origin":"*",
  "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods":"POST, OPTIONS"
};

const admin=createClient(SUPABASE_URL,SERVICE_ROLE,{auth:{persistSession:false,autoRefreshToken:false}});

function json(data:any,status=200){
  return new Response(JSON.stringify(data),{
    status,
    headers:{...CORS,"Content-Type":"application/json"}
  });
}
function targetUrl(c:any){
  const d=String(c?.destination||"home");
  if(d==="catalog")return "https://catalogo.artessenciatlier.pt/";
  if(d==="shop"||d==="home")return "https://catalogo.artessenciatlier.pt/";
  if(d==="collection")return "https://catalogo.artessenciatlier.pt/#colecoes";
  if(d==="product"&&c?.destination_value)return "https://catalogo.artessenciatlier.pt/#produto="+encodeURIComponent(c.destination_value);
  return "https://catalogo.artessenciatlier.pt/";
}
// Catalogue subscriptions can originate on either verified catalogue domain.
function recipientTargetUrl(c:any,source:string){
  const u=new URL(targetUrl(c));
  return source==="catalog"?u.pathname+u.search+u.hash:u.href;
}
async function ownerFromRequest(req:Request){
  const auth=req.headers.get("Authorization")||"";
  const token=auth.replace(/^Bearer\s+/i,"");
  if(!token)return null;
  const {data}=await admin.auth.getUser(token);
  const user=data?.user;if(!user)return null;
  const {data:rows}=await admin.from("store_owner").select("user_id").limit(10);
  return Array.isArray(rows)&&rows.some((r:any)=>String(r.user_id)===String(user.id))?user:null;
}
async function sendRows(rows:any[],campaign:any,kind:"marketing"|"admin"){
  if(!PRIVATE_KEY)throw new Error("VAPID_PRIVATE_KEY não configurada no Supabase");
  webpush.setVapidDetails(SUBJECT,PUBLIC_KEY,PRIVATE_KEY);
  let sent=0,failed=0;
  const payload={
    title:String(campaign.title||"ArtEssencia"),
    body:String(campaign.body||"Temos novidades para ti."),
    url:kind==="admin" ? "https://art-essencia.vercel.app/#campaigns" : targetUrl(campaign),
    tag:kind==="admin" ? "artessencia-admin-test" : "artessencia-marketing"
  };
  for(const r of rows){
    try{
      if(!isAllowedPushEndpoint(String(r?.endpoint||""))){ failed++; continue; }
      await webpush.sendNotification({endpoint:r.endpoint,keys:{p256dh:r.p256dh,auth:r.auth}},JSON.stringify({...payload,url:kind==="marketing"?recipientTargetUrl(campaign,String(r.source||"")):payload.url}));
      sent++;
    }catch(e){
      failed++;
      const code=(e as any)?.statusCode;
      if(code===404||code===410){
        const table=kind==="admin"?"artessencia_push_subscriptions":"artessencia_marketing_push_subscriptions";
        await admin.from(table).update({active:false,updated_at:new Date().toISOString()}).eq("id",r.id);
      }
    }
  }
  return {sent,failed};
}

Deno.serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(req.method!=="POST")return json({ok:false,error:"Method not allowed"},405);

  try{
    const owner=await ownerFromRequest(req);
    if(!owner)return json({ok:false,error:"Sessão sem autorização para campanhas"},403);

    const body=await req.json().catch(()=>({}));
    const action=String(body?.action||"");

    if(action==="dashboard"){
      const [{count:marketingActive},{count:adminActive},{count:sentCount},hist]=await Promise.all([
        admin.from("artessencia_marketing_push_subscriptions").select("*",{count:"exact",head:true}).eq("active",true),
        admin.from("artessencia_push_subscriptions").select("*",{count:"exact",head:true}).eq("active",true),
        admin.from("artessencia_push_campaigns").select("*",{count:"exact",head:true}).eq("status","sent"),
        admin.from("artessencia_push_campaigns").select("id,title,body,status,sent_count,failed_count,created_at,audience,destination_type").order("created_at",{ascending:false}).limit(30)
      ]);
      return json({ok:true,marketingActive:marketingActive||0,adminActive:adminActive||0,sentCount:sentCount||0,campaigns:(hist.data||[]).map((x:any)=>({...x,sent:x.sent_count,failed:x.failed_count}))});
    }

    if(action==="test_admin"){
      const c=body?.campaign||{};
      if(!c.title||!c.body)return json({ok:false,error:"Preenche título e mensagem"},400);
      const {data:rows,error}=await admin.from("artessencia_push_subscriptions")
        .select("id,endpoint,p256dh,auth")
        .eq("active",true);
      if(error)throw error;
      if(!rows?.length)return json({ok:true,sent:0,failed:0,warning:"Nenhum dispositivo de gestão tem Push ativo. Ativa as notificações Push neste Backoffice primeiro."});
      if(!PRIVATE_KEY)return json({ok:false,error:"A chave VAPID privada ainda não está configurada no Supabase."},503);
      const result=await sendRows(rows,c,"admin");
      return json({ok:true,...result});
    }

    if(action==="send_marketing"){
      const c=body?.campaign||{};
      if(!c.title||!c.body)return json({ok:false,error:"Título e mensagem são obrigatórios"},400);
      if(!PRIVATE_KEY)return json({ok:false,error:"A chave VAPID privada ainda não está configurada no Supabase."},503);
      const audience=["shop","catalog","both"].includes(c.audience)?c.audience:"both";
      let q=admin.from("artessencia_marketing_push_subscriptions").select("id,endpoint,p256dh,auth,source").eq("active",true);
      if(audience!=="both")q=q.eq("source",audience);
      const {data:rows,error}=await q;if(error)throw error;
      if(!rows?.length)return json({ok:true,sent:0,failed:0,warning:"Ainda não existem clientes com notificações ativas para este público."});

      const {data:log,error:logErr}=await admin.from("artessencia_push_campaigns").insert({
        user_id:owner.id,title:c.title,body:c.body,label:c.label||null,audience,
        destination_type:c.destination||"home",status:"sending",created_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }).select("id").single();
      if(logErr)throw logErr;

      const result=await sendRows(rows,c,"marketing");
      await admin.from("artessencia_push_campaigns").update({
        status:result.failed&&result.sent===0?"failed":"sent",
        sent_count:result.sent,failed_count:result.failed,sent_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }).eq("id",log.id);
      return json({ok:true,...result});
    }

    return json({ok:false,error:"Ação inválida"},400);
  }catch(e){
    return json({ok:false,error:"internal_error"},500);
  }
});