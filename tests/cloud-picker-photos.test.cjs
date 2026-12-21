const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const s=require('node:fs').readFileSync('index.html','utf8');
const env={URL,escapeAttr:v=>v.replaceAll('"','&quot;')};
vm.runInNewContext(s.slice(s.indexOf('function productThumbnailForSourceV1'),s.indexOf('async function uploadProductThumbnailV1'))+s.slice(s.indexOf('function pickerPhotoV1'),s.indexOf('function aeCardThumbHtml')),env);
const dir='https://thqhyetvxledlgjdtmzp.supabase.co/storage/v1/object/public/artessencia-shop/test/',original=dir+'cover-1.webp',thumb=dir+'thumb-v1-1.webp';
const product={shopThumbnailV1:{url:thumb,source_url:original}};
test('both pickers request a matching thumbnail lazily and preserve the cover on failure',()=>{
 assert.equal(s.split('pickerPhotoV1(p,img)').length,3);
 const html=env.pickerPhotoV1(product,original);
 assert.ok(html.includes('loading="lazy"')&&html.includes('src="'+thumb+'"')&&html.includes('onerror="aeCardThumbFallback(this)"'));
 const img={dataset:{aeOriginal:original},getAttribute:()=>thumb,removeAttribute(){}};
 env.aeCardThumbFallback(img);assert.equal(img.src,original);assert.equal(img.dataset.aeOriginal,undefined);
});
test('stale preview cannot replace a changed original or PDF source',()=>{
 const next=dir+'cover-2.webp',html=env.pickerPhotoV1(product,next);
 assert.ok(html.includes('src="'+next+'"')&&!html.includes(thumb));
 assert.ok(s.includes('const src=visualProductImageV192(p)'));
});
