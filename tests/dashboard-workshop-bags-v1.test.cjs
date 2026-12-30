'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function read(name){
 const file=path.resolve(__dirname,'..',name);
 return fs.readFileSync(fs.existsSync(file)?file:path.resolve(name),'utf8');
}
const html=read('index.html');
const helpers=(
 'dashboardProductionPendingV1 productionReadyOnlyV1 orderAlreadyProducedIds '+
 'productionLineIgnoredV148 productionProductForLineV130 productManufacturedV130 '+
 'orderSnapshotLineV1757 productionRecipeForOrderLineV1757 productionOrderNeedsV12632 '+
 'orderPackagingStockNeedV1757 catalogReplacesBoxV1 stockByName catalogBagNeedsV1 '+
 'productionOtherCommitmentsV20261021 productionActiveCommitmentOrdersV136 '+
 'catalogReservedBagsV1 catalogBagProblemV1 productionMissingRecipesV1757 productionUnresolvedLinesV148 '+
 'stockTargetValueV135 stockMatchesLevelV1 purchaseStatusV135 purchaseIsTestVoidedV1770'
).split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const today='2027-01-19',later='2027-01-26';
const order=(id,delivery=today,qty=2)=>({id,delivery,status:'Em produção',
 items:[{code:'V',name:'Vela',qty:1,fulfillment:'ready'}],
 catalogExtrasV1:{items:[{stock_ref:'Saco',qty}]}
});
function inspect({orders=[order('A')],stock={},cutoff=today,purchases=[],productionRuns=[]}={}){
 const db={orders,productionRuns,purchases,stock:[{name:'Saco',qty:3,unit:'un',...stock}]};
 const before=structuredClone(db),ctx=vm.createContext({db,module:{exports:{}}});
 vm.runInContext(helpers+'\n'+read('dashboard-workshop-v1.js'),ctx);
 const plan=ctx.module.exports.plan(today);
 const problem=ctx.catalogBagProblemV1(plan.orders);
 ctx.aeWorkshopTotalsV1=ctx.module.exports.totals;ctx.module={exports:{}};
 vm.runInContext(read('dashboard-supplies-v1.js'),ctx);
 const forecast=ctx.module.exports.forecast(cutoff,today);
 assert.deepEqual(db,before);
 return structuredClone({problem,plan,material:plan.materials[0],stock:forecast.rows.find(r=>r.name==='Saco')});
}
test('Plano diário e previsão usam as unidades e quantidades de sacos aceites pela Produção',()=>{
 for(const bad of [{qty:'3'},{unit:'un.'},{unit:'g'}]){
  const {problem,plan,material,stock}=inspect({stock:bad});
  assert.match(problem,/Confirma o artigo/);
  assert.equal(stock.invalid,true);
  assert.equal(plan.blocked,true);
  assert.equal(material.known,false);
  assert.equal(material.free,null);
 }
 for(const unit of ['un','unidades','unidade','uni']){
  const {problem,plan,material,stock}=inspect({stock:{unit}});
  assert.equal(problem,'');assert.equal(plan.blocked,false);assert.equal(material.free,3);assert.equal(stock.balance,1);
 }
});
test('Dois sacos necessários hoje com dois já reservados em três revelam a falta hoje',()=>{
 for(const delivery of [later,''])for(const cutoff of [today,later,'9999-12-31']){
  const orders=[order('A'),order('B',delivery)];
  const purchases=[{id:'P',item:'Saco',qty:1,baseUnit:'un',date:today,status:'ordered',expectedReceiptV1:'2027-01-20'}];
  const {problem,material,stock}=inspect({orders,cutoff,purchases});
  assert.match(problem,/Stock insuficiente/);
  assert.deepEqual([material.prior,material.free,material.short],[2,1,1]);
  assert.deepEqual([stock.need,stock.balance,stock.gap,stock.firstGap],[4,-1,1,today]);
  assert.match(stock.lines[0].when,/Após a primeira falta/);
  assert.equal(stock.buy,0);assert.equal(stock.review,true);
 }
});
test('As reservas satisfeitas não antecipam uma falta e as embalagens comuns continuam por prazo',()=>{
 const orders=[order('A'),order('B',later)];
 const done=inspect({orders,productionRuns:[{orders:['B']}]});
 assert.equal(done.problem,'');assert.equal(done.material.prior,0);
 assert.equal(done.stock.need,2);assert.equal(done.stock.firstGap,'');
 const box={...order('C',later),catalogExtrasV1:null,box:'Saco',boxes:2};
 const normal=inspect({orders:[orders[0],box],cutoff:later});
 assert.equal(normal.problem,'');assert.equal(normal.material.prior,0);
 assert.equal(normal.stock.firstGap,later);assert.equal(normal.stock.need,4);
});
