'use strict';
// Portable HTTP foundation. Isolated only; no external handlers are loaded.
const http=require('node:http');
const {readPortableConfig}=require('./config.cjs');
const RETIRED=Object.freeze({
 '/api/delivery-estimates':{ok:false,error:'delivery_estimates_retired'},
 '/api/intelligence-worker':{status:'retired'},
 '/api/digital-insights-ai':{ok:false,error:'Serviço de IA descontinuado. Utiliza o assistente externo para preparar conteúdo.'},
 '/api/product-description-ai':{ok:false,error:'Serviço de IA descontinuado. Utiliza o assistente externo para preparar conteúdo.'},
 '/api/social-ai':{ok:false,error:'Serviço de IA descontinuado. Utiliza o assistente externo para preparar conteúdo.'}
});
const DISABLED=new Set(['/api/email-sync','/api/social-meta-status','/api/social-meta-publish']);
function reply(res,status,data){
 const body=JSON.stringify(data);
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
 res.end(body);
}
function createServer(env){
 const config=readPortableConfig(env);
 return http.createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},(req,res)=>{
  // No request payload or token is processed in this stage.
  const route=String(req.url||'').split('?')[0];
  if(route==='/healthz'){
   if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(res,405,{ok:false,error:'method_not_allowed'})}
   return reply(res,200,{ok:true,environment:config.mode,service:'artessencia-portable-api',ready:false,externalServices:'disabled'});
  }
  if(Object.hasOwn(RETIRED,route))return reply(res,410,RETIRED[route]);
  if(DISABLED.has(route))return reply(res,503,{ok:false,error:'ISOLATED_PREVIEW_EXTERNAL_SERVICE_DISABLED'});
  return reply(res,404,{ok:false,error:'not_found'});
 });
}
if(require.main===module){
 try{
  const server=createServer(process.env);
  const port=Number(process.env.AE_PORT||8787);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
  server.on('error',()=>{console.error('Portable server failed to start');process.exitCode=1});
  server.listen(port,'127.0.0.1',()=>console.log('Portable isolated API listening locally; external services disabled'));
 }catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={createServer};
