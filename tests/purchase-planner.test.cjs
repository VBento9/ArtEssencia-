'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const {snapshot,suggest,estimate,totals,groups,parseAmount,fragrances}=require('../purchase-planner-v1.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const use=[
 'orderAlreadyProducedIds','productionActiveCommitmentOrdersV136','productionCommittedNeedsV136',
 'productionOrderNeedsV12632','productionLineIgnoredV148','productionRecipeForOrderLineV1757',
 'productionProductForLineV130','orderSnapshotLineV1757','productManufacturedV130','stockByName',
 'orderPackagingStockNeedV1757','catalogBagNeedsV1','catalogReservedBagsV1','catalogReplacesBoxV1',
 'productionUnresolvedLinesV148','productionMissingRecipesV1757','purchaseIsTestVoidedV1770',
 'purchaseStatusV135','stockTargetValueV135'
];
const actual=use.map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.indexOf('\n',start);
 return html.slice(start,html[first-1]==='}'?first:html.indexOf('\n}',first)+2);
}).join('\n');
function fixture(){
 const stock=[
  {name:'Cera',qty:200,unit:'g',min:100,target:500,unitCost:.009,preferredSupplier:'Atelier de ensaio'},
  {name:'Saco S',qty:8,unit:'un',min:4,unitCost:.22},
  {name:'Caixa',qty:12,unit:'un',min:1,unitCost:1},
 ];
 const order={id:'ENS-1',delivery:'2090-05-01',status:'Confirmada',items:[{code:'V',qty:3}],
  technicalSnapshotV1757:{lines:[{index:0,code:'V',materialsCaptured:true,materials:[
   {item:'Cera',qtyPerUnit:100},{item:'Caixa',qtyPerUnit:1}]}]},
  box:'Saco S',boxes:9,catalogExtrasV1:{items:[{stock_ref:'Saco S',qty:2},{stock_ref:'',qty:2}]}};
 const db={stock,orders:[order],productionRuns:[],products:[{code:'V',name:'Vela'}],
  productRecipes:{V:[{item:'Cera',qty:900}]},purchases:[]};
 const api={db};
 vm.runInNewContext(actual,api);
 const deps={done:api.orderAlreadyProducedIds,committed:api.productionCommittedNeedsV136,
  ignored:api.productionLineIgnoredV148,saved:api.orderSnapshotLineV1757,recipe:api.productionRecipeForOrderLineV1757,
  orderNeeds:api.productionOrderNeedsV12632,missing:api.productionMissingRecipesV1757,
  unresolved:api.productionUnresolvedLinesV148,voided:api.purchaseIsTestVoidedV1770,
  status:api.purchaseStatusV135,target:api.stockTargetValueV135};
 return {db,order,deps,run:()=>snapshot(db,deps)};
}
test('Consumos da ficha congelada e sacos por encomenda, sem repetir a embalagem nem multiplicar por peça',()=>{
 const {db,run}=fixture(),before=JSON.stringify(db);
 const {rows,alerts}=run();
 assert.deepEqual(alerts,[]);
 assert.deepEqual(rows.map(x=>[x.name,x.held,x.free]),[['Cera',300,0],['Saco S',2,6],['Caixa',3,9]]);
 const wax=suggest(rows[0]);
 assert.equal(wax.need,100);assert.equal(wax.suggested,600);
 assert.equal(estimate(wax).expense,540);
 assert.equal(suggest(rows[1]).suggested,0);
 assert.equal(suggest(rows[1],true,'target').suggested,2);
 assert.equal(suggest(rows[0],true,'orders').suggested,100);
 assert.equal(JSON.stringify(db),before);
});
test('Encomendas sem data e antigas são incluídas uma vez. Ignorar vendas, anulações e produções concluídas',()=>{
 const {db,order,run}=fixture();
 db.orders.push({...order,id:'ENS-2',delivery:''},{...order,id:'ENS-3',status:'Confirmado'});
 for(const patch of [{voidedAt:'data'},{deliveredAt:'data'},{source:'direct_sale'},
  {status:'Pronta'},{status:'Cancelado'},{status:'Pedido'},{status:'Entregue'},
  {promoReconciliationPending:{newOrder:true}}])db.orders.push({...order,id:'EX-'+db.orders.length,...patch});
 db.productionRuns.push({orders:['ENS-1']});
 const {rows,alerts}=run();
 assert.deepEqual(rows.map(x=>x.held),[600,4,6]);
 assert.match(alerts.join(' '),/sem data/);assert.match(alerts.join(' '),/voucher/);
 assert.equal(suggest(rows[1]).suggested,4);
});
test('Compras a receber usam qty na unidade de stock, sem repetir receções ou compras de teste anuladas',()=>{
 const {db,run}=fixture();
 db.purchases.push({id:'P1',item:'Cera',status:'ordered',qty:500,purchaseUnit:'kg',purchaseQtyEntered:0.5,baseUnit:'g'},
  {item:'Cera',status:'ordered',qty:45,testVoidedV1770:true},
  {item:'Cera',status:'received',qty:700,baseUnit:'g',supplier:'Fornecedor B',total:70},
  {item:'Cera',status:'cancelled',qty:50});
 const wax=run().rows[0];
 assert.equal(wax.incoming,500);assert.equal(wax.free,0);assert.equal(wax.short,100);
 assert.equal(suggest(wax).kind,'wait');assert.equal(suggest(wax).suggested,0);
 assert.equal(suggest(wax,false).suggested,600);assert.equal(suggest(wax,true,'target').suggested,100);
 assert.equal(wax.supplier,'Atelier de ensaio');assert.equal(wax.cost,.009);
});
test('Custo e fornecedor em falta usam a última compra recebida e identificam a origem',()=>{
 const {db,run}=fixture();
 db.stock[1].unitCost=0;
 db.purchases.push({item:'Saco S',supplier:'Mais recente',date:'2090-03-01',qty:4,total:3},
  {item:'Saco S',supplier:'Anterior',date:'2090-01-05',qty:4,total:1},
  {id:'P2',item:'Saco S',baseUnit:'un',supplier:'Ignorar',date:'2090-04-04',status:'ordered',qty:2,total:2});
 const bags=run().rows[1];
 assert.equal(bags.cost,.75);assert.equal(bags.fromHistory,true);
 assert.equal(bags.supplier,'Mais recente');assert.equal(bags.previous,true);
});
test('Dados incompletos não se transformam em saldos zero. Material em falta, nome repetido, unidade incompatível e ficha por rever',()=>{
 const {db,order,run}=fixture();
 db.stock.pop();db.stock.push({...db.stock[1],name:'SACO S'});
 order.items.push({code:'F',name:'Ramo',qty:1});
 db.products.push({code:'F',name:'Ramo'});
 db.purchases.push({id:'P3',item:'Cera',baseUnit:'ml',qty:10,status:'ordered'});
 const result=run(),text=result.alerts.join(' ');
 assert.equal(result.rows.length,0);assert.match(text,/Caixa/);assert.match(text,/Saco S/);assert.match(text,/Cera/);assert.match(text,/Ramo/);
});
test('Quantidades, arredondamento e simulações distinguem o saldo previsto de uma compra registada',()=>{
 const {db,run}=fixture();
 db.stock[1].qty=2.5;
 const row=suggest(run().rows[1]);
 assert.equal(row.suggested,8);
 assert.equal(parseAmount('1,5','un'),null);assert.equal(parseAmount('','g'),null);
 assert.equal(parseAmount('1,875','ml'),1.875);assert.equal(parseAmount('1.0001','g'),null);
 assert.equal(parseAmount('-2','g'),null);assert.equal(parseAmount('3','un'),3);
 assert.equal(estimate(row,0).expense,0);assert.equal(estimate(row,1).after,1.5);
 assert.equal(estimate(row,null).expense,null);
 assert.equal(db.stock[1].qty,2.5);
});
test('Filtro, agrupamento e orçamentos parciais não atribuem um preço de zero aos custos desconhecidos',()=>{
 const {db,run}=fixture();
 db.stock[2].preferredSupplier='Árvores';db.stock[2].unitCost=0;
 const rows=run().rows.map(r=>estimate(suggest(r,true,'target'),1));
 assert.equal(groups(rows,'arvores','', 'all')[0][0],'Árvores');
 assert.deepEqual(groups(rows,'',null,'all')[0][1].map(x=>x.name),['Saco S']);
 assert.equal(groups(rows,'','','short').length,1);
 assert.deepEqual(totals(rows),{count:3,cents:23,unpriced:1,invalid:0});
 assert.deepEqual(totals([estimate(rows[0],null)]),{count:0,cents:0,unpriced:0,invalid:1});
});
test('Sem mínimo ou alvo, só cobrir o défice real. Frações de grama mantêm precisão',()=>{
 const {db,run}=fixture();
 db.stock[0].min=0;db.stock[0].target=null;db.stock[0].qty=299.998;
 assert.equal(suggest(run().rows[0]).suggested,.002);
 db.stock[0].qty=300;
 assert.equal(suggest(run().rows[0]).kind,'check');assert.equal(suggest(run().rows[0]).suggested,0);
});
test('Aviso de fragrâncias em ml usa doses e movimentos da biblioteca, separado da estimativa de materiais',()=>{
 const {db,run}=fixture(),before=run();
 db.settings={manualFragranceLibraryV1:[{name:'Flor',supplier:'Atelier'},{name:'Antiga',archived:true}]};
 const ledger={fragranceCommitments:()=>new Map(),fragranceAvailability:()=>({physical:31000,committed:8500,minimum:30000})};
 const notes=fragrances(db,ledger);
 assert.equal(notes.length,1);assert.match(notes[0],/Flor/);assert.match(notes[0],/7,5 ml/);
 assert.deepEqual(run(),before);
 assert.match(fragrances(db,{fragranceCommitments:()=>null})[0],/Confirma as doses/);
});
const ordered=(id,qty,expectedReceiptV1)=>({id,item:'Cera',baseUnit:'g',status:'ordered',qty,date:'2090-04-01',expectedReceiptV1});
test('Prazo de cada encomenda, entradas parciais e compras tardias sem repetir o que está a caminho',()=>{
 const {db,order,deps,run}=fixture();
 deps.today=()=>'2090-04-20';
 db.orders.push({...order,id:'ENS-2',delivery:'2090-05-07'});
 db.orders.reverse();
 db.purchases.push(ordered('A',550,'2090-05-04'),
  ordered('B',50,'2090-04-28'));
 const before=JSON.stringify(db),wax=run().rows[0],plan=suggest(wax);
 assert.equal(wax.held,600);assert.equal(wax.free,0);assert.equal(wax.incoming,600);
 assert.deepEqual(wax.schedule.risks,[{due:'2090-05-01',qty:300,ids:['ENS-1'],missing:50,sameDay:false,after:true}]);
 assert.equal(plan.suggested,0);assert.equal(suggest(wax,true,'orders').suggested,0);
 assert.equal(groups([plan],'','','deadline').length,1);
 assert.equal(JSON.stringify(db),before);
});
test('Receção no próprio dia, em atraso ou sem previsão exige confirmação. A sugestão só cobre o défice adicional',()=>{
 const {db,deps,run}=fixture();
 deps.today=()=>'2090-04-20';
 const receipt=ordered('C',40,'2090-05-01');
 db.purchases.push(receipt,ordered('D',10,'2090-04-19'),
  ordered('E',10),ordered('F',5,'2090-02-31'));
 const wax=run().rows[0],{entries,risks}=wax.schedule;
 assert.equal(risks[0].sameDay,true);assert.equal(risks[0].missing,100);
 assert.equal(entries.filter(x=>x.late).length,1);assert.equal(entries.filter(x=>!x.date).length,2);
 assert.equal(suggest(wax,true,'orders').suggested,35);
 receipt.expectedReceiptV1='2090-04-20';
 assert.equal(run().rows[0].schedule.risks[0].missing,60);
 receipt.expectedReceiptV1='2090-03-20';
 assert.equal(run().rows[0].schedule.risks[0].missing,100);
});
test('O prazo usa o saldo acumulado, preserva a reserva sem data e não prioriza encomendas do mesmo dia',()=>{
 const {db,order,deps,run}=fixture();
 deps.today=()=>'2090-04-20';
 db.orders.push({...order,id:'ENS-2'},{...order,id:'ENS-3',delivery:''});
 db.purchases.push(ordered('G',650,'2090-04-21'));
 const wax=run().rows[0];
 assert.deepEqual(wax.schedule.risks.map(r=>[r.ids,r.missing]),[[['ENS-3'],100],[['ENS-1','ENS-2'],50]]);
 assert.equal(suggest(wax,true,'orders').suggested,50);
 db.orders.pop();
 const covered=run().rows[0];
 assert.equal(covered.schedule.review,false);assert.equal(covered.schedule.risks.length,0);
 assert.equal(groups([suggest(covered)],'','','deadline').length,0);
});
test('Compras sem prazo aparecem quando o stock cobre a produção. Receções concluídas e anuladas saem do aviso',()=>{
 const {db,run}=fixture();
 db.purchases.push({id:'H',item:'Caixa',baseUnit:'un',qty:12,status:'ordered'});
 const row=suggest(run().rows[2]);
 assert.equal(row.schedule.review,true);assert.equal(row.schedule.risks.length,0);
 assert.equal(groups([row]).length,1);assert.equal(row.suggested,0);
 db.purchases[0].status='received';assert.equal(run().rows[2].schedule,null);
 db.purchases[0].status='ordered';db.purchases[0].testVoidedV1770=true;
 assert.equal(run().rows[2].schedule,null);
});
test('Sem compra em trânsito continua a ser possível identificar o primeiro prazo em risco',()=>{
 const {run}=fixture(),wax=run().rows[0];
 assert.equal(wax.schedule.entries.length,0);
 assert.equal(wax.schedule.risks[0].due,'2090-05-01');
 assert.deepEqual(wax.schedule.risks[0].ids,['ENS-1']);
 assert.equal(wax.schedule.risks[0].missing,100);
 assert.equal(suggest(wax,true,'orders').suggested,100);
});
test('Prazo · uma previsão sem data de compra válida mantém a entrada e o risco, sem duplicar o pedido',()=>{
 const {db,deps,run}=fixture();
 deps.today=()=>'2090-04-20';
 const receipt=ordered('P',100,'2090-04-30');
 db.purchases.push(receipt);
 for(const date of [undefined,'','2090-02-30','2090-05-01']){
  receipt.date=date;
  const row=run().rows[0];
  assert.equal(row.schedule.entries[0].date,'');
  assert.equal(row.schedule.risks[0].missing,100);
  assert.equal(row.incoming,100);
  assert.equal(suggest(row,true,'orders').suggested,0);
  assert.equal(suggest(row,false,'orders').suggested,100);
 }
 receipt.date='2090-04-30';
 assert.equal(run().rows[0].schedule.review,false);
});
test('Referência ou unidade da compra por confirmar exclui apenas o material afetado',()=>{
 const {db,run}=fixture();
 for(const patch of [{id:null},{id:'  '},{baseUnit:''},{baseUnit:'ml'},{qty:' '}]){
  db.purchases=[{...ordered('P',100,'2090-04-28'),...patch}];
  const {rows,alerts}=run();
  assert.deepEqual(rows.map(r=>r.name),['Saco S','Caixa']);
  assert.match(alerts.join(' '),/Cera/);
 }
 db.purchases=[{...ordered('P',100),item:''}];
 assert.match(run().alerts.join(' '),/sem material/);
 db.purchases=[{...ordered('P',1),item:'Caixa',baseUnit:'Un.'}];
 assert.equal(run().rows[2].incoming,1);
});
test('Referência de encomenda ausente ou ambígua suspende a estimativa sem duplicar o consumo',()=>{
 const {db,order,run}=fixture();
 for(const id of ['','  ','ENS-1',' ENS-1 ']){
  db.orders=[order,{...order,id}];
  const {rows,alerts,blocked}=run();
  assert.equal(blocked,true);assert.equal(rows.length,0);
  assert.match(alerts.join(' '),/referência da encomenda/);
 }
});
test('Fichas guardadas e atuais com unidades diferentes do stock não dão origem a sugestões',()=>{
 const {db,order,run}=fixture();
 const stored=order.technicalSnapshotV1757.lines[0].materials;
 stored[0].unit='ml';stored[1].unit='unidades';
 const frozen=run();
 assert.deepEqual(frozen.rows.map(r=>r.name),['Saco S','Caixa']);
 assert.match(frozen.alerts.join(' '),/Cera.*unidade/);
 delete order.technicalSnapshotV1757;
 db.productRecipes.V[0].unit='ml';
 assert.ok(!run().rows.some(r=>r.name==='Cera'));
 db.productRecipes.V[0].unit='g';
 assert.equal(run().rows[0].held,2700);
});
test('Uma linha inválida não pode desaparecer na soma nem reduzir os compromissos',()=>{
 const {order,run}=fixture(),line=order.items[0],snap=order.technicalSnapshotV1757.lines[0];
 for(const invalid of ['',null,'abc',-40,0]){
  line.qty=invalid;assert.equal(run().blocked,true);
  line.qty=3;snap.materials.push({item:'Cera',qtyPerUnit:invalid});
  assert.equal(run().blocked,true);snap.materials.pop();
 }
 snap.code='T';assert.equal(run().blocked,true);
 snap.code='V';order.items.push({type:'quote_discount',qty:-1});
 assert.equal(run().rows[0].held,300);
});
test('No limite da tolerância da Produção, a diferença não cria uma compra nem um prazo em risco',()=>{
 const {db,order,run}=fixture();
 order.items[0].qty=1;order.technicalSnapshotV1757.lines[0].materials[0].qtyPerUnit=2;
 Object.assign(db.stock[0],{min:0,target:0,qty:1.999999999});
 const row=run().rows[0];
 assert.equal(row.short,0);assert.equal(row.schedule,null);
 assert.equal(suggest(row).suggested,0);assert.equal(suggest(row,true,'orders').need,0);
 db.stock[0].qty=1.9999999989;
 assert.equal(suggest(run().rows[0]).need,.001);
 assert.equal(run().rows[0].schedule.risks.length,1);
 db.stock[0].qty=.999999999;db.purchases=[ordered('P',1,'2090-04-30')];
 assert.equal(suggest(run().rows[0]).need,0);
});
test('Consumos fracionados · preservar saldos reais e eliminar resíduos de representação',()=>{
 const {db,order,run}=fixture();
 order.items[0].qty=1;order.technicalSnapshotV1757.lines[0].materials[0].qtyPerUnit=.3;
 db.stock[0].qty=.1+.2;
 assert.equal(run().rows[0].free,0);assert.equal(suggest(run().rows[0]).projected,0);
 db.stock[0].qty=.3000000004;
 assert.ok(run().rows[0].free>0);
});
test('Saldo depois da simulação · distinguir resíduos de cálculo de uma fração disponível',()=>{
 const {db,order,run}=fixture();
 order.items[0].qty=1;order.technicalSnapshotV1757.lines[0].materials[0].qtyPerUnit=.3;
 db.stock[0].qty=.1;
 const simulate=()=>estimate(suggest(run().rows[0],true,'orders'));
 assert.equal(simulate().amount,.2);assert.equal(simulate().after,0);
 db.stock[0].qty=.1000000004;assert.ok(simulate().after>0);
});
