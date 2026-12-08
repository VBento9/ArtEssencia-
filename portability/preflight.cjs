'use strict';
// Read-only local inventory; does not execute application code, access data,
// read environment files, contact providers or reveal credential values.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const rules={
  vercel:/@vercel\/|\bVERCEL_[A-Z_]+\b|\.vercel\.app\b/,
  supabase:/\.supabase\.co\b|@supabase\/supabase-js/,
  externalAssets:/cdn\.jsdelivr\.net|unpkg\.com|fonts\.googleapis\.com/,
  browserStorage:/\b(?:localStorage|indexedDB|sessionStorage)\b/,
  serviceWorker:/\bserviceWorker\b|Service-Worker-Allowed|caches\.open\(/,
  environment:/\bprocess\.env\b/,
  absoluteApi:/['"`]\/api\//,
  oldShopReference:/artessencia-loja[^\s'"]*\.vercel\.app/
};
const excluded=new Set(['.git','node_modules','public','dist','coverage','audit','tests']);
function inventory(root){
  const found=[];const counts={};
  for(const name of Object.keys(rules))counts[name]=0;
  function walk(dir){
    for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
      if(entry.isSymbolicLink()||entry.name.startsWith('.'))continue;
      const full=path.join(dir,entry.name);
      if(entry.isDirectory()){if(!excluded.has(entry.name))walk(full);continue;}
      if(!entry.isFile()||!(/\.(?:html|js|cjs|mjs|ts|css|json|webmanifest|sql)$/i.test(entry.name))||entry.name==='package-lock.json')continue;
      if(fs.statSync(full).size>16*1024*1024)throw Error('Source file exceeds inventory limit: '+path.relative(root,full));
      const rel=path.relative(root,full).split(path.sep).join('/');
      const content=fs.readFileSync(full,'utf8');
      const matches={};
      const lines=content.split(/\r?\n/);
      for(const [name,re] of Object.entries(rules)){
        const numbers=[];for(let i=0;i<lines.length;i++)if(re.test(lines[i]))numbers.push(i+1);
        if(numbers.length){counts[name]+=numbers.length;matches[name]=numbers;}
      }
      if(Object.keys(matches).length)found.push({file:rel,matches});
    }
  }
  walk(root);return {counts,files:found};
}
function run(backoffice,catalog){
  for(const [name,root,build] of [['backoffice',backoffice,'build_backoffice_preview.cjs'],['catalog',catalog,'build_catalog_preview.cjs']]){
    assert.ok(root,name+' source directory required');
    assert.ok(fs.existsSync(path.join(root,'index.html')),name+' index.html missing');
    assert.ok(fs.existsSync(path.join(root,'scripts',build)),name+' build script missing');
  }
  return {format:1,mode:'read-only-source-inventory',backoffice:inventory(backoffice),catalog:inventory(catalog)};
}
if(require.main===module){
  try{const [backoffice,catalog]=process.argv.slice(2);console.log(JSON.stringify(run(backoffice,catalog),null,2));}
  catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={inventory,run};
