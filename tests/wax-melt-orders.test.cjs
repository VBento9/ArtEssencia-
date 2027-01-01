'use strict';
// Núcleo de Encomendas executado sem navegador, serviços ou ficheiros de dados.
// Só as funções enumeradas abaixo entram na VM. Todo o armazenamento é descartável.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ledger=require('../fragrance-ledger.js'),adapter=require('../wax-melt-boxes-v1.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8').split(/\r?\n/);
function source(name){
 const start=html.findIndex(l=>l.startsWith('function '+name+'(')||l.startsWith('async function '+name+'('));
 assert(start>=0,name);
 const end=html[start].endsWith('}')?start:html.indexOf('}',start);
 assert(end>=start,name);
 return html.slice(start,end+1).join('\n');
}
const code=new vm.Script([
 'waxOrderWithDosesV1','waxOrderBoxesV1','saveManualOrderV19244','persistManualOrderV1','saleSubtotalV1813',
 'knownLineCostV20261202','ensureLineCostSnapshotV134','ensureLineDetailedCostSnapshotV1769','addOrderPaymentCash',
 'stableStringify','dataFingerprint','parseLocal','normText','editOrderQty','removeOrderItem','catalogPromoLineLockV1',
 'refreshCatalogItemAmountsV1','calcOrder','voidOrder','setOrderStatus','orderStatusOptions','onlineOrderPaymentGuard',
 'relClone','relOrderFingerprint','relDate','relDue','relOrderKey','relOrderPendingSet','relSaveOrderPending',
 'relMarkOrderPending','relClearOrderPending','relIsOrderPending','storedOrderV1','orderNumberConflictV1',
 'persistOrderConfirmationV1','syncSingleOrderToCloud','syncOrderBusinessStateV1757',
 'usesWaxOrderSyncV1','checkWaxOrderBaseV1','waxOrderConflictV1','writeWaxOrderV1',
 'relOrderShadowMap','relShadowRememberOrder',
 'productionLineIgnoredV148','productionProductForLineV130','productManufacturedV130','stockByName',
 'productionRecipeForOrderLineV1757','captureOrderTechnicalSnapshotV1757','orderSnapshotLineV1757',
 'productionOrderNeedsV12632','orderPackagingStockNeedV1757','productionStockIssueV1',
 'productionOtherCommitmentsV20261021','productionActiveCommitmentOrdersV136','orderAlreadyProducedIds',
 'isOrderProduced','catalogBagNeedsV1','catalogReservedBagsV1','catalogReplacesBoxV1'
].map(source).join('\n'),{filename:'Encomendas-em-memoria.js'});
const noop=()=>{},box='Caixa de ensaio',sku='WM-TEST',orderId='TEST-1';
const snapshot=cost=>({version:1,total:cost,materials:cost,source:'ensaio'});
function fixture(count=1){
 const product={name:'Dose de ensaio',code:sku,price:2,manufactured:true};
 const library=['a','b'].map(id=>ledger.apply({id,name:'Aroma '+id,movements:[],catalogMinimumUnitsV1:0},
  {id:'entrada-'+id,type:'refill',quantity:'10',date:'2090-02-01'}));
 const recipe=[{item:'Fragrância',qty:0.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'}];
 const db={orders:[],cash:[],clients:[],productionRuns:[],products:[product],productRecipes:{[sku]:recipe},
  settings:{manualFragranceLibraryV1:library},packaging:[{name:box,capacity:6,cost:.75}],
  stock:[{name:box,qty:2,unit:'un'},{name:'Fragrância',qty:20,unit:'ml'},{name:'Cera',qty:84,unit:'g'}]};
 const boxes=[[2,4],[5,1]].slice(0,count).map(([a,b])=>({box,capacity:6,doses:[{id:'a',qty:a},{id:'b',qty:b}]}));
 const plan=adapter.plan({orderId,product,library,recipe,boxes,totalDoses:6*count,state:db});
 // Forma do carrinho após o tratamento de fragranceGroupsV1 por FragranceLedger.
 const cart=[{...plan.items[0],price:2,cost:.5,costBreakdownSnapshotV1769:snapshot(.5),waxMeltDraftV1:{boxes,boxCost:.75}}];
 const values={saleClient:'Ensaio',saleContact:'fictício',saleDate:'2090-02-02',salePayment:'Dinheiro',
  salePaid:'0',saleEmail:'',salePromoCodeV1813:'',saleNotes:''};
 const map=new Map(),storage={
  getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k),
  setItem(k,v){
   if(this.fail===k)throw Object.assign(Error('Ensaio de falta de espaço'),{name:'QuotaExceededError'});
   map.set(k,v);
  }
 };
 const remote=[],warnings=[],warn=msg=>warnings.push(msg);
 const cloud={from(table){
  assert(['orders','clients'].includes(table));
  const write=async row=>{
   if(table==='orders'){
    if(cloud.fail)return {error:Error('Ensaio de falha de envio')};
    remote.push(structuredClone(row));cloud.onWrite?.();
   }
   return {error:null,data:[structuredClone(row)]};
  };
  const request=row=>({eq(){return this},select(){return write(row)}});
  return {upsert:write,insert:request,update:request};
 }};
 const c={
  db,cart,FragranceLedger:ledger,WaxMeltBoxes:adapter,localStorage:storage,KEY:'local',
  REL_ORDER_PENDING:'pending',REL_DIRTY:'dirty',CLOUD_META:'meta',manualOrderSessionV1:0,
  manualOrderDraftsV1:new Map(),cloudUser:{id:'ensaio'},cloudMeta:()=>({}),setCloudMeta:noop,
  nextManualOrderId:async()=>orderId,relUuid:o=>o._rid??='rid-'+o.id,todayISO:()=>values.saleDate,
  validCustomerPhone:()=>true,upsertClientFromOrder(name){db.clients.push({id:'CLIENT-1',name});return 'CLIENT-1'},
  uid:key=>key+'-A',euro:n=>n+' €',refreshOperationalViewsV1413:noop,clearSale:noop,go:noop,
  toast:warn,operationWarning:warn,requestAnimationFrame:noop,setTimeout:noop,renderCloudUI:noop,cloudLogMsg:noop,
  $:k=>({value:values[k]}),document:{getElementById:k=>k==='saleSaveIssueV1'?null:{value:values[k]}},
  save(){storage.setItem('local',JSON.stringify(db));return true},showOrder:noop,confirm:()=>true,
  navigator:{onLine:true},REL_TABLES:{orders:'orders',clients:'clients'},productionBlockedV1926:()=>false,
  cloudClient:cloud,bindOrderRidFromCloud:async()=>remote.at(-1),reconcilePromoOrderBeforeWriteV1:async()=>false,
  REL_ORDER_SHADOW:'shadow',orderWritesV1:0,sendFailureV1:null,cloudErrText:e=>e.message,
  scheduleRelationalSync:noop,pushOperationalCloudStateV139:noop
 };
 code.runInNewContext(c);
 return {c,db,boxes,plan,cart,values,storage,map,cloud,remote,warnings,library,
  local:()=>JSON.parse(storage.getItem('local')),save:()=>c.saveManualOrderV19244()};
}
for(const count of [1,2])test('Gravação e leitura local e relacional simulada · '+count+' caixa(s)',async()=>{
 const {c,db,plan,save,local,remote,warnings,library}=fixture(count);
 const before=structuredClone([db.stock,library]);
 await save();
 assert.equal(remote.length,1,warnings.join(' '));
 const o=db.orders[0],stored=c.storedOrderV1(o,local());
 assert.deepEqual(stored,remote[0].data);
 assert.deepEqual(stored.thematicBoxes,plan.thematicBoxes);
 assert.equal(stored.waxMeltProductCodeV1,sku);assert.equal(stored.box,box);assert.equal(stored.boxes,count);
 assert.equal(stored.boxCostSnapshot,.75);assert.equal(stored.items.length,1);
 assert.deepEqual(stored.items[0],{...plan.items[0],price:2,cost:.5,costBreakdownSnapshotV1769:snapshot(.5)});
 assert.equal(stored.total,count*12);assert.equal(remote[0].total,stored.total);
 assert.equal(c.calcOrder(stored).cost,count*3.75);
 assert.equal(c.relIsOrderPending(o),false);assert.equal(c.orderWritesV1,0);
 assert.equal(ledger.fragranceCommitments(db,db.orders).size,0);
 assert.deepEqual([db.stock,library],before);
 db.orders=[stored];
 assert.deepEqual(structuredClone(c.waxOrderWithDosesV1(stored,sku,c.waxOrderBoxesV1(stored),'check')),stored);
 assert.throws(()=>c.waxOrderWithDosesV1(o,sku,plan.thematicBoxes,'edit'),/mudou/);
});
test('Confirmação, redistribuição, nova leitura e anulação sem desconto de materiais',async()=>{
 const {c,db,save,remote,local,library}=fixture(2);
 const before=structuredClone([db.stock,library]);
 await save();
 const o=db.orders[0];assert.equal(c.setOrderStatus(o.id,'Confirmada'),true);
 assert.deepEqual([...ledger.fragranceCommitments(db,db.orders)],[['a',3500],['b',2500]]);
 const changed=c.waxOrderBoxesV1(o);
 changed[0].doses=[{id:'b',qty:6}];
 db.packaging[0].cost=1.5;db.productRecipes[sku][0].qty=2;
 const next=c.waxOrderWithDosesV1(o,sku,changed,'edit');
 assert.equal(o.thematicBoxes[0].waxMeltDosesV1.length,2);
 assert.equal(next.boxCostSnapshot,.75);assert.equal(c.calcOrder(next).cost,7.5);
 assert.equal(next.items[0].fragranceSelectionV1[0].quantityPerUnit,.5);
 Object.assign(o,next);c.save();await c.syncSingleOrderToCloud(o);
 assert.deepEqual(remote[1].data,local().orders[0]);
 assert.deepEqual([...ledger.fragranceCommitments(db,db.orders)],[['b',3500],['a',2500]]);
 c.editOrderQty(o.id,0,'13');assert.equal(o.items[0].qty,12);assert.equal(o.total,24);
 c.voidOrder(o.id);assert.equal(o.status,'Cancelado');assert.ok(o.voidedAt);
 assert.equal(ledger.fragranceCommitments(db,db.orders).size,0);
 assert.deepEqual(local().orders[0].thematicBoxes,remote[1].data.thematicBoxes);
 assert.deepEqual([db.stock,library],before);
});
test('A composição e o saldo são revistos à confirmação e antes da produção',async()=>{
 const {c,db,save,warnings}=fixture();
 await save();
 const o=db.orders[0],b=o.thematicBoxes[0];
 const message=b.personalization.message;
 b.personalization.message='Distribuição antiga';
 c.setOrderStatus(o.id,'Confirmada');assert.equal(o.status,'Pedido');assert.match(warnings.at(-1),/diverge/);
 b.personalization.message=message;
 db.stock[0].qty=0;c.setOrderStatus(o.id,'Confirmada');
 assert.equal(o.status,'Pedido');assert.match(warnings.at(-1),/stock livre/);
 db.stock[0].qty=1;assert.equal(c.setOrderStatus(o.id,'Confirmada'),true);
 db.stock[2].qty=41;c.setOrderStatus(o.id,'Em produção');assert.equal(o.status,'Confirmada');
 db.stock[2].qty=42;assert.equal(c.setOrderStatus(o.id,'Em produção'),true);
 assert.throws(()=>c.waxOrderWithDosesV1(o,sku,c.waxOrderBoxesV1(o),'edit'),/estado/);
});
test('Uma encomenda confirmada em 6 + 6 não muda para 7 + 5 após alterar a ficha da embalagem',async()=>{
 const {c,db,save}=fixture(2);
 await save();const o=db.orders[0];
 assert.equal(c.setOrderStatus(o.id,'Confirmada'),true);
 const changed=c.waxOrderBoxesV1(o);
 changed.forEach(b=>b.capacity=7);
 changed[0].doses[0].qty++;changed[1].doses[0].qty--;
 db.packaging[0].capacity=7;
 const before=JSON.stringify(db);
 assert.throws(()=>c.waxOrderWithDosesV1(o,sku,changed,'edit'),/capacidade/);
 assert.throws(()=>c.waxOrderWithDosesV1(o,sku,c.waxOrderBoxesV1(o),'check'),/capacidade/);
 assert.equal(JSON.stringify(db),before);
 db.packaging[0].capacity=6;
 assert.doesNotThrow(()=>c.waxOrderWithDosesV1(o,sku,c.waxOrderBoxesV1(o),'check'));
});
test('Uma proposta ainda em Pedido pode ser revista após mudança da capacidade da ficha',async()=>{
 const {c,db,save}=fixture(2);await save();const o=db.orders[0];
 db.packaging[0].capacity=7;
 const boxes=c.waxOrderBoxesV1(o);boxes.forEach(b=>b.capacity=7);
 const next=c.waxOrderWithDosesV1(o,sku,boxes,'edit');
 assert.deepEqual(plainLimits(o),[6,6]);assert.deepEqual(plainLimits(next),[7,7]);
 assert.equal(next.total,o.total);assert.equal(next.boxCostSnapshot,o.boxCostSnapshot);
 function plainLimits(row){return Array.from(row.thematicBoxes,b=>b.capacity)}
});
test('Uma falha na escrita local repõe caixa, cliente e fila de sincronização e permite repetir',async()=>{
 for(const key of ['pending','dirty','meta','local']){
  const {db,save,values,cart,storage,map,warnings,remote}=fixture();
  values.salePaid='2';
  map.set('pending','["rid:anterior"]');map.set('meta','{}');map.set('local',JSON.stringify(db));
  const before=structuredClone([db,cart,map]);
  storage.fail=key;await save();
  assert.match(warnings.at(-1),/não guardada/);assert.equal(remote.length,0);
  assert.deepEqual([db,cart,map],before);
  storage.fail=null;await save();
  assert.equal(remote.length,1);assert.equal(db.orders.length,1);assert.equal(db.cash.length,1);
  assert.equal(db.cash[0].value,2);assert.equal(db.clients.length,1);assert.equal(map.get('pending'),'["rid:anterior"]');
 }
});
test('Uma falha de envio preserva a encomenda local e uma nova tentativa conserva a composição',async()=>{
 const {db,c,save,local,cloud,remote}=fixture();
 cloud.fail=true;await save();
 const o=db.orders[0],prior=local().orders[0];
 assert.equal(remote.length,0);assert.equal(c.relIsOrderPending(o),true);
 cloud.fail=false;await c.syncSingleOrderToCloud(o);
 assert.equal(c.relIsOrderPending(o),false);assert.deepEqual(remote[0].data,prior);
 assert.equal(db.orders.length,1);assert.equal(local().orders.length,1);
});
test('Uma edição noutro separador não é apagada pela confirmação assíncrona',async()=>{
 const {db,c,save,local,cloud,map}=fixture();
 cloud.onWrite=()=>{const other=local();other.orders[0].notes='Outro separador';map.set('local',JSON.stringify(other))};
 await save();
 assert.equal(local().orders[0].notes,'Outro separador');assert.equal(c.relIsOrderPending(db.orders[0]),true);
 assert.throws(()=>c.storedOrderV1(db.orders[0],{orders:[db.orders[0],db.orders[0]]}),/referência/);
});
function addOther({db,cart,library},amount=1){
 const product={name:'Outra peça',code:'OUTRA',price:5};
 db.products.push(product);
 db.productRecipes[product.code]=[{item:'Fragrância',qty:amount,unit:'ml'}];
 const fragranceSelectionV1=ledger.captureSelection(library,[{id:'a',qty:1}],1,{quantity:amount,unit:'ml'});
 const line={...product,qty:1,cost:1,costBreakdownSnapshotV1769:snapshot(1),fragranceSelectionV1};
 cart.unshift(line);
 return line;
}
test('Pedido misto conserva a outra linha e os respetivos preço, custo e aroma',async()=>{
 const f=fixture(),{db,c,local,save,remote}=f;
 const other=structuredClone(addOther(f));
 await save();
 const o=db.orders[0],stored=local().orders[0];
 assert.deepEqual(stored.items[0],other);assert.deepEqual(remote[0].data,stored);
 assert.equal(stored.items.length,2);assert.equal(stored.total,17);assert.equal(c.calcOrder(o).cost,4.75);
 assert.deepEqual(structuredClone(c.productionOrderNeedsV12632(o)),{'Fragrância':4,'Cera':42,[box]:1});
 assert.equal(c.setOrderStatus(o.id,'Confirmada'),true);
 assert.deepEqual([...ledger.fragranceCommitments(db,db.orders)],[['a',2000],['b',2000]]);
 c.removeOrderItem(o.id,1);assert.equal(o.items.length,2);
 assert.deepEqual(local().orders[0].items,stored.items);
});
test('Os outros artigos também comprometem aroma e não podem duplicar a embalagem',async()=>{
 for(const mode of ['saldo','caixa','código']){
  const f=fixture();
  const other=addOther(f,mode==='saldo'?9.5:1);
  if(mode==='caixa')f.db.productRecipes[other.code].push({item:box,qty:1,unit:'un'});
  if(mode==='código')other.code=sku;
  await f.save();
  assert.equal(f.remote.length,0);assert.equal(f.local(),null);assert.equal(f.db.orders.length,0);
  assert.match(f.warnings.at(-1),{saldo:/saldo livre/,caixa:/mais de uma vez/,código:/linha de doses/}[mode]);
 }
});
test('Impede substituições de dados durante a atribuição do número de encomenda',async()=>{
 for(const [change,warning] of [
  [f=>f.db.packaging[0].cost=1,/custo da caixa/],
  [f=>f.db.productRecipes[sku][0].qty=.75,/fragrâncias/],
  [f=>f.cart[0].price=3,/dados mudaram/],
  [f=>f.values.saleDate='2090-02-05',/dados mudaram/],
  [f=>f.boxes[0].doses.reverse(),/dados mudaram/],
  [f=>f.db.packaging.push({...f.db.packaging[0]}),/embalagem/],
  [f=>f.db.stock[0].qty=0,/stock livre/],
  [f=>f.library[0].archived=true,/arquivada/]
 ]){
  const f=fixture();
  f.c.nextManualOrderId=async()=>{change(f);return orderId};
  await f.save();
  assert.equal(f.remote.length,0);assert.equal(f.local(),null);assert.equal(f.db.orders.length,0);
  assert.match(f.warnings.at(-1),warning);
 }
});
test('Desconta as reservas das outras encomendas e exclui uma única vez a própria',async()=>{
 const f=fixture(),{c,save,db,warnings}=f;
 await save();
 const o=db.orders[0];
 db.stock[0].qty=1;
 db.orders.push({...structuredClone(o),id:'OUTRO-PEDIDO',_rid:'OUTRO',status:'Confirmada'});
 c.setOrderStatus(o.id,'Confirmada');
 assert.equal(o.status,'Pedido');assert.match(warnings.at(-1),/stock livre/);
 db.orders[1].status='Cancelado';
 assert.equal(c.setOrderStatus(o.id,'Confirmada'),true);
 assert.equal(c.setOrderStatus(o.id,'Em produção'),true);
});
test('Um pedido comum sem distribuição conserva o percurso original',async()=>{
 const {db,cart,save,remote,local}=fixture();
 delete cart[0].waxMeltDraftV1;
 await save();
 const stored=local().orders[0];
 assert.deepEqual(remote[0].data,stored);assert.deepEqual(stored.items,cart);
 assert.equal(db.orders.length,1);assert.equal(stored.total,12);
 assert.equal(stored.boxes,0);assert.equal(stored.box,'');assert.equal(stored.boxCostSnapshot,0);
 assert.equal(stored.thematicBoxes,undefined);assert.equal(stored.waxMeltProductCodeV1,undefined);
});
test('Associar as caixas a um pedido já gravado preserva a escolha inicial, o outro artigo e o preço',async()=>{
 const f=fixture(2),{c,cart,boxes,db,local,save,remote}=f;
 delete cart[0].waxMeltDraftV1;
 cart[0].fragranceSelectionV1.reverse();
 addOther(f);
 await save();
 const original=local().orders[0];
 assert.equal(original.boxes,0);
 db.orders=[structuredClone(original)];
 const o=db.orders[0],different=structuredClone(boxes);
 different[0].doses[0].qty++;different[0].doses[1].qty--;
 assert.throws(()=>c.waxOrderWithDosesV1(o,sku,different,'edit'),/fragrâncias já pedidas/);
 const revised=c.waxOrderWithDosesV1(o,sku,boxes,'edit');
 assert.deepEqual(o,original);
 c.persistOrderConfirmationV1(o,revised,JSON.stringify(original));
 db.orders=local().orders;
 assert.equal(db.orders.length,1);
 const stored=db.orders[0];
 assert.equal(stored.id,original.id);assert.equal(stored.boxes,2);
 assert.equal(stored.total,original.total);assert.deepEqual(stored.items[0],original.items[0]);
 assert.deepEqual(stored.items[1].fragranceSelectionV1,original.items[1].fragranceSelectionV1.slice().reverse());
 assert.equal(c.calcOrder(stored).cost,c.calcOrder(original).cost+1.5);
 await c.syncSingleOrderToCloud(stored);
 assert.deepEqual(remote[1].data,stored);
 assert.equal(c.setOrderStatus(stored.id,'Confirmada'),true);
 assert.deepEqual([...ledger.fragranceCommitments(db,db.orders)],[['a',4500],['b',2500]]);
});
function openMixed(f){
 const {c,db}=f,order=db.orders[0];
 Object.assign(c,{
  window:c,orderDialog:{open:true,aeOrderEditor:{order,valid:id=>id===order.id}},
  lockRevisionV1:0,orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false,orderDraftV2:()=>[],
  cloudApplying:false,cloudHydrating:false,cloudPushRunning:false,cloudBusy:false,cloudConflict:false,
  dashboardUniqueOrderV1:id=>db.orders.find(o=>o.id===id)
 });
 vm.runInContext(fs.readFileSync(path.join(__dirname,'..','wax-melt-order-save-v1.js'),'utf8'),c);
}
test('Num pedido misto só a linha de doses fica fixa e a ficha congelada acompanha a remoção',async()=>{
 const f=fixture(),{db,c,save,local,remote}=f;
 addOther(f);await save();
 const o=db.orders[0],before=local().orders[0];
 assert.equal(c.catalogPromoLineLockV1(o),'');
 assert.equal(c.catalogPromoLineLockV1(o,o.items[0]),'');
 assert.match(c.catalogPromoLineLockV1(o,o.items[1]),/doses/);
 c.editOrderQty(o.id,1,7);c.removeOrderItem(o.id,1);
 assert.deepEqual(structuredClone(o),before);
 c.setOrderStatus(o.id,'Confirmada');
 const frozen=structuredClone(o.technicalSnapshotV1757.lines[1]);
 db.productRecipes[sku][0].qty=2;db.packaging[0].cost=3;c.save();openMixed(f);
 c.editOrderQty(o.id,0,'3');
 assert.equal(o.items[0].qty,3);assert.equal(o.items[0].fragranceSelectionV1[0].qty,3);
 assert.equal(o.items[0].price,5);assert.equal(o.technicalSnapshotV1757.lines[0].qty,3);
 assert.equal(o.total,27);assert.equal(o.subtotal,27);
 assert.deepEqual([...ledger.fragranceCommitments(db,db.orders)],[['a',4000],['b',2000]]);
 c.removeOrderItem(o.id,0);
 assert.equal(o.total,12);assert.equal(o.subtotal,12);assert.equal(o.boxCostSnapshot,.75);
 assert.deepEqual(local().orders[0].items,[before.items[1]]);
 assert.deepEqual(local().orders[0].thematicBoxes,before.thematicBoxes);
 assert.deepEqual(local().orders[0].technicalSnapshotV1757.lines,[{...frozen,index:0}]);
 assert.equal(c.productionOrderNeedsV12632(o)['Fragrância'],3);
 await c.syncSingleOrderToCloud(o);assert.deepEqual(remote[1].data,local().orders[0]);
 assert.equal(c.setOrderStatus(o.id,'Em produção'),true);
});
test('Stock, recebimentos e falha de gravação preservam os outros artigos e a distribuição',async()=>{
 const f=fixture(),{db,c,save,values,storage,local}=f;
 values.salePaid='15';addOther(f);await save();
 const o=db.orders[0];c.setOrderStatus(o.id,'Confirmada');openMixed(f);
 const original=local().orders[0];
 c.removeOrderItem(o.id,0);
 for(const qty of ['',0,-1,'1.5',Infinity,10])c.editOrderQty(o.id,0,qty);
 assert.deepEqual(structuredClone(o),original);assert.deepEqual(local().orders[0],original);
 storage.fail='local';c.editOrderQty(o.id,0,'2');
 assert.deepEqual(structuredClone(o),original);assert.deepEqual(local().orders[0],original);
 storage.fail=null;c.editOrderQty(o.id,0,'2');assert.equal(o.total,22);
 assert.equal(o.paid,15);assert.equal(db.cash.length,1);assert.equal(db.cash[0].value,15);
});
test('A edição de outra linha não contorna a proteção de estado ou de produção',async()=>{
 for(const guard of [{status:'Em produção'},{status:'Cancelado'},{productionStartedAt:'2090-02-02'},
  {promoReconciliationPending:{newOrder:true}},{catalogExtrasV1:{items:[]}},{source:'online_store'}]){
  const f=fixture();addOther(f);await f.save();
  const o=f.db.orders[0];Object.assign(o,guard);
  const original=structuredClone(o);
  f.c.editOrderQty(o.id,0,'2');f.c.removeOrderItem(o.id,0);
  assert.deepEqual(structuredClone(o),original);
 }
});
function addDialog(t,f){
 f.c.save();openMixed(f);
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<dialog id="orderDialog" open></dialog>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,get=s=>w.document.querySelector(s);
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 w.HTMLElement.prototype.scrollIntoView=noop;
 for(const name of ['db','calcOrder','catalogPromoLineLockV1','isOrderProduced','toast','relMarkOrderPending',
  'showOrder','refreshCatalogItemAmountsV1','save','FragranceLedger'])w[name]=f.c[name];
 w.effectiveProduct=p=>p;
 w.ensureLineCostSnapshotV134=line=>line;
 w.ensureLineDetailedCostSnapshotV1769=line=>({...line,costBreakdownSnapshotV1769:snapshot(line.cost)});
 w.eval(fs.readFileSync(path.join(__dirname,'..','order-add-products-ui.js'),'utf8'));
 w.openExistingOrderAddProductsV19160(orderId);
 const pick=get('.ae-order-add-product-v19160');
 assert.equal(w.document.querySelectorAll('.ae-order-add-product-v19160').length,1);
 assert.ok(!pick.textContent.includes(sku));pick.click();
 return {w,get,confirm:()=>get('[data-ae-order-confirm-v19160]').click()};
}
test('Adicionar artigos no diálogo preserva as duas caixas e congela só a receita acrescentada',async t=>{
 const f=fixture(2),{c,db,save,local,storage}=f;
 await save();
 const o=db.orders[0];c.setOrderStatus(o.id,'Confirmada');
 const before=local().orders[0];
 db.products.push({code:'EXTRA',name:'Artigo adicional',price:5,cost:1});
 db.productRecipes.EXTRA=[{item:'Fragrância',qty:1,unit:'ml'}];
 db.productRecipes[sku][0].qty=2;
 const {get,w,confirm}=addDialog(t,f);
 confirm();assert.deepEqual(structuredClone(o),before);
 const qty=get('article input');qty.value='2';qty.dispatchEvent(new w.Event('input'));
 const scent=get('article fieldset select');scent.value='a';scent.dispatchEvent(new w.Event('change'));
 storage.fail='local';confirm();assert.deepEqual(structuredClone(o),before);
 storage.fail=null;confirm();
 const after=local().orders[0];
 assert.equal(after.items.length,2,f.warnings.join(' '));
 assert.deepEqual(after.items[0],before.items[0]);assert.deepEqual(after.thematicBoxes,before.thematicBoxes);
 assert.deepEqual(after.technicalSnapshotV1757.lines[0],before.technicalSnapshotV1757.lines[0]);
 assert.equal(after.technicalSnapshotV1757.lines[1].index,1);
 assert.equal(after.items[1].fragranceSelectionV1[0].qty,2);
 assert.equal(after.total,34);assert.equal(after.subtotal,34);assert.equal(c.calcOrder(o).cost,9.5);
 assert.equal(c.productionOrderNeedsV12632(o)['Fragrância'],8);
});
test('Adicionar um artigo sem fragrância recusa uma segunda contagem da caixa',async t=>{
 const f=fixture();await f.save();
 const o=f.db.orders[0],before=structuredClone(o);
 f.db.products.push({code:'OUTRO',name:'Outro produto',price:3,cost:1});
 f.db.productRecipes.OUTRO=[{item:box,qty:1,unit:'un'}];
 const {confirm}=addDialog(t,f);
 confirm();assert.deepEqual(structuredClone(o),before);assert.match(f.warnings.at(-1),/mais de uma vez/);
 f.db.productRecipes.OUTRO=[{item:'Cera',qty:5,unit:'g'}];
 f.c.save();
 confirm();assert.equal(o.items.length,2);assert.equal(o.total,15);
 assert.equal(f.c.productionOrderNeedsV12632(o)[box],1);
});
test('Uma edição de artigo recusa dados divergentes noutro separador e uma sincronização pendente',async()=>{
 const f=fixture();addOther(f);await f.save();openMixed(f);
 const original=f.local(),other=structuredClone(original);
 other.orders[0].notes='Outro separador';f.map.set('local',JSON.stringify(other));
 f.c.editOrderQty(orderId,0,'2');
 assert.deepEqual(f.local(),other);assert.match(f.warnings.at(-1),/mudou/);
 f.map.set('local',JSON.stringify(original));f.c.cloudBusy=true;
 f.c.removeOrderItem(orderId,0);
 assert.deepEqual(f.local(),original);assert.match(f.warnings.at(-1),/sincronização/);
 assert.deepEqual(structuredClone(f.db.orders[0]),original.orders[0]);
});
