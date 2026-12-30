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
// Expor as duas etapas da impressão só no contexto isolado de teste.
const sheet=source('product-technical-sheet.js').replace('window.openProductTechnicalSheetV1936=openSheet;', 'window.view={snapshot,markup};');
function view(change={},data={},config={}){
 const p={...product,shopImageUrl:'',...change};
 const db={products:[p],stock:[wax],productRecipes:{V:recipe},settings,...data};
 const before=structuredClone(db);
 const window={...config},context=vm.createContext({db,window,URL,document:{baseURI:'https://example.invalid/'},
  editingProductCodeV147:null,newProductRecipeDraftV1805:{code:'__NEW_PRODUCT_DRAFT__',lines:[]},
  castingPiece:product=>!!product.manufacturingInstructions});
 vm.runInContext(helpers+'\n'+review+'\n'+sheet,context);
 const {snapshot,markup}=window.view;
 const s=snapshot('V'),a4=markup(s,true,''),a5=markup(s,false,'');
 assert.deepEqual(db,before);
 assert.doesNotMatch(a5,/€|ts-finance|Custo direto|Margem estimada|Preço de venda/);
 return {s,a4,a5};
}
function pending(a4){
 assert.match(a4,/Custo total estimado<\/small><strong>Por apurar/);
 assert.match(a4,/Margem estimada<\/small><strong>Por apurar/);
 assert.match(a4,/Preço de venda<\/small><strong>8,00\s€/);
 assert.doesNotMatch(a4,/Materiais<\/small>|0,00\s€|NaN|Infinity/);
}

test('A4 usa o custo revisto uma vez e mantém o PVP. A5 conserva a composição sem valores financeiros',()=>{
 const {s,a4,a5}=view({cost:999,onlinePrice:30});
 assert.equal(s.recipe[0].cost,2);
 assert.match(a4,/100 g<\/td><td>2,00\s€/);
 assert.match(a4,/Custo total estimado<\/small><strong>4,80\s€/);
 assert.match(a4,/Preço de venda<\/small><strong>8,00\s€/);
 assert.match(a4,/Margem estimada<\/small><strong>40%/);
 assert.match(a5,/Cera<\/td><td>100 g/);
 assert.match(view({otherCost:.10008}).a4,/Margem estimada<\/small><strong>&lt; 40%/);
});

test('A4 sem custo confirmado ou com o stock em leitura não apresenta totais parciais',()=>{
 for(const stock of [[],[wax,wax],[{...wax,unitCost:0}],[{...wax,unitCost:null}],[{...wax,unit:''}]]){
  const {s,a4}=view({cost:44},{stock});
  assert.equal(s.recipe[0].cost,null);
  pending(a4);
 }
 pending(view({laborMinutes:null}).a4);
 pending(view({},{},{aeStockReadPendingV1:()=>true}).a4);
 const free=view({},{stock:[{...wax,unitCost:0}],costMeta:{Cera:{packPrice:0,packQty:100}}});
 assert.equal(free.s.recipe[0].cost,0);
 assert.match(free.a4,/100 g<\/td><td>0,00\s€/);
});

test('PVP por confirmar não é substituído pelo preço online nem invalida custos confirmados',()=>{
 for(const [changes,label] of [[{price:0,publicPriceMode:'quote'},'Sob consulta'],[{price:true,onlinePrice:30},'Sem PVP']]){
  const {a4}=view(changes);
  assert.ok(a4.includes('Preço de venda</small><strong>'+label));
  assert.match(a4,/Margem estimada<\/small><strong>Por apurar/);
  assert.match(a4,/Custo total estimado<\/small><strong>4,80\s€/);
 }
});

test('Confirma a unidade na ficha e no stock antes de somar a mistura ou atribuir custos',()=>{
 const p={manufacturingInstructions:{usesWater:true,waterGrams:12,notes:'Misturar'}};
 const parts=unit=>({stock:[{...wax,name:'Gesso'}],productRecipes:{V:[{item:'Gesso',qty:100,unit}]}});
 const {a4,a5}=view(p,parts('kg'));
 pending(a4);
 for(const text of [a4,a5]){
  assert.match(text,/100 kg.*Unidade por confirmar/);
  assert.match(text,/Água por peça.*12 g/);
  assert.doesNotMatch(text,/Total da mistura fresca/);
 }
 assert.match(view(p,parts('g')).a5,/Total da mistura fresca.*112 g/);
 const compatible=view({},{stock:[{...wax,unit:'m'}],productRecipes:{V:[{item:'Cera',qty:100,unit:'metro'}]}});
 assert.equal(compatible.s.recipe[0].cost,2);
 assert.doesNotMatch(compatible.a4,/Unidade por confirmar/);
});

test('A ficha antiga distingue lote e unidade sem estimar uma margem a partir de um lote',()=>{
 const p={recipe:[{materialId:'M',qty:100}]};
 const data={productRecipes:{},materials:[{id:'M',...wax}]};
 const {a4,a5}=view({...p,batchUnits:2},data);
 assert.match(a4,/Por unidade.*50 g<\/td><td>1,00\s€/);
 assert.match(a5,/Cera<\/td><td>50 g/);
 assert.doesNotMatch(a4,/Margem estimada|Custo total estimado/);
 assert.match(view(p,data).a4,/Por lote.*100 g<\/td><td>2,00\s€/);
 assert.match(view(p,{...data,materials:[]}).a4,/Sem correspondência no Stock.*Por apurar/);
});
