const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');const start=html.indexOf('async function reconcilePromoOrderBeforeWriteV1(');const fallback=html.indexOf('async function syncSingleOrderToCloud(');const end=html.indexOf('\nasync function syncOrderBusinessStateV1757(',fallback);const source=html.slice(start<0?fallback:start,end);
const clone=o=>JSON.parse(JSON.stringify(o));
function fixture({lostReservation=false,releasedCancel=false,failRead=false,editDuringRead=false,missingInitial=false}={}){
 const code='NAT26-123456789ABC';const order={id:'AS-TEST',_rid:'fixture-id',source:'manual',clientId:null,status:releasedCancel?'Cancelado':'Pedido',paid:0,subtotal:20,total:18,discountTotal:2,promoCode:code,items:[{code:'CANDLE',qty:2,price:10,cost:3}]};
 if(lostReservation||missingInitial)order.promoReconciliationPending={code,orderId:order._rid,...(missingInitial?{newOrder:true}:{})};else order.campaignPromo={code,campaignId:'fixture-campaign'};
 let canonical=clone(order);delete canonical.promoReconciliationPending;
 if(lostReservation||missingInitial)canonical.campaignPromo={code,campaignId:'fixture-campaign'};
 if(releasedCancel){delete canonical.campaignPromo;delete canonical.promoCode;canonical.discountTotal=0;canonical.total=20;}
 const calls=[],pending=new Set(['fixture-id']),shadows=[],stored=new Map(),meta={dirty:true};
 const ctx={console,Date,Math,JSON,db:{orders:[order],clients:[]},cloudUser:{id:'fixture-user'},navigator:{onLine:true},KEY:'test',REL_DIRTY:'dirty',REL_TABLES:{orders:'orders',clients:'clients'},
 cloudClient:{async rpc(name,args){calls.push('create');assert.equal(name,'artessencia_create_promo_order_v1');assert.equal(args.p_order.total,20);assert.equal(args.p_order.promoReconciliationPending,undefined);return {data:{ok:true,order:clone(canonical)}};},from(){return {select(){return this},eq(){return this},contains(){return this},async limit(){calls.push('number');return {data:[]}},async single(){calls.push('read');if(editDuringRead)order.notes='edit made during read';return failRead?{error:Error('network unavailable')}:missingInitial?{error:{code:'PGRST116',message:'no row'}}:{data:{data:clone(canonical)},error:null};},async upsert(row){calls.push('write');if(releasedCancel||lostReservation)return {error:Error('PROMOTION_LINK_INVALID: stale write')};canonical=clone(row.data);if(canonical.status==='Cancelado'){delete canonical.campaignPromo;delete canonical.promoCode;canonical.discountTotal=0;canonical.total=20;}return {error:null};}};},},
 productionBlockedV1926:()=>false,ensureCloudSession:async()=>ctx.cloudUser,bindOrderRidFromCloud:async()=>{},relUuid:o=>o._rid,
 normText:x=>String(x||'').toLowerCase(),relClone:clone,calcOrder:o=>({total:o.items.reduce((s,l)=>s+l.price*l.qty,0)-(o.discountTotal||0)}),relDate:x=>x||null,relDue:()=>null,
 relOrderFingerprint:o=>JSON.stringify(o),relShadowRememberOrder:o=>shadows.push(clone(o)),relClearOrderPending:o=>pending.delete(o._rid),relOrderPendingSet:()=>pending,
 localStorage:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)},cloudMeta:()=>meta,setCloudMeta:x=>Object.assign(meta,x)};
 vm.createContext(ctx);vm.runInContext(source,ctx);return {ctx,order,calls,pending,canonical,shadows};
}
test('lost reservation response is recovered by reading Cloud before any stale write',async()=>{const f=fixture({lostReservation:true});assert.equal(await f.ctx.syncSingleOrderToCloud(f.order),true);assert.deepEqual(f.calls,['read']);assert.equal(f.order.campaignPromo.code,f.canonical.campaignPromo.code);assert.equal(f.order.total,18);assert.equal(f.order.promoReconciliationPending,undefined);assert.equal(f.pending.size,0);});
test('lost cancellation response adopts restored Cloud total without resurrecting the code',async()=>{const f=fixture({releasedCancel:true});assert.equal(await f.ctx.syncSingleOrderToCloud(f.order),true);assert.deepEqual(f.calls,['read']);assert.equal(f.order.total,20);assert.equal(f.order.discountTotal,0);assert.equal(f.order.campaignPromo,undefined);assert.equal(f.order.promoCode,undefined);});
test('unavailable Cloud preserves unresolved reservation and pending order',async()=>{const f=fixture({lostReservation:true,failRead:true});await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),/network unavailable/);assert.deepEqual(f.calls,['read']);assert.ok(f.order.promoReconciliationPending);assert.equal(f.pending.size,1);});
test('edits made during reconciliation are preserved and require retry',async()=>{const f=fixture({lostReservation:true,editDuringRead:true});await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),/editada durante/);assert.equal(f.order.notes,'edit made during read');assert.ok(f.order.promoReconciliationPending);assert.equal(f.shadows.length,0);});
test('normal promo update confirms returned canonical state after writing',async()=>{const f=fixture();assert.equal(await f.ctx.syncSingleOrderToCloud(f.order),true);assert.deepEqual(f.calls,['write','read']);assert.equal(f.order.total,18);assert.equal(f.pending.size,0);});

test('restart before any Cloud row replays atomic creation instead of writing an unreserved discount',async()=>{const f=fixture({missingInitial:true});assert.equal(await f.ctx.syncSingleOrderToCloud(f.order),true);assert.deepEqual(f.calls,['read','number','create']);assert.equal(f.order.total,18);assert.equal(f.order.promoReconciliationPending,undefined);assert.ok(f.order.campaignPromo);});

function pendingManual(){
 const f=fixture({lostReservation:true});
 Object.assign(f.order.promoReconciliationPending,{newOrder:true,ownerId:f.ctx.cloudUser.id});
 Object.assign(f.order,{client:'Leonor Exemplo',clientId:'A',notes:'Embrulho azul',payment:'MB Way',paid:5,paymentHistory:[{id:'p1',amount:5}]});
 Object.assign(f.canonical,{client:'Leonor Exemplo',clientId:'A',notes:'Embrulho azul',payment:'MB Way',paid:5,paymentHistory:[{id:'p1',amount:5}]});
 f.ctx.db.cash=[{orderId:f.order.id,paymentId:'p1',value:5}];
 f.ctx.bindOrderRidFromCloud=async()=>{f.calls.push('bind');f.order._rid='outro'};
 f.ctx.localStorage.setItem(f.ctx.KEY,JSON.stringify(f.ctx.db));
 return f;
}
test('voucher pendente · o identificador original prevalece sobre o número',async()=>{
 const f=pendingManual();assert(await f.ctx.syncSingleOrderToCloud(f.order));
 assert.deepEqual(f.calls,['read']);assert.equal(f.order._rid,'fixture-id');
 assert.equal(f.order.paymentHistory[0].id,f.ctx.db.cash[0].paymentId);
 assert.equal(f.ctx.db.cash.length,1);assert.equal(f.pending.size,0);
});
test('voucher pendente · o mesmo número e código não autorizam outra ficha ou uma versão antiga',async()=>{
 for(const patch of [{clientId:'B'},{id:'outro'},{_rid:'outra'},{paymentHistory:[{id:'p2',amount:5}]},{paid:0},{notes:'Texto antigo'},{total:8},{items:[{code:'CANDLE',qty:1,price:20,cost:3}]}]){
  const f=pendingManual();Object.assign(f.canonical,patch);
  const local=clone(f.ctx.db);
  await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),{code:'PROMO_ORDER_MISMATCH'});
  assert.deepEqual(clone(f.ctx.db),local);assert.deepEqual(JSON.parse(f.ctx.localStorage.getItem('test')),local);
  assert.equal(f.pending.size,1);assert.equal(f.shadows.length,0);assert.deepEqual(f.calls,['read']);
 }
});
test('voucher pendente · um segundo recebimento local não desaparece com uma resposta antiga',async()=>{
 const f=pendingManual();
 f.order.paid=8;f.order.paymentHistory.push({id:'p2',amount:3});
 f.ctx.db.cash.push({orderId:f.order.id,paymentId:'p2',value:3});
 await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),{code:'PROMO_ORDER_MISMATCH'});
 assert.equal(f.order.paid,8);assert.equal(f.ctx.db.cash.reduce((n,x)=>n+x.value,0),8);assert.equal(f.pending.size,1);
});
test('voucher pendente · a ordem das chaves e uma linha de oferta válida não impedem confirmar',async()=>{
 const f=pendingManual();
 f.canonical.items=[{price:10,cost:3,qty:2,code:'CANDLE'},{code:'MIMO',qty:1,price:0,promoGiftCode:f.canonical.promoCode}];
 assert(await f.ctx.syncSingleOrderToCloud(f.order));assert.equal(f.order.items.length,2);
 assert.equal(f.order.paid,5);assert.equal(f.pending.size,0);
});
test('voucher pendente · sem espaço a cópia e o marcador subsistem até nova leitura',async()=>{
 const f=pendingManual(),store=f.ctx.localStorage,write=store.setItem;
 store.setItem=()=>{throw Object.assign(Error('quota'),{name:'QuotaExceededError'})};
 await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),{name:'QuotaExceededError'});
 assert.equal(f.shadows.length,0);assert.equal(f.pending.size,1);
 assert.deepEqual(JSON.parse(store.getItem('test')).orders[0],clone(f.order));
 assert(f.order.promoReconciliationPending);
 store.setItem=write;assert(await f.ctx.syncSingleOrderToCloud(f.order));
 assert.equal(f.pending.size,0);assert.deepEqual(f.calls,['read','read']);
});
test('voucher pendente · mudar ou retirar o pedido durante a leitura impede repetir a criação',async()=>{
 for(const replace of [false,true]){
  const f=pendingManual();
  const from=f.ctx.cloudClient.from;
  f.ctx.cloudClient.from=()=>({...from(),single:async()=>{
   if(replace)f.ctx.db.orders[0]=clone(f.order);else f.order.notes='Embrulho verde';
   return {error:{code:'PGRST116'}};
  }});
  await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),/editada durante/);
  assert.deepEqual(f.calls,[]);assert.equal(f.pending.size,1);
 }
});
test('voucher pendente · um número ocupado interrompe a retoma mesmo com outro código',async()=>{
 const f=fixture({missingInitial:true});
 const from=f.ctx.cloudClient.from;
 f.ctx.cloudClient.from=()=>({...from(),limit:async()=>({data:[{id:'outro'}]})});
 await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),{code:'PROMO_NUMBER_TAKEN'});
 assert.deepEqual(f.calls,['read']);assert.equal(f.pending.size,1);assert.equal(f.order._rid,'fixture-id');
});
test('voucher pendente · um erro ao conferir o número não é uma autorização para criar',async()=>{
 const f=fixture({missingInitial:true});
 const from=f.ctx.cloudClient.from;
 f.ctx.cloudClient.from=()=>({...from(),limit:async()=>({error:Error('Sem rede')})});
 await assert.rejects(f.ctx.syncSingleOrderToCloud(f.order),/Sem rede/);
 assert.deepEqual(f.calls,['read']);assert.equal(f.pending.size,1);
});
