// Adaptador do Backoffice. A pré-visualização isolada injeta o seu próprio adaptador.
(function(root){
 'use strict';
 const host=document.getElementById('catalogTypeLabelsV1');
 if(!host||businessAccountMode||isolatedPreviewConfig!==null)return;
 let owner,client;
 function check(){
  const cfg=cloudCfg();
  if(!owner||!client||!unlocked||cloudUser?.id!==owner||cloudClient!==client||
     navigator.onLine===false||localAccountMismatchV1()||
     cfg.url!==ARTESSENCIA_SUPABASE_V1421.url||cfg.key!==ARTESSENCIA_SUPABASE_V1421.key)
   throw Error('Confirma a sessão do Backoffice.');
 }
 async function rpc(name,args){
  check();
  const auth=await boundedCloudAuthV19134(()=>client.auth.getUser(),'Sessão');
  check();
  if(auth.error||auth.data?.user?.id!==owner)throw Error('Conta por confirmar.');
  const result=await boundedCloudAuthV19134(()=>{
   check();return client.rpc(name,args);
  },'Nomes públicos');
  check();
  if(result.error)throw result.error;
  return result.data;
 }
 const editor=root.mountCatalogTypeLabelsV1(host,{
  load(){
   if(!owner&&unlocked&&cloudUser?.id&&cloudClient){owner=cloudUser.id;client=cloudClient}
   return rpc('artessencia_type_labels_editor_v1',{});
  },
  save({p_labels,p_revision}){
   return rpc('artessencia_save_type_labels_v1',{p_labels,p_revision});
  }
 });
 host.hidden=false;
 root.addEventListener('beforeunload',event=>{
  if(editor.dirty()||editor.saving()){event.preventDefault();event.returnValue=''}
 });
})(window);
