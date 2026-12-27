'use strict';
// Compor o painel na posição original. Cada recurso tem de corresponder à revisão.
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,f),'utf8');
// A lista de instalação do modo offline tem de usar os mesmos endereços do HTML.
function resources(source){
 for(const name of ['catalog-navigation-admin-v1','catalog-classification-bulk-v192']){
  const before=name+'.js?rev=lote191-1';
  if(source.split(before).length!==2)throw Error('Revisão inesperada de '+name+'.');
  source=source.replace(before,name+'.js?rev=ofertas-1');
 }
 return source;
}
module.exports=function assemble(html){
 const once=(a,b)=>{
  if(html.split(a).length!==2)throw Error('Estrutura incompatível no Backoffice.');
  html=html.replace(a,()=>b);
 };
 const current=html.match(/<section class="card" id="catalogGiftCard"[^>]*>[\s\S]*?<\/section>/g);
 if(current?.length!==1)throw Error('Editor de ofertas ausente ou ambíguo.');
 const fragment=read('ofertas-editor.html')
   .replace('id="catalogGiftCard"','id="catalogGiftCard" hidden')
   .replace('id="oe-plaster-open"','id="oe-plaster-open" hidden')
   .replace('class="oe-actions"','class="oe-actions" hidden')
   .replace('Guardar no ensaio','Guardar alterações');
 once(current[0],fragment);
 html=resources(html);
 const scripts=['catalog-offers-v1','catalog-offers-draft-v1','catalog-offers-cloud-v1'].map(name=>{
  const code=read('../'+name+'.js');
  if(/<\/script/i.test(code))throw Error('Código incompatível com a página.');
  return '<script>'+code+'</script>';
 });
 once('\n</head>\n<body>', '\n<style>'+read('../catalog-offers-v1.css')+'</style>\n</head>\n<body>');
 once('\n</body></html>', '\n'+scripts.join('\n')+'\n</body></html>');
 return html;
};

// Com a opção desativada o construtor volta a usar o worker original.
module.exports.worker=function worker(source){
 const key=/^const CACHE='(artessencia-backoffice-[0-9]+[.][0-9]+[.][0-9]+)';/m;
 if(!key.test(source))throw Error('Identificador de cache do Backoffice incompatível.');
 return resources(source).replace(key,"const CACHE='$1-ofertas-1';");
};
