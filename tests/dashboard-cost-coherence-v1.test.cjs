'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const local=file=>{
 const f=path.resolve(__dirname,'..',file);
 return fs.existsSync(f)?f:path.resolve(file);
};
const source=file=>fs.readFileSync(local(file),'utf8');
const prices=require(local('dashboard-pricing-v1.js'));
const products=require(local('dashboard-products-v1.js'));
const {simulate}=require(local('pricing-simulation-v1.js'));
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
 if(result.cost!=null)assert.ok(Math.abs(result.cost-context.pricingBaseCostV1744(p))<1e-10);
 if(result.suggested!=null)assert.ok(Math.abs(result.suggested-context.pricingSalePriceV1744(p))<1e-10);
 assert.equal(context.db,db);
 assert.deepEqual({db,p,draft},before,'A consulta não altera o produto, a ficha, o stock ou o rascunho');
 return result;
}
test('Ficha · a quantidade não muda de escala ou dimensão por herdar a unidade do stock',()=>{
 for(const [unit,stated] of [['g','ml'],['ml','g'],['g','kg'],['ml','l'],['cm','metro'],['un','cm'],['g',false]]){
  const r=inspect({},{stock:[{...wax,unit}],productRecipes:{V:[{...recipe[0],unit:stated}]}});
  assert.deepEqual([r.cost,r.margin,r.suggested,r.breakdown,r.lines[0].cost],[null,null,null,null,null]);
  assert.match(r.issues.join(' '),/unidade/i);
  assert.equal(prices.status(r),'incomplete');
  assert.equal(simulate(r,{price:8,target:40,quantity:1,step:.5}).ok,false);
  if(stated==='ml')assert.match(prices.detailRows(r.lines),/100 ml/);
 }
 assert.equal(products.quantity(100,''),'Por confirmar');
 assert.match(prices.detailRows([{qty:100,item:'Material',unit:'',cost:null}]),/Por confirmar/);
});

test('Ficha · preservar a unidade do stock quando a receita omite a unidade ou usa um sinónimo',()=>{
 for(const [unit,stated] of [['g',undefined],['g',null],['ml',''],['un','uni'],['un','un.'],['un','unidades'],
  ['unidade','UN'],['m','metro'],['metros','m'],['l','litro'],['cm',' CM '],['m²',undefined],['m²','m²']]){
  const r=inspect({},{stock:[{...wax,unit}],productRecipes:{V:[{...recipe[0],unit:stated}]}});
  assert.deepEqual([r.cost,r.margin,r.suggested,r.lines[0].unit,r.lines[0].cost],[4.8,40,8,unit,2]);
 }
});

test('Preço · uma perda comprovada continua visível quando a margem pretendida falta',()=>{
 const data={settings:{...settings,pricingDefaultMarginPct:null}};
 const loss=inspect({price:4},data),ok=inspect({price:10},data);
 assert.deepEqual([loss.cost,loss.margin,loss.target,loss.health],[4.8,-20,null,'loss']);
 assert.equal(prices.status(loss),'loss');assert.equal(prices.status(ok),'missing');
 const rows=[loss,ok].map(r=>({index:'vela',status:prices.status(r)}));
 assert.deepEqual(prices.choose(rows,'vela','below'),[rows[0]]);
 assert.equal(prices.status(inspect({price:0})),'missing');
});

test('Produtos e Precificação · o arredondamento não mascara a meta nem perdas inferiores ao cêntimo',()=>{
 const context=vm.createContext({window:{},escapeHtml:s=>String(s).replace(/</g,'&lt;').replace(/>/g,'&gt;'),euro:n=>n.toFixed(2)+' €'});
 vm.runInContext(review,context);
 const grid=source('dashboard-products-v1.js');
 const marker=' root.aeMountProductsV1=';
 assert.ok(grid.includes(marker));
 vm.runInContext(grid.replace(marker,' root.inspect={card,detail};'+marker),context);
 assert.equal(typeof context.window.aePricingMarginTextV1,'function');
 for(const [other,health,tag] of [[.10008,'warn','< 40%'],[.1,'good','40%'],[3.30008,'loss','> −0,1%']]){
  const r=inspect({otherCost:other});
  const row={p:product,code:product.code,name:product.name,stock:{available:0},review:r};
  assert.equal(r.health,health);
  assert.equal(prices.marginText(r),tag);assert.equal(context.window.aePricingMarginTextV1(r),tag);
  const card=context.window.inspect.card(row,0),detail=context.window.inspect.detail(row,'cost');
  for(const display of [card,detail])assert.ok(display.includes(context.escapeHtml(tag)));
  if(health==='loss')assert.ok(detail.includes('&gt; −0,01 €'));
 }
});
