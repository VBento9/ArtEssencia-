const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function section(start,end){const a=html.indexOf('function '+start+'('),b=html.indexOf('function '+end+'(',a+1);assert.ok(a>=0&&b>a);return html.slice(a,b);}
function fixture(){
 const db={products:[{code:'A'}],productionRuns:[]};
 const api=new Function('db',`
 const normText=x=>x;
 const productCostBreakdownV110=()=>({total:6,materials:2,labor:4,fixed:0,other:0});
 const productCostSnapshotV134=()=>({cost:7});
 const productionRunOrderNeedsV148=(o,r)=>r.orderMaterials[o.id];
 const pct=x=>x+'%';const euro=x=>x+'€';
 `+section('knownLineCostV20261202','dashboardCashPeriodV1769')+section('ensureLineCostSnapshotV134','ensureHistoricalCostSnapshotsV134')+section('calcOrder','saleProductFilterOptionsV1754')+section('reportOrderFinanceV20261202','reportPeriodData')+`
 return {knownLineCostV20261202,ensureLineCostSnapshotV134,dashboardOrderCostComponentsV1769,reportOrderFinanceV20261202,summarizeReportFinanceV20261202,reportCostLabelV20261202};
 `)(db);
 return {db,...api};
}
const order=()=>({id:'O',paid:5,items:[{code:'A',qty:1,price:15,cost:6,costBreakdownSnapshotV1769:{materials:2,labor:4,fixed:0,other:0,total:6}}]});
test('unknown cost is not zero',()=>{const f=fixture();for(const x of [null,undefined,'',' ',false,-1,NaN])assert.equal(f.knownLineCostV20261202(x),false);assert.equal(f.knownLineCostV20261202(0),true);});
test('historical costs are not reconstructed with current prices',()=>{const f=fixture();assert.equal(f.ensureLineCostSnapshotV134({code:'A',cost:null},'order_migration_v134').cost,null);assert.equal(f.ensureLineCostSnapshotV134({code:'A',cost:null},'sale_save').cost,7);assert.equal(f.ensureLineCostSnapshotV134({code:'B',cost:null},'sale_save').cost,null);});
test('production variance is exposed, not silently discarded',()=>{const f=fixture();f.db.productionRuns=[{orders:['O'],orderMaterials:{O:{wax:1}},materialUnitCosts:{wax:3}}];const b=f.dashboardOrderCostComponentsV1769(order());assert.equal(b.total,6);assert.equal(b.materialVariance,1);assert.equal(b.productionMaterials,false);});
test('incomplete production data are not interpreted as zero',()=>{const f=fixture();f.db.productionRuns=[{orders:['O'],orderMaterials:{O:{wax:1}},materialUnitCosts:{wax:null}}];assert.equal(f.dashboardOrderCostComponentsV1769(order()).recordedMaterials,null);});
test('report with known cost and global discount',()=>{const f=fixture(),o=order();o.discountTotal=2;const r=f.reportOrderFinanceV20261202(o);assert.equal(r.total,13);assert.equal(r.profit,7);assert.equal(r.margin,7/13);});
test('missing cost suppresses individual and period profit, not turnover',()=>{const f=fixture(),a=order(),b={items:[{qty:1,price:10,cost:null}]};const r=f.reportOrderFinanceV20261202(b);assert.equal(r.profit,null);assert.equal(r.margin,null);const s=f.summarizeReportFinanceV20261202([a,b]);assert.equal(s.total,25);assert.equal(s.paid,5);assert.equal(s.profit,null);assert.equal(s.missingOrders,1);});
test('formatting distinguishes zero from unavailable',()=>{const f=fixture();assert.equal(f.reportCostLabelV20261202(null),'N/D');assert.equal(f.reportCostLabelV20261202(0),'0€');assert.equal(f.summarizeReportFinanceV20261202([]).margin,null);});
