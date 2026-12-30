/* Preferência local por conta, sem registos operacionais. Não incluída na demonstração. */
(function(root){
 'use strict';
 function account(){
  if(typeof cloudUser==='undefined'||!cloudUser?.id)return '';
  return 'artessencia.nav.v1.'+String(cloudUser.id);
 }
 function read(key){
  if(!key||key!==account())return null;
  try{return JSON.parse(root.localStorage.getItem(key))}catch{return null}
 }
 function write(key,values){
  if(!key||key!==account())return false;
  try{
   root.localStorage.setItem(key,JSON.stringify(values));
   return true;
  }catch{return false}
 }
 root.aeNavPrefsV1={account,read,write};
})(window);
