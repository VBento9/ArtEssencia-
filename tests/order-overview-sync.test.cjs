'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const range=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
test('resumo distingue uma entrega de um recebimento e nunca altera o pedido',()=>{
 const ctx={calcOrder:()=>({total:18}),isOrderProduced:()=>false,euro:String};
 vm.runInNewContext(range('function orderPaymentPositionV19164','function orderDatesV1'),ctx);
 for(const [status,paid,action] of [['Pronta',18,'Combinar'],['Pronta',0,'Confirmar recebimento'],['Pronta',5,'Confirmar saldo de 13'],['Entregue',18,'Sem ações'],['Entregue',0,'Confirmar recebimento']]){
  const o=Object.freeze({status,paid});
  const v=ctx.orderOverviewV1(o);
  assert.ok(v.action.startsWith(action));
  assert.equal(v.delivery,status==='Entregue'?'Entregue':'Por combinar');
  if(!paid)assert.equal(v.paymentLabel,'Sem recebimento registado');
 }
});
test('um pedido pendente sobrepõe-se a uma confirmação anterior e falhas locais nunca são sucesso',()=>{
 const o={id:'AE-01'},queue=new Set([o.id]),m={verified:true};
 const ctx={cloudUser:{id:'demo'},cloudStartupDone:true,cloudHydrating:false,db:{orders:[o]},localStorage:{getItem:k=>k==='key'?'{}':null},
  KEY:'key',REL_DIRTY:'dirty',navigator:{onLine:true},relOrderPendingSet:()=>queue,relIsOrderPending:r=>queue.has(r.id),pendingProductEditsV19102:()=>({}),
  cloudPushRunning:false,cloudPushPending:false,productSyncBusyV19104:false,localSaveFailedV1926:false,cloudConflict:null,cloudValidationFailureV19131:'',
  productionPendingV1926:()=>null,hasRestorePendingV12645:()=>false};
 vm.runInNewContext(range('let orderWritesV1=','function renderSyncNoticesV1'),ctx);
 const status=()=>ctx.cloudPresentationV1(m).label;
 assert.equal(status(),'Guardado neste dispositivo');assert.match(ctx.cloudPresentationV1(m).detail,/AE-01/);
 ctx.cloudPushRunning=true;assert.equal(status(),'A sincronizar');
 ctx.localSaveFailedV1926=true;assert.equal(status(),'Falha ao guardar');
 ctx.localSaveFailedV1926=ctx.cloudPushRunning=false;ctx.cloudConflict={};assert.equal(status(),'Falha na sincronização');
 ctx.cloudConflict=null;queue.clear();assert.equal(status(),'Sincronizado');
 m.verified=false;assert.notEqual(status(),'Sincronizado');
});
test('o envio individual conserva a edição posterior e só confirma a última versão ao repetir',async()=>{
 const order={id:'AE-01',_rid:'demo',status:'Pronta',notes:'Branco'},writes=[],queue=new Set([order.id]);
 const ctx={cloudUser:{id:'owner'},cloudClient:{from:()=>({async upsert(row){writes.push(row.data.notes);if(writes.length===1)order.notes='Azul';return {error:null}}})},
  productionBlockedV1926:()=>false,navigator:{onLine:true},db:{orders:[order],clients:[]},bindOrderRidFromCloud:async()=>{},relUuid:()=>{},reconcilePromoOrderBeforeWriteV1:async()=>false,
  calcOrder:()=>({total:18}),relDate:String,relDue:String,relClone:structuredClone,relOrderFingerprint:JSON.stringify,REL_TABLES:{orders:'orders'},
  relShadowRememberOrder:o=>assert.equal(o.notes,writes.at(-1)),relMarkOrderPending:o=>queue.add(o.id),relClearOrderPending:o=>queue.delete(o.id),
  KEY:'db',localStorage:{getItem(){},setItem(){}},REL_DIRTY:'dirty',cloudMeta:()=>({dirty:true}),setCloudMeta(){},relOrderPendingSet:()=>queue};
 vm.runInNewContext(range('async function syncSingleOrderToCloud','async function syncOrderBusinessStateV1757'),ctx);
 await assert.rejects(ctx.syncSingleOrderToCloud(order),/editada durante o envio/);
 assert.equal(order.notes,'Azul');assert.equal(queue.size,1);
 await ctx.syncSingleOrderToCloud(order);assert.equal(queue.size,0);assert.deepEqual(writes,['Branco','Azul']);
});
