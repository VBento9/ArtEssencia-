'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
function part(start,end){
 const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
 assert.ok(a>=0&&b>a,start);
 return html.slice(a,b);
}
const line=start=>part(start,'\n');
const block=name=>part('function '+name+'(','\n}')+'\n}';
const helpers=[
 part('function materialUnitCost(', 'function productEditionExtraLaborCost('),
 part('function productNullableNumberV110(', 'function productLaborCostV110('),
 block('normalizeProductAvailabilityV1244'),block('recipeLinesForCodeV1805'),
 block('productHasPvpV1'),block('productMarginV1'),
 ...['stockByName','productManufacturedV130','productArchivedV1803','productUsableV1803',
  'productCostBreakdownV110','calculatedProductCost','artessenciaPricingRoundStepV1251',
  'artessenciaPriceHealthV1251','productTechSheetStateV146','productPublicDescriptionV1762',
  'productCompletenessV1762'].map(name=>line('function '+name+'('))
].join('\n');
const review=source('product-cost-review-v1.js');
const product={code:'V',name:'Vela',price:8,laborMinutes:15,otherCost:0.1,
 shopDescription:'Vela de lavanda',shopImageUrl:'vela.png'};
const settings={pricingLaborMode:'hourly',pricingHourlyRate:8,pricingProductiveHoursMonthly:100,
 pricingFixedCosts:[{name:'Espaço',value:200}],pricingGlobalWastePctV1802:5,
 pricingElectricityHourlyV1802:0.4,pricingSeasonalLaborPctV1802:25,
 pricingDefaultMarginPct:40,priceRoundStep:0.5};
const wax={name:'Cera',unit:'g',unitCost:0.02};
const recipe=[{item:'Cera',qty:100}];
function inspect(changes={},data={},draft={code:'__NEW_PRODUCT_DRAFT__',lines:[]}){
 const p={...product,...changes};
 const db={products:[p],stock:[wax],productRecipes:{V:recipe},settings,...data};
 const before=structuredClone({db,p,draft});
 const context=vm.createContext({db,window:{},module:{exports:{}},editingProductCodeV147:null,newProductRecipeDraftV1805:draft});
 vm.runInContext(helpers+'\n'+review,context);
 const fn=context.module.exports.aeProductCostReviewV1;
 assert.equal(fn,context.window.aeProductCostReviewV1);
 const result=structuredClone(fn(p));
 assert.equal(context.db,db);
 assert.deepEqual({db,p,draft},before,'A consulta não altera o produto, a ficha, o stock ou o rascunho');
 return result;
}
function incomplete(result){
 const {health,breakdown,cost,suggested,margin}=result;
 assert.deepEqual([health,breakdown,cost,suggested,margin],['incomplete',null,null,null,null]);
 assert.ok(result.issues.length);
}

test('Ficha · custo unitário completo e margem sobre o PVP, sem repetir o rateio dos fixos',()=>{
 const {price,cost,margin,target,suggested,tech,health,breakdown,lines,issues}=inspect({cost:999,onlinePrice:30});
 assert.deepEqual([price,cost,margin,target,suggested,tech,health],[8,4.8,40,40,8,'Válida','good']);
 assert.deepEqual(lines,[{item:'Cera',qty:100,unit:'g',cost:2}]);
 assert.deepEqual(['materials','labor','fixed','energy','waste','other','editionLabor'].map(k=>breakdown[k]),[2,2,.5,.1,.1,.1,0]);
 assert.deepEqual(issues,[]);
});

test('Ficha · salário, edição sazonal e arredondamento do preço para cima',()=>{
 const options={...settings,pricingLaborMode:'salary',pricingSalaryMonthly:800,pricingHourlyRate:500};
 const {cost,margin,suggested,health,breakdown}=inspect({availabilityType:'edition'},{settings:options});
 assert.deepEqual([cost,margin,suggested,health,breakdown.editionLabor],[5.3,33.75,9,'warn',.5]);
});

test('Ficha · distingue o prejuízo de uma margem positiva abaixo da meta individual',()=>{
 const loss=inspect({price:4}),low=inspect({price:8,marginPct:50});
 assert.deepEqual([loss.health,loss.margin,low.health,low.target,low.suggested],['loss',-20,'warn',50,10]);
 assert.ok(loss.issues.includes('PVP abaixo do custo')&&low.issues.includes('Margem abaixo do objetivo'));
 assert.equal(inspect({marginPct:0}).target,0);
});

test('Ficha · o preço direto é independente da apresentação do preço público',()=>{
 for(const publicPriceMode of ['quote','from']){
  const {price,margin,health}=inspect({publicPriceMode});
  assert.deepEqual([price,margin,health],[8,40,'good']);
 }
 const missing=inspect({publicPriceMode:'quote',price:0,onlinePrice:20});
 assert.deepEqual([missing.health,missing.price,missing.margin,missing.suggested],['missing',null,null,8]);
 assert.match(missing.issues.join(' '),/consulta/);
});

test('Ficha · não confunde uma receita vazia, um rascunho ou um produto de revenda com custo zero',()=>{
 const empty=inspect({},{productRecipes:{}}),external=inspect({manufactured:false,cost:8});
 const draft=inspect({},{},{code:'V',lines:[{item:'Cera',qty:1}]});
 for(const r of [empty,external,draft,inspect({active:false}),inspect({archivedV1803:true}),inspect({code:''})])incomplete(r);
 assert.deepEqual([empty.tech,external.tech,draft.tech],['Sem materiais','Não produzido','Rascunho']);
 assert.deepEqual(draft.lines,[]);
});

test('Ficha · bloqueia referências e materiais repetidos sem escolher a primeira ocorrência',()=>{
 for(const options of [
  {products:[product,{...product,code:' v '}]},
  {productRecipes:{V:[...recipe,{item:'Cera',qty:20}]}},
  {stock:[wax,{...wax,unitCost:.3}]}
 ]){
  const result=inspect({},options);
  incomplete(result);
  assert.match(result.issues.join(' '),/repetid/);
  assert.ok(result.lines.every(row=>row.cost===null));
 }
});

test('Ficha · custos parciais nunca determinam uma margem ou preço sugerido',()=>{
 const r=inspect({},{productRecipes:{V:[...recipe,{item:'Pavio',qty:1}]}});
 incomplete(r);
 assert.deepEqual(r.lines.map(x=>x.cost),[2,null]);
 for(const unitCost of [null,undefined,'',' ',false,'abc',Infinity,-1,0]){
  incomplete(inspect({},{stock:[{...wax,unitCost}]}));
 }
 const zero=inspect({},{stock:[{...wax,unitCost:0}],costMeta:{Cera:{packPrice:0,packQty:100}}});
 assert.deepEqual([zero.cost,zero.lines[0].cost],[2.7,0]);
});

test('Ficha · unidades, quantidades e registos inválidos deixam o custo por apurar',()=>{
 for(const options of [
  {stock:[null]},{stock:[{...wax,unit:''}]},{stock:null},{productRecipes:{V:[null]}},
  ...[0,-1,'',Infinity,'abc'].map(qty=>({productRecipes:{V:[{item:'Cera',qty}]}}))
 ])incomplete(inspect({},options));
});

test('Ficha · configuração inválida não ativa taxas implícitas nem custos parciais',()=>{
 incomplete(inspect({laborMinutes:null}));
 incomplete(inspect({otherCost:-1}));
 incomplete(inspect({},{settings:null}));
 for(const changes of [{pricingLaborMode:'salary',pricingSalaryMonthly:null},{pricingHourlyRate:0},
  {pricingFixedCosts:[{value:null}]},{pricingProductiveHoursMonthly:0},{pricingGlobalWastePctV1802:125}]){
  incomplete(inspect({},{settings:{...settings,...changes}}));
 }
 const r=inspect({},{settings:{...settings,pricingDefaultMarginPct:null}});
 assert.deepEqual([r.cost,r.margin,r.target,r.suggested,r.health],[4.8,40,null,null,'incomplete']);
});

test('Ficha · fotografia, descrição e revisão do catálogo não alteram a margem',()=>{
 const r=inspect({shopImageUrl:'',shopDescription:'4 x 8',aprecoImportIdV1753:'P',tagsV1753:['Por rever']});
 assert.deepEqual([r.cost,r.margin,r.health],[4.8,40,'good']);
 assert.deepEqual(r.issues,['Falta a fotografia','Falta a descrição','Produto marcado para revisão']);
});

function costView(stock=[wax],changes={}){
 const p={...product,...changes},db={products:[p],stock,productRecipes:{V:recipe},settings,
  packaging:[{name:'Caixa',capacity:0,cost:1}],costMeta:{}};
 const nodes={costProduct:{value:'V'},costSearchmaterials:{value:''}};
 for(const id of ['costKpis','costMaterialsBody','costProductsBody','costPackagingBody','costLaborRate',
    'costLaborMinutes','costWasteRate','productRecipeEditor'])nodes[id]={children:[{}]};
 const c=vm.createContext({...nodes,db,document:{getElementById:id=>nodes[id]},editingProductCodeV147:null,
  newProductRecipeDraftV1805:{code:'__NEW_PRODUCT_DRAFT__'},renderMaterialMarginImpactV20261202(){},
  ensureCostModel(){},populateCostSelectors(){},setRecipeSaveStateV143(){},showRecipeMix(){},
  renderRecipeQuickConsumablesV180:()=>'',recipeArgV146:encodeURIComponent,escapeAttr:String});
 c.window=c;
 vm.runInContext([helpers,review,line('function escapeHtml('),line('function euro('),
  block('materialQueryV1'),line('function normalizeRecipeMaterialSearchV1758('),block('recipeSearchRowsV1'),
  line('const costPagesV1927='),block('costPageRowsV1927'),
  part('function renderProductRecipeEditor(){','function saveCostSettings(')].join('\n'),c);
 return c;
}
test('Custos · valores por apurar mantêm o PVP, sem fabricar margens ou contaminar a média',()=>{
 const c=costView([{...wax,unitCost:null,qty:75}]);
 const db=c.db,before=structuredClone(db);
 c.renderCosts();
 assert.match(c.costProductsBody.innerHTML,/Custo por confirmar · Cera/);
 assert.match(c.costProductsBody.innerHTML,/8,00\s*€/);
 assert.doesNotMatch(c.costProductsBody.innerHTML,/Dentro da margem|100%/);
 assert.match(c.productRecipeEditor.innerHTML,/Custo total real<\/span><strong>Por apurar/);
 assert.match(c.productRecipeEditor.innerHTML,/updateRecipeLineQtyV181/);
 assert.match(c.costMaterialsBody.innerHTML,/Por confirmar/);
 assert.match(c.costPackagingBody.innerHTML,/Por apurar/);
 assert.match(c.costKpis.innerHTML,/0 de 1 com custo apurado/);
 assert.deepEqual(db,before);
 db.stock[0].unitCost=.02;
 db.products.push({...product,code:'E',active:false});
 c.renderCosts();
 assert.match(c.costKpis.innerHTML,/4,80\s*€.*1 de 2 com custo apurado/);
 assert.match(c.costProductsBody.innerHTML,/40%.*Dentro da margem/);
 assert.match(c.productRecipeEditor.innerHTML,/Desperdício.*Eletricidade.*4,80\s*€/);
 db.stock[0].unitCost=0;db.costMeta.Cera={packPrice:0,packQty:12};
 c.renderCosts();
 assert.match(c.costMaterialsBody.innerHTML,/0,000000/);
 assert.match(c.costKpis.innerHTML,/1 de 2 com custo apurado/);
});
test('Fichas · unidades divergentes, custo reduzido e estado de revisão coincidem com Produtos',()=>{
 const c=costView([{...wax,unitCost:.0200008}]);
 const db=c.db;
 c.renderCosts();
 assert.match(c.costProductsBody.innerHTML,/&lt; 40%.*Abaixo da margem/);
 db.productRecipes.V=[{...recipe[0],unit:'ml'}];
 c.renderCosts();
 assert.match(c.productRecipeEditor.innerHTML,/Confirma a unidade.*>ml<.*Por apurar/s);
 assert.match(c.costProductsBody.innerHTML,/Custo por apurar/);
 db.products.push({...product,code:'v'});
 const read=c.aeCostReaderV1();
 for(const p of db.products)assert.deepEqual(read(p),c.aeProductCostReviewV1(p));
});
test('Fichas · pesquisa com fornecedor, dimensões, termos fora de ordem e referência depois do limite de 40',()=>{
 const stock=[{name:'Caixa 10 × 10 × 6,4',preferredSupplier:'João',reference:'ABC',unit:'un',qty:5,unitCost:.5},wax];
 const c=costView(stock),q='joao 10x10x6.4 abc';
 c.costSearchmaterials.value=q;
 c.renderCosts();
 assert.match(c.costMaterialsBody.innerHTML,/Caixa/);assert.doesNotMatch(c.costMaterialsBody.innerHTML,/Cera/);
 assert.deepEqual(Array.from(c.recipeSearchRowsV1(stock,q,true)),[stock[0]]);
 const many=Array.from({length:50},(_,i)=>({name:'Coração',code:'V-'+i})).concat(product);
 assert.equal(c.recipeSearchRowsV1(many,'v',false)[0],product);
 assert.equal(c.recipeSearchRowsV1(many,'v-1 coracao',false).length,11);
 assert.equal(many.at(-1),product);
});
