const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const start=html.indexOf('function saleSubtotalV1813(){');
const end=html.indexOf('function launchLocalDateV1813',start);
assert.ok(start>=0&&end>start,'production functions found');
function setup(){
 const fields=Object.fromEntries(['saleClient','saleContact','saleEmail','salePromoCodeV1813','salePromoDiscountV1813','saleFinalTotalV1813','salePromoStatusV1813','launchEnabledV1813'].map(k=>[k,{value:'',textContent:''}]));
 Object.assign(fields.saleClient,{value:'Cliente fictício'});
 fields.saleContact.value='910000000'; fields.salePromoCodeV1813.value='TESTE';fields.launchEnabledV1813.value='1';
 const buttons=[{disabled:false},{disabled:false},{disabled:false}];
 const calls=[],messages=[],cart=[{code:'TESTE-P',qty:2,price:15}];
 const c=vm.createContext({cart,salePromoV1813:null,document:{getElementById:id=>fields[id],querySelectorAll:()=>buttons},navigator:{onLine:true},cloudUser:{id:'test'},confirm:()=>true,euro:n=>n.toFixed(2),saleUpdateCartShortcutV19166:()=>{},toast:x=>messages.push(x),operationWarning:x=>messages.push(x),initCloudClient:()=>({rpc:(name,args)=>{calls.push({name,args});return Promise.resolve(name==='store_validate_promo_code_v1'?{data:{ok:true,code:'TESTE',discount_total:5}}:{data:{ok:true,enabled:false,exists:true,changed:true}})}})});
 vm.runInContext(html.slice(start,end),c);
 return {c,fields,buttons,calls,messages,cart};
}
test('remove only voucher and restore total, preserve customer and cart',async()=>{
 const {c,fields,cart,calls}=setup();
 await c.validateSalePromoV1813();assert.equal(c.saleFinalTotalV1813(),25);
 c.clearSalePromoV1813(true,'Código retirado desta encomenda.');
 assert.equal(c.saleFinalTotalV1813(),30);assert.equal(fields.salePromoCodeV1813.value,'');
 assert.equal(fields.saleClient.value,'Cliente fictício');assert.equal(cart.length,1);assert.equal(calls.length,1);
});
test('late voucher validation cannot restore removed discount',async()=>{
 const {c,fields}=setup();let resolve;
 c.initCloudClient=()=>({rpc:()=>new Promise(r=>resolve=r)});
 const pending=c.validateSalePromoV1813();
 c.clearSalePromoV1813();resolve({data:{ok:true,code:'TESTE',discount_total:5}});
 assert.equal(await pending,null);assert.equal(c.saleFinalTotalV1813(),30);assert.equal(fields.salePromoCodeV1813.value,'');
});
test('changed order context rejects late validation',async()=>{
 const {c,cart}=setup();let resolve;
 c.initCloudClient=()=>({rpc:()=>new Promise(r=>resolve=r)});
 const pending=c.validateSalePromoV1813();cart[0].qty=3;
 resolve({data:{ok:true,discount_total:5}});
 assert.equal(await pending,null);assert.equal(c.saleFinalTotalV1813(),45);
});
test('global disable preserves validated voucher and draft',async()=>{
 const {c,fields,calls,buttons}=setup();await c.validateSalePromoV1813();
 await c.disableLaunchCampaignV20261206();
 assert.equal(calls[1].name,'artessencia_catalog_launch_disable_admin_v1');
 assert.equal(fields.launchEnabledV1813.value,'0');assert.equal(fields.salePromoCodeV1813.value,'TESTE');
 assert.equal(c.saleFinalTotalV1813(),25);assert.ok(buttons.every(b=>!b.disabled));
});
test('cancel confirmation and offline do not call global RPC',async()=>{
 const {c,calls,fields}=setup();c.confirm=()=>false;await c.disableLaunchCampaignV20261206();
 c.confirm=()=>true;c.navigator.onLine=false;await c.disableLaunchCampaignV20261206();
 assert.equal(calls.length,0);assert.equal(fields.launchEnabledV1813.value,'1');
});
test('RPC error does not report inactive or leave disabled buttons',async()=>{
 const {c,fields,buttons,messages}=setup();c.initCloudClient=()=>({rpc:async()=>({error:{message:'not authorized'}})});
 await c.disableLaunchCampaignV20261206();assert.equal(fields.launchEnabledV1813.value,'1');assert.ok(buttons.every(b=>!b.disabled));assert.match(messages.at(-1),/Não foi possível/);
});
test('duplicate global request is blocked while pending',async()=>{
 const {c,buttons}=setup();let resolve,count=0;
 c.initCloudClient=()=>({rpc:()=>{count++;return new Promise(r=>resolve=r)}});
 const pending=c.disableLaunchCampaignV20261206();assert.ok(buttons.every(b=>b.disabled));
 await c.disableLaunchCampaignV20261206();assert.equal(count,1);
 resolve({data:{ok:true,enabled:false,exists:true,changed:false}});await pending;
 assert.ok(buttons.every(b=>!b.disabled));
});
test('both actions exposed independently in order UI and global control in three places',()=>{
 assert.match(html,/onclick="clearSalePromoV1813\(true,'Código retirado desta encomenda\.'\)"/);
 assert.equal((html.match(/data-launch-disable-v20261206 onclick=/g)||[]).length,3);
});
