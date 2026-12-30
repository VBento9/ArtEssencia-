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
 'normalizeOrderSearchV1928 stockTargetValueV135 stockMatchesLevelV1 '+
 'purchaseStatusV135 purchaseIsTestVoidedV1770 purchaseForecastDayV1 validProductionActualDateV1'
).split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const today='2026-12-29';
const candle=qty=>({code:'V',name:'Vela',qty});
const ready=qty=>({...candle(qty),fulfillment:'ready'});
const bags=(qty,replaces_box=false)=>({catalogExtrasV1:{items:[{stock_ref:'Saco',qty,replaces_box}]}});
const order=(id,other={})=>({id,status:'Confirmada',delivery:today,items:[candle(2)],...other});
function forecast(orders,extra={},cutoff=today){
 const db={
  orders,productionRuns:[],purchases:[],
  products:[{code:'V',name:'Vela',manufactured:true},{code:'Q',name:'Queimador',manufactured:false}],
  productRecipes:{V:[{item:'Cera',qty:50},{item:'Lavanda',qty:5}]},
  stock:[{name:'Cera',unit:'g',qty:220},{name:'Lavanda',unit:'ml',qty:100},
   {name:'Caixa',unit:'un',qty:8},{name:'Saco',unit:'un',qty:6}],
  ...extra
 };
 const before=structuredClone(db);
 const context=vm.createContext({db,module:{exports:{}}});
 vm.runInContext(helpers+'\n'+source('dashboard-workshop-v1.js'),context);
 context.aeWorkshopTotalsV1=context.module.exports.totals;
 context.module={exports:{}};
 vm.runInContext(source('dashboard-supplies-v1.js'),context);
 const result=context.module.exports.forecast(cutoff,today);
 assert.deepEqual(db,before,'A previsão não modifica as encomendas, as compras ou o stock');
 return structuredClone(result);
}
const item=(result,name='Cera')=>{
 const matches=result.rows.filter(r=>r.name===name);
 assert.equal(matches.length,1,name+' deve surgir uma única vez');
 return matches[0];
};

test('Stock · conta uma única vez os consumos em atraso, de hoje e até ao prazo escolhido',()=>{
 const orders=[order('A',{delivery:'2026-12-27',items:[candle(5)]}),
  order('B',{delivery:'2026-12-28',items:[candle(1)]}),order('C',{status:'Em produção'}),
  order('D',{delivery:'2027-01-01'}),order('E',{delivery:'2027-01-02'})];
 const {stock,need,balance,gap,topUp,buy}=item(forecast(orders));
 assert.deepEqual([stock,need,balance,gap,topUp,buy],[220,400,-180,180,0,180]);
 const next=item(forecast(orders,{},'2027-01-01'));
 assert.deepEqual([next.need,next.gap,next.buy],[500,280,280]);
});

test('Stock · mantém as reservas de sacos posteriores e sem data, sem duplicar nem antecipar as velas',()=>{
 const orders=[order('A',bags(2)),order('B',{delivery:'2026-12-30',...bags(3)}),
  order('C',{delivery:'',...bags(2)}),order('D',{delivery:'2026-12-30',status:'Cancelada',...bags(4)})];
 const result=forecast(orders);
 assert.equal(item(result).need,100);
 const {unit,need,gap}=item(result,'Saco');
 assert.deepEqual([unit,need,gap],['un',7,1]);
 assert.equal(item(forecast(orders,{},'2026-12-30'),'Saco').need,7);
});

test('Stock · separa o fabrico, as peças prontas e as embalagens',()=>{
 const result=forecast([
  order('M',{items:[ready(3),candle(2),{type:'quote_extra',qty:1},{code:'Q',name:'Queimador',qty:1}],
   technicalSnapshotV1757:{lines:[{index:1,code:'V',materialsCaptured:true,materials:[{item:'Cera',qtyPerUnit:41,unit:'g'}]}]}}),
  order('R',{items:[ready(2)],box:'Caixa',boxes:1}),order('P',{items:[ready(5)]}),
  order('S',{items:[ready(1)],box:'Caixa',boxes:2,...bags(1,true)})]);
 assert.deepEqual(['Cera','Caixa','Saco'].map(n=>item(result,n).need),[82,1,1]);
});

test('Stock · exclui vendas diretas, anulações, pedidos por confirmar e produções já concluídas',()=>{
 const orders=['Pedido','Cancelado','Cancelada','Pronta','Entregue'].map(status=>order(status,{status}));
 orders.push(order('A',{voidedAt:today}),order('B',{source:'direct_sale'}),order('C'),order('D'));
 assert.equal(item(forecast(orders,{productionRuns:[{orders:['C']}]})).need,100);
});

test('Stock · só repõe até ao alvo quando o saldo projetado atinge o mínimo',()=>{
 const stock=[{name:'Cera',qty:120,unit:'g',min:20},{name:'Lavanda',qty:21,unit:'ml',min:10,target:60}];
 const result=forecast([order('A')],{stock});
 const wax=item(result),scent=item(result,'Lavanda');
 assert.deepEqual([wax.balance,wax.target,wax.gap,wax.topUp,wax.buy],[20,40,0,20,20]);
 assert.deepEqual([scent.balance,scent.topUp,scent.buy],[11,0,0]);
 stock[0].qty=60;stock[0].target=90;
 const {gap,topUp,buy}=item(forecast([order('A')],{stock}));
 assert.deepEqual([gap,topUp,buy],[40,90,130]);
});

test('Stock · só conta o remanescente na unidade base, sem disponibilizar compras previstas ou duplicar a compra',()=>{
 const rec={item:'Cera',date:'2026-12-22',id:'A',status:'ordered',receiptGroupV1:'A',
  qty:125,baseUnit:'g',purchaseUnit:'kg',purchaseQtyEntered:0.125,expectedReceiptV1:today};
 const purchases=[rec,{...rec,id:'B',status:'received',qty:375,purchaseQtyEntered:0.375},
  {...rec,id:'C',testVoidedV1770:true},{...rec,id:'D',receiptGroupV1:null,qty:10,expectedReceiptV1:''}];
 const {unit,stock,incoming,need,gap,buy,review}=item(forecast([order('A',{items:[candle(6)]})],{purchases}));
 assert.deepEqual([unit,stock,incoming,need,gap,buy,review],['g',220,135,300,80,0,true]);
});

test('Stock · confirma encomendas ao fornecedor em atraso ou posteriores ao prazo, sem as somar ao saldo',()=>{
 for(const expectedReceiptV1 of ['2026-12-28','2027-01-02','2027-02-29']){
  const purchases=[{id:'P',item:'Cera',date:'2026-12-21',qty:10,baseUnit:'g',status:'ordered',expectedReceiptV1}];
  const row=item(forecast([order('A',{items:[candle(5)]})],{purchases}));
  assert.deepEqual([row.balance,row.gap,row.incoming,row.buy,row.review],[-30,30,10,0,true]);
 }
});

test('Stock · bloqueia a previsão se faltar a ficha ou houver uma referência de encomenda repetida',()=>{
 for(const result of [forecast([order('A')],{productRecipes:{}}),forecast([order('B'),order('B')])]){
  assert.ok(result.blocked&&result.issues.length);
 }
});

test('Stock · uma chegada nesta semana pode ser tardia para a primeira falta',()=>{
 const purchases=[{id:'P',item:'Cera',date:'2026-12-27',qty:10,baseUnit:'g',status:'ordered',expectedReceiptV1:'2026-12-30'}];
 const row=item(forecast([order('A',{items:[candle(5)]})],{purchases},'2027-01-04'));
 assert.equal(row.firstGap,today);
 assert.match(row.lines[0].when,/primeira falta/);
});
test('Stock · uma compra com referência duplicada não entra duas vezes na previsão',()=>{
 const purchase={id:'P',item:'Cera',date:today,qty:10,baseUnit:'g',status:'ordered'};
 const row=item(forecast([order('A')],{purchases:[purchase,{...purchase}]}));
 assert.ok(row.review&&row.invalid&&row.incoming===0);
});
test('Stock · validação das unidades dos sacos igual à usada na produção',()=>{
 for(const data of [{unit:'un.',qty:4},{unit:'un',qty:'4'}]){
  const stock=[{name:'Saco',...data}];
  const row=item(forecast([order('A',{items:[ready(1)],...bags(1)})],{stock}),'Saco');
  assert.ok(row.invalid&&row.review&&row.buy===0);
 }
});
test('Stock · com todos os prazos, inclui o fabrico sem data uma vez',()=>{
 const result=forecast([order('A',{delivery:'',...bags(1)})],{},'9999-12-31');
 assert.equal(item(result,'Saco').need,1);assert.equal(item(result).need,100);
});
test('Stock · ficheiros carregados no painel e incluídos na cache',()=>{
 for(const file of ['dashboard-supplies-v1.js','dashboard-supplies-v1.css']){
  assert.ok(html.includes('./'+file+'"')&&source('sw.js').includes('/'+file+'"'));
 }
});
