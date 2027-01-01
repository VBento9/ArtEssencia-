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
test('Stock · zero explícito reabre como zero e apagar a quantidade não esgota o material',()=>{
 for(const qty of [0,20]){
  const {ctx,els,db}=fixture(qty),before=JSON.stringify(db);
  assert.equal(String(els.stockPurchaseQtyV1736.value),String(qty));
  els.stockPurchaseQtyV1736.value='';ctx.syncSimpleStockCreateV1736();
  assert.equal(els.stockConvertedQtyV1736.textContent,'—');
  els.stockDirectCostV20261207.value='3';ctx.addStock();assert.equal(JSON.stringify(db),before);
 }
});
test('Stock · mudar até uma fração mínima exige motivo e cria um único acerto',()=>{
 const {ctx,els,db}=fixture(4e-10);
 els.stockPurchaseQtyV1736.value='0';els.stockEditReasonV145.value='';ctx.addStock();
 assert.equal(db.stock[0].qty,4e-10);assert.equal(db.stockMoves.length,0);
 els.stockEditReasonV145.value='Contagem fictícia';ctx.addStock();
 assert.equal(db.stock[0].qty,0);assert.equal(db.stockMoves.length,1);assert.equal(db.stockMoves[0].delta,-4e-10);
});
test('Stock · os dados atuais prevalecem sobre uma edição desatualizada',()=>{
 for(const [key,value] of Object.entries({name:'Outro artigo',unit:'g',qty:21,unitCost:1,min:4,target:30,preferredSupplier:'Outro',imageUrl:'imagem.png'})){
  const {ctx,els,db}=fixture(20);
  db.stock[0][key]=value;const original=JSON.stringify(db);
  els.stockPurchaseQtyV1736.value='15';ctx.addStock();assert.equal(JSON.stringify(db),original,key);
 }
});
test('Stock · mudar os campos durante a confirmação invalida o resumo sem iniciar o histórico',()=>{
 for(const [field,value] of Object.entries({stockMinPurchaseV1736:'2',stockTargetPurchaseV1736:'40',stockPreferredSupplier:'Outro',stockImageUrlV1771:'imagem.png'})){
  const {ctx,els,db}=fixture(20);delete db.stockMoves;
  const before=JSON.stringify(db);let accept;
  ctx.aeReviewStockV1=(title,lines,label,fn)=>{accept=fn};
  for(const id of ['stockPurchaseQtyV1736','stockDirectCostV20261207','stockPurchaseTotalV1736','stockMinPurchaseV1736','stockTargetPurchaseV1736'])els[id].validity={};
  els.stockPurchaseQtyV1736.value='10';ctx.addStock(true);
  assert.equal(JSON.stringify(db),before);els[field].value=value;accept();
  assert.equal(JSON.stringify(db),before,field);
 }
});
test('Stock · uma conversão impossível nunca cria um saldo ou um custo zero',()=>{
 for(const [quantity,unit,total] of [['1e306','kg','10'],['1e-310','g','1'],['1e200','g','1e-200']]){
  const {ctx,els,db}=fixture(),before=JSON.stringify(db);
  ctx.editingStockIndex=null;ctx.stockName.value='Segundo material';
  els.stockPurchaseQtyV1736.value=quantity;els.stockPurchaseUnitV1736.value=unit;els.stockPurchaseTotalV1736.value=total;
  ctx.addStock();assert.equal(JSON.stringify(db),before);assert.equal(els.stockUnitCostPreviewV1736.textContent,'—');
 }
});
test('Stock · a confirmação e o histórico distinguem valores que parecem iguais após formatação',()=>{
 const {ctx,db,els}=fixture(1.0000000001,.0010001);
 Object.assign(ctx,{stockDialogTitle:{},stockHistoryDetail:{},stockDialog:{showModal(){}},stockTargetValueV135:()=>0,euro:String,escapeHtml:String});
 vm.runInContext(section('formatUnitCostV145','stockGoPurchase')+section('showStockHistory','loadStock'),ctx);
 let accept,summary;
 ctx.aeReviewStockV1=(title,lines,label,fn)=>{accept=fn;summary=lines.join(' ')};
 for(const id of ['stockPurchaseQtyV1736','stockDirectCostV20261207','stockPurchaseTotalV1736','stockMinPurchaseV1736','stockTargetPurchaseV1736'])els[id].validity={};
 els.stockPurchaseQtyV1736.value='1.0000000002';els.stockDirectCostV20261207.value='0.0010002';
 ctx.addStock(true);assert.equal(db.stockMoves.length,0);accept();ctx.showStockHistory(0);
 for(const text of [summary,ctx.stockHistoryDetail.innerHTML]){
  for(const n of ['1,0000000001','1,0000000002','0,0010001','0,0010002'])assert.ok(text.includes(n),n);
 }
 assert.equal(db.stockMoves.length,2);
});
