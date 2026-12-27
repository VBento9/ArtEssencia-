'use strict';
const fs=require('node:fs'),vm=require('node:vm'),test=require('node:test'),assert=require('node:assert/strict');
const {inventory,fifoValuation}=require('../ready-stock.js');
const src=fs.readFileSync(require.resolve('../ready-order-actions-v1.js'),'utf8');
test('O stock reservado não muda a quantidade física nem o custo FIFO',()=>{
 const line={code:'VEL',name:'Vela',qty:1,fulfillment:'ready',readyStockTracked:true};
 const runs=[{kind:'ready_stock',mode:'already',createdAt:'2090-01-02T10:00:00Z',products:[{code:'VEL',qty:2}]}];
 const order={status:'Pronta',items:[line,{...line,fulfillment:'make'}]};
 const stock=inventory(runs,[order]).get('VEL');
 assert.deepEqual([stock.physical,stock.reserved,stock.available],[2,1,1]);
 assert.equal(fifoValuation(runs,[order],'VEL').units,2);
 assert.equal(inventory(runs,[{...order,status:'Cancelado'}]).get('VEL').available,2);
});
test('Uma resposta perdida reutiliza o token, verifica a Caixa e impede conferência dupla',async()=>{
 const order={_rid:'ens',id:'AS-2090-0111',items:[{fulfillment:'ready'}],status:'Pronta',paid:0,payment:'MB Way'};
 const local=new Map(),calls=[];
 const c={unlocked:true,cloudUser:{id:'atelier'},navigator:{onLine:true},localAccountMismatchV1:()=>false,cloudHydrating:false,
  cloudBusy:false,cloudApplying:false,cloudForegroundRunningV19231:false,cloudValidationFailureV19131:'',orderWritesV1:0,
  productSyncBusyV19104:false,productionBlockedV1926:()=>false,operationalLocalPendingV1949:()=>false,
  relOrderPendingSet:()=>new Set(),cloudMeta:()=>({verified:true}),aeStockReadPendingV1:()=>false,
  db:{orders:[order],cash:[]},toast:()=>{},renderOrders:()=>{},orderDialog:{open:false},
  localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},
  crypto:{randomUUID:()=>require('node:crypto').randomUUID()}};
 c.window=c;
 let reply;
 c.cloudClient={auth:{getUser:async()=>({data:{user:c.cloudUser}})},rpc:async(name,args)=>{
  assert.equal(name,'artessencia_ready_action_v1');calls.push(args.p_token);
  const paymentId='PAY-'+args.p_token+'-RES';
  reply={...order,paid:3,paymentHistory:[{id:paymentId}],readyActionsV1:{[args.p_token]:{}}};
  if(calls.length===1)throw Error('rede');
  return {data:{order:reply,reused:true}};
 }};
 c.cloudPullNow=async(force,options)=>{
  assert.equal(force,false);assert.equal(options.verifyStock,true);c.db.orders=[reply];c.db.cash=[{paymentId:reply.paymentHistory[0].id}];return true;
 };
 vm.runInNewContext(src,c);
 const pay=()=>c.readyOrderActionV1(order,'pay',3);
 assert.deepEqual(await Promise.all([pay(),pay()]),[false,false]);assert.equal(calls.length,1);
 assert.ok(await pay());assert.equal(calls.length,2);assert.equal(calls[0],calls[1]);assert.equal(local.size,0);
 c.cloudPullNow=async()=>true;c.db.cash.push(c.db.cash[0]);
 assert.equal(await c.refreshReadyOrdersV1({order:reply}),false);
});
