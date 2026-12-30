'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {simulate}=require('../pricing-simulation-v1.js');
const read=f=>fs.readFileSync(require.resolve('../'+f),'utf8');
const base={price:8,cost:4.8,target:40},input={price:'8,00',target:'40',quantity:'10',step:0.5};
const sim=(changes={},review=base)=>simulate(review,{...input,...changes});
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-10,x+' ≈ '+y);
function invalid(r,key){
 assert.equal(r.ok,false);
 assert.ok(r.errors[key]);
 assert.equal(r.health,'incomplete');
 for(const field of ['unitProfit','profit','margin','difference','totalCost','revenue'])assert.equal(r[field],null,field);
}

test('Preço · margem sobre a venda, custos, resultados e comparação com o preço atual',()=>{
 assert.deepEqual(sim(),{ok:true,errors:{},price:8,target:40,cost:4.8,quantity:10,suggested:8,
  minimum:4.8,unitProfit:3.2,margin:40,revenue:80,totalCost:48,profit:32,difference:0,health:'good'});
 const low=sim({price:' 6.00 '});
 assert.deepEqual([low.health,low.margin,low.difference,low.profit],['warn',20,-20,12]);
 const loss=sim({price:'4,00'});
 assert.deepEqual([loss.health,loss.margin,loss.difference,loss.profit],['loss',-20,-40,-8]);
 const flat=sim({price:'4,8',target:'0',step:0.1});
 assert.deepEqual([flat.health,flat.profit,flat.suggested],['good',0,4.8]);
});

test('Preço · sem arredondar a unidade antes de multiplicar pela quantidade',()=>{
 const r=sim({price:'12,50'},{cost:7.3875153846154,price:11});
 assert.deepEqual([r.minimum,r.suggested,r.revenue,r.unitProfit,r.totalCost,r.profit,r.difference],
  [7.39,12.5,125,5.1124846153846,73.875153846154,51.124846153846,15]);
 near(r.margin,40.8998769230768);
 const bulk=sim({price:'2,00',quantity:'9999',target:'40,01',step:0.05},{price:1.99,cost:1.005});
 assert.deepEqual([bulk.totalCost,bulk.profit,bulk.difference,bulk.suggested],[10048.995,9949.005,99.99,1.7]);
});

test('Preço · o arredondamento nunca oculta um prejuízo ou transforma uma margem curta numa meta cumprida',()=>{
 const short=sim({},{cost:4.800001});
 assert.deepEqual([short.health,short.suggested,short.minimum],['warn',8.5,4.81]);
 assert.ok(short.margin<40&&short.margin.toFixed(2)==='40.00');
 assert.equal(sim({},{cost:8.000001}).health,'loss');
 const exact=sim({step:.01,target:90,price:.01},{cost:.001});
 assert.deepEqual([exact.margin,exact.suggested,exact.health],[90,.01,'good']);
 const fractional=sim({price:'0,01',step:.01},{cost:1e-7});
 assert.equal(fractional.minimum,.01);
 assert.ok(fractional.margin<100);
 assert.equal(sim({target:'95',step:.1}).suggested,96);
});

test('Preço · preço em falta ou sob consulta permite sugerir sem inventar uma comparação',()=>{
 const quote={cost:6.5,price:null};
 const missing=sim({price:''},quote);
 invalid(missing,'price');
 assert.deepEqual([missing.suggested,missing.minimum,missing.price],[11,6.5,null]);
 const r=sim({price:11},quote);
 assert.deepEqual([r.ok,r.difference,r.profit,r.health],[true,null,45,'good']);
});

test('Preço · custo incompleto não permite apresentar um preço, mesmo se houver uma sugestão antiga',()=>{
 for(const cost of [undefined,null,'0','',NaN,Infinity,-1,0,Number.MAX_VALUE]){
  const r=sim({},{cost,price:7,suggested:10});
  invalid(r,'cost');
  assert.deepEqual([r.suggested,r.minimum,r.cost,r.price],[null,null,null,null]);
 }
 invalid(simulate(null,null),'cost');
 invalid(simulate(base,null),'step');
});

test('Preço · apenas números decimais válidos em euros, margem e unidades inteiras',()=>{
 for(const bad of [false,null,undefined,NaN,Infinity,{},[],['5'],'',' ','1e2','-1','+1','1,','1.1.1','2,005','0x4']){
  invalid(sim({price:bad}),'price');
  invalid(sim({target:bad}),'target');
  invalid(sim({quantity:bad}),'quantity');
 }
 for(const price of [0,'0,00','12 €','1.000,00'])invalid(sim({price}),'price');
 for(const quantity of [0,'0','1.0','1,5',10000])invalid(sim({quantity}),'quantity');
 for(const target of ['95,01',100,'-0,01'])invalid(sim({target}),'target');
 for(const step of [false,undefined,null,'0,10',0,-1,.012,Infinity]){
  const r=sim({step});
  invalid(r,'step');assert.equal(r.suggested,null);
 }
});

test('Preço · valores demasiado elevados e rácios sem precisão não geram resultados enganadores',()=>{
 invalid(sim({price:'999999999999999999999999999999999999999,99'}),'price');
 invalid(sim({price:'10000000000',quantity:'9999'}),'quantity');
 invalid(sim({target:95},{cost:3000000000000}),'target');
 invalid(sim({price:1},{cost:1e-22}),'price');
});

function nativeSample(){
 const html=read('index.html'),examples=read('scripts/hoje-ensaio/exemplos.js');
 function part(text,start,end){
  const i=text.indexOf(start),j=text.indexOf(end,i+start.length);
  assert.ok(i>=0&&j>i,start);
  return text.slice(i,j);
 }
 const block=(name,text=html)=>part(text,'function '+name+'(','\n}')+'\n}';
 const source=[
  part(html,'function materialUnitCost(', 'function productEditionExtraLaborCost('),
  part(html,'function productNullableNumberV110(', 'function productLaborCostV110('),
  block('normalizeProductAvailabilityV1244'),block('recipeLinesForCodeV1805'),
  block('productHasPvpV1'),block('productMarginV1'),
  ...['stockByName','productManufacturedV130','productArchivedV1803','productUsableV1803',
   'productCostBreakdownV110','calculatedProductCost','artessenciaPricingRoundStepV1251',
   'artessenciaPriceHealthV1251','productTechSheetStateV146','productPublicDescriptionV1762',
   'productCompletenessV1762'].map(name=>part(html,'function '+name+'(','\n')),
  read('product-cost-review-v1.js'),read('pricing-simulation-v1.js'),
  block('sample',examples),block('productSample',examples),'productSample();'
 ].join('\n');
 const ctx=vm.createContext({window:{},db:{},sampleCoversV7:[],editingProductCodeV147:null,
  newProductRecipeDraftV1805:{code:'__NEW_PRODUCT_DRAFT__',lines:[]}});
 vm.runInContext(source,ctx);
 return ctx;
}

test('Preço · os oito produtos de demonstração concordam com a ficha de custos e a Precificação nativas',()=>{
 const ctx=nativeSample(),{db,window}=ctx;
 const before=structuredClone(db),step=ctx.artessenciaPricingRoundStepV1251();
 const results=db.products.map(p=>{
  const review=window.aeProductCostReviewV1(p);
  const original=structuredClone(review);
  const params=Object.freeze({price:review.price,target:review.target,quantity:1,step});
  const r=window.aePricingSimulationV1.simulate(review,params);
  assert.deepEqual(structuredClone(review),original);
  assert.deepEqual(structuredClone(r),simulate(review,params));
  assert.equal(r.suggested,review.suggested,p.code);
  assert.equal(r.health,review.health,p.code);
  if(review.cost===null)invalid(r,'cost');
  else{
   near(r.margin,review.margin);
   assert.equal(r.difference,0);
   near(r.unitProfit,p.price-ctx.pricingBaseCostV1744(p));
  }
  return r;
 });
 assert.deepEqual(Array.from(results,r=>r.suggested),[10,13,8,18,17.5,null,12.5,null]);
 assert.deepEqual(Array.from(results,r=>r.health),['good','warn','good','warn','warn','incomplete','warn','incomplete']);
 assert.deepEqual(structuredClone(db),before);
});

test('Preço · passos de preço, limites e metas intermédias seguem a regra nativa',()=>{
 const ctx=nativeSample(),{db,window}=ctx;
 for(const step of [.01,.05,.1,.5,1]){
  db.settings.priceRoundStep=step;
  for(const p of db.products){
   const review=window.aeProductCostReviewV1(p);
   if(review.cost===null)continue;
   for(const target of [0,.01,19.99,33.33,40,59.15,87.44,95]){
    const r=simulate(review,{price:p.price,quantity:1,target,step});
    near(r.suggested,ctx.pricingSalePriceV1744({...p,marginPct:target}));
    assert.equal(sim(reviewInputs(r.suggested),review).health,'good');
    assert.notEqual(sim(reviewInputs(Number((r.suggested-step).toFixed(2))),review).health,'good');
    function reviewInputs(price){return {price,step,target,quantity:1}}
   }
  }
 }
});
