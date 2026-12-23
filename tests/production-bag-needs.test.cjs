'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync('index.html','utf8');
function section(start,end){
 const a=html.indexOf('function '+start+'('),b=html.indexOf('function '+end+'(',a);
 assert.ok(a>0&&b>a);return html.slice(a,b);
}
function prepare(){
 const db={productionRuns:[],stock:[{name:'Kraft',unit:'un',qty:5},{name:'Caixa',unit:'un',qty:6}],orders:[]};
 const sample={id:'AS-1',delivery:'2090-05-01',status:'Confirmada',items:[{qty:3}],box:'Caixa',boxes:1,catalogExtrasV1:{items:[{name:'Kraft',stock_ref:'Kraft',qty:2},{name:'Mensagem',stock_ref:'',qty:1}]}};
 db.orders.push(sample);
 const ctx={db,stockByName:name=>db.stock.find(r=>r.name===name),
 orderAlreadyProducedIds:()=>new Set(db.productionRuns.flatMap(r=>r.orders)),productionLineIgnoredV148:()=>false,productionProductForLineV130:()=>({}),productManufacturedV130:()=>true,
 productionRecipeForOrderLineV1757:()=>[{item:'Cera',qty:12}]};
 vm.runInNewContext(section('catalogReplacesBoxV1','saleProductFilterOptionsV1754')+section('catalogBagNeedsV1','productionNeedsSnapshotV148')+
 section('productionOrderNeedsV12632','productionFmtQtyV12632')+section('productionActiveCommitmentOrdersV136','productionOrderInstructionsV136'),ctx);
 return {db,o:sample,ctx};
}
test('Os sacos são por encomenda, preservam a ficha e só substituem a caixa quando indicado ou com a mesma ligação',()=>{
 const {o,ctx}=prepare();
 assert.deepEqual({...ctx.productionOrderNeedsV12632(o)},{Cera:36,Kraft:2,Caixa:1});
 o.catalogExtrasV1.items[0].replaces_box=true;
 assert.deepEqual({...ctx.productionOrderNeedsV12632(o)},{Cera:36,Kraft:2});
 o.catalogExtrasV1.items[0].replaces_box=false;
 o.box='Kraft';o.boxes=2;
 assert.deepEqual({...ctx.productionOrderNeedsV12632(o)},{Cera:36,Kraft:2});
 o.catalogExtrasV1.items=[];
 assert.deepEqual({...ctx.productionOrderNeedsV12632(o)},{Cera:36,Kraft:2});
 delete o.catalogExtrasV1;o.box='Caixa';
 assert.deepEqual({...ctx.productionOrderNeedsV12632(o)},{Cera:36,Caixa:2});
});
test('Confirmação reserva sem baixar stock, cancelamento liberta e o consumo já realizado não reserva em duplicado',()=>{
 const {db,o,ctx}=prepare();o.status='Pedido';assert.equal(ctx.catalogReservedBagsV1().Kraft,undefined);
 for(const status of ['Confirmada','Em produção','Produção']){o.status=status;assert.equal(ctx.catalogReservedBagsV1().Kraft,2)}
 assert.equal(db.stock[0].qty,5);
 o.status='Cancelado';assert.equal(ctx.catalogReservedBagsV1().Kraft,undefined);
 o.status='Em produção';db.productionRuns.push({orders:[o.id]});assert.equal(ctx.catalogReservedBagsV1().Kraft,undefined);
 db.productionRuns=[];assert.equal(ctx.catalogReservedBagsV1().Kraft,2);
});
test('Reservas futuras bloqueiam outras saídas sem duplicar o lote selecionado',()=>{
 const {db,o,ctx}=prepare();const later=structuredClone(o);later.id='AS-2';later.delivery='2091-02-01';db.orders.push(later);
 assert.equal(ctx.productionOtherCommitmentsV20261021(o.delivery,[o]).Kraft,2);
 assert.equal(ctx.productionCommittedNeedsV136(o.delivery).Kraft,4);
 assert.equal(ctx.productionOtherCommitmentsV20261021('',[]).Kraft,4);
 assert.equal(ctx.productionOtherCommitmentsV20261021('',[o,later]).Kraft,undefined);
 db.stock[0].qty=3;assert.match(ctx.catalogBagProblemV1([o]),/insuficiente/);
 later.status='Cancelado';assert.equal(ctx.catalogBagProblemV1([o]),'');
 db.stock[0].unit='g';assert.match(ctx.catalogBagProblemV1([o]),/unidade/);
 db.stock[0].unit='un';db.stock.push({...db.stock[0]});assert.match(ctx.catalogBagProblemV1([o]),/unidade/);
});
test('Agrega opções com a mesma referência e ignora serviços sem stock',()=>{
 const {o,ctx}=prepare();o.catalogExtrasV1.items.push({name:'Com fita',stock_ref:'Kraft',qty:3});
 assert.deepEqual({...ctx.catalogBagNeedsV1(o)},{Kraft:5});assert.equal(ctx.catalogBagProblemV1([o]),'');
});
test('Movimentos manuais reservam os sacos antes de qualquer gravação local',()=>{
 const {db,ctx,o}=prepare();
 let message='',attempt;
 Object.assign(ctx,{moveStockItem:{value:'Kraft'},moveStockType:{},moveStockQty:{},moveStockNote:{value:'Teste de reserva'},
  setMoveStockStateV145(){},toast(msg){message=msg},persistManualMovementV1(data){attempt=data;return false},
  document:{getElementById(){return null}}});
 vm.runInNewContext(section('moveStock','formatUnitCostV145'),ctx);
 for(const [type,amount] of [['out',4],['waste',4],['adjust',1]]){
  ctx.moveStockType.value=type;ctx.moveStockQty.value=amount;message='';
  ctx.moveStock();assert.match(message,/Reservadas · 2 un. · Livres · 3 un./);assert.equal(attempt,undefined);
  assert.equal(db.stock[0].qty,5);
 }
 ctx.moveStockType.value='out';ctx.moveStockQty.value=3;ctx.moveStock();
 assert.equal(attempt.stock[0].qty,2);
 o.status='Cancelado';ctx.moveStockQty.value=5;ctx.moveStock();assert.equal(attempt.stock[0].qty,0);
});
