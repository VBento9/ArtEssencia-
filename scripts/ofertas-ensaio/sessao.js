// Credenciais apenas em memória durante uma sessão da conta de teste.
(function(network){
 'use strict';
 const {config:{origin:url,key,endpoints}}=JSON.parse(document.getElementById('offerFixture').textContent);
 const {signin:credentials,logout:endSession,editor:initial,catalog:read,save:write}=endpoints;
 const E=id=>document.getElementById(id);
 let token='',userId='',last,openPanel,holdBase,logging=false,timeoutId,epoch=0,expires=0;
 const expired='Volta a entrar para continuar. O rascunho permanece neste separador.';
 function lock(message=expired){
  clearTimeout(timeoutId);
  token='';expires=0;epoch++;
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  E('trialPanel').hidden=true;E('signLayer').hidden=false;E('authInfo').textContent=message;
  E('trialKey').value='';
 }
 function active(){
  if(token&&expires<=Date.now())lock();
  return !!token;
 }
 function guard(expected=epoch){
  if(!active()||expected!==epoch)throw Error('É necessário voltar a entrar na conta de ensaio.');
 }
 async function call(path,body={},bearer=''){
  if(![credentials,endSession,initial,read,write].includes(path))throw Error('Destino inválido.');
  const headers={'Content-Type':'application/json',apikey:key};
  if(bearer)headers.Authorization='Bearer '+bearer;
  let response;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),14500);
  try{
   response=await network(url+path,{method:'POST',headers,body:JSON.stringify(body),credentials:'omit',
     cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   if(response.status===204&&path===endSession)return;
   const data=await response.json().catch(()=>null);
   if(response.ok&&data)return data;
   if(data?.code==='40001')throw Object.assign(Error('Outra sessão já guardou uma alteração.'),{code:'40001'});
   if(path===credentials)throw Error('Não foi possível iniciar sessão. Confirma os dados da conta de teste.');
   if(data?.code==='22023')throw Object.assign(Error('Revê as referências, a ordem e a categoria de gesso.'),{code:'22023'});
   if(response.status===401||response.status===403){
    if(bearer&&bearer===token&&(path===initial||path===write))lock();
    throw Error('Acesso indisponível. Confirma a tua sessão de teste.');
   }
   throw Error('A operação ficou por confirmar. Tenta novamente.');
  }catch(error){
   if(error.name==='AbortError'||error instanceof TypeError)throw Error('Não consegui confirmar a ligação. Verifica a rede e volta a tentar.');
   throw error;
  }finally{clearTimeout(timer)}
 }
 async function renew(){
  if(logging||active())return;
  logging=true;
  const info=E('authInfo'),submit=E('trialEnter'),pass=E('trialKey');
  const email=E('trialAccount').value.trim(),password=pass.value;
  pass.value='';submit.disabled=true;
  info.removeAttribute('data-error');info.textContent='A confirmar a conta de teste…';
  let attempt;
  try{
   attempt=await call(credentials,{email,password});
   if(!attempt?.access_token||!attempt.user?.id||(userId&&attempt.user.id!==userId))throw Error('Esta sessão requer a mesma conta de ensaio.');
   const remote=await call(initial,{},attempt.access_token);
   if(!Number.isSafeInteger(remote?.revision)||!remote.groups)throw Error('Seleção por confirmar.');
   token=attempt.access_token;userId=attempt.user.id;epoch++;
   if(!last||!holdBase())last=remote;
   clearTimeout(timeoutId);
   const period=Math.max(1000,(Number(attempt.expires_in)||3600)*1000-30000);
   expires=Date.now()+period;
   timeoutId=setTimeout(()=>lock(),period);
   E('signLayer').hidden=true;
   openPanel();
  }catch(err){
   if(attempt?.access_token){
    if(token===attempt.access_token)lock();
    await call(endSession,{},attempt.access_token).catch(()=>{});
   }
   info.setAttribute('data-error','');info.textContent=err.message;
  }finally{submit.disabled=false;logging=false}
 }
 async function logout(){
  if(logging||E('catalogGiftEditor')?.getAttribute('aria-busy')==='true')return;
  if(!E('catalogGiftSave').disabled||E('catalogGiftStatus').dataset.state==='error'){
   if(!confirm('Sair e descartar as alterações por guardar neste separador?'))return;
  }
  logging=true;E('trialEnter').disabled=true;
  const old=token;lock('A terminar sessão…');
  try{if(old)await call(endSession,{},old)}catch{}finally{location.replace(location.pathname)}
 }
 const scoped=async(path,body={})=>{
  const id=epoch;
  guard(id);
  const result=await call(path,body,path===read?'':token);
  guard(id);return result;
 };
 const api={
  boot:(fn,hold)=>{openPanel=fn;holdBase=hold},
  active,load:()=>{guard();return structuredClone(last)},
  fresh:()=>scoped(initial),read:()=>scoped(read),
  write:d=>scoped(write,{p_groups:d.groups,p_plaster:d.plaster,p_revision:d.revision}),
  accept:r=>{guard();last=structuredClone(r)}
 };
 document.addEventListener('submit',e=>{if(e.target.id!=='trialAuth')return;e.preventDefault();e.stopImmediatePropagation();renew()},true);
 document.addEventListener('DOMContentLoaded',()=>{
  E('logout').onclick=logout;
  startPreview(api);
 },{once:true});
 window.addEventListener('pageshow',active);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)active()});
})(window.fetch.bind(window));
