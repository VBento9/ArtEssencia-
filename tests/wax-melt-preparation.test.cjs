'use strict';
// Ensaio local. Os pedidos, as fichas e as existências são inteiramente fictícios.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const pack=require('../preparation-pack-v1.js');
const ledger=require('../fragrance-ledger.js');
const {plan}=require('../wax-melt-boxes-v1.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function section(first,next){
 const a=html.indexOf('function '+first+'('),b=html.indexOf(next?'function '+next+'(':'\n',a+1);
 assert.ok(a>=0&&b>a,first);
 return html.slice(a,b)+'\n';
}
const production=section('productionLineIgnoredV148','productionUnresolvedLinesV148')
 +section('captureOrderTechnicalSnapshotV1757','productionMissingRecipesV1757')
 +section('catalogReplacesBoxV1','saleProductFilterOptionsV1754')
 +section('catalogBagNeedsV1','productionNeedsSnapshotV148')
 +section('productionOrderNeedsV12632','productionFmtQtyV12632')
 +section('productionActiveCommitmentOrdersV136','productionOrderInstructionsV136')
 +section('productionOrderBoxesV12653','productionDeliveryLabelV12653')
 +section('directOrderLineInstructionsV19158','catalogOrderExtrasHtmlV1')
 +section('productManufacturedV130','castingPiece')
 +section('isCandleProductV1853','candleCareTextV1853')
 +section('inferredProductionTypeV130LegacyV1863','technicalProductionTypeV1863')
 +section('stockByName')+section('orderAlreadyProducedIds');
function fixture(count){
 const product={name:'Wax melts de ensaio',code:'WM-ENSAIO'};
 const box='Caixa ensaio',recipe=[{item:'Fragrância',qty:0.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'}];
 const library=[['a','Aroma A'],['b','Aroma B']].map(([id,name])=>ledger.apply(
  {id,name,movements:[],catalogMinimumUnitsV1:0},
  {id:'inicial-'+id,type:'refill',quantity:'20',date:'2090-01-02',note:''}));
 const boxes=[[2,4],[5,1]].slice(0,count).map(([a,b])=>({box,capacity:6,doses:[{id:'a',qty:a},{id:'b',qty:b}]}));
 const state={orders:[],productionRuns:[],productRecipes:{[product.code]:recipe},
  stock:[{name:box,qty:3,unit:'un'},{name:'Fragrância',qty:40,unit:'ml'},{name:'Cera',qty:100,unit:'g'}]};
 const input={orderId:'FICT-001',product,library,recipe,boxes,totalDoses:6*count,state};
 const before=structuredClone(input);
 const order=plan(input);
 assert.deepEqual(input,before);
 assert.equal(order.id,input.orderId);
 const db={...state,products:[product],orders:[{...order,status:'Confirmada',delivery:'2090-04-15'}]};
 const ctx={db,dynamicPersonalizationLabelsV12658:()=>[]};
 vm.runInNewContext(production,ctx);
 const api={done:ctx.orderAlreadyProducedIds(),ignored:ctx.productionLineIgnoredV148,
  product:ctx.productionProductForLineV130,snapshot:ctx.orderSnapshotLineV1757,manufactured:ctx.productManufacturedV130,
  recipe:ctx.productionRecipeForOrderLineV1757,unit:item=>ctx.stockByName(item)?.unit,
  instructions:ctx.directOrderLineInstructionsV19158,replaces:ctx.catalogReplacesBoxV1,boxes:ctx.productionOrderBoxesV12653,
  themes:b=>ctx.productionOrderPersonalizationV12653({items:[],thematicBoxes:[b]}),candle:ctx.isCandleProductV1853};
 return {db,order:db.orders[0],ctx,api,library};
}
for(const [count,a,b] of [[1,2,4],[2,7,5]]){
 test('Preparação e necessidades de produção de wax melts com '+(count===1?'uma caixa de 6 doses':'duas caixas de 6 doses'),()=>{
  const {db,order,ctx,api,library}=fixture(count);
  const n=6*count;
  assert.equal(order.items.length,1);
  assert.equal(order.items[0].qty,n);
  assert.equal(ctx.productionOrderBoxesV12653(order),count);
  assert.deepEqual(order.thematicBoxes.map(x=>x.waxMeltDosesV1.map(d=>[d.id,d.name,d.qty])),
   [[['a','Aroma A',2],['b','Aroma B',4]],[['a','Aroma A',5],['b','Aroma B',1]]].slice(0,count));
  const messages=['Caixa 1 · 2 × Aroma A · 4 × Aroma B','Caixa 2 · 5 × Aroma A · 1 × Aroma B'].slice(0,count);
  for(const status of ['Pedido','Cancelado']){
   order.status=status;
   assert.deepEqual(pack.prepare(db.orders,api),[]);
   assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{});
   assert.equal(ledger.fragranceCommitments(db,db.orders).size,0);
  }
  order.status='Confirmada';
  ctx.captureOrderTechnicalSnapshotV1757(order);
  // As alterações posteriores à ficha não alteram a receita desta encomenda confirmada.
  db.productRecipes[order.items[0].code]=[{item:'Cera',qty:99,unit:'g'}];
  const before=JSON.stringify(db);
  const rows=pack.prepare(db.orders,api);
  assert.deepEqual(pack.totals(rows),{orders:1,make:n,pick:0,pack:0,labels:n,wicks:0});
  assert.deepEqual(rows[0].warnings,[]);
  assert.deepEqual(rows[0].packs.map(p=>[p.name,p.qty]),messages.map(()=>['Caixa ensaio',1]));
  const sets=pack.checklist(rows[0]).filter(p=>p.kind==='Conjunto');
  assert.equal(sets.length,count);
  messages.forEach((m,i)=>assert.ok(sets[i].detail.includes(m),sets[i].detail));
  const labels=[...pack.pages(rows,'labels')].flat();
  assert.equal(labels.length,n);
  assert.deepEqual(['Aroma A','Aroma B'].map(name=>labels.filter(l=>l.aroma===name).length),[a,b]);
  const needs={'Fragrância':n*0.5,'Cera':n*7,'Caixa ensaio':count};
  assert.deepEqual({...ctx.productionOrderNeedsV12632(order)},needs);
  assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},needs);
  assert.deepEqual({...ctx.productionOtherCommitmentsV20261021(order.delivery,[order])},{});
  assert.deepEqual(ledger.fragranceCommitments(db,db.orders),new Map([['a',a*500],['b',b*500]]));
  const event={id:'LOTE-ENSAIO',kind:'production',date:'2090-04-15'};
  const used=ledger.planLinkedConsumption(library,order.items[0].fragranceSelectionV1,event,ledger.apply);
  assert.deepEqual(used.map(ledger.balance),[20000-a*500,20000-b*500]);
  assert.deepEqual(ledger.planLinkedConsumption(used,order.items[0].fragranceSelectionV1,event,ledger.apply),used);
  assert.equal(JSON.stringify(db),before);
  db.productionRuns.push({orders:[order.id]});
  assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{});
  assert.equal(ledger.fragranceCommitments(db,db.orders).size,0);
  const ready=pack.prepare(db.orders,{...api,done:ctx.orderAlreadyProducedIds()});
  assert.equal(pack.totals(ready).pack,n);
  assert.deepEqual(ready[0].packs,rows[0].packs);
 });
}
