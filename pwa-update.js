/* Backoffice PWA updates stay in-place: never clear caches, Cloud data or installed app storage. */
(()=>{
 let running=document.querySelector('meta[name="artessencia-version"]')?.content||'';
 try{if(typeof APP_VERSION==='string')running=APP_VERSION}catch(_){}
 let registration=null,checking=false,latestVersion='',updateBanner=null;
 const EXPECTED_KEY='artessencia_pwa_expected_version_v1948';
 function isNewer(next,installed){
  const a=String(next||'').split('.').map(Number),b=String(installed||'').split('.').map(Number);
  if(a.length===3&&b.length===3&&a.every(Number.isInteger)&&b.every(Number.isInteger)){
   for(let i=0;i<3;i++){if(a[i]!==b[i])return a[i]>b[i]}
   return false;
  }
  return !!next&&next!==installed;
 }

 function showVersionInHeader(){
  const heading=document.querySelector('.page-heading');
  if(!heading||document.getElementById('ae-visible-app-version'))return;
  const info=document.createElement('small');
  info.id='ae-visible-app-version';
  info.setAttribute('aria-label','Versão atual do Backoffice');
  info.textContent='Versão instalada: '+(running||'por identificar');
  Object.assign(info.style,{display:'block',fontSize:'11px',lineHeight:'1.3',marginTop:'4px',letterSpacing:'normal',color:'#796656'});
  heading.append(info);
 }
 function closeOffer(){
  document.getElementById('ae-update-available')?.remove();
  forgetBackup();
  updateBanner=null;latestVersion='';
 }

 function syncPending(){
  try{
   if(typeof cloudMeta==='function'){
    const meta=cloudMeta()||{};
    if(meta.dirty||meta.conflict)return true;
   }
   if(typeof REL_DIRTY==='string'&&localStorage.getItem(REL_DIRTY)==='1')return true;
   if(typeof cloudPushPending==='boolean'&&cloudPushPending)return true;
   if(typeof cloudPushRunning==='boolean'&&cloudPushRunning)return true;
   if(typeof productSyncBusyV19104==='boolean'&&productSyncBusyV19104)return true;
   if(typeof hasPendingProductEditsV19102==='function'&&hasPendingProductEditsV19102())return true;
   if(typeof cloudHydrating==='boolean'&&cloudHydrating)return true;
   if(typeof relOrderPendingSet==='function'&&relOrderPendingSet().size>0)return true;
   if(typeof hasRestorePendingV12645==='function'&&hasRestorePendingV12645())return true;
   return false;
  }catch(_){
   // When local state cannot be verified, do not force navigation away from it.
   return true;
  }
 }

 function bannerMessage(message){
  const status=updateBanner?.querySelector('[data-ae-update-status]');
  if(status)status.textContent=message;
 }

 // Uma cópia guardada na Cloud não prova que esta sessão tenha persistido a memória.
 // A confirmação é local: sem comparação exata, nunca navegar automaticamente.
 function pwaDurableSnapshotV19187(){
  try{return typeof KEY==='string'&&typeof db!=='undefined'&&localStorage.getItem(KEY)===JSON.stringify(db)}
  catch(_){return false}
 }
 let backupRequestedV19187=false,backupSnapshotV19187='',backupOwner='';
 function currentOwner(){return typeof cloudUser==='undefined'?'':cloudUser?.id||''}
 function forgetBackup(){
  backupRequestedV19187=false;backupSnapshotV19187='';backupOwner='';
 }
 function canRecover(){
  try{
   return (typeof orderEditorAvailableV2!=='function'||orderEditorAvailableV2())&&
     (typeof localAccountMismatchV1!=='function'||!localAccountMismatchV1());
  }catch(_){return false}
 }
 // A cópia da base local não inclui os rascunhos da capa e das ocasiões.
 function editorPending(){
  const extras=globalThis.catalogExtrasEditorV1;
  if(extras?.saving()||extras?.dirty()){
   bannerMessage('Conclui a edição de embalagens e extras antes de atualizar. A cópia local não inclui este rascunho.');
   return true;
  }
  const offers=globalThis.catalogOffersEditorV1;
  if(offers?.saving()){
   bannerMessage('A guardar «Ofertas e ocasiões». Aguarda a confirmação antes de atualizar.');
   return true;
  }
  if(offers?.dirty()){
   bannerMessage('Revê as alterações em «Ofertas e ocasiões» antes de atualizar. A cópia local não inclui o rascunho.');
   return true;
  }
  const editor=globalThis.catalogCoverEditorV1;
  if(editor?.saving() || (typeof homepageWritesV1==='number' && homepageWritesV1>0)){
   bannerMessage('A página inicial está a ser guardada. Aguarda antes de atualizar.');
   return true;
  }
  if(editor?.dirty()){
   bannerMessage('Guarda a capa ou cancela a edição da fotografia antes de atualizar.');
   return true;
  }
  return false;
 }
 function operationBusy(){
  try{
   return (typeof cloudBusy==='boolean'&&cloudBusy)||
     (typeof cloudPushRunning==='boolean'&&cloudPushRunning)||
     (typeof productSyncBusyV19104==='boolean'&&productSyncBusyV19104)||
     (typeof cloudHydrating==='boolean'&&cloudHydrating)||
     (typeof cloudApplying==='boolean'&&cloudApplying)||
     (typeof productionBusyV1926==='boolean'&&productionBusyV1926)||
     (typeof savingManualOrderV19244==='boolean'&&savingManualOrderV19244)||
     (typeof orderWritesV1==='number'&&orderWritesV1>0)||
     (typeof hasRestorePendingV12645==='function'&&hasRestorePendingV12645());
  }catch(_){return true}
 }
 function requireRecoveryAccess(){
  if(canRecover()&&(!backupRequestedV19187||backupOwner===currentOwner()))return true;
  forgetBackup();
  bannerMessage('Desbloqueia a conta que guardou a edição antes de recuperar os dados.');
  return false;
 }
 function pwaExportBeforeUpdateV19187(){
  if(!requireRecoveryAccess())return false;
  try{
   if(typeof backupBlob!=='function'||typeof backupFileName!=='function'||typeof downloadBlob!=='function')throw new Error('Backup indisponível');
   const blob=backupBlob();
   if(!blob||!blob.size)throw new Error('Backup vazio');
   downloadBlob(blob,backupFileName('ArtEssencia_ANTES_ATUALIZAR'));
   backupRequestedV19187=true;backupOwner=currentOwner();
   try{backupSnapshotV19187=JSON.stringify(db)}catch(_){backupSnapshotV19187=''}
   const offers=globalThis.catalogOffersEditorV1;
   const extras=globalThis.catalogExtrasEditorV1;
   bannerMessage(extras?.saving()||extras?.dirty()
    ?'A cópia local não inclui o rascunho das embalagens e extras. Guarda as alterações antes de atualizar.'
    :offers?.saving()||offers?.dirty()
    ?'Cópia local preparada sem o rascunho de «Ofertas e ocasiões». Confirma o ficheiro e revê as alterações antes de atualizar.'
    :'Cópia dos dados em memória preparada. Confirma que o ficheiro JSON ficou guardado antes de continuar.');
   return true;
  }catch(error){forgetBackup();bannerMessage('Não foi possível criar o backup: '+String(error?.message||error));return false}
 }
 function pwaPersistBeforeUpdateV19187(){
  if(editorPending())return false;
  if(!requireRecoveryAccess())return false;
  if(!backupRequestedV19187){bannerMessage('Primeiro descarrega uma cópia dos dados em memória.');return false}
  try{if(!backupSnapshotV19187||backupSnapshotV19187!==JSON.stringify(db)){forgetBackup();bannerMessage('Os dados mudaram depois do backup. Descarrega uma cópia atualizada antes de guardar.');return false}}catch(_){forgetBackup();bannerMessage('Não foi possível verificar o backup. Não atualizar.');return false}
  if(operationBusy()){
   bannerMessage('Operação ou restauro em curso. Aguarda antes de guardar e atualizar.');return false
  }
  if(!confirm('Confirma que guardaste o ficheiro JSON de recuperação fora da aplicação? Apenas depois vamos guardar o estado local e tentar atualizar.'))return false;
  try{
   if(typeof save!=='function'||!save('none')||!pwaDurableSnapshotV19187()){
    bannerMessage('A gravação local não foi confirmada. Não atualizar. Preserva o ficheiro JSON.');
    return false;
   }
  }catch(error){bannerMessage('Falha de gravação local: '+String(error?.message||error)+'. Não atualizar.');return false}
  forgetBackup();
  reloadFresh();
  return true;
 }

 function reloadFresh(){
  const button=updateBanner?.querySelector('button');
  if(!button||button.disabled)return;
  const durable=pwaDurableSnapshotV19187();
  refreshRecovery(durable);
  if(editorPending())return;
  if(operationBusy()){
   bannerMessage('Operação ou restauro em curso. Aguarda antes de atualizar.');return;
  }
  if(!durable){
   if(requireRecoveryAccess())bannerMessage('Há alterações por guardar neste dispositivo. Descarrega uma cópia de recuperação e guarda localmente antes de atualizar.');
   return;
  }
  if(syncPending()&&!confirm('Existem dados locais ainda não confirmados na Cloud. A atualização mantém o armazenamento deste dispositivo, mas não resolve os conflitos. Guarda os campos que estás a editar. Atualizar agora?'))return;
  button.disabled=true;button.textContent='A atualizar…';
  try{sessionStorage.setItem(EXPECTED_KEY,latestVersion)}catch(_){}
  const url=new URL(location.href);
  url.searchParams.set('ae_update',Date.now().toString());
  // sw.js fetches navigation network-first, including inside the installed PWA.
  try{location.replace(url.href)}catch(_){retryUpdate()}
 }

 function retryUpdate(){
  const button=updateBanner?.querySelector('button');
  if(!button)return;
  button.disabled=false;button.textContent='Tentar novamente';
  bannerMessage('A atualização não foi concluída. A versão '+running+' continua instalada. Confirma a sincronização antes de voltar a tentar.');
 }

 function offerUpdate(version){
  latestVersion=version;
  if(document.getElementById('ae-update-available')){
   refreshRecovery(pwaDurableSnapshotV19187());
   bannerMessage('Versão '+running+' instalada · versão '+version+' disponível.');
   return;
  }
  const box=document.createElement('div');
  box.id='ae-update-available';
  box.setAttribute('role','status');
  box.setAttribute('aria-live','polite');
  Object.assign(box.style,{position:'fixed',bottom:'20px',left:'16px',right:'16px',zIndex:'2147483647',padding:'16px',background:'#fff',color:'#5a240b',border:'2px solid #5a240b',borderRadius:'12px',boxShadow:'0 6px 20px rgba(0,0,0,.12)'});
  const message=document.createElement('span');
  message.textContent='Nova versão ArtEssencia disponível. Guarda o que estás a editar antes de atualizar. ';
  const status=document.createElement('div');
  status.dataset.aeUpdateStatus='1';
  status.style.cssText='font-size:13px;margin:7px 0';
  status.textContent='Versão '+running+' instalada · versão '+version+' disponível.';
  const button=document.createElement('button');
  button.type='button';button.className='btn primary';button.textContent='Atualizar agora';
  button.onclick=reloadFresh;
  box.append(message,status,button);
  box.style.maxHeight='60dvh';box.style.overflowY='auto';
  document.body.append(box);
  updateBanner=box;
  refreshRecovery(pwaDurableSnapshotV19187());
 }

 function refreshRecovery(durable){
  const box=updateBanner;
  if(!box)return;
  const existing=box.querySelector('[data-ae-update-recovery]');
  if(durable||!canRecover()){
   existing?.remove();forgetBackup();return;
  }
  // O ecrã de recuperação é opcional: nunca guarda, substitui ou envia dados
  // sem a ação explícita da pessoa. Mantém-se disponível enquanto a memória diverge.
  if(!existing){
   const recovery=document.createElement('div');
   recovery.setAttribute('data-ae-update-recovery','1');
   recovery.style.cssText='display:flex;flex-wrap:wrap;gap:8px;margin-top:12px';
   const backup=document.createElement('button');
   backup.type='button';backup.className='btn';backup.textContent='Guardar backup de recuperação';
   backup.onclick=pwaExportBeforeUpdateV19187;
   const persist=document.createElement('button');
   persist.type='button';persist.className='btn';
   persist.textContent='Guardar localmente e atualizar';
   persist.onclick=pwaPersistBeforeUpdateV19187;
   recovery.append(backup,persist);box.append(recovery);
  }
 }

 function showInstalledNotice(){
  let expected='';
  try{expected=sessionStorage.getItem(EXPECTED_KEY)||'';if(expected===running)sessionStorage.removeItem(EXPECTED_KEY)}catch(_){}
  if(!expected||expected!==running)return;
  const box=document.createElement('div');
  box.setAttribute('role','status');
  box.id='ae-update-installed';
  box.textContent='ArtEssencia atualizada para a versão '+running+'.';
  Object.assign(box.style,{position:'fixed',bottom:'16px',left:'16px',right:'16px',zIndex:'2147483646',padding:'11px 14px',borderRadius:'10px',background:'#fff',border:'1px solid #5a240b',color:'#5a240b',boxShadow:'0 4px 16px rgba(0,0,0,.1)'});
  document.body.append(box);
  setTimeout(()=>box.remove(),5000);
 }

 async function check(){
  if(checking||navigator.onLine===false)return;
  checking=true;
  try{
   // Also check version.json when a Service Worker update is postponed or fails.
   try{await registration?.update()}catch(error){console.warn('Atualização do Service Worker adiada',error)}
   const response=await fetch('/version.json?t='+Date.now(),{cache:'no-store'});
   if(!response.ok)return;
   const version=await response.json();
   if(version?.channel!=='artessencia-backoffice-stable'||typeof version.app!=='string')return;
   if(version.app===running){
    try{if(sessionStorage.getItem(EXPECTED_KEY)===running)sessionStorage.removeItem(EXPECTED_KEY)}catch(_){}
    closeOffer();
    return;
   }
   // Não anunciar retrocessos da Vercel como uma nova atualização.
   if(!isNewer(version.app,running)){closeOffer();return}
   // Nunca esconder silenciosamente uma atualização que não ficou instalada.
   let attempted='';
   try{attempted=sessionStorage.getItem(EXPECTED_KEY)||''}catch(_){}
   offerUpdate(version.app);
   if(attempted===version.app)retryUpdate();
  }catch(error){console.warn('Verificação de atualização adiada:',error)}
  finally{checking=false}
 }

 showInstalledNotice();
 showVersionInHeader();
 if('serviceWorker'in navigator&&location.protocol.startsWith('http')){
  navigator.serviceWorker.addEventListener('controllerchange',check);
  navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(reg=>{registration=reg;check()}).catch(error=>{console.warn(error);check()});
 }else check();
 window.addEventListener('online',check);
 // Se a pessoa escolheu ficar na página, o navegador retoma o ciclo de eventos.
 // Nunca sair automaticamente nem guardar o rascunho por causa do aviso.
 window.addEventListener('beforeunload',event=>{
  const button=updateBanner?.querySelector('button');
  if(!button?.disabled)return;
  // Um editor registado depois deste aviso também pode cancelar a saída.
  setTimeout(()=>{if(event.defaultPrevented&&button.disabled&&button===updateBanner?.querySelector('button'))retryUpdate()},0);
 });
 window.addEventListener('pageshow',check);
 window.addEventListener('focus',check);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check()});
 setInterval(check,5*60*1000);
})();
