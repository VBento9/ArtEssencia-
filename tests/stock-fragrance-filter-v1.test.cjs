'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ready=require('../ready-stock.js');
const sales=require('../quick-sale-v1.js');
const {card}=require('../dashboard-sales-v1.js');
const {aeProductInventoryV1}=require('../product-inventory-v1.js');
const source=fs.readFileSync(require.resolve('../dashboard-products-v1.js'),'utf8');

function fixture(qty=2){
 const code='P-1',lavender=n=>({id:'lv',name:'Lavanda',qty:n});
 return {products:[{code,name:'Coração',price:8,category:'Velas'}],
  productionRuns:[{kind:'ready_stock',mode:'already',products:[{code,qty:5}],
   fragranceSelectionV1:[lavender(2),{id:'fg',name:'Figo & Lótus',qty:3}]}],
  orders:[{status:'Pronta',items:[{code,qty,fulfillment:'ready',readyStockTracked:true,fragranceSelectionV1:[lavender(qty)]}]}]};
}
function catalogue(db){
 return sales.catalog(db,ready.inventory(db.productionRuns,db.orders),true);
}
function products(db){
 return {db,aeProductInventoryV1,readyStockInventory:()=>ready.inventory(db.productionRuns,db.orders),
  productUsableV1803:()=>true,normalizeProductAvailabilityV1244:()=>'',
  aePricingMarginTextV1:require('../product-cost-review-v1.js').aePricingMarginTextV1,
  aeProductCostReviewV1:()=>({issues:[],lines:[{item:'Cera'}]})};
}

test('Vendas · a reserva de toda a Lavanda deixa apenas o Figo livre',()=>{
 const db=fixture(),before=structuredClone(db),rows=catalogue(db);
 assert.deepEqual(sales.filter(rows,'P-1 lavanda','ready'),[]);
 assert.deepEqual(sales.filter(rows,'coracao LOTUS','reserved'),[]);
 assert.deepEqual(sales.filter(rows,'P-1 LOTUS','ready'),rows);
 assert.deepEqual(sales.filter(rows,'lavanda','reserved'),rows);
 assert.deepEqual(sales.filter(rows,'lavanda','all'),rows);
 assert.deepEqual(sales.filter(rows,'Coração','ready'),rows);
 assert.match(card(rows[0]),/Lavanda[^]*?0 livres[^]*?2 reservadas/);
 assert.deepEqual(db,before);
});

test('Vendas · uma fragrância parcialmente reservada responde a ambos os filtros e liberta na anulação',()=>{
 const db=fixture(1),rows=catalogue(db);
 for(const key of ['ready','reserved'])assert.equal(sales.filter(rows,'lavanda',key).length,1);
 assert.match(card(rows[0]),/Lavanda[^]*?1 livre[^]*?1 reservada/);
 db.orders[0].status='Cancelada';
 const after=catalogue(db);
 assert.equal(sales.filter(after,'lavanda','ready').length,1);
 assert.equal(sales.filter(after,'lavanda','reserved').length,0);
 assert.doesNotMatch(card(after[0]),/reservada/);
});

test('Produtos · o filtro de stock livre respeita a fragrância sem perder a pesquisa por ficha ou material',()=>{
 const db=fixture(),before=structuredClone(db),ctx={...products(db),module:{exports:{}}};
 vm.runInNewContext(source,ctx);
 const {snapshot,select}=ctx.module.exports,rows=snapshot(true);
 assert.equal(select(rows,'ready','P-1 Lavanda').length,0);
 assert.equal(select(rows,'all','P-1 Lavanda').length,1);
 assert.equal(select(rows,'ready','Figo coracao lótus','Velas').length,1);
 assert.equal(select(rows,'ready','Figo','Outras').length,0);
 assert.equal(select(rows,'ready','P-1 Cera').length,1);
 assert.equal(select(snapshot(false),'ready').length,0);
 assert.deepEqual(db,before);
 db.orders[0].status='Cancelada';
 assert.equal(select(snapshot(true),'ready','Lavanda').length,1);
});

function control(){
 const fields=new Map();
 return {value:'',dataset:{},events:{},append(){},after(){},setAttribute(){},replaceChildren(){},
  addEventListener(name,fn){this.events[name]=fn},
  querySelector(k){if(!fields.has(k))fields.set(k,control());return fields.get(k)},
  querySelectorAll(){return []}};
}
test('Produtos · contador e lista de stock livre concordam ao mudar a fragrância pesquisada',()=>{
 const buttons=['all','ready'].map(pgFilter=>({...control(),dataset:{pgFilter},hasAttribute:()=>false}));
 const ctx={...products(fixture()),document:{
  getElementById:id=>id==='dashboardReadV1'?{dataset:{confirmed:'true'}}:null,
  createElement:()=>({...control(),querySelectorAll:s=>s==='[data-pg-filter]'?buttons:[]})},
  Option:class{},MutationObserver:class{observe(){}},addEventListener(){},escapeHtml:String,euro:String};
 ctx.window=ctx;
 vm.runInNewContext(source,ctx);
 const ui=ctx.aeMountProductsV1(control(),control());
 const input=ui.panel.querySelector('input'),grid=ui.panel.querySelector('.pg-list');
 input.value='Lavanda';ui.panel.hidden=false;ui.refresh();
 assert.equal(buttons[0].querySelector('b').textContent,1);
 assert.equal(buttons[1].querySelector('b').textContent,0);
 ui.panel.events.click({target:{closest:()=>buttons[1]}});
 assert.equal(grid.innerHTML,'');
 input.value='Lótus';input.events.input();
 assert.equal(buttons[1].querySelector('b').textContent,1);
 assert.match(grid.innerHTML,/Coração/);
});
test('Duas fragrâncias diferentes não formam um aroma fictício na pesquisa',()=>{
 const db=fixture(1),ctx={...products(db),module:{exports:{}}};
 vm.runInNewContext(source,ctx);
 const {snapshot,select}=ctx.module.exports;
 for(const mode of ['ready','all']){
  assert.equal(select(snapshot(true),mode,'Coração lavanda figo').length,0);
  assert.equal(sales.filter(catalogue(db),'P-1 lavanda figo',mode).length,0);
 }
});
