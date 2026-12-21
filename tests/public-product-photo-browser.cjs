// Real browser encoding test. No network, credentials or Supabase objects.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawnSync,spawn}=require('node:child_process');
const source=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const fn=source.match(/async function optimizePublicProductImageV1\(file\)\{[\s\S]*?\n\}\n/)?.[0];
const legacy=source.match(/async function optimizeProductImageV1806\(file\)\{[\s\S]*?\n\}\n/)?.[0];
const thumbnail=source.match(/async function makePublicProductThumbnailV1\(file\)\{[\s\S]*?\n\}\n/)?.[0];
assert.ok(fn&&legacy&&thumbnail);
const chrome=['google-chrome','google-chrome-stable','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);
assert.ok(chrome,'A preinstalled Chromium browser is required; do not install dependencies or use the real catalogue.');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ae-photo-'));
const browserScript=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)};
 const encode=(c,m,q)=>new Promise(resolve=>c.toBlob(resolve,m,q));
 const canvas=document.createElement('canvas');canvas.width=2400;canvas.height=1800;
 const ctx=canvas.getContext('2d'),image=ctx.createImageData(canvas.width,canvas.height);
 let state=12345678;
 for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  const noise=(state>>>24)-128,i=(y*canvas.width+x)*4;
  image.data[i]=140+55*Math.sin(x/90)+noise*0.26;
  image.data[i+1]=125+70*Math.sin(y/110)+noise*0.22;
  image.data[i+2]=120+50*Math.cos((x+y)/100)+noise*0.20;
  image.data[i+3]=255;
 }
 ctx.putImageData(image,0,0);
 const inputBlob=await encode(canvas,'image/jpeg',0.98);
 const input=new File([inputBlob],'synthetic.jpg',{type:'image/jpeg'});
 check(input.size>300*1024,'Fixture must exceed optimization threshold');
 const output=await optimizePublicProductImageV1(input);
 check(output!==input,'Expected smaller derivative');
 check(output.type==='image/webp'||output.type==='image/jpeg','Unexpected MIME');
 check(output.size<input.size*0.85,'Savings below 15%');
 const original=await createImageBitmap(input),result=await createImageBitmap(output);
 check(result.width===1600&&result.height===1200,'Aspect ratio or resolution changed incorrectly');
 const ref=document.createElement('canvas');ref.width=result.width;ref.height=result.height;
 const refCtx=ref.getContext('2d',{willReadFrequently:true});refCtx.drawImage(original,0,0,ref.width,ref.height);
 const a=refCtx.getImageData(0,0,ref.width,ref.height).data;
 refCtx.clearRect(0,0,ref.width,ref.height);refCtx.drawImage(result,0,0);
 const b=refCtx.getImageData(0,0,ref.width,ref.height).data;
 let error=0;for(let i=0;i<a.length;i+=4)for(let j=0;j<3;j++)error+=Math.abs(a[i+j]-b[i+j]);
 const mae=error/(ref.width*ref.height*3);
 check(mae<15,'Synthetic image pixel difference too high: '+mae);
 original.close();result.close();
 const thumb=await makePublicProductThumbnailV1(output);
 check(thumb?.type==='image/webp','Thumbnail must be WebP');
 check(thumb.size<=80*1024&&thumb.size<output.size*.75,'Thumbnail must meet size and gain limits');
 const t=await createImageBitmap(thumb);
 check(t.width===480&&t.height===360,'Thumbnail dimensions incorrect');
 t.close();
 const transparent=document.createElement('canvas');transparent.width=32;transparent.height=32;
 transparent.getContext('2d').fillRect(0,0,16,16);
 const alpha=new File([await encode(transparent,'image/png')],'alpha.png',{type:'image/png'});
 check(await optimizePublicProductImageV1(alpha)===alpha,'PNG transparency path must remain unchanged');
 // Large PNG with transparent half: check actual WebP alpha preservation.
 const pngCanvas=document.createElement('canvas');pngCanvas.width=960;pngCanvas.height=720;
 const pngCtx=pngCanvas.getContext('2d');pngCtx.drawImage(canvas,0,0,960,720);pngCtx.clearRect(0,0,480,720);
 const pngFile=new File([await encode(pngCanvas,'image/png')],'transparent.png',{type:'image/png'});
 check(pngFile.size>80*1024,'PNG fixture too small');
 const pngThumb=await makePublicProductThumbnailV1(pngFile);
 check(pngThumb?.type==='image/webp','Transparent WebP unavailable');
 const pt=await createImageBitmap(pngThumb),checkCanvas=document.createElement('canvas');
 checkCanvas.width=pt.width;checkCanvas.height=pt.height;
 const pc=checkCanvas.getContext('2d');pc.drawImage(pt,0,0);
 check(pc.getImageData(20,20,1,1).data[3]===0,'Transparent pixels lost');
 check(pc.getImageData(pt.width-20,20,1,1).data[3]===255,'Opaque pixels lost');
 pt.close();
 document.body.textContent='PASS_AE_PHOTO '+JSON.stringify({inputBytes:input.size,outputBytes:output.size,mime:output.type,mae:Math.round(mae*100)/100,width:1600,height:1200,thumbnailBytes:thumb.size,thumbnailMime:thumb.type,thumbnailWidth:480,thumbnailHeight:360,transparentThumbnailBytes:pngThumb.size});
};
async function main(){
 const child=spawn(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--disable-default-apps','--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+path.join(dir,'profile'),'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
 let seq=0,buffer='',closed=false;
 const pending=new Map();
 function failAll(error){closed=true;for(const p of pending.values()){clearTimeout(p.timer);p.reject(error)}pending.clear()}
 child.once('error',failAll);child.once('exit',(code)=>failAll(Error('Chromium exited: '+code)));
 child.stdio[3].on('error',failAll);child.stdio[4].on('error',failAll);
 child.stdio[4].setEncoding('utf8');
 child.stdio[4].on('data',chunk=>{
  buffer+=chunk;let end;
  while((end=buffer.indexOf('\0'))>=0){
   const raw=buffer.slice(0,end);buffer=buffer.slice(end+1);
   if(!raw)continue;
   let m;try{m=JSON.parse(raw)}catch(e){failAll(e);return}
   const p=pending.get(m.id);if(!p)continue;
   pending.delete(m.id);clearTimeout(p.timer);
   if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);
  }
 });
 function send(method,params={},sessionId){
  return new Promise((resolve,reject)=>{
   if(closed)return reject(Error('Chromium pipe closed'));
   const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Timeout: '+method))},60000);
   pending.set(id,{resolve,reject,timer});
   child.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0');
  });
 }
 try{
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  // Runtime.awaitPromise waits for actual image decoding and canvas encoding.
  const expression='(async()=>{'+legacy+fn+thumbnail+';document.body.textContent="RUNNING";await ('+browserScript.toString()+')();return document.body.textContent})()';
  const reply=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
  assert.ok(!reply.exceptionDetails,JSON.stringify(reply.exceptionDetails));
  const result=reply.result?.value;
  assert.match(result||'',/^PASS_AE_PHOTO /);
  console.log(result);
 }finally{
  failAll(Error('Browser test finished'));
  child.kill();
  await new Promise(resolve=>{if(child.exitCode!==null||child.signalCode!==null)return resolve();const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},3000);child.once('exit',()=>{clearTimeout(timer);resolve()})});
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
