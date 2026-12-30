'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const read=f=>fs.readFileSync(require.resolve('../'+f),'utf8');
const html=read('index.html');
const helpers=(
 'dashboardProductionPendingV1 productionReadyOnlyV1 orderAlreadyProducedIds '+
 'productionLineIgnoredV148 productionProductForLineV130 productManufacturedV130 '+
 'orderSnapshotLineV1757 productionRecipeForOrderLineV1757 productionOrderNeedsV12632 '+
 'orderPackagingStockNeedV1757 catalogReplacesBoxV1 stockByName catalogBagNeedsV1 '+
 'productionOtherCommitmentsV20261021 productionActiveCommitmentOrdersV136 '+
 'catalogReservedBagsV1 productionMissingRecipesV1757 productionUnresolvedLinesV148 escapeHtml'
).split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const code=helpers+'\n'+read('dashboard-workshop-v1.js');
const today='2027-03-01',before='2027-02-28',later='2027-03-02';
const bag={catalogExtrasV1:{items:[{stock_ref:'Saco',qty:1}]}};
const line={name:'Vela',code:'V',qty:1};
const order=(id,change={})=>({id,delivery:today,status:'Confirmada',items:[line],...change});
const data=orders=>({orders,productionRuns:[],products:[{code:'V',name:'Vela'}],
 productRecipes:{V:[{item:'Cera',qty:50},{item:'Aroma',qty:10}]},
 stock:[{name:'Cera',qty:210,unit:'g'},{name:'Aroma',qty:50,unit:'ml'},{name:'Saco',qty:3,unit:'un'}]});
function setup(orders,done=[]){
 const db=data(orders);db.productionRuns=done.map(id=>({orders:[id]}));
 const initial=structuredClone(db),ctx=vm.createContext({db,module:{exports:{}}});
 vm.runInContext(code,ctx);
 const plan=ctx.module.exports.plan(today),all=ctx.module.exports.totals(today);
 assert.deepEqual(db,initial);
 return {plan,all,get:name=>plan.materials.find(m=>m.name===name)};
}
test('Oficina · a ficha de uma reserva anterior não converte gramas em mililitros',()=>{
 const old=order('A',{delivery:before,technicalSnapshotV1757:{lines:[{index:0,code:'V',materialsCaptured:true,
  materials:[{item:'Aroma',unit:'g',qtyPerUnit:5}]}]}});
 const {get,plan,all}=setup([old,order('B')]);
 assert.ok(all.mismatched.has('Aroma'));
 assert.equal(get('Aroma').known,false);assert.equal(get('Aroma').free,null);assert.equal(get('Aroma').short,null);
 assert.equal(get('Cera').free,210);assert.ok(plan.blocked&&plan.issues.length);
 for(const other of [{delivery:later},{status:'Entregue'},{status:'Cancelado'},{status:'Pronta'}]){
  assert.equal(setup([{...old,...other},order('B')]).get('Aroma').free,50);
 }
 assert.equal(setup([old,order('B')],['A']).get('Aroma').free,50);
});
test('Oficina · uma reserva de saco sem referência única ou com voucher pendente não é certa',()=>{
 for(const delivery of [later,''])for(const rest of [
  [order('B',{delivery,...bag,promoReconciliationPending:{newOrder:true}})],
  [order('B',{delivery,...bag}),order('B',{delivery,...bag})],
  [order('',{delivery,...bag})]
 ]){
  const {plan,all,get}=setup([order('A',bag),...rest]);
  assert.ok(all.blocked);assert.ok(plan.blocked);
  assert.equal(get('Saco').free,null);assert.equal(get('Saco').known,false);
  assert.equal(get('Cera').free,210);
 }
});
test('Oficina · um compromisso anterior inválido não permite declarar materiais livres',()=>{
 for(const other of [{items:[{...line,qty:'?'}]},{delivery:'2027-02-29'}, {deliveredAt:'2027-02-28T15:00:00Z'}]){
  const {plan,get}=setup([order('A',{delivery:before,...other}),order('B')]);
  assert.ok(plan.blocked&&plan.issues.length);
  assert.equal(get('Cera').free,null);
 }
 const {get}=setup([order('A',{delivery:before}),order('B')]);
 assert.equal(get('Cera').free,160);
});
test('Oficina · a entrega já registada e as quantidades de peças prontas incoerentes pedem confirmação',()=>{
 for(const change of [{deliveredAt:'2027-03-01T10:00:00Z'},{items:[line,{...line,fulfillment:'ready',qty:-1}]}]){
  const {plan}=setup([order('A',change)]);
  assert.ok(plan.blocked&&plan.issues.length);assert.equal(plan.materials.length,0);
 }
});
function view(){
 let current=today,waiting=false,busy=false;
 const handlers={},nodes=new Map();
 const element=()=>({dataset:{},addEventListener(k,f){this[k]=f},setAttribute(){},querySelectorAll(){return []}});
 const get=s=>{if(!nodes.has(s))nodes.set(s,element());return nodes.get(s)};
 const panel=element();panel.querySelector=get;
 const document={createElement:t=>t==='section'?panel:element(),getElementById:get};
 get('dashboardReadV1').dataset.confirmed='true';
 const db=data([order('A'),order('B',{delivery:later})]);
 const ctx=vm.createContext({db,document,directOrderLineInstructionsV19158:()=>[],
  aeStockReadPendingV1:()=>waiting,stockReadActiveV1:()=>busy,addEventListener(k,f){handlers[k]=f}});
 ctx.window=ctx;
 vm.runInContext(code,ctx);
 const {refresh}=ctx.aeMountWorkshopV1({after(){}},{append(){}},()=>current);
 panel.hidden=false;refresh();
 return {get,select:d=>{const el=get('#aeWorkshopDate');el.value=d;el.change()},
  day:d=>{current=d;refresh()},read:(w,b)=>{waiting=w;busy=b;handlers['ae-stock-read-change']?.()},
  click:dataset=>panel.click({target:{closest:()=>({dataset})}})};
}
test('Oficina · Hoje acompanha a mudança de dia, mas uma data manual fica selecionada',()=>{
 const ui=view(),date=ui.get('#aeWorkshopDate');
 assert.equal(date.value,today);
 ui.day(later);assert.equal(date.value,later);
 ui.select(before);ui.day('2027-03-03');assert.equal(date.value,before);
 ui.click({wsToday:''});assert.equal(date.value,'2027-03-03');
 ui.day('2027-03-04');assert.equal(date.value,'2027-03-04');
});
test('Oficina · sem confirmação do stock não apresentar disponibilidade nem permitir marcar separação',()=>{
 const ui=view(),items=ui.get('.ws-rows');
 assert.match(items.innerHTML,/disponíveis/);
 for(const [waiting,busy] of [[true,false],[false,true]]){
  ui.read(waiting,busy);
  assert.doesNotMatch(items.innerHTML,/disponíveis/);
  assert.match(items.innerHTML,/data-ws-check[^>]+disabled/);
  ui.read(false,false);assert.match(items.innerHTML,/disponíveis/);
 }
});
