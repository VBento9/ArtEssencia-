'use strict';
const fs=require('node:fs'),vm=require('node:vm'),test=require('node:test'),assert=require('node:assert/strict');
const {inventory,fifoValuation}=require('../ready-stock.js');
const aeDailyCashV1=require('../daily-cash-v1.js');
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
 const c={aeDailyCashV1,unlocked:true,cloudUser:{id:'atelier'},navigator:{onLine:true},localAccountMismatchV1:()=>false,cloudHydrating:false,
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
  reply={...order,paid:3,paymentHistory:[{id:paymentId,amount:3,method:'MB Way',type:'payment',date:'2027-06-30T23:15:00Z',localDate:'2027-07-01'}],readyActionsV1:{[args.p_token]:{}}};
  if(calls.length===1)throw Error('rede');
  return {data:{order:reply,reused:true}};
 }};
 c.cloudPullNow=async(force,options)=>{
  assert.equal(force,false);assert.equal(options.verifyStock,true);c.db.orders=[reply];c.db.cash=[{id:'CASH-'+reply.paymentHistory[0].id,
   paymentId:reply.paymentHistory[0].id,orderId:reply.id,value:3,method:'MB Way',type:'Entrada',source:'order_payment',date:'2027-07-01'}];return options.verifyReservationCash(c.db.cash);
 };
 vm.runInNewContext(src,c);
 const pay=()=>c.readyOrderActionV1(order,'pay',3);
 assert.deepEqual(await Promise.all([pay(),pay()]),[false,false]);assert.equal(calls.length,1);
 assert.ok(await pay());assert.equal(calls.length,2);assert.equal(calls[0],calls[1]);assert.equal(local.size,0);
 c.cloudPullNow=async()=>true;c.db.cash.push(c.db.cash[0]);
 assert.equal(await c.refreshReadyOrdersV1({order:reply}),false);
});

function reservationFixture(){
 const payments=[
  {id:'PAY-001-RES',date:'2027-06-30T23:15:00+00:00',localDate:'2027-07-01',amount:3.01,method:'MB Way',type:'payment'},
  {id:'PAY-002-RES',date:'2027-06-30T23:30:00Z',localDate:'2027-07-01',amount:-0.11,method:'MB Way',type:'correction'},
  {id:'PAY-003-RES',date:'2027-07-01T10:00:00Z',localDate:'2027-07-01',amount:0.03,method:'Dinheiro',type:'correction'}
 ];
 const order={_rid:'ens',id:'AS-2027-0111',source:'ready_order',items:[{fulfillment:'ready'}],status:'Pronta',paid:2.93,paymentHistory:payments};
 const cash=payments.map(p=>({id:'CASH-'+p.id,orderId:order.id,paymentId:p.id,desc:'Pagamento encomenda '+order.id,
  method:p.method,date:p.localDate,type:p.amount<0?'Saída':'Entrada',value:Math.abs(p.amount),
  source:p.type==='payment'?'order_payment':'order_payment_correction'}));
 const c={aeDailyCashV1,unlocked:true,cloudUser:{id:'atelier'},cloudClient:{},navigator:{onLine:true},localAccountMismatchV1:()=>false,
  cloudHydrating:false,cloudBusy:false,cloudApplying:false,cloudForegroundRunningV19231:false,cloudValidationFailureV19131:'',
  orderWritesV1:0,productSyncBusyV19104:false,productionBlockedV1926:()=>false,operationalLocalPendingV1949:()=>false,
  relOrderPendingSet:()=>new Set(),cloudMeta:()=>({verified:true}),aeStockReadPendingV1:()=>false,uid:()=> 'ficticio',
  db:{orders:[structuredClone(order)],cash:structuredClone(cash)},renderOrders(){},cloudPullNow:async(force,options)=>options.verifyReservationCash?.(cash)??true};
 c.window=c;
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 vm.runInNewContext(html.slice(html.indexOf('function productionLisbonTodayV1('),html.indexOf('function validProductionActualDateV1(')),c);
 vm.runInNewContext(html.slice(html.indexOf('function directSaleCashRecordV19190('),html.indexOf('function addQuotePaymentCash(')),c);
 vm.runInNewContext(src,c);
 return {c,order,cash,review:()=>c.refreshReadyOrdersV1({order})};
}

test('Reservas · reconstituir o pagamento e as correções mantém o dia de Lisboa e as referências da Caixa',async()=>{
 const {c,cash,review}=reservationFixture();
 c.db.cash=[];
 // O arranque pode reconstruir o histórico antes de os scripts adiados estarem disponíveis.
 delete c.aeDailyCashV1;
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),3);
 assert.deepEqual(JSON.parse(JSON.stringify(c.db.cash)),cash);
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
 c.aeDailyCashV1=aeDailyCashV1;
 assert.equal(aeDailyCashV1.summary(c.db.cash,'2027-07-01',true).net,293);
 assert.equal(aeDailyCashV1.summary(c.db.cash,'2027-06-30',true).net,0);
 assert.equal(await review(),true);
});
test('Reservas · uma referência já usada com outra origem não gera um movimento adicional',async()=>{
 const {c,review}=reservationFixture();
 c.db.cash[0].source='order_payment_correction';
 const before=JSON.stringify(c.db);
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
 assert.equal(JSON.stringify(c.db),before);
 assert.equal(await review(),false);
});
test('Reservas · a referência por si só não confirma o valor, o sentido, a data, a encomenda ou o meio de pagamento',async()=>{
 const {c,cash,review}=reservationFixture();
 assert.equal(await review(),true);
 for(const change of [{value:9},{value:3.011},{value:null},{type:'Saída'},{orderId:'AS-2027-0112'},
  {method:'Dinheiro'},{date:'2027-06-30'},{date:'2027-06-31'},{source:'order_payment_correction'}]){
  c.db.cash[0]={...cash[0],...change};
  const before=JSON.stringify(c.db);
  assert.equal(await review(),false,JSON.stringify(change));
  assert.equal(JSON.stringify(c.db),before);
 }
 c.db.cash[0]={...cash[0],value:'3,01'};
 assert.equal(await review(),false);
 c.db.cash[0]={...cash[0],value:'3.01'};
 assert.equal(await review(),true);
 c.db.cash[1].type='Entrada';
 assert.equal(await review(),false);
});
test('Reservas · um histórico local diferente não confirma o pagamento mesmo com o total certo',async()=>{
 const {c,order,review}=reservationFixture();
 for(const history of [[],[...order.paymentHistory,order.paymentHistory[0]],order.paymentHistory.map(p=>({...p,amount:1}))]){
  c.db.orders[0].paymentHistory=history;
  assert.equal(await review(),false);
 }
});
test('Reservas · um instante antigo com fuso recupera o dia de Lisboa sem depender do fuso do dispositivo',async()=>{
 const {c,order,review}=reservationFixture();
 c.db.cash=[];
 for(const o of [order,c.db.orders[0]])for(const p of o.paymentHistory)delete p.localDate;
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),3);
 assert.deepEqual(c.db.cash.map(x=>x.date),['2027-07-01','2027-07-01','2027-07-01']);
 assert.equal(await review(),true);
});
test('Reservas · uma data local impossível não passa a outra data nem justifica uma nova entrada',async()=>{
 const {c,order,review}=reservationFixture();
 c.db.cash.shift();
 for(const o of [order,c.db.orders[0]])o.paymentHistory[0].localDate='2027-06-31';
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
 assert.equal(c.db.cash.length,2);
 assert.equal(await review(),false);
});
test('Reservas · instantes antigos inválidos ou ambíguos não criam nem confirmam movimentos',async()=>{
 for(const stamp of ['2027-06-31T12:15:00Z','2027-07-01T00:15:00','2027-07-01T00:15:00+16:00']){
  const {c,order,review}=reservationFixture();
  for(const item of [order,c.db.orders[0]]){
   const p=item.paymentHistory[0];delete p.localDate;p.date=stamp;
  }
  assert.equal(await review(),false,stamp);
  c.db.cash.shift();
  assert.equal(c.ensureOrderPaymentCashLedger(c.db),0,stamp);
  assert.equal(c.db.cash.length,2);
 }
});
test('Reservas · referências de Caixa ausentes ou repetidas impedem a confirmação',async()=>{
 for(const id of ['',null,'CASH-PAY-002-RES']){
  const {c,review}=reservationFixture();c.db.cash[0].id=id;
  assert.equal(await review(),false);
 }
});
test('Reservas · os dois instantes da mudança de hora em Lisboa mantêm o dia e as referências',async()=>{
 const {c,order,cash,review}=reservationFixture();
 c.db.cash=[];
 for(const m of cash)m.date='2027-10-31';
 for(const item of [order,c.db.orders[0]])item.paymentHistory.forEach((p,i)=>{
  delete p.localDate;p.date=['2027-10-31T00:15:00Z','2027-10-31T01:15:00Z','2027-10-31T02:15:00Z'][i];
 });
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),3);
 assert.equal(aeDailyCashV1.summary(c.db.cash,'2027-10-31',true).net,293);
 assert.equal(await review(),true);
});
test('Reservas · uma referência com espaços não contorna a deteção de duplicados',async()=>{
 const {c,cash,review}=reservationFixture();
 c.db.cash.push({...cash[0],id:'outro',paymentId:' '+cash[0].paymentId+' '});
 assert.equal(await review(),false);
 c.db.cash.shift();
 assert.equal(c.ensureOrderPaymentCashLedger(c.db),0);
 assert.equal(c.db.cash.length,3);
});
test('Reservas · a referência do movimento é a do comprovativo original',async()=>{
 const {c,review}=reservationFixture();
 c.db.cash[0].id='gerado-localmente';
 assert.equal(await review(),false);
});
function integratedRead(reuse){
 const {c,cash,review}=reservationFixture(),html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const row={user_id:c.cloudUser.id,device_id:'ensaio',revision:7,updated_at:'2027-07-01',data:{cash}};
 const calls=[];
 Object.assign(c,{
  cloudReadErrorV1:null,stockReadsV1:new Set(),hasRestorePendingV12645:()=>false,cloudLogMsg(){},renderCloudUI(){},
  beginFullReadV1:()=>({checked:false}),finishFullReadV1(){},noteCloudReadErrorV1:(u,e)=>{throw e},
  confirmedForegroundV19248:()=>reuse?row:null,fetchCloudRowAuthoritative:async()=>row,
  applyOperationalCloudRowSafelyV1949(remote){
   calls.push('aplicar');
   c.db.cash=structuredClone(remote.data.cash);
   c.ensureOrderPaymentCashLedger(c.db);c.ensureRecordIds();
   return true;
  },
  relationalHydrateCore:async()=>true,pullOnlineOrders:async()=>true
 });
 for(const [a,b] of [['function ensureRecordIds()', 'function isOrderProduced('],
   ['async function pullOperationalCloudStateV139(', '// V1.7.55 — hidratação operacional'],
   ['async function cloudPullNow(', 'async function revalidateCloudConflictV19106(']]){
  const first=html.indexOf(a),last=html.indexOf(b,first);
  assert.ok(first>0&&last>first);
  vm.runInNewContext(html.slice(first,last),c);
 }
 return {c,row,calls,review};
}
for(const reuse of [false,true])test('Reservas · validar a Caixa original antes da normalização · '+(reuse?'revisão confirmada':'nova leitura'),async()=>{
 const valid=integratedRead(reuse);
 assert.equal(await valid.review(),true);
 assert.equal(valid.calls.length,reuse?0:1);
 for(const change of [arr=>arr.shift(),arr=>delete arr[0].id,arr=>arr[0].value=9,arr=>arr[0].value='3,01']){
  const {c,row,calls,review}=integratedRead(reuse);
  change(row.data.cash);
  const before=JSON.stringify(c.db);
  assert.equal(await review(),false);
  assert.equal(calls.length,0);
  assert.equal(JSON.stringify(c.db),before);
  assert.equal(c.stockReadsV1.size,0);
 }
});
