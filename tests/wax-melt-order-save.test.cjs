'use strict';
// VM isolada. Dados, conta e armazenamento descartáveis. Não carregar a aplicação nem a Cloud.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const ledger=require('../fragrance-ledger.js'),adapter=require('../wax-melt-boxes-v1.js');
const html=read('index.html').split(/\r?\n/);
function source(name){
 const i=html.findIndex(l=>l.startsWith('function '+name+'('));
 const j=html[i]?.endsWith('}')?i:html.indexOf('}',i);
 assert.ok(i>=0&&j>=i,name);
 return html.slice(i,j+1).join('\n');
}
const script=new vm.Script([
 'waxOrderWithDosesV1','waxOrderBoxesV1','dashboardUniqueOrderV1','isOrderProduced',
 'stableStringify','parseLocal','storedOrderV1','orderNumberConflictV1','persistOrderConfirmationV1',
 'localAccountMismatchV1','localOwnerV1','cloudMeta','relMarkOrderPending','relSaveOrderPending',
 'relOrderPendingSet','relIsOrderPending','relOrderKey','knownLineCostV20261202','orderSnapshotLineV1757',
 'productionOrderNeedsV12632','productionStockIssueV1','productionOtherCommitmentsV20261021',
 'productionActiveCommitmentOrdersV136','orderAlreadyProducedIds','productionLineIgnoredV148',
 'productionProductForLineV130','productManufacturedV130','productionRecipeForOrderLineV1757',
 'stockByName','catalogReplacesBoxV1','orderPackagingStockNeedV1757','captureOrderTechnicalSnapshotV1757'
].map(source).concat(read('wax-melt-card-v1.js'),read('wax-melt-order-save-v1.js')).join('\n'));
const sku='WM-TEST',box='Caixa fictícia',choices=(a,b)=>[{box,capacity:5,doses:[{id:'a',qty:a},{id:'b',qty:b}]}];
function setup({linked=true,status='Pedido'}={}){
 const row={id:'FICT-001',_rid:'R1',delivery:'2090-02-02',status,paid:3,total:12,
  items:[{code:'OUTRO',name:'Suporte',qty:1,price:2,cost:.1},{code:sku,name:'Dose de ensaio',qty:5,price:2,cost:.5}]};
 const db={orders:[row],productionRuns:[],clients:[],cash:[{id:'Caixa-1',value:3}],
  products:[{name:'Dose de ensaio',code:sku,manufactured:true},{code:'OUTRO',name:'Suporte',manufactured:false}],
  stock:[{name:box,unit:'un',qty:2},{name:'Fragrância',qty:20,unit:'ml'},{name:'Cera',qty:45,unit:'g'}],
  packaging:[{name:box,capacity:5,cost:.75}],
  productRecipes:{[sku]:[{item:'Fragrância',qty:.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'}]},
  settings:{manualFragranceLibraryV1:['a','b'].map(id=>ledger.apply({id,name:'Aroma '+id,movements:[],catalogMinimumUnitsV1:0},
   {id:'entrada-'+id,type:'refill',quantity:'10',date:'2090-02-01'}))}};
 const data=new Map([['pending','["rid:R0"]'],['meta','{"localOwnerV1":"ensaio"}']]),events=[];
 const storage={getItem:k=>data.get(k)??null,setItem(k,v){
  if(this.fail===k)throw Error('Falha simulada de armazenamento');
  data.set(k,v);
 },removeItem:k=>data.delete(k)};
 const c={db,FragranceLedger:ledger,WaxMeltBoxes:adapter,cloudUser:{id:'ensaio'},localStorage:storage,
  KEY:'local',REL_ORDER_PENDING:'pending',REL_DIRTY:'dirty',CLOUD_META:'meta',
  orderDialog:{open:true,aeOrderEditor:{order:row,valid:id=>id===row.id}},
  lockRevisionV1:1,cloudApplying:false,cloudBusy:false,cloudHydrating:false,cloudPushRunning:false,
  cloudConflict:null,orderWritesV1:0,orderEditorAvailableV2:()=>true,orderDraftV2:()=>[],productionBlockedV1926:()=>false,
  scheduleRelationalSync:()=>events.push('fila'),refreshOperationalViewsV1413:()=>events.push('vista'),
  operationWarning:msg=>events.push(msg)};
 c.window=c;script.runInNewContext(c);
 const revise=()=>c.waxOrderWithDosesV1(row,sku,choices(2,3),'edit');
 if(linked){
  row.status='Pedido';Object.assign(row,c.waxOrderWithDosesV1(row,sku,choices(4,1),'edit'));
  row.status=status;
  if(status==='Confirmada')c.captureOrderTechnicalSnapshotV1757(row);
 }
 const store=()=>storage.setItem('local',JSON.stringify(db));
 store();
 return {row,c,db,events,data,storage,revise,store,local:()=>JSON.parse(data.get('local')),
  begin:readOnly=>c.WaxMeltOrderSave.begin(row,readOnly)};
}
for(const options of [{linked:false},{linked:true},{status:'Confirmada'}]){
 test('Gravar distribuição em encomenda mista · '+JSON.stringify(options),()=>{
  const {db,row,local,data,begin,revise,events}=setup(options);
  const old=local(),edit=begin(),next=revise();
  const shared=local();shared.clients.push({name:'Outro separador'});data.set('local',JSON.stringify(shared));
  assert.equal(edit.check(),true);assert.equal(edit.commit(next),true);
  assert.deepEqual(local().orders[0],structuredClone(next));
  assert.equal(db.orders[0],row);assert.deepEqual(structuredClone(row),local().orders[0]);
  assert.deepEqual(local().orders[0].items[0],old.orders[0].items[0]);
  assert.deepEqual(local().clients,shared.clients);assert.deepEqual(local().cash,old.cash);
  assert.deepEqual(local().stock,old.stock);assert.deepEqual(local().settings,old.settings);
  assert.equal(local().orders[0].total,12);assert.equal(local().orders[0].paid,3);
  assert.deepEqual(JSON.parse(data.get('pending')),['rid:R0','rid:R1']);
  assert.equal(data.get('dirty'),'1');assert.equal(JSON.parse(data.get('meta')).pendingOwnerV1,'ensaio');
  assert.deepEqual(events,['fila','vista']);
  assert.throws(()=>edit.commit(next));assert.deepEqual(events,['fila','vista']);
 });
}
test('Recusa edições da proposta que não resultem da distribuição',()=>{
 const {row,begin,revise,local,events}=setup(),edit=begin();
 for(const modify of [o=>o.paid++,o=>o.total++,o=>o.items[0].qty++,o=>o.boxCostSnapshot++,
  o=>o.thematicBoxes[0].personalization.message='Outro',o=>o.items[1].fragranceSelectionV1[0].qty++]){
  const next=structuredClone(revise());modify(next);assert.throws(()=>edit.commit(next));
  assert.deepEqual(structuredClone(row),local().orders[0]);assert.deepEqual(events,[]);
 }
});
test('Conta, bloqueio, sincronização, produção e rascunhos invalidam uma revisão aberta',()=>{
 for(const change of [f=>f.c.cloudUser=null,f=>f.c.cloudUser.id='outra',f=>f.c.lockRevisionV1++,
  f=>f.c.orderDialog.open=false,f=>f.c.orderDialog.aeOrderEditor={...f.c.orderDialog.aeOrderEditor},
  f=>f.c.orderEditorAvailableV2=()=>false,f=>f.c.orderDraftV2=()=>[{}],f=>f.c.orderWritesV1++,
  f=>f.c.cloudApplying=true,f=>f.c.cloudPushRunning=true,f=>f.c.cloudConflict={},
  f=>f.c.productionBlockedV1926=()=>true,f=>f.data.set('meta','{"pendingOwnerV1":"outra"}'),
  f=>f.row.notes='Alteração local',f=>f.db.orders[0]={...f.row},f=>f.db.orders.push({...f.row}),
  f=>f.db.productionRuns.push({orders:[f.row.id]})]){
  const f=setup(),edit=f.begin(),next=f.revise();change(f);
  const prior=new Map(f.data);
  assert.throws(()=>edit.check(),String(change));assert.throws(()=>edit.commit(next),String(change));
  assert.deepEqual(f.data,prior);assert.deepEqual(f.events,[]);
 }
});
test('A cópia gravada mudou noutro separador antes de abrir ou confirmar',()=>{
 for(const change of [d=>d.orders[0].notes='Alteração concorrente',d=>d.orders=[],
  d=>d.orders.push({...d.orders[0]}),d=>d.orders[0]._rid='R2',d=>d.stock[0].qty=0,
  d=>d.settings.manualFragranceLibraryV1=[],d=>d.productRecipes[sku][0].qty=2]){
  const f=setup(),edit=f.begin(),next=f.revise(),copy=f.local();change(copy);
  f.data.set('local',JSON.stringify(copy));
  assert.throws(()=>edit.commit(next));assert.throws(()=>f.begin());
  assert.deepEqual(f.local(),copy);assert.deepEqual(f.events,[]);
 }
});
for(const key of ['pending','meta','dirty','local'])test('Falha em '+key+' repõe a fila e permite repetir',()=>{
 const f=setup(),before=structuredClone([f.db,f.data]),edit=f.begin(),next=f.revise();
 f.storage.fail=key;assert.throws(()=>edit.commit(next),/Falha simulada/);
 assert.deepEqual(structuredClone([f.db,f.data]),before);assert.deepEqual(f.events,[]);
 f.storage.fail=null;assert.equal(edit.commit(next),true);
});
test('Reimpressão usa a composição gravada sem depender de stock, produtos e receitas atuais',()=>{
 for(const status of ['Pedido','Confirmada','Em produção','Pronta','Entregue']){
  const f=setup({status});f.db.stock=[];f.db.products=[];f.db.productRecipes={};f.db.settings={};
  if(status==='Pronta'||status==='Entregue')f.db.productionRuns=[{orders:[f.row.id]}];
  f.store();
  const before=structuredClone([f.db,f.data]),print=f.begin(true);
  assert.equal(print.check(),true);assert.throws(()=>print.commit(f.row));
  assert.deepEqual(structuredClone([f.db,f.data]),before);
  f.c.lockRevisionV1++;assert.throws(()=>print.check());
 }
});
test('Não permite imprimir uma composição divergente, anulada ou substituída durante a preparação',()=>{
 for(const change of [o=>o.status='Cancelado',o=>o.voidedAt='2090-02-03',o=>o.items[1].qty++,
  o=>o.thematicBoxes[0].waxMeltDosesV1[1].name='Mudou']){
  const f=setup(),print=f.begin(true);change(f.row);f.store();
  assert.throws(()=>print.check());assert.throws(()=>f.begin(true));
 }
});
test('Recusa uma fase posterior, produção registada e composição bloqueada antes de abrir o editor',()=>{
 for(const guard of [{status:'Em produção'},{status:'Pronta'},{status:'Entregue'},{status:'Cancelado'},
  {statusHistory:[{to:'Em produção'}]},{productionStartedAt:'2090-02-01'},{deliveredAt:'2090-02-02'},
  {catalogExtrasV1:{}},{source:'online_store'},{source:'direct_sale'},{promoReconciliationPending:{newOrder:true}}]){
  const f=setup();Object.assign(f.row,guard);f.store();
  assert.throws(()=>f.begin());
 }
});
test('Não descarta uma fila anómala nem uma versão substituída durante a preparação da escrita',()=>{
 const f=setup(),edit=f.begin(),next=f.revise();
 f.data.set('pending','{}');
 assert.throws(()=>edit.commit(next),/fila/);
 assert.equal(f.data.get('pending'),'{}');
 f.data.set('pending','["rid:R0"]');
 const set=f.storage.setItem;
 f.storage.setItem=function(key,value){
  set.call(this,key,value);
  if(key==='dirty'){
   const shared=f.local();shared.orders[0].notes='Edição concorrente';
   f.data.set('local',JSON.stringify(shared));
  }
 };
 assert.throws(()=>edit.commit(next),/mudou/);
 assert.equal(f.local().orders[0].notes,'Edição concorrente');
 assert.equal(f.data.get('pending'),'["rid:R0"]');
 assert.equal(f.data.has('dirty'),false);
 assert.equal(f.row.notes,undefined);assert.deepEqual(f.events,[]);
});
test('Uma falha de atualização do ecrã não permite repetir a operação já guardada',()=>{
 const f=setup(),edit=f.begin(),next=f.revise();
 f.c.refreshOperationalViewsV1413=()=>{throw Error('Falha simulada')};
 assert.equal(edit.commit(next),true);
 assert.equal(f.events[0],'fila');assert.match(f.events[1],/guardada/);
 assert.deepEqual(f.local().orders[0],structuredClone(next));
 assert.throws(()=>edit.commit(next));
});

for(const key of ['rid:R1','id:FICT-001'])test('Cartão A6 · confirmar a fila do próprio pedido em cada verificação · '+key,()=>{
 const f=setup(),print=f.begin(true);
 assert.equal(print.check(),true);
 const queue=JSON.stringify(['rid:R0',key]);
 f.data.set('pending',queue);
 assert.throws(()=>print.check(),/sincronizar/);
 assert.throws(()=>f.begin(true),/sincronizar/);
 assert.equal(f.data.get('pending'),queue);
 f.data.set('pending','["rid:R0"]');
 assert.equal(f.begin(true).check(),true);
});
test('Cartão A6 · uma fila ilegível não pode ser tratada como uma fila vazia',()=>{
 const f=setup();
 for(const raw of ['{','null','{}','[null]','["rid:"]']){
  f.data.set('pending',raw);
  assert.throws(()=>f.begin(true),/fila/);
  assert.equal(f.data.get('pending'),raw);
 }
 f.data.delete('pending');
 assert.equal(f.begin(true).check(),true);
});
test('Cartão A6 · uma nova distribuição aguarda confirmação e invalida o cartão anterior',()=>{
 const f=setup(),before=f.begin(true);
 const edit=f.begin();edit.commit(f.revise());
 assert.throws(()=>before.check(),/mudou/);
 assert.throws(()=>f.begin(true),/sincronizar/);
 f.data.set('pending','["rid:R0"]');
 assert.throws(()=>before.check(),/mudou/);
 assert.equal(f.begin(true).check(),true);
 assert.equal(f.row.thematicBoxes[0].waxMeltDosesV1[0].qty,2);
});
