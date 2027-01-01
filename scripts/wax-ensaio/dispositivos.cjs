'use strict';
// Página separada, opt-in. Não reutiliza a configuração de produção nem o arranque geral.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const project='https://thqhyetvxledlgjdtmzp.supabase.co';
function build(env){
 const url=env.UIUX_ISOLATED_SUPABASE_URL,key=env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY;
 if(!url&&!key)return null;
 if(env.VERCEL_ENV!=='preview'||env.VERCEL_TARGET_ENV==='production'||
    env.VERCEL_GIT_COMMIT_REF!=='ensaio/caixas-wax-melts-doses'||url!==project||
    !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key||'')||
    !/^art-essencia-[a-z0-9]+-vascobento9-4541\.vercel\.app$/.test(env.VERCEL_URL||''))
   throw Error('Verifica a configuração da pré-visualização isolada.');
 const src=read('index.html').split(/\r?\n/);
 function extract(name){
  const i=src.findIndex(line=>line.startsWith('function '+name+'(')||line.startsWith('async function '+name+'('));
  const j=src[i]?.endsWith('}')?i:src.findIndex((line,k)=>k>i&&line.startsWith('}'));
  if(i<0||j<i)throw Error('Falta a rotina '+name);
  return src.slice(i,j+1).join('\n');
 }
 const helpers=['stableStringify','dataFingerprint','parseLocal','relClone','relOrderPendingSet','relIsOrderPending',
 'relOrderShadowMap','relOrderFingerprint','relShadowRememberOrder','checkWaxLocalOrdersV1','waxOrderConflictV1',
 'checkWaxOrderBaseV1','writeWaxOrderV1','mergeRemoteRelationalRow','subscribeCloud'].map(extract).join('\n')
  .replace(/\blocalStorage\b/g,'trialMemory');
 const app=['(()=>{','"use strict";','const config='+JSON.stringify({url,key,host:env.VERCEL_URL})+';',
   helpers,read('scripts/wax-ensaio/dispositivos.js'), '})();'].join('\n');
 const sdk='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.105.0';
 if(!src.includes('<script src="'+sdk+'"></script>'))throw Error('Confirmar versão do cliente Supabase.');
 const scripts=[read('fragrance-ledger.js'),read('wax-melt-boxes-v1.js'),app];
 const hashes=scripts.map(js=>{
  new vm.Script(js);
  if(/<\/script|\blocalStorage\b|\bsessionStorage\b|\bfetch\s*\(/i.test(js))throw Error('Acesso fora do ensaio.');
  return "'sha256-"+require('node:crypto').createHash('sha256').update(js.replace(/\r\n?/g,'\n')).digest('base64')+"'";
 });
 return read('scripts/wax-ensaio/dispositivos.html')
  .replace('SDK_HASHES',hashes.join(' ')).replaceAll('SDK_SOURCE','https://'+env.VERCEL_URL+'/supabase-preview-2.105.0.js')
  .replace('ISOLATED_HTTP',project).replace('ISOLATED_WS',project.replace('https:','wss:'))
  .replace('<!--app-->',()=>scripts.map(s=>'<script>'+s+'</script>').join('\n'));
}
module.exports=build;
