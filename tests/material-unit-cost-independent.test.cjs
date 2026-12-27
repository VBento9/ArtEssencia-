const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function section(a,b){const start=html.indexOf('function '+a+'('),end=html.indexOf('function '+b+'(',start+1);assert.ok(start>=0&&end>start);return html.slice(start,end)}
function fixture(qty=0,cost=2.1225){
 const els=new Proxy({}, {get(o,k){return o[k]??=( {value:'',textContent:'',classList:{toggle(){},add(){},remove(){}}} )}});
 const db={stock:[{name:'Material fictício',qty,unit:'un',unitCost:cost,min:0,target:null,preferredSupplier:'',imageUrl:''}],stockMoves:[],costMeta:{},purchases:[],cash:[],products:[{code:'TEST',price:15}],productRecipes:{TEST:[{item:'Material fictício',qty:1}]}};
 const ctx={db,document:{getElementById:id=>els[id]},editingStockIndex:0,stockImageBusyV1925:false,toast(){},operationWarning(){},setStockSaveStateV143(){},materialMarginImpactCaptureV20261202(){return []},save(){return true},resetStockFormV145(){},formatUnitCostV145:v=>String(v)};
 for(const id of ['stockName','stockQty','stockUnit','stockUnitCost','stockMin','stockTarget'])ctx[id]=els[id];
 vm.createContext(ctx);
 vm.runInContext(section('stockPurchaseUnitInfoV1736','renameObjectKeyV1737')+section('addStock','refreshStockSelectors'),ctx);
 ctx.stockName.value=db.stock[0].name;ctx.hydrateSimpleStockFormV1736(db.stock[0]);els.stockEditReasonV145.value='Correção fictícia';
 return {ctx,els,db};
}
test('stock zero: preserves initial cost on hydration',()=>{const {ctx}=fixture();assert.equal(Number(ctx.stockUnitCost.value),2.1225);assert.equal(Number(ctx.stockQty.value),0)});
for(const qty of [0,8])test('direct cost adjustment preserves quantity '+qty,()=>{const {ctx,els,db}=fixture(qty);const before=JSON.stringify([db.products,db.productRecipes,db.purchases,db.cash]);els.stockDirectCostV20261207.value='2.55';ctx.addStock();assert.equal(db.stock[0].unitCost,2.55);assert.equal(db.stock[0].qty,qty);assert.equal(db.stockMoves.length,1);assert.equal(db.stockMoves[0].delta,0);assert.equal(db.stockMoves[0].previousUnitCost,2.1225);assert.equal(db.costMeta['Material fictício'].source,'Correção manual unitária');assert.equal(JSON.stringify([db.products,db.productRecipes,db.purchases,db.cash]),before)});
for(const invalid of ['', '-1','Infinity'])test('reject invalid cost '+JSON.stringify(invalid),()=>{const {ctx,els,db}=fixture();els.stockDirectCostV20261207.value=invalid;ctx.addStock();assert.equal(db.stock[0].unitCost,2.1225);assert.equal(db.stockMoves.length,0)});
test('requires reason',()=>{const {ctx,els,db}=fixture();els.stockDirectCostV20261207.value='2.55';els.stockEditReasonV145.value='';ctx.addStock();assert.equal(db.stock[0].unitCost,2.1225);assert.equal(db.stockMoves.length,0)});
test('unchanged cost creates no movement',()=>{const {ctx,db}=fixture();ctx.addStock();assert.equal(db.stockMoves.length,0);assert.equal(db.stock[0].unitCost,2.1225)});
test('new material purchase calculation remains independent of direct field',()=>{const {ctx,els}=fixture();ctx.editingStockIndex=null;els.stockPurchaseQtyV1736.value='2';els.stockPurchaseUnitV1736.value='kg';els.stockPurchaseTotalV1736.value='20';ctx.syncSimpleStockCreateV1736();assert.equal(Number(ctx.stockQty.value),2000);assert.equal(Number(ctx.stockUnitCost.value),0.01)});
