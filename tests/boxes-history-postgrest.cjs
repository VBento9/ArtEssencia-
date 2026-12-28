'use strict';
// No service URLs or project keys. Only the short-lived database on the CI runner.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createHmac}=require('node:crypto');
const vm=require('node:vm');
const {createClient}=require('@supabase/supabase-js');
const origin='http://127.0.0.1:3101';
const boxes='artessencia_boxes_public_v1',orders='artessencia_v1_orders';
const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
function client(sub){
 const secret=process.env.PGRST_JWT_SECRET;
 assert.ok(secret && secret.length===64,'A fresh signing secret is required');
 const claims={role:sub?'authenticated':'anon',sub,exp:Math.floor(Date.now()/1000)+180};
 const body=encode({alg:'HS256',typ:'JWT'})+'.'+encode(claims);
 const token=body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
 return createClient(origin,'local-fixture',{accessToken:async()=>token,global:{
  fetch:(input,init)=>{
   const url=new URL(input);
   assert.equal(url.origin,origin);
   assert.ok(url.pathname.startsWith('/rest/v1/'));
   url.pathname=url.pathname.slice('/rest/v1'.length);
   return fetch(url,{...init,redirect:'error',signal:init.signal||AbortSignal.timeout(10000)});
  }
 }});
}
const html=readFileSync('index.html','utf8'),js=readFileSync('boxes-atelier-ui-v1.js','utf8');
function section(file,first,last){
 const a=file.indexOf(first),b=file.indexOf(last,a+first.length);
 assert.ok(a>=0&&b>a,first);
 return file.slice(a,b);
}
function declaration(name){
 const match=html.match(new RegExp('^(?:async )?function '+name+'\\([^\\n]*?\\{(?:[^\\n]*\\}$|[\\s\\S]*?^\\})','m'));
 assert.ok(match,name);
 return match[0];
}
const code=new vm.Script([
 section(js,'let publicRows=new Map()', 'window.aeBoxesRenderPublicV1='),
 section(js,'window.aeBoxesShowTabV1=showTab;', " showTab('pdf');"),
 ...['parseLocal','stableStringify','dataFingerprint','relClone','orderNumberConflictV1','requireOrderIdentityV1',
   'requireDistinctOrderRowsV1','requireOrderDetailsV1','bindOrderRidFromCloud','pullOnlineOrders','storedOrderV1',
   'persistOrderConfirmationV1','syncSingleOrderToCloud'].map(declaration),
 section(html,'function relOrderKey(', '// ArtEssencia V1.7.53')
].join('\n'));
function fixture(id,api){
 const storage=new Map(),log=[];
 const w={db:{orders:[],clients:[],themedBoxes:[]},cloudUser:{id},cloudClient:api,log,
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
  KEY:'data',REL_ORDER_PENDING:'pending',REL_ORDER_SHADOW:'shadow',REL_DIRTY:'dirty',REL_TABLES:{orders},
  initCloudClient:()=>w.cloudClient,localAccountMismatchV1:()=>false,cloudApplying:false,
  confirm:()=>true,toast:m=>log.push(m),save:()=>{w.localStorage.setItem(w.KEY,JSON.stringify(w.db));return true},
  $:()=>null,match:()=>null,showTab(){},text:String,AbortController,setTimeout,clearTimeout,
  navigator:{onLine:true},cloudLogMsg:m=>log.push(m),cloudErrText:e=>e.message,
  productionBlockedV1926:()=>false,relDate:d=>d||null,relDue:()=>null,calcOrder:o=>({total:o.total}),
  reconcilePromoOrderBeforeWriteV1:async()=>false,cloudMeta:()=>({}),setCloudMeta(){},
  ensureClientsFromOrders(){},ensureOnlineOrderCostSnapshotV12644(){},todayISO:()=>'2026-01-02',renderAll(){}
 };
 w.window=w;code.runInNewContext(w);
 return w;
}
async function rows(request){
 const {data,error}=await request;
 if(error)throw Error(error.code+' '+error.message);
 return data;
}
async function main(){
 const a=client(owner),b=client(other),anon=client();
 const alice=fixture(owner,a),bob=fixture(other,b);
 const history='artessencia_get_online_orders_v1';
 const denied=await anon.rpc(history,{},{count:'exact'});
 assert.ok(denied.error&&[401,403,404].includes(denied.status));
 for(const [w,ref] of [[alice,'WEB-A'],[bob,'WEB-B']]){
  assert.equal(await w.pullOnlineOrders(),true,w.log.join(' '));
  assert.equal(w.db.orders.length,1);
  assert.equal(w.db.orders[0].id,ref);
 }
 console.log('PASS authenticated order history, exact count, user isolation and anonymous denial');
 const sale=alice.db.orders[0];
 sale.paid=9;alice.relMarkOrderPending(sale);alice.save();
 assert.equal(await alice.syncSingleOrderToCloud(sale),true);
 assert.equal((await rows(a.rpc(history)))[0].data.paid,9);
 assert.equal(alice.relOrderPendingSet().size,0);
 assert.equal((await rows(a.from(orders).delete().eq('id',sale._rid).select('id'))).length,1);
 assert.equal(await alice.pullOnlineOrders(),false);
 assert.equal(alice.db.orders[0].paid,9);
 await assert.rejects(alice.syncSingleOrderToCloud(sale));
 assert.equal((await rows(a.rpc(history))).length,0);
 console.log('PASS payment update and preservation without reinsertion after a second device removes a sale');
 const box=id=>({id,name:'Sample',items:[{code:'DEMO',qty:1}],price:12,capacity:1,active:true,image:'https://demo.invalid/box.jpg'});
 const visible=(api,id)=>rows(api.from(boxes).select('id,visible_catalog,visible_shop').eq('id',id));
 alice.db.themedBoxes=['DEMO-A','DEMO-OLD','DEMO-LOCAL'].map(box);alice.save();
 bob.db.themedBoxes=[box('DEMO-A')];bob.save();
 await alice.aePublishBoxV1('DEMO-A','catalog');
 assert.deepEqual(await visible(anon,'DEMO-A'),[{id:'DEMO-A',visible_catalog:true,visible_shop:false}]);
 assert.equal((await visible(b,'DEMO-A')).length,0);
 await bob.deleteThemedBox('DEMO-A');
 assert.equal(bob.db.themedBoxes.length,1);
 assert.equal((await visible(a,'DEMO-A')).length,1);
 await alice.aePublishBoxV1('DEMO-A','refresh');
 await alice.aePublishBoxV1('DEMO-A','catalog');
 assert.equal((await visible(anon,'DEMO-A')).length,0);
 const previous=alice.db.themedBoxes.find(b=>b.id==='DEMO-OLD');
 previous.items[0].qty=2;previous.capacity=2;alice.save();
 await alice.aePublishBoxV1(previous.id,'catalog');
 assert.deepEqual(await visible(a,previous.id),[{id:previous.id,visible_catalog:true,visible_shop:true}]);
 const published=async()=>rows(a.from(boxes).select('title,description,price,capacity,items,active,image_url,visible_shop').eq('id',previous.id));
 const before=await published();
 assert.equal(before[0].items[0].qty,2);
 previous.name='Unpublished';previous.price=25;previous.items[0].qty=1;alice.save();
 await alice.aePublishBoxV1(previous.id,'catalog');
 assert.deepEqual(await visible(a,previous.id),[{id:previous.id,visible_catalog:false,visible_shop:true}]);
 assert.deepEqual(await published(),before);
 assert.equal((await rows(anon.from(boxes).select('id').eq('id',previous.id).eq('visible_catalog',true))).length,0);
 await alice.deleteThemedBox('DEMO-LOCAL');
 assert.equal(alice.db.themedBoxes.length,3);
 await alice.deleteThemedBox('DEMO-A');
 assert.equal((await visible(a,'DEMO-A')).length,0);
 assert.deepEqual(JSON.parse(alice.localStorage.getItem('data')).themedBoxes.map(x=>x.id),['DEMO-OLD','DEMO-LOCAL']);
 console.log('PASS publish, refresh, withdraw, previous visibility, denied removal, absent draft and confirmed removal');
}
main().catch(error=>{console.error(error);process.exitCode=1});
