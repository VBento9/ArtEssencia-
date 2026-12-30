'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ready=require('../ready-stock.js');
const {aeProductInventoryV1}=require('../product-inventory-v1.js');
const sales=require('../quick-sale-v1.js');
const {card}=require('../dashboard-sales-v1.js');
const productsSource=fs.readFileSync(require.resolve('../dashboard-products-v1.js'),'utf8');
const lv=qty=>({id:'lv',name:'Lavanda',qty}),fg=qty=>({id:'fg',name:'Figo & Lótus',qty});
const line=group=>({code:'V',fulfillment:'ready',readyStockTracked:true,qty:group.qty,fragranceSelectionV1:[group]});
function fixture(){
 return {settings:{},products:[{code:'V',name:'Coração Lavanda',category:'Velas',price:8}],
  productionRuns:[{id:'P1',kind:'ready_stock',mode:'already',products:[{code:'V',qty:5}],fragranceSelectionV1:[lv(2),fg(3)]}],
  orders:[{id:'R1',_rid:'pedido-1',status:'Pronta',items:[line(lv(2))]}]};
}
const stock=db=>ready.inventory(db.productionRuns,db.orders);
function context(db){
 return {db,aeProductInventoryV1,readyStockInventory:()=>stock(db),
  productUsableV1803:()=>true,normalizeProductAvailabilityV1244:()=>'',
  aePricingMarginTextV1:()=>'',aeProductCostReviewV1:()=>({issues:[],lines:[{item:'Fragrância Lavanda'},{item:'Cera'}]})};
}
function view(db){
 const before=structuredClone(db),ctx={...context(db),module:{exports:{}}};
 vm.runInNewContext(productsSource,ctx);
 const {select,snapshot}=ctx.module.exports;
 const rows=sales.catalog(db,stock(db),true,undefined,lines=>ready.saleLocations(db,db.settings.readyShopsV1,lines));
 const products=snapshot(true);
 assert.deepEqual(db,before);
 return {rows,products,inSales:(q,mode='ready')=>sales.filter(rows,q,mode).length,
  inProducts:(q,mode='ready')=>select(products,mode,q).length};
}

test('Lavanda no nome e nos materiais não torna livres as duas peças reservadas',()=>{
 const db=fixture();
 for(const label of ['Coração Lavanda','Coração']){
  db.products[0].name=label;
  const {rows,inSales,inProducts}=view(db);
  assert.equal(rows[0].available,3);assert.equal(rows[0].reserved,2);
  for(const matches of [inSales,inProducts]){
   assert.equal(matches('Lavanda'),0);
   assert.equal(matches('lavand'),0);
   assert.equal(matches('coracao lavanda'),0);
   assert.equal(matches('LÓTUS coração'),1);
   assert.equal(matches('figo lavanda','all'),0);
   assert.equal(matches('lavanda','all'),1);
  }
  assert.equal(inProducts('V Cera'),1);
  assert.equal(inSales('lavanda','reserved'),1);
  assert.equal(inSales('figo','reserved'),0);
  assert.match(card(rows[0]),/3 livres no total.*Lavanda.*0 livres.*2 reservadas/);
 }
});

test('Uma saída total de Lavanda não pode ser preenchida pela quantidade de Figo. A reposição recupera a variante',()=>{
 const db=fixture();
 db.orders[0].source='direct_sale';db.orders[0].status='Entregue';
 let data=view(db);
 assert.equal(data.inSales('lavanda'),0);assert.equal(data.inProducts('lavanda'),0);
 assert.equal(data.inSales('figo'),1);assert.equal(data.inProducts('figo'),1);
 assert.deepEqual(data.rows[0].variants.map(v=>v.name),['Figo & Lótus']);
 Object.assign(db.orders[0],{voidedAt:'2090-10-12',status:'Cancelado',readyRestocked:false});
 data=view(db);
 assert.equal(data.rows[0].available,3);assert.equal(data.inSales('lavanda'),0);
 db.orders[0].readyRestocked=true;
 data=view(db);
 assert.equal(data.rows[0].available,5);
 assert.equal(data.inSales('lavanda'),1);assert.equal(data.inProducts('lavanda'),1);
});

test('O inventário recusa totais de movimentos diferentes mesmo com a mesma quantidade final',()=>{
 const db=fixture();
 for(const counts of [{made:6,sold:1},{made:6,damagedReturns:1},{made:4,adjusted:1}]){
  const map=stock(db);
  Object.assign(map.get('V'),counts);
  assert.equal(aeProductInventoryV1(db,map,true).get('V').available,null);
  assert.equal(sales.catalog(db,map,true)[0].available,null);
 }
 db.productionRuns.push({id:'P2',kind:'ready_stock',mode:'loss',products:[{code:'V',qty:1}]});
 const {rows,products}=view(db);
 assert.equal(rows[0].available,2);assert.equal(products[0].stock.available,2);
 assert.deepEqual(rows[0].variants,[]);
 assert.match(rows[0].notice,/fragrância/);
});

test('Lotes, vendas ou reservas com identidade repetida deixam por confirmar apenas o artigo afetado',()=>{
 for(const kind of ['lot','order','sale','rid']){
  const db=fixture();
  if(kind==='lot')db.productionRuns.push(structuredClone(db.productionRuns[0]));
  else{
   if(kind==='sale')Object.assign(db.orders[0],{source:'direct_sale',status:'Entregue'});
   db.orders.push({...db.orders[0],id:kind==='rid'?'R2':'R1',_rid:kind==='rid'?'pedido-1':'pedido-2'});
  }
  db.products.push({code:'T',name:'Taça',price:4});
  db.productionRuns.push({id:'P2',kind:'ready_stock',mode:'already',products:[{code:'T',qty:3}]});
  const {rows,products,inSales}=view(db);
  assert.equal(rows[0].available,null);assert.equal(products[0].stock.available,null);
  assert.equal(inSales('','check'),1);
  assert.equal(rows[1].available,3);assert.equal(products[1].stock.available,3);
  assert.equal(inSales('taca'),1);
 }
});

test('Várias linhas da mesma venda e a reserva parcial mantêm a contagem nativa',()=>{
 const db=fixture();
 db.orders[0].items=[line(lv(1)),line(fg(1))];
 db.orders.push({id:'VD',source:'direct_sale',status:'Entregue',items:[line(fg(1)),line(fg(1))]});
 const {rows,products,inSales,inProducts}=view(db);
 const {physical,reserved,available}=stock(db).get('V');
 assert.deepEqual([physical,reserved,available],[3,2,1]);
 assert.deepEqual([products[0].stock.physical,rows[0].reserved,rows[0].available],[physical,reserved,available]);
 assert.equal(inSales('lavanda'),1);assert.equal(inSales('lavanda','reserved'),1);
 assert.equal(inProducts('figo'),0);assert.equal(inSales('figo','reserved'),1);
});

test('Os locais distribuem apenas as peças livres e duas lojas não compõem um local fictício',()=>{
 const db=fixture();
 let shops=ready.editShop(db,[],'N','Loja Norte',new Map([['V',1]]));
 db.settings.readyShopsV1=ready.editShop(db,shops,'S','Loja Sul',new Map([['V',2]]));
 const {rows,inSales}=view(db);
 assert.equal(inSales('loja norte'),1);
 assert.equal(inSales('loja sul','reserved'),0);
 assert.equal(inSales('norte sul'),0);
 assert.equal(inSales('loja sul lavanda'),0);
 assert.match(card(rows[0]),/fragrância inclui todos os locais/);
 db.settings.readyShopsV1[0].items[0].signature='antiga';
 const after=view(db);
 assert.equal(after.rows[0].available,null);
 assert.equal(after.inSales('','ready'),0);
 assert.equal(after.inSales('','check'),1);
 assert.equal(after.products[0].stock.available,3);
});

function control(){
 const fields=new Map();
 return {value:'',dataset:{},events:{},append(){},after(){},setAttribute(){},replaceChildren(){this.innerHTML=''},
  addEventListener(name,fn){this.events[name]=fn},
  querySelector(k){if(!fields.has(k))fields.set(k,control());return fields.get(k)},
  querySelectorAll(){return []}};
}
test('A falha da leitura limpa contadores e saldos anteriores e identifica a consulta por confirmar',()=>{
 const buttons=['all','ready'].map(pgFilter=>({...control(),dataset:{pgFilter}}));
 const ctx={...context(fixture()),document:{
  getElementById:id=>id==='dashboardReadV1'?{dataset:{confirmed:'true'}}:null,
  createElement:()=>({...control(),querySelectorAll:s=>s==='[data-pg-filter]'?buttons:[]})},
  Option:class{},MutationObserver:class{observe(){}},addEventListener(){},escapeHtml:String,euro:String};
 ctx.window=ctx;
 vm.runInNewContext(productsSource,ctx);
 const ui=ctx.aeMountProductsV1(control(),control());
 const el=k=>ui.panel.querySelector(k);
 ui.panel.hidden=false;ui.refresh();
 assert.equal(buttons[1].querySelector('b').textContent,1);
 assert.match(el('.pg-list').innerHTML,/3 livres no total/);
 ctx.readyStockInventory=()=>{throw Error('Leitura interrompida')};ui.refresh();
 assert.equal(buttons[1].querySelector('b').textContent,0);
 assert.equal(el('[data-pg-warn]').hidden,false);
 assert.doesNotMatch(el('.pg-list').innerHTML,/3 livres/);
 ctx.aeProductCostReviewV1=()=>{throw Error('Consulta interrompida')};ui.refresh();
 assert.equal(buttons[0].querySelector('b').textContent,0);
 assert.equal(el('.pg-list').innerHTML,'');
});

test('A referência exata pode coincidir com uma palavra da fragrância reservada',()=>{
 for(const code of ['FLOR','FLOR 01','FLOR-01']){
  const orange={id:'flor',name:'Flor de Laranjeira',qty:1};
  const db={products:[{code,name:'Coração',category:'Velas',price:8}],
   productionRuns:[{id:'P1',kind:'ready_stock',mode:'already',products:[{code,qty:3}],fragranceSelectionV1:[orange,fg(2)]}],
   orders:[{id:'R1',status:'Pronta',items:[{...line(orange),code}]}]};
  const {inSales,inProducts}=view(db);
  for(const matches of [inSales,inProducts]){
   assert.equal(matches(code),1);
   assert.equal(matches(code+' Figo'),1);
   assert.equal(matches('Figo '+code.toLowerCase(),'all'),1);
   assert.equal(matches('Flor de Laranjeira'),0);
   assert.equal(matches(code+' Flor de Laranjeira'),0);
   assert.equal(matches(code+' Flor Figo','all'),0);
   if(code!=='FLOR')assert.equal(matches('FLOR Figo','all'),0);
  }
  assert.equal(inSales(code,'reserved'),1);
  assert.equal(inSales(code+' Figo','reserved'),0);
  assert.equal(inSales(code+' Flor de Laranjeira','reserved'),1);
 }
});
