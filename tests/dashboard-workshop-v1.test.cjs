'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

// Usar as regras de Produção e Stock da aplicação, sem carregar a interface.
const html=source('index.html');
const helpers=(
 'dashboardProductionPendingV1 productionReadyOnlyV1 orderAlreadyProducedIds '+
 'productionLineIgnoredV148 productionProductForLineV130 productManufacturedV130 '+
 'orderSnapshotLineV1757 productionRecipeForOrderLineV1757 productionOrderNeedsV12632 '+
 'orderPackagingStockNeedV1757 catalogReplacesBoxV1 stockByName catalogBagNeedsV1 '+
 'productionOtherCommitmentsV20261021 productionActiveCommitmentOrdersV136 '+
 'catalogReservedBagsV1 productionMissingRecipesV1757 productionUnresolvedLinesV148 '+
 'normalizeOrderSearchV1928'
).split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const code=helpers+'\n'+source('dashboard-workshop-v1.js');
const today='2026-12-29';
const candle=qty=>({code:'V',name:'Vela',qty});
const ready=qty=>({...candle(qty),fulfillment:'ready'});
const bags=(qty,replaces_box=false)=>({catalogExtrasV1:{items:[{stock_ref:'Saco',qty,replaces_box}]}});
const order=(id,other={})=>({id,status:'Confirmada',delivery:today,items:[candle(2)],...other});
function workshop(orders,extra={}){
 const db={
  orders,productionRuns:[],
  products:[{code:'V',name:'Vela',manufactured:true},{code:'Q',name:'Queimador',manufactured:false}],
  productRecipes:{V:[{item:'Cera',qty:50},{item:'Lavanda',qty:5}]},
  stock:[{name:'Cera',unit:'g',qty:220},{name:'Lavanda',unit:'ml',qty:100},
   {name:'Caixa',unit:'un',qty:8},{name:'Saco',unit:'un',qty:6}],
  ...extra
 };
 const before=structuredClone(db);
 const context=vm.createContext({db,module:{exports:{}}});
 vm.runInContext(code,context);
 const plan=context.module.exports.plan(today);
 assert.deepEqual(db,before,'A consulta não altera encomendas, fichas, produção ou stock');
 return structuredClone(plan);
}
const material=(plan,name)=>plan.materials.find(row=>row.name===name);

test('Oficina · só inclui encomendas do prazo ainda por produzir',()=>{
 const plan=workshop([
  order('A'),order('B',{status:'Em produção',items:[candle(1)]}),
  order('ontem',{delivery:'2026-12-28'}),order('amanhã',{delivery:'2026-12-30'}),
  order('sem data',{delivery:''}),order('anulada',{voidedAt:today}),order('feita'),
  ...['Pedido','Cancelado','Pronta','Entregue'].map(status=>order(status,{status}))
 ],{productionRuns:[{orders:['feita']}]});
 assert.deepEqual(plan.orders.map(o=>o.id).sort(),['A','B']);
 assert.equal(plan.pieces,3);
 assert.equal(material(plan,'Cera').need,150);
});

test('Oficina · peças prontas, artigos de revenda e ajustes não geram fabrico',()=>{
 const plan=workshop([
  order('mista',{items:[ready(5),{code:'Q',name:'Queimador',qty:4},candle(2),
   {type:'quote_discount',qty:1},{type:'quote_adjustment',qty:1},{type:'quote_extra',qty:1}]}),
  order('prontas',{items:[ready(3)]})
 ]);
 assert.deepEqual(plan.orders.map(o=>o.id),['mista']);
 assert.equal(plan.pieces,2);
 assert.equal(material(plan,'Cera').need,100);
 assert.equal(material(plan,'Lavanda').need,10);
 assert.deepEqual(plan.issues,[]);
 assert.equal(plan.blocked,false);
});

test('Oficina · respeita a ficha guardada por linha e soma os consumos atuais das restantes encomendas',()=>{
 const plan=workshop([
  order('antiga',{items:[ready(3),candle(2)],technicalSnapshotV1757:{lines:[
   {index:0,code:'V',materialsCaptured:true,materials:[{item:'Cera',qtyPerUnit:90}]},
   {index:1,code:'V',materialsCaptured:true,materials:[{item:'Cera',qtyPerUnit:41}]}
  ]}}),
  order('nova',{items:[candle(1)]})
 ]);
 assert.equal(plan.pieces,3);
 assert.equal(material(plan,'Cera').need,132);
 assert.equal(material(plan,'Cera').unit,'g');
 assert.equal(material(plan,'Lavanda').need,5);
 assert.equal(plan.blocked,false);
});

test('Oficina · desconta compromissos anteriores e reserva sacos futuros e sem data uma única vez',()=>{
 const plan=workshop([
  order('hoje',bags(2)),
  order('antes',{delivery:'2026-12-28',items:[candle(3)],...bags(1)}),
  order('depois',{delivery:'2026-12-30',...bags(3)}),
  order('sem data',{delivery:'',...bags(1)}),
  order('feita',{delivery:'2026-12-28',...bags(5)}),
  order('cancelada',{delivery:'2026-12-30',status:'Cancelado',...bags(5)})
 ],{productionRuns:[{orders:['feita']}]});
 const balance=name=>{
  const {need,prior,free,short}=material(plan,name);
  return [need,prior,free,short];
 };
 assert.deepEqual(balance('Cera'),[100,150,70,30]);
 assert.deepEqual(balance('Lavanda'),[10,15,85,0]);
 assert.deepEqual(balance('Saco'),[2,5,1,1]);
 assert.equal(plan.blocked,true);
});

test('Oficina · uma encomenda pronta pode precisar de embalagem e um saco pode substituir a caixa',()=>{
 const plan=workshop([
  order('embalar',{items:[ready(3)],box:'Caixa',boxes:2}),
  order('substituir',{box:'Caixa',boxes:3,...bags(1,true)})
 ]);
 assert.equal(plan.pieces,2);
 assert.equal(material(plan,'Caixa').need,2);
 assert.equal(material(plan,'Saco').need,1);
 assert.equal(material(plan,'Cera').need,100);
 assert.equal(plan.blocked,false);
});

test('Oficina · assinala uma ficha em falta ou um produto que já não está no catálogo',()=>{
 for(const extra of [{productRecipes:{}},{products:[]}]){
  const plan=workshop([order('A')],extra);
  assert.ok(plan.blocked||plan.issues.length>0);
 }
});

test('Oficina · assinala stock ambíguo mesmo quando cada registo parece suficiente',()=>{
 const plan=workshop([order('A')],{stock:[
  {id:'1',name:'Cera',unit:'g',qty:500},{id:'2',name:'Cera',unit:'g',qty:600},
  {id:'3',name:'Lavanda',unit:'ml',qty:100}
 ]});
 assert.ok(plan.blocked||plan.issues.length>0);
});

test('Plano · as referências ambíguas não disponibilizam ações nem totais de stock',()=>{
 const plan=workshop([order('A'),order('A')]);
 assert.ok(plan.blocked&&plan.jobs.every(j=>!j.unique)&&!plan.materials.length);
});
test('Plano · confirma unidades da ficha congelada e não converte gramas em mililitros',()=>{
 const result=workshop([order('A',{technicalSnapshotV1757:{lines:[
  {index:0,code:'V',materialsCaptured:true,materials:[{item:'Lavanda',qtyPerUnit:5,unit:'g'}]}
 ]}})]);
 assert.ok(result.blocked&&result.issues.length);
 assert.equal(material(result,'Lavanda').free,null);
});
test('Plano · um compromisso anterior com estado legado exige revisão das reservas',()=>{
 const result=workshop([order('A'),order('B',{delivery:'2026-12-28',status:'Confirmado'})]);
 assert.ok(result.issues.length&&result.materials.every(m=>!m.known));
});
test('Plano · ficheiros do novo separador incluídos no Backoffice e na cache',()=>{
 for(const file of ['dashboard-workshop-v1.js','dashboard-workshop-v1.css']){
  assert.ok(html.includes('./'+file+'"'));
  assert.ok(source('sw.js').includes('/'+file+'"'));
 }
});
