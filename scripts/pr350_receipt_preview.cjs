'use strict';
// Temporary PR 350 build. Keep only the Backoffice login fields and its
// read-only card renderers. No application startup, sync, saved sessions or actions.
const fs = require('node:fs');
const crypto = require('node:crypto');
function run({origin,key,host,rpc,expires}) {
  const el=id=>document.getElementById(id);
  const form=el('authGateV1880'), email=el('authGateEmailV1880'), password=el('authGatePasswordV1880');
  const enter=el('authGateButtonV1880'), message=el('authGateMessageV1880');
  const valid=()=>location.origin==='https://'+host && Date.now()<Date.parse(expires)
    && origin==='https://thqhyetvxledlgjdtmzp.supabase.co' && window.supabase?.createClient;
  const blocked=()=>{form.hidden=true;message.textContent='Ensaio indisponível. Utiliza a ligação protegida mais recente.';};
  if(!valid())return blocked();
  form.hidden=false;
  const routes=new Set(['POST /auth/v1/token?grant_type=password','GET /auth/v1/user',
    'POST /rest/v1/rpc/'+rpc,'POST /auth/v1/logout?scope=local']);
  const isolatedFetch=(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url);
    const path=(init.method||'GET').toUpperCase()+' '+url.pathname+url.search;
    if(url.origin!==origin||!routes.has(path))throw Error('Request outside rehearsal');
    return fetch(input,{...init,credentials:'omit',cache:'no-store',redirect:'error',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000)});
  };
  let busy=false;
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(busy)return;
    if(!valid())return blocked();
    busy=true;enter.disabled=true;
    message.textContent='A verificar a conta de ensaio…';
    let client,login=false,closed=false,ok=false;
    const result=el('result');
    try {
      client=window.supabase.createClient(origin,key,{
        auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'ae350-memory'},
        global:{fetch:isolatedFetch}
      });
      const request=client.auth.signInWithPassword({email:email.value.trim(),password:password.value});
      password.value='';
      const signed=await request;
      if(signed.error||!signed.data?.session)throw Error('signin');
      login=true;
      email.value='';
      const verified=await client.auth.getUser();
      if(verified.error||verified.data?.user?.app_metadata?.artessencia_promo_test!==true)throw Error('profile');
      message.textContent='A verificar a encomenda e o orçamento…';
      const {data,error}=await client.rpc(rpc);
      if(error||data?.rolled_back!==true)throw Error('rollback');
      const order=data.order,quote=data.quote;
      if(order?.status!=='new'||quote?.status!=='new'||!order.request_id||!quote.request_id
        ||order.request_id===quote.request_id||order.event_date!=='2026-12-22'
        ||order.personalization?.requested_delivery_date!==order.event_date||quote.event_date!==order.event_date
        ||order.personalization?.intent!=='order'||quote.personalization?.request_kind!=='custom'
        ||order.personalization?.requested_order?.items?.[0]?.product_ref!=='AE-0002'
        ||quote.personalization?.request_summary!=='Vela a personalizar')throw Error('contents');
      displayCards(order,quote);
      if(!el('catalogOrderInboxV1').textContent.includes('22/12/2026')||
        !el('eventRequestsV1276').textContent.includes('Personalização: Vela a personalizar')||
        result.textContent.includes('[object Object]')||result.querySelector('button,a,input,form'))throw Error('presentation');
      ok=true;
    }catch{
      message.textContent=login?'O ensaio não ficou validado. Não foi aceite nenhuma encomenda.':
        'Não foi possível iniciar sessão. Verifica a ligação e a conta de ensaio.';
    }finally{
      password.value='';
      if(login){
        try{closed=!(await client.auth.signOut({scope:'local'})).error;}catch{}
        form.hidden=true;
        if(!closed)message.textContent='Não foi possível confirmar o fim da sessão de ensaio. Fecha esta página.';
        else if(ok){
          message.textContent='Ensaio concluído. Sessão terminada.';
          message.classList.add('success');
          result.hidden=false;
        }else message.textContent+=' Sessão terminada.';
      }
      busy=false;enter.disabled=false;
    }
  });
}

function between(source,start,end){
  const from=source.indexOf(start),to=source.indexOf(end,from+start.length);
  if(from<0||to<0||source.lastIndexOf(start)!==from)throw Error('Missing unique Backoffice source: '+start);
  return source.slice(from,to);
}
module.exports=({origin,key,host})=>{
  const sdk=fs.readFileSync('public/supabase-preview-2.105.0.js');
  if(crypto.createHash('sha256').update(sdk).digest('hex')!=='24e8c00dc25da420ee741068b60bcdb5f62cb3598d8834058acf37ec6ee1a724')throw Error('Unexpected SDK');
  const source=fs.readFileSync('index.html','utf8');
  const inbox=fs.readFileSync('catalog-contact-inbox-v1.js','utf8');
  const fields=between(source,'<div class="field"><label>Email</label><input id="authGateEmailV1880"','<div id="authGateMessageV1880"')
    .replaceAll(' onkeydown="authGateKeyV1881(event)"',' required')
    .replace('<label>Email','<label for="authGateEmailV1880">Email da conta de ensaio')
    .replace('<label>Palavra-passe','<label for="authGatePasswordV1880">Palavra-passe de ensaio');
  const rpc='pr350_rececao_ensaio_20261218';
  const cfg={origin,key,host,rpc,expires:'2026-12-20T12:00:00Z'};
  // Use the same price, date and personalisation functions as the PR.
  const code=[
    "'use strict';",
    between(inbox,' function element(tag,text,css){',' const orders=document.'),
    between(inbox,' function line(parent,title,value){',' function receiptLabel('),
    between(inbox,' function message(kind){',' function render(){'),
    between(inbox,' function renderGroup(target,total,rows,orderGroup){',"   const actions=element('div');actions.className='ae-catalog-action-group'"),
    '   target.append(card); } }',
    between(inbox,' function requestedDate(r){',' function reviewOrder(r){'),
    "const renderCommunicationStatus=()=>{}, euro=value=>String(value)+' €';",
    "const db={settings:{}},boxCreatorSettings=()=>({}),normText=String;let eventRequestsV1276=[];",
    between(source,'function escapeHtml(s){','\n'),
    between(source,'function eventLeadActionsV1283(){','function saveEventLeadActionV1283('),
    between(source,'function eventPersonalizationTextV1276(value){','async function deleteEventRequestV261('),
    'function displayCards(order,quote){',
    " renderGroup(document.getElementById('catalogOrderInboxV1'),document.getElementById('count'),[order],true);",
    ' eventRequestsV1276=[quote];renderEventRequestsV1276();',
    " document.querySelectorAll('#eventRequestsV1276 .btnrow,#eventRequestsV1276 .soft-note').forEach(node=>node.remove());",
    '}',
    '('+run.toString()+')('+JSON.stringify(cfg)+');'
  ].join('\n');
  if(code.includes('ihtsonqnnlrxvorfrarl')||code.includes('localStorage')||code.includes('sessionStorage'))throw Error('Unexpected Cloud settings');
  fs.writeFileSync('public/pr350-rececao.js',code);
  const connections=['/auth/v1/token','/auth/v1/user','/auth/v1/logout','/rest/v1/rpc/'+rpc].map(path=>origin+path);
  const policy="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; "+
    "base-uri 'none'; form-action 'none'; object-src 'none'; connect-src "+connections.join(' ');
  return [
    '<!doctype html><html lang="pt-PT"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="artessencia-environment" content="isolated"><meta name="robots" content="noindex,nofollow">',
    '<meta http-equiv="Content-Security-Policy" content="'+policy+'">',
    '<title>ArtEssencia · Receção no Backoffice de ensaio</title><style>',
    '*{box-sizing:border-box}body{margin:0;padding:clamp(14px,5vw,56px) 14px;background:#f8f4ee;color:#392b25;font:16px/1.5 system-ui,sans-serif}',
    'main{max-width:590px;margin:auto}header{font:600 27px Georgia,serif;margin:0 0 20px}header span{float:right;font:600 12px system-ui;color:#36594e;padding:9px 0}',
    'form,.card,.panel{padding:clamp(16px,4vw,27px);border:1px solid #e6d9cd;border-radius:16px;background:#fffdfa;overflow-wrap:anywhere}',
    'h1,h2{font:normal 28px/1.16 Georgia,serif;margin:0 0 12px}h2{font-size:23px;margin-top:24px}p{margin:10px 0 18px;font-size:15px}',
    'input,button{display:block;width:100%;font:inherit;border:1px solid #baaa99;border-radius:10px;padding:12px;background:white}',
    'label{font-weight:600;display:block;margin:16px 0 6px;font-size:14px}button{background:#355d4e;color:white;border:0;font-weight:600;margin:22px 0 8px;cursor:pointer}',
    'button:disabled{opacity:.7}small{color:#705e50}.success{color:#21513f;font-weight:700;font-size:19px}#result{overflow-wrap:anywhere}',
    '</style></head><body><main><header>ArtEssencia<span>BACKOFFICE · ENSAIO</span></header>',
    '<form id="authGateV1880" hidden><h1>Verificar a receção</h1>',
    '<p>Usa apenas a conta de ensaio. Vamos verificar uma encomenda e um orçamento fictícios com data de 22/12/2026.</p>',
    fields,'<button id="authGateButtonV1880" type="submit">Entrar e verificar</button>',
    '<small>A sessão termina no fim do teste. Os pedidos são anulados antes de gerar emails.</small></form>',
    '<p role="status" id="authGateMessageV1880"></p><noscript>Ativa o JavaScript para o ensaio.</noscript>',
    '<section id="result" hidden><div class="panel">Os dois pedidos indicam <b>22/12/2026</b>. Os registos fictícios foram anulados. Não foi enviado nenhum email.</div>',
    '<h2>Encomenda recebida</h2><span id="count" hidden></span><div id="catalogOrderInboxV1"></div>',
    '<h2>Pedido de orçamento</h2><span id="eventRequestsStatusV1276" hidden></span><div id="eventRequestsV1276"></div></section>',
    '</main><script src="/supabase-preview-2.105.0.js"></script><script src="/pr350-rececao.js"></script></body></html>'
  ].join('\n');
};
