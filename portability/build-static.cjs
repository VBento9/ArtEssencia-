'use strict';
// Experimental static package. Never deploy this as production.
const fs=require('node:fs');
const path=require('node:path');
const {readPortableConfig,browserConfig}=require('./config.cjs');
const PROD_REF='ihtsonqnnlrxvorfrarl', OLD_TEST_REF='thqhyetvxledlgjdtmzp';
const PROD_URL='https://'+PROD_REF+'.supabase.co';
const TEST_URL='https://'+OLD_TEST_REF+'.supabase.co';
const pages={backoffice:['index.html'],catalog:['index.html','boxes.html','proposta-box.html']};
const worker="self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));\n";
function once(s,marker,replacement,label){
 if(s.split(marker).length!==2)throw Error('Missing or ambiguous '+label);
 return s.replace(marker,()=>replacement);
}
function redact(s,config){
 const host=new URL(config.api).hostname;
 // Replace only known database host references; public marketing URLs remain unchanged.
 return s.replaceAll(PROD_URL,config.api).replaceAll(TEST_URL,config.api)
  .replaceAll(PROD_REF+'.supabase.co',host).replaceAll(OLD_TEST_REF+'.supabase.co',host)
  .replaceAll(PROD_REF,host.split('.')[0])
  .replace(/sb_publishable_[A-Za-z0-9_-]{20,}/g,config.publishableKey);
}
function insertOfflineDiagnostics(html){
 const marker='<section id="backup" class="screen">';
 if(!html.includes(marker))throw Error('Missing backup screen in Backoffice');
 const panel='<section id="portableSystemStatus" class="card" aria-labelledby="portableSystemStatusTitle" style="margin-top:10px">'+
 '<div class="backup-card-head"><div><h2 id="portableSystemStatusTitle" class="section-title" style="margin:0">Estado do sistema — ensaio</h2>'+
 '<small>Pré-visualização offline. Nenhuma ligação aos serviços reais.</small></div></div>'+
 '<p class="muted">Os resultados dos testes de infraestrutura não representam o estado atual do servidor.</p>'+
 '<dl style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin:12px 0">'+
 ['Base de dados','Autenticação','Armazenamento','Sincronização','REST API','Comunicações','Espaço disponível','Atualizações'].map(label=>'<div class="cloud-info-item"><dt>'+label+'</dt><dd style="margin:4px 0 0">Por verificar</dd></div>').join('')+
 '<div class="cloud-info-item"><dt>Backup do servidor</dt><dd style="margin:4px 0 0">Por configurar</dd></div></dl>'+
 '<p class="backup-safety-note">O backup deste dispositivo continua disponível nas opções existentes. O backup automático do servidor não está ativo neste ensaio.</p></section>';
 return once(html,marker,marker+'\n'+panel,'backup screen');
}
function transformHtml(source,config,app,name){
 let s=source;
 if(!s.includes(PROD_URL))throw Error('Missing legacy database marker: '+app+'/'+name);
 if(app==='backoffice'){
  s=insertOfflineDiagnostics(s);
  s=once(s,'const isolatedPreviewConfig=null;','const isolatedPreviewConfig='+JSON.stringify({url:config.api,key:config.publishableKey})+';','backoffice configuration');
 }else{
  const keys=s.match(/sb_publishable_[A-Za-z0-9_-]{20,}/g)||[];
  if(keys.length!==1)throw Error('Unexpected public-key markers: '+name);
 }
 s=redact(s,config);
 // This first package is offline inspection only; no API, CDN, forms, or workers.
 const csp="default-src 'self'; connect-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'; frame-src 'none'";
 // Only the document head, never HTML templates embedded in JavaScript.
 const head=s.match(/^\s*(?:<!doctype\s+html\s*>\s*)?<html\b[^>]*>\s*<head\b[^>]*>/i);
 if(!head)throw Error('Missing document HTML head: '+name);
 s=s.slice(0,head[0].length)+'<meta http-equiv="Content-Security-Policy" content="'+csp+'"><meta name="artessencia-environment" content="portable-offline-inspection">'+s.slice(head[0].length);
 // Vercel Analytics is not supplied in a portable offline package.
 if(app==='catalog')s=s.replace(/<script\b[^>]*\bsrc=["']\/_vercel\/insights\/script\.js["'][^>]*>\s*<\/script>/gi,'');
 return s.replace(/<title>/i,'<title>[Ensaio offline] ');
}
function collect(root,app,config){
 const files=new Map();
 for(const dir of app==='backoffice'?['.','security','promotions']:['.']){
  const base=path.join(root,dir);
  if(!fs.existsSync(base))continue;
  if(fs.lstatSync(base).isSymbolicLink())throw Error('Symbolic source directory');
  for(const entry of fs.readdirSync(base,{withFileTypes:true})){
   if(!entry.isFile()||entry.name.startsWith('.'))continue;
   const name=entry.name,rel=dir==='.'?name:dir+'/'+name;
   if(!/\.(?:js|css|svg|png|webmanifest|html)$/i.test(name)&&!(dir==='.'&&name==='version.json'))continue;
   if(name.endsWith('.html')&&!pages[app].includes(rel))continue;
   const bytes=fs.readFileSync(path.join(base,name));
   const output=name==='sw.js'?worker:pages[app].includes(rel)?transformHtml(bytes.toString('utf8'),config,app,rel):name.endsWith('.png')?bytes:redact(bytes.toString('utf8'),config);
   if(typeof output==='string'&&output.includes(PROD_REF))throw Error('Production database marker: '+rel);
   files.set(rel,output);
  }
 }
 for(const p of pages[app])if(!files.has(p))throw Error('Missing '+app+'/'+p);
 files.set('runtime-config.json',JSON.stringify(browserConfig(config,app),null,2));
 return files;
}
function build(env,backoffice,catalog,out){
 const config=readPortableConfig(env);
 const root=path.resolve(out);
 if(fs.existsSync(root))throw Error('Output already exists');
 const sets={backoffice:collect(backoffice,'backoffice',config),catalog:collect(catalog,'catalog',config)};
 fs.mkdirSync(root);
 try{
  for(const [app,files] of Object.entries(sets))for(const [name,bytes] of files){
   const dest=path.join(root,app,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes,{flag:'wx'});
  }
  fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify({format:1,environment:'isolated',kind:'offline-static-inspection',deployable:false,apiIncluded:false,networkEnabled:false},null,2),{flag:'wx'});
 }catch(e){fs.rmSync(root,{recursive:true,force:true});throw e}
 return root;
}
if(require.main===module){
 try{if(process.argv.length!==5)throw Error('Usage: node portability/build-static.cjs BACKOFFICE CATALOG NEW_OUTPUT');build(process.env,...process.argv.slice(2));console.log('Offline static package prepared; not deployable');}
 catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={build,transformHtml};
