const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const code=source.slice(source.indexOf('async function makePublicProductThumbnailV1('),source.indexOf('async function uploadProductShopImage()'));
assert.ok(code.includes('async function finalizePendingProductImageV1806'));
const base='https://thqhyetvxledlgjdtmzp.supabase.co/storage/v1/object/public/artessencia-shop/';
const path='fixture-owner/products/TEST/cover-123.jpg',thumb=path.replace('cover-123.jpg','thumb-v1-123.webp');
const input={type:'image/jpeg',size:400*1024};
function fixture({encode=()=>new Blob([new Uint8Array(40000)],{type:'image/webp'}),uploadError=false,invalidUrl=false,decodeError=false}={}){
 const calls={upload:[],remove:[],quality:[],closed:0};const canvas={width:0,height:0,getContext:()=>({drawImage(){}}),toBlob(cb,m,q){calls.quality.push(q);cb(encode(q,m))}};
 const bucket={async upload(p,b,o){calls.upload.push({p,b,o});return {error:uploadError?Error('offline'):null}},getPublicUrl(p){return {data:{publicUrl:invalidUrl?'https://example.invalid/'+p:base+p}}},async remove(paths){calls.remove.push(Array.from(paths));return {error:null}}};
 const client={storage:{from(name){assert.equal(name,'artessencia-shop');return bucket}}};
 const ctx={URL,Blob,createImageBitmap:async()=>{if(decodeError)throw Error('decode');return {width:1600,height:1200,close(){calls.closed++}}},document:{createElement:()=>canvas},cloudLogMsg(){},cloudErrText:e=>String(e),initCloudClient:()=>client,cloudUser:{id:'fixture-owner'}};
 vm.createContext(ctx);vm.runInContext(code+';globalThis.hooks={makePublicProductThumbnailV1,productThumbnailForSourceV1,uploadProductThumbnailV1,finalizePendingProductImageV1806,setPending:p=>pendingProductImageV1806=p}',ctx);
 return {...ctx.hooks,calls,canvas,client};
}
test('generates WebP at 480 x 360, 80 KiB limit, releases bitmap',async()=>{const h=fixture();const b=await h.makePublicProductThumbnailV1(input);assert.equal(b.type,'image/webp');assert.equal(b.size,40000);assert.equal(h.canvas.width,480);assert.equal(h.canvas.height,360);assert.equal(h.calls.closed,1)});
test('small files and failed decoding need no derivative',async()=>{const h=fixture({decodeError:true});assert.equal(await h.makePublicProductThumbnailV1({...input,size:80000}),null);assert.equal(await h.makePublicProductThumbnailV1(input),null)});
test('quality retry and rejection of oversized or wrong-format images',async()=>{let h=fixture({encode:q=>new Blob([new Uint8Array(q>.8?90000:50000)],{type:'image/webp'})});assert.equal((await h.makePublicProductThumbnailV1(input)).size,50000);assert.deepEqual(h.calls.quality,[.82,.74]);for(const encode of [()=>new Blob([new Uint8Array(90000)],{type:'image/webp'}),()=>new Blob([new Uint8Array(40000)],{type:'image/png'})]){h=fixture({encode});assert.equal(await h.makePublicProductThumbnailV1(input),null);assert.equal(h.calls.closed,1)}});
test('source binding rejects stale and cross-directory thumbnails',()=>{const h=fixture(),url=base+path;assert.equal(h.productThumbnailForSourceV1({source_url:url,url:base+thumb},url).url,base+thumb);for(const item of [{source_url:url+'old',url:base+thumb},{source_url:url,url:base+thumb.replace('/TEST/','/OTHER/')},{source_url:url,url:'https://example.invalid/'+thumb}])assert.equal(h.productThumbnailForSourceV1(item,url),null)});
test('upload only derivative, no overwrite and valid public reference',async()=>{const h=fixture();const result=await h.uploadProductThumbnailV1(h.client,input,path,base+path);assert.equal(result.path,thumb);assert.equal(result.item.source_url,base+path);assert.equal(h.calls.upload[0].o.upsert,false);assert.equal(h.calls.upload[0].o.contentType,'image/webp')});
test('optional upload failure does not delete source; invalid URL cleans only newly uploaded derivative',async()=>{let h=fixture({uploadError:true});assert.equal(await h.uploadProductThumbnailV1(h.client,input,path,base+path),null);assert.deepEqual(h.calls.remove,[]);h=fixture({invalidUrl:true});assert.equal(await h.uploadProductThumbnailV1(h.client,input,path,base+path),null);assert.deepEqual(h.calls.remove,[[thumb]])});
test('cancel removes only temporary cover and thumbnail; commit retains new pair',async()=>{const old=path.replace('123','111');let h=fixture();h.setPending({oldPath:old,newPath:path,thumbnail:{path:thumb}});await h.finalizePendingProductImageV1806(false);assert.deepEqual(h.calls.remove,[[path,thumb]]);h=fixture();h.setPending({oldPath:old,newPath:path,thumbnail:{path:thumb}});await h.finalizePendingProductImageV1806(true);assert.deepEqual(h.calls.remove,[[old]])});
test('editor and public payload bind metadata to current cover, retain matching remote metadata',()=>{assert.match(source,/obj\.shopThumbnailV1=productThumbnailForSourceV1\([^;\n]+obj\.shopImageUrl\)/);assert.match(source,/productThumbnailForSourceV1\(remotePersonalizationV1820\.public_info\?\.thumbnail_v1,p\.shopImageUrl\)/);assert.match(source,/if\(thumbnailV1\)publicInfoV1809\.thumbnail_v1=thumbnailV1/)});
