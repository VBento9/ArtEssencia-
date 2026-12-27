const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');const html=fs.readFileSync('index.html','utf8'),from=html.indexOf('let savingManualOrderV19244=false;'),end=html.indexOf('\nfunction canDeleteOrder(',from);const source=html.slice(html.indexOf("function salePromoContextV1813(){"),html.indexOf("function salePromoContextValidV1813()"))+html.slice(from,end)+html.slice(html.indexOf('function verifyManualPromoReplyV1('),html.indexOf('async function syncSingleOrderToCloud(')),clone=x=>JSON.parse(JSON.stringify(x));
function setup(mode='success'){
 const values={saleClient:{value:'Cliente fictício'},saleContact:{value:'912345678'},saleEmail:{value:''},saleDate:{value:'2026-12-01'},salePaid:{value:'0'},salePayment:{value:'Dinheiro'},saleNotes:{value:''},salePromoCodeV1813:{value:'TEST-123456789ABC'}};
 const store=new Map(),calls=[],promo={code:'TEST-123456789ABC',discount_total:2,_campaign:true};let remote=null;
 const ctx={console,Date,JSON,Math,cart:[{code:'V1',qty:2,price:10,cost:3}],db:{orders:[],clients:[],cash:[]},KEY:'test',REL_DIRTY:'dirty',REL_ORDER_PENDING:'pending',CLOUD_META:'meta',cloudMeta:()=>({}),REL_TABLES:{orders:'orders'},cloudUser:{id:'test-user'},salePromoV1813:promo,
 document:{getElementById:id=>values[id]},$:id=>values[id],validCustomerPhone:()=>true,validCustomerEmail:()=>true,validateSalePromoV1813:async()=>promo,salePromoContextValidV1813:()=>true,saleSubtotalV1813:()=>20,nextManualOrderId:async()=> 'AS-TEST',todayISO:()=> '2026-11-29',uid:()=> 'PAY-TEST',upsertClientFromOrder:()=> 'CLIENT-TEST',ensureLineCostSnapshotV134:l=>l,ensureLineDetailedCostSnapshotV1769:l=>l,
 relUuid:o=>o._rid='05c76413-1afc-4bc8-82ec-000000000101',relMarkOrderPending:()=>{},relClearOrderPending:o=>calls.push({type:'clear',id:o.id}),clearSalePromoV1813:()=>{},operationWarning:message=>calls.push({type:'warning',message}),addOrderPaymentCash:()=>{},setCloudMeta:()=>{},refreshOperationalViewsV1413:()=>{},clearSale:()=>{},go:()=>{},requestAnimationFrame:()=>{},setTimeout:()=>{},toast:m=>calls.push({type:'toast',message:m}),relClone:clone,
 localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},syncSingleOrderToCloud:async o=>calls.push({type:'sync',order:clone(o)}),pushOperationalCloudStateV139:async()=>{},ensureCloudSession:async()=>ctx.cloudUser,cloudLogMsg:()=>{},renderCloudUI:()=>{},cloudErrText:e=>e?.message||String(e),scheduleRelationalSync:()=>{},
 cloudClient:{rpc:async(name,args)=>{const saved=JSON.parse(store.get('test'));calls.push({type:'rpc',name,args:clone(args),saved});if(mode==='reject')return {error:{code:'P0001',message:'CODE_UNAVAILABLE'}};remote={...clone(args.p_order),total:18,discountTotal:2,promoCode:args.p_code,campaignPromo:{code:args.p_code}};if(mode==='lost'||mode==='offline')return {error:{message:'lost response'}};return {data:{ok:true,order:remote,application:{code:args.p_code,total:18,discount:2}}};},from(){calls.push({type:'read'});return {select(){return this},eq(){return this},async single(){return mode==='offline'?{error:Error('offline')}:{data:{data:remote}};}};}}
 };vm.createContext(ctx);vm.runInContext(source,ctx);return {ctx,calls,store};
}
test('manual promotional order persists intent before one atomic RPC and never sends an unreserved discounted row',async()=>{const f=setup();await f.ctx.saveOrder();const first=f.calls.find(c=>c.type==='rpc');assert.equal(first.name,'artessencia_create_promo_order_v1');assert.equal(first.saved.orders[0].promoReconciliationPending.newOrder,true);assert.equal(first.args.p_order.total,20);assert.equal(first.args.p_order.discountTotal,0);assert.equal(first.args.p_order.promoReconciliationPending,undefined);assert.equal(f.calls.findIndex(c=>c.type==='sync')>f.calls.findIndex(c=>c.type==='rpc'),true);assert.equal(f.ctx.db.orders[0].total,18);assert.equal(f.ctx.db.orders[0].promoReconciliationPending,undefined);});
test('a rejected campaign rolls back the new order and leaves the cart intact',async()=>{
 const f=setup('reject');await f.ctx.saveOrder();
 assert.equal(f.calls.filter(c=>c.type==='rpc').length,1);
 assert.equal(f.calls.filter(c=>c.type==='read'||c.type==='sync').length,0);
 assert.equal(f.calls.find(c=>c.type==='clear').id,'AS-TEST');
 assert.equal(f.ctx.db.orders.length,0);
 assert.equal(JSON.parse(f.store.get('test')).orders.length,0);
 assert.equal(f.ctx.cart[0].qty,2);
 assert.match(f.calls.find(c=>c.type==='warning').message,/não foi guardada/);
});
test('lost successful reply recovers canonical code without attempting a second reservation',async()=>{const f=setup('lost');await f.ctx.saveOrder();assert.equal(f.calls.filter(c=>c.type==='rpc').length,1);assert.equal(f.ctx.db.orders[0].campaignPromo.code,'TEST-123456789ABC');assert.equal(f.ctx.db.orders[0].total,18);assert.equal(f.ctx.db.orders[0].promoReconciliationPending,undefined);});
test('connection loss preserves durable new-order intent for an idempotent restart',async()=>{const f=setup('offline');await f.ctx.saveOrder();assert.equal(f.ctx.db.orders[0].promoReconciliationPending.newOrder,true);assert.equal(f.calls.filter(c=>c.type==='sync').length,0);assert.equal(JSON.parse(f.store.get('test')).orders[0].promoReconciliationPending.code,'TEST-123456789ABC');});

test('uma tentativa recusada não deixa fichas independentes duplicadas',async()=>{
 const {ctx,store}=setup('reject');
 const prior={id:'outra',name:'Cliente fictício'};ctx.db.clients=[prior];
 ctx.upsertClientFromOrder=name=>{ctx.db.clients.push({id:'nova',name});return 'nova'};
 for(let i=0;i<2;i++){
  await ctx.saveOrder();
  assert.deepEqual(clone(ctx.db.clients),[prior]);assert.deepEqual(JSON.parse(store.get('test')).clients,[prior]);
  assert.equal(ctx.db.orders.length,0);assert.equal(ctx.cart.length,1);
 }
});
test('a recusa não desfaz uma alteração posterior na ficha da cliente',async()=>{
 const {ctx}=setup('reject');
 ctx.db.clients=[{id:'A',name:'Cliente fictício'}];
 ctx.upsertClientFromOrder=()=>{ctx.db.clients[0].phone='900000000';return 'A'};
 const issue=ctx.cloudClient.rpc;
 ctx.cloudClient.rpc=async(...args)=>{ctx.db.clients[0].phone='900000001';return issue(...args)};
 await ctx.saveOrder();assert.equal(ctx.db.clients[0].phone,'900000001');assert.equal(ctx.db.orders.length,0);
});
test('a resposta do voucher só substitui a intenção depois de gravada no dispositivo',async()=>{
 const {ctx,store,calls}=setup('success');
 const save=ctx.localStorage.setItem;
 ctx.localStorage.setItem=(k,v)=>{
  if(k==='test'&&store.has(k))throw Object.assign(Error('Sem espaço'),{name:'QuotaExceededError'});
  save(k,v);
 };
 await ctx.saveOrder();
 assert(ctx.db.orders[0].promoReconciliationPending?.newOrder);
 assert.deepEqual(clone(ctx.db.orders[0]),JSON.parse(store.get('test')).orders[0]);
 assert(!calls.some(x=>x.type==='sync'||x.type==='clear'));
});
