'use strict';
// Local inspection only: separate origins, no database, no network proxy.
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const CSP="default-src 'self'; connect-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'; frame-src 'none'; frame-ancestors 'none'";
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
function createInspectionServer(packageDir,app){
 if(!['backoffice','catalog'].includes(app))throw Error('Unknown application');
 const manifest=JSON.parse(fs.readFileSync(path.join(packageDir,'manifest.json'),'utf8'));
 if(manifest.kind!=='offline-static-inspection'||manifest.deployable!==false||manifest.networkEnabled!==false||manifest.apiIncluded!==false)throw Error('Unsafe package');
 const root=fs.realpathSync(path.join(packageDir,app));
 return http.createServer({requestTimeout:10000,headersTimeout:5000},(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Security-Policy',CSP);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  function fail(code){res.writeHead(code,{'Content-Type':'text/plain'});res.end('Inspection only');}
  if(!['GET','HEAD'].includes(req.method))return fail(405);
  let name;try{name=decodeURIComponent(String(req.url||'').split('?')[0])}catch{return fail(400)}
  if(name==='/')name='/index.html';
  if(name==='/conta'&&app==='backoffice')name='/index.html';
  if(!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(name)||name.split('/').some(s=>s.startsWith('.')))return fail(404);
  const type=MIME[path.extname(name)];
  if(!type||name==='/runtime-config.json'||name==='/sw.js')return fail(404);
  let file;try{file=fs.realpathSync(path.join(root,name.slice(1)));if(!file.startsWith(root+path.sep)||!fs.statSync(file).isFile())return fail(404)}catch{return fail(404)}
  const data=fs.readFileSync(file);
  res.writeHead(200,{'Content-Type':type,'Content-Length':data.length});
  res.end(req.method==='HEAD'?undefined:data);
 });
}
if(require.main===module){
 try{
  const [dir,app,rawPort]=process.argv.slice(2),port=Number(rawPort);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
  const server=createInspectionServer(dir,app);
  server.listen(port,'127.0.0.1',()=>console.log(app+' inspection server listening locally'));
 }catch(e){console.error(e.message);process.exitCode=1}
}
module.exports={createInspectionServer};
