const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {File}=require('node:buffer');
const source=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const fn=source.match(/async function optimizePublicProductImageV1\(file\)\{[\s\S]*?\n\}\n/)?.[0];
assert.ok(fn);
function fixture(type='image/jpeg',size=800*1024){return new File([new Uint8Array(size)],'fixture.jpg',{type})}
function harness({width=3200,height=2400,encode=(mime,q)=>new Blob([new Uint8Array(180*1024)],{type:mime}),decodeFail=false}={}){
 let closed=0,decoded=0,delegated=0;const calls=[];const canvas={width:0,height:0,getContext(){return {drawImage(){}}},toBlob(cb,mime,q){calls.push({mime,q});cb(encode(mime,q))}};
 const ctx={File,Date,document:{createElement(){return canvas}},createImageBitmap:async()=>{decoded++;if(decodeFail)throw Error('decode failure');return {width,height,close(){closed++}}},optimizeProductImageV1806:async f=>{delegated++;return f}};
 vm.createContext(ctx);vm.runInContext(fn+';globalThis.optimize=optimizePublicProductImageV1',ctx);
 return {optimize:ctx.optimize,canvas,calls,counts:()=>({closed,decoded,delegated})};
}
test('small JPEG is untouched',async()=>{const h=harness(),f=fixture('image/jpeg',300*1024);assert.equal(await h.optimize(f),f);assert.equal(h.counts().decoded,0)});
test('large JPEG becomes smaller WebP with preserved aspect ratio',async()=>{const h=harness(),f=fixture();const o=await h.optimize(f);assert.equal(o.type,'image/webp');assert.equal(o.name,'fixture.webp');assert.equal(o.size,180*1024);assert.equal(h.canvas.width,1600);assert.equal(h.canvas.height,1200);assert.equal(h.counts().closed,1);assert.equal(f.size,800*1024)});
test('portrait orientation and no upscaling',async()=>{const h=harness({width:600,height:900});await h.optimize(fixture());assert.equal(h.canvas.width,600);assert.equal(h.canvas.height,900);assert.equal(h.counts().closed,1)});
test('unsupported WebP encoder falls back to JPEG',async()=>{const h=harness({encode:(mime)=>new Blob([new Uint8Array(200*1024)],{type:mime==='image/webp'?'image/png':'image/jpeg'})});const o=await h.optimize(fixture());assert.equal(o.type,'image/jpeg');assert.equal(o.name,'fixture.jpg')});
test('insufficient savings preserves input',async()=>{const h=harness({encode:(mime)=>new Blob([new Uint8Array(700*1024)],{type:mime})}),f=fixture();assert.equal(await h.optimize(f),f);assert.equal(h.counts().closed,1)});
test('decoder failure preserves input',async()=>{const h=harness({decodeFail:true}),f=fixture();assert.equal(await h.optimize(f),f)});
test('PNG and existing WebP use original optimizer path',async()=>{const h=harness();for(const type of ['image/png','image/webp','image/gif']){const f=fixture(type);assert.equal(await h.optimize(f),f)}assert.equal(h.counts().delegated,3);assert.equal(h.counts().decoded,0)});
test('only product cover and gallery call new optimizer; stock retains original',()=>{assert.equal((source.match(/await optimizePublicProductImageV1\(file\)/g)||[]).length,2);assert.match(source,/const optimized=await optimizeProductImageV1806\(file\);\s*const ext=.*\n\s*const path=user\.id\+'\/stock\//)});
