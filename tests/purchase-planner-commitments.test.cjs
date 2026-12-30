'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const {snapshot,suggest,groups}=require('../purchase-planner-v1.js');
const base=path.join(__dirname,'..','index.html');
const html=fs.readFileSync(fs.existsSync(base)?base:'index.html','utf8');
const use=[
 'orderAlreadyProducedIds','productionActiveCommitmentOrdersV136','productionCommittedNeedsV136',
 'productionOrderNeedsV12632','productionLineIgnoredV148','productionRecipeForOrderLineV1757',
 'productionProductForLineV130','orderSnapshotLineV1757','productManufacturedV130','stockByName',
 'orderPackagingStockNeedV1757','catalogBagNeedsV1','catalogReservedBagsV1','catalogReplacesBoxV1',
 'productionUnresolvedLinesV148','productionMissingRecipesV1757','purchaseIsTestVoidedV1770',
 'purchaseStatusV135','stockTargetValueV135','catalogBagProblemV1'
];
const actual=use.map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.indexOf('\n',start);
 return html.slice(start,html[first-1]==='}'?first:html.indexOf('\n}',first)+2);
}).join('\n');
const today='2027-01-19',later='2027-01-26';
const bag=(id,delivery=today,qty=2)=>({id,delivery,status:'Em produção',items:[],
 catalogExtrasV1:{items:[{stock_ref:'Saco',qty}]}});
const purchase={id:'COM-1',item:'Saco',qty:1,baseUnit:'un',status:'ordered',date:'2027-01-16',expectedReceiptV1:'2027-01-20'};
function check({orders=[bag('A'),bag('B',later)],stock={},purchases=[],productionRuns=[]}={}){
 const db={stock:[{name:'Saco',unit:'un',qty:3,min:0,...stock}],orders,productionRuns,purchases};
 const api={db},before=structuredClone(db);
 vm.runInNewContext(actual,api);
 const result=snapshot(db,{done:api.orderAlreadyProducedIds,committed:api.productionCommittedNeedsV136,
  orderNeeds:api.productionOrderNeedsV12632,bagNeeds:api.catalogBagNeedsV1,missing:api.productionMissingRecipesV1757,
  unresolved:api.productionUnresolvedLinesV148,voided:api.purchaseIsTestVoidedV1770,
  status:api.purchaseStatusV135,target:api.stockTargetValueV135,today:()=>today});
 const problem=api.catalogBagProblemV1([orders[0]]);
 assert.deepEqual(db,before);
 return {...result,problem,row:result.rows[0]};
}
test('Compras · chegada depois da primeira entrega não liberta sacos já reservados',()=>{
 const {problem,row}=check({purchases:[purchase]});
 assert.match(problem,/Stock insuficiente/);
 assert.deepEqual([row.physical,row.held,row.short,row.incoming],[3,4,1,1]);
 assert.equal(suggest(row,true,'orders').suggested,0);
 assert.equal(groups([suggest(row)],'','','deadline').length,1);
 assert.deepEqual(row.schedule.risks,[{due:today,qty:2,ids:['A'],missing:1,sameDay:false,after:true}]);
 const same=check({purchases:[{...purchase,expectedReceiptV1:today}]}).row;
 assert.equal(same.schedule.risks[0].sameDay,true);
});
test('Compras · referências de receção repetidas exigem revisão sem duplicar o saldo previsto',()=>{
 const {rows,alerts}=check({purchases:[purchase,{...purchase}]});
 assert.equal(rows.length,0);assert.match(alerts.join(' '),/Saco.*repetida/i);
 const separate=check({purchases:[purchase,{...purchase,id:'COM-2'}]});
 assert.equal(separate.row.incoming,2);
});
test('Compras · valores de stock que a Produção rejeita não dão sacos livres',()=>{
 for(const bad of [{qty:'3'},{unit:'g'}]){
  const {problem,alerts,rows}=check({stock:bad});
  assert.match(problem,/Confirma o artigo/);assert.equal(rows.length,0);
  assert.match(alerts.join(' '),/Saco/);
 }
});
test('Compras · não repetir a mesma falta nem reservar novamente encomendas produzidas',()=>{
 const {row}=check();
 assert.deepEqual(row.schedule.risks.map(r=>[r.due,r.missing]),[[today,1]]);
 const completed=check({productionRuns:[{orders:['B']}]});
 assert.equal(completed.problem,'');assert.equal(completed.row.free,1);assert.equal(completed.row.schedule,null);
 const box={id:'B',delivery:later,status:'Confirmada',items:[],box:'Saco',boxes:2};
 const regular=check({orders:[bag('A'),box],purchases:[purchase]});
 assert.equal(regular.problem,'');assert.deepEqual(regular.row.schedule.risks,[]);
});
