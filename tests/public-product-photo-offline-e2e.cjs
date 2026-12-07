// End-to-end local file conversion, real Chromium, no network/credentials.
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {plan}=require('../scripts/plan-public-photo-thumbnails.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function chunk(type,data){
 const b=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;
 for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);
 return Buffer.concat([len,b,tail]);
}
function fixture(){
 const w=960,h=720,header=Buffer.alloc(13);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
 const pixels=Buffer.alloc((w*3+1)*h);let state=12345;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  state=(Math.imul(state,1664525)+1013904223)>>>0;
  const noise=(state>>>24)-128,i=y*(w*3+1)+1+x*3;
  pixels[i]=128+45*Math.sin(x/35)+noise*.3;
  pixels[i+1]=125+50*Math.cos(y/45)+noise*.25;
  pixels[i+2]=130+45*Math.sin((x+y)/60)+noise*.2;
 }
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
async function main(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ae-local-e2e-'));
 try{
  const host='thqhyetvxledlgjdtmzp.supabase.co',source_url='https://'+host+'/storage/v1/object/public/artessencia-shop/fixture/products/SYNTHETIC/cover-123.png';
  const original=fixture(),key=hash(source_url),input=path.join(dir,'input'),output=path.join(dir,'output'),planFile=path.join(dir,'plan.json');
  assert.ok(original.length>80*1024&&original.length<8*1024*1024);
  await fs.mkdir(input);await fs.writeFile(path.join(input,key+'.png'),original);
  const batch=plan([{active:true,source_url,size_bytes:original.length}],{projectHost:host});
  await fs.writeFile(planFile,JSON.stringify(batch));
  const command=path.join(__dirname,'../scripts/convert-public-photo-thumbnails.cjs');
  const run=()=>spawnSync(process.execPath,[command,planFile,input,output],{encoding:'utf8',timeout:120000});
  const first=run();assert.equal(first.status,0,first.stderr||first.error?.message);
  const manifest=JSON.parse(await fs.readFile(path.join(output,'unpublished-manifest.json'),'utf8'));
  const r=manifest.results[0],out=await fs.readFile(path.join(output,key+'.webp'));
  assert.equal(manifest.published,false);assert.equal(manifest.readBytes,original.length);
  assert.equal(r.status,'converted');assert.equal(r.source_sha256,hash(original));assert.equal(r.sha256,hash(out));assert.equal(r.bytes,out.length);assert.equal(r.width,480);assert.equal(r.height,360);
  assert.ok(out.length<=80*1024&&out.length<original.length*.75);
  assert.deepEqual(await fs.readFile(path.join(input,key+'.png')),original);
  const second=run();assert.notEqual(second.status,0,'Existing output must never be overwritten');
  assert.equal(hash(await fs.readFile(path.join(output,key+'.webp'))),r.sha256);
  console.log('PASS_AE_LOCAL_BATCH '+JSON.stringify({inputBytes:original.length,thumbnailBytes:out.length,originalPreserved:true,overwriteBlocked:true,published:false}));
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});
