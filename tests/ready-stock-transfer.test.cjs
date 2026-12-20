const test=require('node:test');
const assert=require('node:assert/strict');
const {editShop,transferStock,shopRows,stockReport}=require('../ready-stock.js');
const {fragranceAccounted,materialNeeds}=require('../direct-sale-pos.js');
function setup(){
 const db={products:[{code:'V',name:'Vela',price:9.2},{code:'Y',name:'Base',price:8}],productionRuns:[{kind:'ready_stock',products:[{code:'V',qty:10},{code:'Y',qty:3}]}],orders:[],cash:[],stock:[]};
 const a=editShop(db,[],'A','Atelier',new Map([['V',7],['Y',1]]));
 const shops=editShop(db,a,'B','Estúdio',new Map([['V',1]]),true);
 return {db,shops};
}
test('consignação muda apenas os locais e conserva o total e a contagem de outras fichas',()=>{
 const {db,shops}=setup();
 shops[0].items.find(i=>i.code==='Y').signature='antiga';
 const before=JSON.stringify([db,shops]);
 const {next,origin,destination,total}=transferStock(db,shops,'V','A','B',2);
 assert.deepEqual([origin,destination,total],[7,1,10]);
 assert.equal(JSON.stringify([db,shops]),before);
 assert.equal(shopRows(db,next,'A').find(r=>r.code==='V').qty,5);
 assert.equal(shopRows(db,next,'A').find(r=>r.code==='Y').review,true);
 const report=stockReport(db,next,'B',true);
 assert.equal(report.consignment,true);assert.equal(report.units,3);assert.equal(report.total,2760);
 assert.equal(stockReport(db,next,'all',false).units,13);
 assert.equal(stockReport(db,next,'B',false).total,undefined);
 const back=transferStock(db,next,'V','B','free',3).next;
 assert.equal(back.find(s=>s.id==='B').items.length,0);
 assert.throws(()=>stockReport(db,back,'free',false),/Base.*Atelier/);
 const checked=editShop(db,back,'A','Atelier',new Map([['Y',1]]));
 assert.deepEqual(checked[0].items.find(i=>i.code==='V'),back[0].items.find(i=>i.code==='V'));
 assert.equal(stockReport(db,checked,'free',false).rows.find(i=>i.code==='V').qty,5);
 const again=transferStock(db,checked,'V','free','B',5).next;
 assert.equal(stockReport(db,again,'B',false).units,5);
});
test('recusa quantidades inválidas, mesmo local e contagens desatualizadas',()=>{
 const {db,shops}=setup();
 for(const x of [0,1.5,NaN,8,-2,Infinity])assert.throws(()=>transferStock(db,shops,'V','A','B',x));
 for(const [a,b] of [['A','A'],['invalid','B'],['A','all'],['free','free']])
  assert.throws(()=>transferStock(db,shops,'V',a,b,1));
 assert.throws(()=>transferStock(db,shops,'Y','free','B',3));
 db.orders.push({source:'direct_sale',items:[{code:'V',readyStockTracked:true,qty:1}]});
 assert.throws(()=>transferStock(db,shops,'V','A','B',1),/contagem/);
 assert.throws(()=>transferStock(db,shops,'V','free','B',1),/contagem/);
 db.orders[0].items[0].qty=3;
 assert.throws(()=>transferStock(db,shops,'V','A','B',1),/distribuição/);
});
test('produção contabilizada exclui um segundo consumo. Entradas antigas ou incompletas exigem revisão',()=>{
 const lot={kind:'ready_stock',mode:'consume',products:[{code:'V',qty:2}],fragranceSelectionV1:[{id:'fr',qty:2}],fragranceLibraryPolicyV1:'consume_on_production'};
 const counted={...lot,mode:'already',fragranceLibraryPolicyV1:'already_accounted'};
 assert.equal(fragranceAccounted([lot,counted,{...lot,mode:'loss'}],'V'),true);
 for(const other of [{...lot,mode:'correct_up'},{...lot,fragranceSelectionV1:[]},{...lot,fragranceLibraryPolicyV1:null}])
  assert.equal(fragranceAccounted([lot,other],'V'),false);
 assert.equal(fragranceAccounted([], 'V'),false);
 const tracked={name:'Vela',code:'V',qty:1,readyStockTracked:true};
 assert.deepEqual({...materialNeeds([tracked],{},[],{})},{});
 assert.throws(()=>materialNeeds([{...tracked,consumeMaterialsV1:true}],{V:[{item:'Cera',qty:1}]},[{name:'Cera',qty:100}],{}));
});
const {saleLocations,fifoValuation,allocateSaleCost}=require('../ready-stock.js');
test('uma origem por referência pronta. As ofertas somam unidades e o artigo sem lote fica fora',()=>{
 const {db,shops}=setup();
 const before=JSON.stringify([db,shops]);
 const [v,y]=saleLocations(db,shops,[{code:'V',qty:1},{code:'Y',qty:1},{code:'V',qty:2,promoGiftCode:'teste'},{code:'OUTRO',qty:3}]);
 assert.equal(v.qty,3);assert.equal(v.error,'');assert.equal(y.qty,1);
 assert.deepEqual(v.options.map(x=>[x.id,x.available]),[['A',7],['B',1],['free',2]]);
 assert.equal(v.options[1].consignment,true);
 assert.deepEqual(saleLocations(db,[],[{code:'V',qty:1}]),[]);
 assert.deepEqual(saleLocations(db,shops,[{code:'OUTRO',qty:1}]),[]);
 assert.equal(before,JSON.stringify([db,shops]));
});
test('a venda por local sinaliza excesso, soma inviável, loja repetida e movimento por conferir',()=>{
 const {db,shops}=setup();
 const attempt=(n=1,s=shops)=>saleLocations(db,s,[{code:'V',qty:n}])[0];
 assert.match(attempt(8).error,/Nenhum local/);
 assert.throws(()=>attempt(0),/quantidade/);
 assert.match(attempt(1,[...shops,shops[1]]).error,/contagem/);
 db.orders.push({source:'direct_sale',items:[{code:'V',qty:1,readyStockTracked:true}]});
 assert.match(attempt().error,/contagem/);
 db.orders[0].items[0].qty=5;
 assert.match(attempt().error,/contagem/);
});
test('a simultaneidade de duas saídas não altera a ordem FIFO. Duas reposições simultâneas deixam o custo por confirmar',()=>{
 const {db}=setup(),lot=db.productionRuns[0];
 lot.id='L';lot.mode='consume';lot.createdAt='2026-12-01T10:00:00Z';
 lot.readyCostSnapshotV20261202={version:1,materials:1,labor:1,fixed:1,waste:0,energy:0,other:0,unitCost:3};
 const sale={id:'S',source:'direct_sale',deliveredAt:'2026-12-02T10:00:00Z',items:[{code:'V',qty:1,readyStockTracked:true},{code:'V',qty:1,readyStockTracked:true,promoGiftCode:'F'}]};
 const value=()=>fifoValuation(db.productionRuns,[sale],'V');
 assert.equal(value().uncertain,false);assert.equal(allocateSaleCost(value(),1).cost,3);
 Object.assign(sale,{voidedAt:'2026-12-03T10:00:00Z',readyRestocked:true});
 assert.equal(value().uncertain,true);assert.equal(value().units,10);
 assert.deepEqual(allocateSaleCost(value(),1),{cost:null,readyCostStatusV20261202:'unknown',readyCostLotsV20261202:[]});
 assert.equal(lot.readyCostSnapshotV20261202.unitCost,3);
});
