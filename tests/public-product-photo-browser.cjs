// Real browser encoding test. No network, credentials or Supabase objects.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const source=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const fn=source.match(/async function optimizePublicProductImageV1\(file\)\{[\s\S]*?\n\}\n/)?.[0];
assert.ok(fn);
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
 const png=await encode(canvas,'image/png');
 const transparent=document.createElement('canvas');transparent.width=32;transparent.height=32;
 transparent.getContext('2d').fillRect(0,0,16,16);
 const alpha=new File([await encode(transparent,'image/png')],'alpha.png',{type:'image/png'});
 check(await optimizePublicProductImageV1(alpha)===alpha,'PNG transparency path must remain unchanged');
 document.body.textContent='PASS_AE_PHOTO '+JSON.stringify({inputBytes:input.size,outputBytes:output.size,mime:output.type,mae:Math.round(mae*100)/100,width:1600,height:1200});
};
try{
 // Stub legacy optimizer only for the unchanged PNG delegation path.
 fs.writeFileSync(path.join(dir,'test.html'),'<!doctype html><meta charset="utf-8"><body>RUNNING<script>async function optimizeProductImageV1806(f){return f;}'+fn+'('+browserScript.toString()+')().catch(e=>{document.body.textContent="FAIL_AE_PHOTO "+e.message});</script>');
 const run=spawnSync(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--disable-extensions','--no-first-run','--disable-default-apps','--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+path.join(dir,'profile'),'--virtual-time-budget=30000','--dump-dom','file://'+path.join(dir,'test.html')],{encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});
 assert.equal(run.status,0,run.stderr?.slice(-1500));const body=run.stdout.match(/<body>(PASS_AE_PHOTO [^<]+)<\/body>/);
 assert.ok(body,run.stdout?.slice(0,1000));console.log(body[1]);
}finally{fs.rmSync(dir,{recursive:true,force:true})}
