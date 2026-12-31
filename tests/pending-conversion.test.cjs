'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
// Usar os mesmos cálculos de Produção, planeamento, preços e datas do Backoffice.
const functions=`
 normalizePhone validCustomerPhone validCustomerEmail validEventDateV1284 productionLisbonTodayV1
 productArchivedV1803 productUsableV1803 productionLineIgnoredV148 productionProductForLineV130 productManufacturedV130
 productionRecipeForOrderLineV1757 orderSnapshotLineV1757 productionMissingRecipesV1757 productionUnresolvedLinesV148
 productionOrderNeedsV12632 orderPackagingStockNeedV1757 productionActiveCommitmentOrdersV136 productionCommittedNeedsV136
 catalogReservedBagsV1 catalogBagNeedsV1 orderAlreadyProducedIds isOrderProduced stockByName productionFmtQtyV12632
 recipeLinesForCodeV1805 toppingUnitCost materialUnitCost pricingMaterialCostV1744 pricingGlobalWastePctV1802
 productNullableNumberV110 productLaborMinutesV110 pricingLaborHourlyRateV1745 pricingLaborCostV1745
 normalizeProductAvailabilityV1244 pricingElectricityHourlyV1802 pricingElectricityCostV1802 pricingFixedCostV1745
 pricingFixedHourlyRateV1745 pricingFixedCostsTotalV1744 pricingProductiveHoursMonthV1744 pricingOtherCostV1745
 productCostBreakdownV110 calculatedProductCost productCostSnapshotV134 quoteCalc saleSubtotalV1813
`.trim().split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const line={code:'TEST',name:'Nome antigo',qty:'3'};
const data={status:'ready',client:'Cliente fictício',contact:'000000000',email:'teste@example.invalid',
 items:[line],desiredDate:'2027-07-14',personalization:'Texto fictício',notes:'Tampa clara',
 followUp:'2027-07-02',nextAction:'Ação interna de ensaio'};
function setup(){
 const db={products:[{code:'TEST',name:'Vela de ensaio',price:4.15,category:'Exemplo',otherCost:0.1}],
  productRecipes:{TEST:[{item:'Cera de ensaio',qty:25}]},stock:[{name:'Cera de ensaio',qty:100,unitCost:.04,unit:'g'}],
  productionRuns:[],orders:[],cash:[],quotes:[],clients:[],settings:{catalogCapacityV20261204:{
   rules:[{id:'semana',scope:'general',enabled:true,daily:5}],plans:[]}}};
 // Já é 1 de julho em Portugal continental.
 const now=new Date('2027-06-30T23:15:00Z');
 const c=vm.createContext({db,Date:class extends Date{constructor(value=now){super(value)}},
  ArtEssenciaCatalogCapacity:require('../catalog-capacity.js'),
  ArtEssenciaCapacityAdmin:require('../catalog-capacity-admin.js'),
  ArtEssenciaCatalogCapacityInbox:{requests:()=>[],ready:()=>true},
  editingProductCodeV147:'',newProductRecipeDraftV1805:{code:'',lines:[]}});
 c.window=c;
 vm.runInContext(functions,c);
 vm.runInContext(source('pending-conversion-v1.js'),c);
 return {db,c,...c.aePendingConversionV1};
}

test('A revisão e a preparação reutilizam a ficha atual sem gravar nem reservar',()=>{
 const {db,c,plan,document}=setup();
 const before=structuredClone({data,db});
 const review=plan(data,'order');
 assert.equal(review.errors.length,0);
 assert.equal(review.warnings.length,0);
 assert.match(review.availability,/Sem faltas/);
 assert.equal(review.total,12.45);
 const o=document(data,'order','AS-TEST');
 assert.equal(o.created,'2027-07-01');
 assert.equal(o.delivery,data.desiredDate);
 assert.equal(o.items[0].name,db.products[0].name);
 assert.equal(o.items[0].qty,3);
 assert.equal(o.items[0].price,4.15);
 assert.equal(o.items[0].cost,1.1);
 assert.equal(o.items[0].costBreakdownSnapshotV1769.materials,1);
 c.cart=o.items;
 assert.equal(o.total,c.saleSubtotalV1813());
 assert.equal(o.status,'Pedido');
 assert.equal(o.payment,'Dinheiro');
 assert.equal(o.paid,0);
 assert.equal(o.paymentHistory.length,0);
 assert.equal(o.notes,'Personalização: Texto fictício\nTampa clara');
 assert.doesNotMatch(JSON.stringify(o),/Ação interna|2027-07-02|fulfillment|fragranceSelectionV1/);
 assert.deepEqual({data,db},before);
});

test('O orçamento é um rascunho editável com validade e saldo compatíveis com a data',()=>{
 const {db,c,plan,document}=setup();
 const before=structuredClone(db);
 const input={...data,contact:''};
 assert.match(plan(input,'order').errors.join(' '),/telefone/);
 const q=document(input,'quote','ORC-TEST');
 assert.equal(q.status,'Rascunho');
 assert.equal(q.orderId,null);
 assert.equal(q.depositPaid,0);
 assert.equal(q.paymentHistory.length,0);
 assert.equal(q.paymentTerms,'50_50');
 assert.equal(q.paymentMethod,'MB Way');
 assert.equal(q.items[0].type,'product');
 assert.equal(q.eventDate,data.desiredDate);
 assert.equal(q.validUntil,'2027-07-08');
 assert.equal(q.balanceDays,3);
 assert.equal(Math.round(c.quoteCalc(q).total*100),Math.round(plan(input,'quote').total*100));
 assert.doesNotMatch(JSON.stringify(q),/Ação interna|2027-07-02/);
 const soon=document({...input,desiredDate:'2027-07-02'},'quote','ORC-B');
 assert.equal(soon.validUntil,'2027-07-02');
 assert.equal(soon.balanceDays,1);
 assert.deepEqual(db,before);
});

test('Um pedido incompleto, arquivado ou já convertido não produz documentos',()=>{
 const {plan,document}=setup();
 for(const kind of ['order','quote']){
  for(const entry of [undefined,null,{},...[
   {status:'archived'},{status:'converted'},{status:'waiting'},{client:' '},{contact:'',email:''},
   {contact:'abc000000000'},{email:'inválido'},{items:[]},{items:[null]},{items:[{...line,code:''}]},
   {items:[{...line,code:'APAGADO'}]},{desiredDate:'2027-06-30'},{desiredDate:'2027-02-29'},
   ...[0,-1,'',true,1.2,'1e2','1000000'].map(qty=>({items:[{...line,qty}]}))
  ].map(patch=>({...data,...patch}))]){
   assert.ok(plan(entry,kind).errors.length>0,JSON.stringify(entry));
   assert.throws(()=>document(entry,kind,'TEST'));
  }
 }
 assert.throws(()=>document(data,'order',''));
 assert.throws(()=>document(data,'reserva','TEST'));
});

test('Ficha ambígua, inativa ou sem preço válido impede a conversão',()=>{
 const {db,plan}=setup(),original=db.products[0];
 for(const price of [0,null,'',Infinity,NaN,'incerto',-1,false]){
  db.products=[{...original,price}];
  assert.match(plan(data,'order').errors.join(' '),/preço/);
 }
 db.products=[{...original,archivedV1803:true}];
 assert.match(plan(data,'order').errors.join(' '),/referência/);
 db.products=[{...original,active:false}];
 assert.match(plan(data,'order').errors.join(' '),/referência/);
 db.products=[original,{...original}];
 assert.match(plan(data,'order').errors.join(' '),/duplicados/);
});

test('A revisão considera compromissos anteriores sem debitar ou contar encomendas produzidas',()=>{
 const {db,c,plan}=setup();
 db.orders.push({id:'ANT',delivery:data.desiredDate,status:'Confirmada',items:[{...line,qty:2}]});
 const before=structuredClone(db);
 const deficit=plan(data,'order');
 assert.match(deficit.availability,/insuficientes/);
 assert.match(deficit.warnings.join(' '),/Cera de ensaio · 50 de 75 g/);
 assert.deepEqual(db,before);
 db.productionRuns.push({orders:['ANT']});
 assert.match(plan(data,'order').availability,/Sem faltas/);
 c.aeStockReadPendingV1=()=>true;
 assert.match(plan(data,'order').availability,/Stock por confirmar/);
 c.aeStockReadPendingV1=()=>false;
 db.productRecipes.TEST=[];
 assert.match(plan(data,'order').warnings.join(' '),/ficha técnica/);
});

test('O prazo usa o calendário com a carga dos pedidos do Catálogo e sinaliza informação incompleta',()=>{
 const {c,plan,db}=setup(),input={...data,desiredDate:'2027-07-01'};
 c.ArtEssenciaCatalogCapacityInbox.requests=()=>[{request_id:'X',status:'new',personalization:{
  source:'catalog',intent:'order',requested_order:{items:[{quantity:4}]},catalogCapacityV1:{estimatedDate:'2027-07-01'}}}];
 const review=plan(input,'order');
 assert.match(review.warnings.join(' '),/02\/07\/2027/);
 c.ArtEssenciaCatalogCapacityInbox.ready=()=>false;
 assert.match(plan(input,'order').warnings.join(' '),/Catálogo Digital/);
 db.settings.catalogCapacityV20261204.rules=[];
 assert.match(plan(input,'order').warnings.join(' '),/Sem regra/);
 db.settings.catalogCapacityV20261204.rules=null;
 assert.match(plan(input,'order').warnings.join(' '),/consultar a capacidade/);
});

test('A assinatura distingue preço, quantidade, stock, destinatário, data e destino da conversão',()=>{
 const {db,plan}=setup();
 const signature=(input=data,kind='order')=>plan(input,kind).signature;
 const first=signature();
 assert.equal(first,signature());
 assert.notEqual(first,signature(data,'quote'));
 assert.notEqual(first,signature({...data,items:[{...line,qty:2}]}));
 assert.notEqual(first,signature({...data,client:'Outro cliente fictício'}));
 assert.notEqual(first,signature({...data,desiredDate:'2027-07-15'}));
 db.products[0].price=5;
 assert.notEqual(first,signature());
 db.products[0].price=4.15;
 db.stock[0].qty++;
 assert.notEqual(first,signature());
});
