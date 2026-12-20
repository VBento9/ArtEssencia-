'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync('index.html','utf8');
function section(a,b){const start=html.indexOf(a),end=html.indexOf(b,start);assert.ok(start>=0&&end>start);return html.slice(start,end)}
function fixture(mode){
 const code='TEST-ABCDEF012345',cart=[{qty:3,price:8.2,code:'A'},{qty:1,price:6,code:'B'}];
 const fields={};for(const [id,value] of Object.entries({saleClient:'Demo',saleContact:'000000000',salePaid:'0',saleEmail:'',salePromoCodeV1813:code,saleDate:'2027-01-03',salePayment:'Dinheiro',saleNotes:''}))fields[id]={value};
 const db={orders:[],cash:[]},noop=()=>{},msgs=[],calls=[],storage=new Map();
 let confirmed;
 const cloudClient={
   from(table){return {select(){return this},eq(){return this},maybeSingle:async()=>({data:{state:'generated',expires:'2030-01-01',prize:{kind:'voucher',value:500,label:'Demo'}}}),single:async()=>table==='orders'?{data:mode==='lost'?{data:confirmed}:null}:{data:{data:{state:'active',start:'2025-01-01',minimumCents:3000}}}}},
   async rpc(name,{p_code,p_order}){
    calls.push(name);assert.equal(name,'artessencia_create_promo_order_v1');assert.equal(p_code,code);
    assert.equal(p_order.total,30.60);assert.equal(p_order.discountTotal,0);
    if(mode==='reject')return {error:{code:'P0001',message:'CUSTOMER_LIMIT'}};
    confirmed={...p_order,discountTotal:5,total:25.60,promoCode:code,campaignPromo:{code}};
    if(mode==='lost'||mode==='unknown')throw Error('offline');
    return {data:{ok:true,order:confirmed,application:{code,discount:5,total:25.6}}};
   }
 };
 const ctx={cart,db,document:{getElementById:id=>fields[id]},$:id=>fields[id],validCustomerPhone:()=>true,operationWarning:m=>msgs.push(m),toast:m=>msgs.push(m),salePromoV1813:null,renderSalePromoV1813:noop,clearSalePromoV1813:noop,
  cloudUser:{id:'demo'},cloudClient,initCloudClient:()=>cloudClient,navigator:{onLine:true},todayISO:()=> '2026-12-01',AEPromoCore:{discount:()=>500},validateSalePromoV1813:noop,
  nextManualOrderId:async()=> 'DEMO',upsertClientFromOrder:()=> 'C',uid:()=> 'P',ensureLineDetailedCostSnapshotV1769:x=>x,ensureLineCostSnapshotV134:x=>x,relUuid:o=>o._rid='R',relMarkOrderPending:noop,relClearOrderPending:noop,
  addOrderPaymentCash:(o,p)=>db.cash.push({orderId:o.id,paymentId:p.id}),KEY:'db',REL_DIRTY:'dirty',REL_ORDER_PENDING:'pending',CLOUD_META:'meta',cloudMeta:()=>({}),localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},setCloudMeta:noop,refreshOperationalViewsV1413:noop,clearSale:()=>fields.salePromoCodeV1813.value='',go:noop,requestAnimationFrame:noop,setTimeout:noop,relClone:structuredClone,syncSingleOrderToCloud:async()=>calls.push('sync'),pushOperationalCloudStateV139:noop,renderCloudUI:noop,cloudLogMsg:noop,cloudErrText:String,euro:String,scheduleRelationalSync:noop,REL_TABLES:{orders:'orders'}};
 ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(section('function saleSubtotalV1813(){','function saleFinalTotalV1813')+section('let savingManualOrderV19244','function canDeleteOrder(')+section('function verifyManualPromoReplyV1(','async function syncSingleOrderToCloud('),ctx);
 vm.runInContext(fs.readFileSync('promotions/order-integration.js','utf8'),ctx);
 return {ctx,db,fields,msgs,calls,storage,code};
}
test('validate, save with zero paid, duplicate tap, reopen from storage',async()=>{
 const {ctx,db,storage,calls,code}=fixture('ok');
 await ctx.validateSalePromoV1813();await Promise.all([ctx.saveOrder(),ctx.saveOrder()]);
 assert.deepEqual(calls,['artessencia_create_promo_order_v1','sync']);
 const o=JSON.parse(storage.get('db')).orders[0];
 assert.equal(o.campaignPromo.code,code);assert.equal(o.discountTotal,5);assert.equal(o.total,25.6);assert.equal(o.paid,0);assert.equal(db.cash.length,0);
});
test('refusal preserves cart and code, no order, payment or full-price retry',async()=>{
 const {ctx,db,fields,calls,code,storage}=fixture('reject');fields.salePaid.value='4';
 await ctx.saveOrder();assert.equal(fields.salePromoCodeV1813.value,code);assert.equal(ctx.cart.length,2);
 assert.equal(db.orders.length,0);assert.equal(db.cash.length,0);assert.equal(JSON.parse(storage.get('db')).orders.length,0);assert.equal(calls.length,1);
});
for(const mode of ['lost','unknown'])test('lost reply: '+mode,async()=>{
 const {ctx,storage,code,calls}=fixture(mode);await ctx.saveOrder();
 const o=JSON.parse(storage.get('db')).orders[0];assert.equal(o.total,25.6);assert.equal(calls.length,1);
 assert.equal((mode==='lost'?o.campaignPromo:o.promoReconciliationPending).code,code);
});
test('a later sync failure preserves the confirmed discount and one payment',async()=>{
 const {ctx,fields,db,code,storage}=fixture('ok');fields.salePaid.value='7';
 ctx.syncSingleOrderToCloud=async()=>{throw Error('offline')};await ctx.saveOrder();
 const o=JSON.parse(storage.get('db')).orders[0];assert.equal(o.campaignPromo.code,code);assert.equal(o.total,25.6);assert.equal(db.cash.length,1);
});
test('a changed basket during validation does not save at full price',async()=>{
 const {ctx,db,calls}=fixture('ok');const work=ctx.saveOrder();ctx.cart[0].qty++;await work;
 assert.equal(db.orders.length,0);assert.equal(calls.length,0);
});

test('campaign order keeps exact cents on the relational write after reservation',()=>{
 const calc=vm.runInNewContext(section('function calcOrder(o){','function saleProductFilterOptionsV1754')+';calcOrder',{knownLineCostV20261202:()=>true});
 for(const [price,discount,total] of [[9.2,2.76,24.84],[10.2,5,25.6],[9.2,27.6,0]]){
  const order={items:[{qty:3,price,cost:4}],campaignPromo:{code:'TEST'},discountTotal:discount,total};
  assert.equal(calc(JSON.parse(JSON.stringify(order))).total,total);
  assert.equal(calc({...order,total:99}).total,total);
 }
});
test('sem espaço, repõe cliente e pendências e só usa o voucher quando consegue guardar',async()=>{
 const {ctx,db,fields,storage,calls,code}=fixture('ok');
 fields.salePaid.value='5';
 db.clients=[{id:'C',name:'Demo'}];
 ctx.upsertClientFromOrder=()=>{db.clients[0].phone='900000000';return 'C'};
 storage.set('pending','antiga');storage.set('meta','{}');
 ctx.relMarkOrderPending=(o,strict)=>{assert.equal(strict,true);storage.set('pending','nova')};
 const set=ctx.localStorage.setItem;
 ctx.localStorage.setItem=(k,v)=>{if(k==='db')throw Error('Sem espaço');set(k,v)};
 await ctx.saveOrder();
 assert.deepEqual(db.clients,[{id:'C',name:'Demo'}]);
 assert.equal(storage.get('pending'),'antiga');assert.equal(storage.get('meta'),'{}');assert.equal(storage.has('dirty'),false);
 assert.equal(ctx.cart.length,2);assert.equal(fields.salePromoCodeV1813.value,code);
 assert.deepEqual(calls,[]);assert.equal(db.orders.length,0);assert.equal(db.cash.length,0);
 ctx.localStorage.setItem=set;
 await Promise.all([ctx.saveOrder(),ctx.saveOrder()]);
 assert.deepEqual(calls,['artessencia_create_promo_order_v1','sync']);
 assert.equal(db.orders.length,1);assert.equal(db.orders[0].paid,5);assert.equal(db.cash.length,1);
});
test('mudar de conta enquanto se obtém o número impede a gravação e a reserva do voucher',async()=>{
 const {ctx,db,fields,storage,calls,code}=fixture('ok');
 ctx.nextManualOrderId=async()=>{ctx.cloudUser={id:'B'};return 'DEMO'};
 await ctx.saveOrder();
 assert.deepEqual(calls,[]);assert.equal(db.orders.length,0);assert.equal(db.cash.length,0);
 assert.equal(storage.has('db'),false);assert.equal(fields.salePromoCodeV1813.value,code);
});
