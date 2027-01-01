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
 vm.runInContext(section('displayUnitV1','reportPromoKey')+section('stockPurchaseUnitInfoV1736','renameObjectKeyV1737')+section('addStock','refreshStockSelectors'),ctx);
 ctx.stockName.value=db.stock[0].name;ctx.hydrateSimpleStockFormV1736(db.stock[0]);els.stockEditReasonV145.value='Correção fictícia';
 return {ctx,els,db};
}
test('stock zero: preserves initial cost on hydration',()=>{const {ctx}=fixture();assert.equal(Number(ctx.stockUnitCost.value),2.1225);assert.equal(Number(ctx.stockQty.value),0)});
for(const qty of [0,8])test('direct cost adjustment preserves quantity '+qty,()=>{const {ctx,els,db}=fixture(qty);const before=JSON.stringify([db.products,db.productRecipes,db.purchases,db.cash]);els.stockDirectCostV20261207.value='2.55';ctx.addStock();assert.equal(db.stock[0].unitCost,2.55);assert.equal(db.stock[0].qty,qty);assert.equal(db.stockMoves.length,1);assert.equal(db.stockMoves[0].delta,0);assert.equal(db.stockMoves[0].previousUnitCost,2.1225);assert.equal(db.costMeta['Material fictício'].source,'Correção manual unitária');assert.equal(JSON.stringify([db.products,db.productRecipes,db.purchases,db.cash]),before)});
for(const invalid of ['', '-1','Infinity'])test('reject invalid cost '+JSON.stringify(invalid),()=>{const {ctx,els,db}=fixture();els.stockDirectCostV20261207.value=invalid;ctx.addStock();assert.equal(db.stock[0].unitCost,2.1225);assert.equal(db.stockMoves.length,0)});
test('requires reason',()=>{const {ctx,els,db}=fixture();els.stockDirectCostV20261207.value='2.55';els.stockEditReasonV145.value='';ctx.addStock();assert.equal(db.stock[0].unitCost,2.1225);assert.equal(db.stockMoves.length,0)});
test('unchanged cost creates no movement',()=>{const {ctx,db}=fixture();ctx.addStock();assert.equal(db.stockMoves.length,0);assert.equal(db.stock[0].unitCost,2.1225)});
test('new material purchase calculation remains independent of direct field',()=>{const {ctx,els}=fixture();ctx.editingStockIndex=null;els.stockPurchaseQtyV1736.value='2';els.stockPurchaseUnitV1736.value='kg';els.stockPurchaseTotalV1736.value='20';ctx.syncSimpleStockCreateV1736();assert.equal(Number(ctx.stockQty.value),2000);assert.equal(Number(ctx.stockUnitCost.value),0.01)});
test('Stock · a pré-visualização conserva as frações convertidas sem alterar o custo nem o saldo',()=>{
 const {ctx,els,db}=fixture(),before=JSON.stringify(db);
 ctx.editingStockIndex=null;
 for(const [qty,unit,expected] of [['0.0199996','kg','19,9996 g'],['0.0000004','l','0,0004 ml'],
   ['0.0000000004','m','0,00000004 cm'],['3','un','3 un.']]){
  els.stockPurchaseQtyV1736.value=qty;els.stockPurchaseUnitV1736.value=unit;
  els.stockPurchaseTotalV1736.value='2';ctx.syncSimpleStockCreateV1736();
  assert.equal(els.stockConvertedQtyV1736.textContent,expected);
  assert.equal(Number(ctx.stockUnitCost.value),2/Number(ctx.stockQty.value));
 }
 assert.equal(JSON.stringify(db),before);
});
test('Stock · o saldo, o mínimo e o objetivo conservam a precisão usada no cálculo da reposição',()=>{
 const {ctx,db}=fixture();
 Object.assign(ctx,{stockBody:{},ensureBaseUnitsV120(){},refreshStockSelectors(){},euro:String,escapeHtml:String,
  materialQueryV1:()=>()=>true,stockDialogTitle:{},stockHistoryDetail:{},stockDialog:{showModal(){}}});
 vm.runInContext(section('stockMatchesLevelV1','openStockLevelV1')+section('formatUnitCostV145','stockGoPurchase')+
   section('showStockHistory','loadStock'),ctx);
 db.stock[0]={name:'Cera',unit:'g',qty:19.9996,min:19.9997,target:20.00000004};
 db.stock.push({name:'Corante',unit:'ml',qty:.0004,min:0});
 db.stockMoves.push({date:'2090-05-01',item:'Cera',type:'adjust',beforeQty:19.99999996,afterQty:19.9996});
 const before=JSON.stringify(db);
 ctx.renderStock();
 const [cera,corante]=ctx.stockBody.innerHTML.split('</tr>');
 assert.match(cera,/>19,9996</);assert.match(cera,/>19,9997</);assert.match(cera,/>20,00000004</);
 assert.match(cera,/>0,00040004 g</);assert.match(cera,/>BAIXO</);
 assert.match(corante,/>0,0004</);assert.match(corante,/>OK</);
 ctx.showStockHistory(0);
 assert.match(ctx.stockHistoryDetail.innerHTML,/19,99999996 → 19,9996 g/);
 assert.match(ctx.stockHistoryDetail.innerHTML,/20,00000004 g/);
 assert.equal(JSON.stringify(db),before);
});
