'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const html=fs.readFileSync('index.html','utf8'),funds=fs.readFileSync('funds-ledger-v1.js','utf8');
const block=(source,a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j)};
const context=()=>{const c={db:{productionRuns:[],products:[]},productionRunOrderNeedsV148:(o,r)=>r.orderMaterials?.[o.id],normText:s=>String(s||'').toLowerCase()};
vm.createContext(c);vm.runInContext(block(html,'function knownLineCostV20261202(','function dashboardCashPeriodV1769(')+block(html,'function calcOrder(o){','function saleProductFilterOptionsV1754(')+block(funds,'function orderReserveCosts(o){','function paymentBreakdown(c){'),c);
c.historicalLineCost=(line)=>({materials:1,labor:1,fixed:.5,expenses:.5,total:3,adjusted:0});return c;};
const order=()=>({id:'ENS-A',box:'Original',boxes:2,boxCostSnapshot:1,status:'Pronta',items:[{code:'ENS-P',qty:1,price:12,cost:3,costBreakdownSnapshotV1769:{materials:1,labor:1,fixed:.5,other:.5,total:3}}]});
const run=()=>({id:'RUN',orders:['ENS-A'],packagingChoicesV1:[{orderId:'ENS-A',original:'Original',actual:'Alternative',qty:2,confirmed:true}],packagingAuditV1:[{orderId:'ENS-A',original:'Original',actual:'Alternative',qty:2,unitCost:2.55,totalCost:5.1,confirmed:true}],orderMaterials:{'ENS-A':{Alternative:2,Wax:20}},materialUnitCosts:{Alternative:2.55,Wax:.05}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' vs '+b);
test('legacy orders preserve original cost and margin',()=>{const c=context(),o=order();const a=c.calcOrder(o);near(a.boxCost,2);near(a.cost,5);near(a.profit,7);assert.equal(a.packagingActual.status,'planned')});
test('confirmed actual packaging replaces original without changing sales or line costs',()=>{const c=context(),o=order(),before=JSON.stringify(o);c.db.productionRuns=[run()];const a=c.calcOrder(o);near(a.total,12);near(a.itemCost,3);near(a.boxCost,5.1);near(a.cost,8.1);near(a.profit,3.9);near(a.margin,.325);assert.equal(JSON.stringify(o),before)});
test('dashboard production cost does not count original packaging twice',()=>{const c=context();c.db.productionRuns=[run()];const a=c.dashboardOrderCostComponentsV1769(order());near(a.materials,6.1);near(a.recordedMaterials,6.1);near(a.plannedMaterials,3);near(a.materialVariance,3.1);near(a.total,8.1);assert.equal(a.productionMaterials,true)});
test('funds uses same actual packaging cost and preserves other rubrics',()=>{const c=context();c.db.productionRuns=[run()];const a=c.orderReserveCosts(order());near(a.materials,6.1);near(a.labor,1);near(a.fixed,.5);near(a.expenses,.5)});
test('invalid or inconsistent audit is not treated as verified cost',()=>{const c=context(),r=run();r.packagingAuditV1[0].totalCost=0;c.db.productionRuns=[r];assert.equal(c.calcOrder(order()).missingCost,true);assert.equal(c.orderReserveCosts(order()),null);assert.equal(c.dashboardOrderCostComponentsV1769(order()).missing,true)});
test('missing audit or duplicate run is not treated as verified',()=>{const c=context(),r=run();r.packagingAuditV1=[];c.db.productionRuns=[r];assert.equal(c.orderPackagingCostActualV1(order()).status,'invalid');c.db.productionRuns=[run(),run()];assert.equal(c.orderPackagingCostActualV1(order()).status,'invalid')});
test('cost remains frozen when current stock changes or is renamed',()=>{const c=context(),r=run();r.orderMaterials['ENS-A']={Renamed:2,Wax:20};r.materialUnitCosts={Renamed:2.55,Wax:.05};c.db.productionRuns=[r];c.db.stock=[{name:'Renamed',unitCost:99}];near(c.calcOrder(order()).boxCost,5.1);near(c.dashboardOrderCostComponentsV1769(order()).total,8.1)});
test('removed order is no longer matched to a shared production',()=>{const c=context(),r=run();r.orders=['ENS-B'];c.db.productionRuns=[r];near(c.calcOrder(order()).boxCost,2)});
test('other order on same run retains its own planned packaging',()=>{const c=context(),r=run();r.orders.push('ENS-B');c.db.productionRuns=[r];near(c.calcOrder({...order(),id:'ENS-B'}).boxCost,2)});

test('preview adapter strips only the original packaging, preserves recipe quantities and reserves future commitments',()=>{
 const orders=[{id:'A',box:'Original',boxes:2,status:'Em produção'},{id:'B',box:'Alternative',boxes:1,status:'Confirmada',delivery:'2027-01-01'}];
 const planner=require('../production-packaging-alternatives-v1.js');
 const ctx={db:{orders,packaging:[{name:'Original',capacity:6},{name:'Alternative',capacity:6}],stock:[{name:'Original',qty:0,unit:'un',unitCost:1},{name:'Alternative',qty:4,unit:'un',unitCost:2.55},{name:'Wax',qty:100,unit:'g',unitCost:.05}]},orderAlreadyProducedIds:()=>new Set(),productionUnresolvedLinesV148:()=>[],productionMissingRecipesV1757:()=>[],productionNeedsSnapshotV148:n=>({...n}),productionOrderNeedsV12632:o=>o.id==='A'?{Original:2,Wax:20}:{Alternative:1,Wax:10},orderPackagingStockNeedV1757:o=>({name:o.box,qty:o.boxes}),ArtEssenciaProductionPackagingV1:planner};
 vm.createContext(ctx);
 vm.runInContext(block(html,'function stableStringify(','function dataFingerprint(')+block(html,'function productionPackagingSnapshotV1(','async function consumeProduction('),ctx);
 const snapshot=ctx.productionPackagingSnapshotV1([orders[0]]);
 assert.equal(snapshot.orderRecipeNeeds.A.Original,undefined);assert.equal(snapshot.orderRecipeNeeds.A.Wax,20);assert.equal(snapshot.committed.Alternative,1);
 const choices=[{orderId:'A',original:'Original',actual:'Alternative',qty:2,confirmed:true}];
 const confirmation={choices,snapshotSignature:ctx.stableStringify(snapshot)};
 const result=ctx.productionPackagingReviewConfirmedV1(snapshot,confirmation);
 assert.equal(result.materials.Alternative,2);assert.equal(result.materials.Original,undefined);assert.equal(result.materials.Wax,20);
 ctx.db.stock[1].qty=2;
 assert.throws(()=>ctx.productionPackagingReviewConfirmedV1(ctx.productionPackagingSnapshotV1([orders[0]]),confirmation),/mudaram/);
});
test('packaging trial is opt-in and limited to the isolated preview',()=>{
 const url='https://thqhyetvxledlgjdtmzp.supabase.co';
 const ctx={isolatedPreviewConfig:{url},cloudCfg:()=>({url}),location:{hostname:'art-essencia-test.vercel.app',search:'?packagingTrial=1'},URLSearchParams,ArtEssenciaProductionPackagingV1:{},ArtEssenciaProductionPackagingReviewV1:{}};
 vm.createContext(ctx);vm.runInContext(block(html,'function productionPackagingIsolatedV1(','function productionPendingRpcV20261202('),ctx);
 assert.equal(ctx.productionPackagingPreviewEnabledV1(),true);
 ctx.location.search='';assert.equal(ctx.productionPackagingPreviewEnabledV1(),false);
 ctx.location.search='?packagingTrial=1';ctx.cloudCfg=()=>({url:'https://production.example'});assert.equal(ctx.productionPackagingPreviewEnabledV1(),false);
});

test('official packaging activation requires explicit release flag and canonical project',()=>{
 const url='https://ihtsonqnnlrxvorfrarl.supabase.co';
 const ctx={isolatedPreviewConfig:null,productionPackagingReleaseV1:false,cloudCfg:()=>({url}),location:{hostname:'art-essencia.vercel.app',protocol:'https:',search:'?packagingTrial=1'},URLSearchParams,ArtEssenciaProductionPackagingV1:{},ArtEssenciaProductionPackagingReviewV1:{}};
 vm.createContext(ctx);vm.runInContext(block(html,'function productionPackagingIsolatedV1(','function productionPendingRpcV20261202('),ctx);
 assert.equal(ctx.productionPackagingPreviewEnabledV1(),false);
 ctx.productionPackagingReleaseV1=true;assert.equal(ctx.productionPackagingPreviewEnabledV1(),true);
 ctx.cloudCfg=()=>({url:'https://other.example'});assert.equal(ctx.productionPackagingPreviewEnabledV1(),false);
 ctx.cloudCfg=()=>({url});ctx.location.protocol='http:';assert.equal(ctx.productionPackagingPreviewEnabledV1(),false);
});
test('reversal recovery accepts only matching archived session and authoritative order response',()=>{
 const ctx={};vm.createContext(ctx);
 vm.runInContext(block(html,'function stableStringify(','function dataFingerprint(')+block(html,'function productionPackagingReversalResponseV1(','function requestProductionPackagingReversalV1('),ctx);
 const pending={orderIds:['ENS-A'],args:{p_run_id:'RUN',p_reason:'Erro de registo'}};
 const response={state:{data:{productionRuns:[],settings:{productionPackagingReversalsV1:[{run:{id:'RUN',orders:['ENS-A']},reason:'Erro de registo'}]}}},orders:[{status:'Em produção',data:{id:'ENS-A',status:'Em produção'}}]};
 assert.equal(ctx.productionPackagingReversalResponseV1(response,pending),true);
 assert.equal(ctx.productionPackagingReversalResponseV1({...response,orders:[]},pending),false);
 assert.equal(ctx.productionPackagingReversalResponseV1(response,{...pending,args:{...pending.args,p_reason:'Outra razão'}}),false);
 response.state.data.productionRuns.push({id:'RUN'});
 assert.equal(ctx.productionPackagingReversalResponseV1(response,pending),false);
});
