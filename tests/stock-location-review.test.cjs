const test=require('node:test');
const assert=require('node:assert/strict');
const {stockReport,shopRows,editShop,saleLocations,transferStock}=require('../ready-stock.js');
function setup(qty=2){
 const db={products:[{code:'V',name:'Vela',price:9.2}],productionRuns:[{kind:'ready_stock',mode:'consume',products:[{code:'V',qty:10}]}],orders:[],cash:[]};
 const atelier=editShop(db,[],'A','Atelier',new Map([['V',5]]));
 const shops=editShop(db,atelier,'B','Estúdio',new Map([['V',qty]]),true);
 db.productionRuns.push({kind:'ready_stock',mode:'damage',products:[{code:'V',qty:1}]});
 return {db,shops};
}
test('uma quebra sem origem não permite emitir o PDF por distribuir até confirmar os locais',()=>{
 const {db,shops}=setup();
 const before=JSON.stringify(db);
 assert.equal(stockReport(db,shops,'all',true).total,8280);
 for(const prices of [true,false]){
  assert.throws(()=>stockReport(db,shops,'free',prices),/Atelier, Estúdio/);
  assert.throws(()=>stockReport(db,shops,'B',prices),/quantidades/);
 }
 assert.throws(()=>transferStock(db,shops,'V','free','B',1),/contagem/);
 const sale=saleLocations(db,shops,[{code:'V',qty:1}])[0];
 assert.match(sale.error,/contagem/);assert.deepEqual(sale.options,[]);
 const a=editShop(db,shops,'A','Atelier',new Map([['V',5]]));
 assert.equal(stockReport(db,a,'A',true).units,5);
 assert.throws(()=>stockReport(db,a,'free',false),/Estúdio/);
 assert.deepEqual(shopRows(db,a,'free')[0].pendingShops,['Estúdio']);
 const checked=editShop(db,a,'B','Estúdio',new Map([['V',1]]),true);
 assert.equal(stockReport(db,checked,'free',true).total,2760);
 assert.equal(stockReport(db,checked,'free',false).units,3);
 assert.deepEqual(saleLocations(db,checked,[{code:'V',qty:1}])[0].options.map(x=>x.available),[5,1,3]);
 assert.equal(transferStock(db,checked,'V','free','B',3).total,9);
 assert.equal(JSON.stringify(db),before);
});
test('a revisão é obrigatória mesmo com zero peças livres e permite corrigir o excesso',()=>{
 for(const qty of [4,5]){
  const {db,shops}=setup(qty);
  assert.throws(()=>stockReport(db,shops,'free',true),/contagem|distribuição/);
  assert.equal(stockReport(db,shops,'all',true).units,9);
  const a=editShop(db,shops,'B','Estúdio',new Map([['V',qty-1]]),true);
  const final=editShop(db,a,'A','Atelier',new Map([['V',5]]));
  assert.equal(stockReport(db,final,'B',false).units,qty-1);
  if(qty===4)assert.equal(stockReport(db,final,'free',false).units,1);
  else assert.throws(()=>stockReport(db,final,'free',false),/Não há peças/);
 }
});
test('uma venda antiga sem origem pede confirmação sem alterar o histórico',()=>{
 const {db,shops}=setup();db.productionRuns.pop();
 db.orders.push({source:'direct_sale',items:[{code:'V',readyStockTracked:true,qty:1}]});
 assert.equal(stockReport(db,shops,'all',false).units,9);
 assert.throws(()=>stockReport(db,shops,'free',true),/contagem/);
 const after=shops.reduce((s,l)=>editShop(db,s,l.id,l.name,new Map(),l.consignment),shops);
 assert.equal(stockReport(db,after,'free',false).units,2);
 assert.equal(db.orders.length,1);assert.deepEqual(db.cash,[]);
});
