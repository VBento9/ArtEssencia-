'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ready=require('../ready-stock.js');
const model=require('../quick-sale-v1.js');
const code='P-1';
const lavender=qty=>({id:'lv',name:'Lavanda',qty});
const fig=qty=>({id:'fg',name:'Figo & Lótus',qty});
const line=pick=>({code,fulfillment:'ready',qty:pick.qty,readyStockTracked:true,fragranceSelectionV1:[pick]});
function fixture(){
 return {settings:{},products:[{code,name:'Coração',price:8.5,category:'Decoração'}],
  productionRuns:[{kind:'ready_stock',mode:'already',products:[{code,qty:6}],fragranceSelectionV1:[lavender(3),fig(3)]}],
  orders:[{source:'direct_sale',status:'Entregue',items:[line(fig(1))]},{status:'Pronta',items:[line(lavender(2))]}]};
}
const stock=s=>ready.inventory(s.productionRuns,s.orders);
const rows=s=>model.catalog(s,stock(s),true,undefined,lines=>ready.saleLocations(s,s.settings.readyShopsV1,lines));

test('Vendas · usa o saldo nativo sem voltar a descontar a venda e a reserva',()=>{
 const s=fixture(),before=structuredClone(s),list=rows(s),[r]=list;
 assert.deepEqual([r.available,r.reserved],[3,2]);
 assert.deepEqual(r.variants.map(v=>[v.name,v.available]),[['Figo & Lótus',2],['Lavanda',1]]);
 assert.deepEqual(model.filter(list,'p-1 CORACAO lotus','ready'),[r]);
 assert.deepEqual(model.filter(list,'decoraçao','reserved'),[r]);
 assert.deepEqual(model.filter(list,'','check'),[]);
 assert.deepEqual(s,before);
});

test('Vendas · distingue peças sem fragrância, sem histórico, saldo nulo e leitura pendente',()=>{
 const s=fixture();
 delete s.productionRuns[0].fragranceSelectionV1;
 s.products.push({code:'P-2',name:'Outra peça',price:2},...[
  {active:false},{archivedV1803:true},{price:0},{price:-1},{price:'NaN'}
 ].map((p,i)=>({code:'X'+i,price:8,...p})));
 const list=rows(s);
 assert.deepEqual(list.map(r=>[r.code,r.available]),[[code,3],['P-2',null]]);
 assert.deepEqual(list[0].variants,[]);
 assert.match(list[0].notice,/fragrância/);
 assert.equal(model.filter(list,'','check')[0].code,'P-2');
 assert.deepEqual(model.filter(list,'lavanda'),[]);
 for(const val of [false,null,1,'true'])assert.deepEqual(model.catalog(s,stock(s),val),[]);
 s.orders[1].items=[line(lavender(5))];
 assert.equal(rows(s)[0].available,0);
 assert.deepEqual(model.filter(rows(s),'','ready'),[]);
 s.products.push({...s.products[0]});
 assert.equal(rows(s)[0].available,null);
});

test('Vendas · distribuição por loja é parte do total e requer contagem válida',()=>{
 const s=fixture();
 s.settings.readyShopsV1=ready.editShop(s,[],'loja-1','Loja Á',new Map([[code,1]]));
 const before=structuredClone(s),[r]=rows(s);
 assert.equal(r.available,3);
 assert.deepEqual(r.locations.map(o=>[o.name,o.available]),[['Loja Á',1],['Por distribuir',2]]);
 assert.equal(model.filter([r],'loja a').length,1);
 assert.deepEqual(s,before);
 s.settings.readyShopsV1[0].items[0].signature='desatualizada';
 assert.equal(rows(s)[0].available,null);
 assert.deepEqual(rows(s)[0].variants,[]);
 assert.deepEqual(model.filter(rows(s),'','ready'),[]);
});

const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const view=fs.readFileSync(require.resolve('../dashboard-sales-v1.js'),'utf8');
test('Vendas · só aceita a miniatura validada pelo código nativo e escapa o nome',()=>{
 const i=html.indexOf('function productThumbnailForSourceV1(');
 assert.ok(i>=0);
 const productThumbnailForSourceV1=vm.runInNewContext(html.slice(i,html.indexOf('\n}',i)+2)+'\nproductThumbnailForSourceV1',{URL});
 const ctx={module:{exports:{}},productThumbnailForSourceV1};
 vm.runInNewContext(view,ctx);
 const {thumbnail,card}=ctx.module.exports;
 const path='https://ihtsonqnnlrxvorfrarl.supabase.co/storage/v1/object/public/artessencia-shop/x/';
 const p={shopImageUrl:path+'cover-1.jpg'};
 for(const value of [p.shopImageUrl,path+'full.jpg','data:image/webp;base64,QQ==',path+'x/thumb-v1-1.webp']){
  ctx.aeCardThumbSource=()=>value;
  assert.equal(thumbnail(p),'');
 }
 ctx.aeCardThumbSource=()=>path+'thumb-v1-1.webp';
 assert.equal(thumbnail(p),path+'thumb-v1-1.webp');
 assert.doesNotMatch(card({...rows(fixture())[0],name:'<img onerror=erro>'}),/<img/);
});

function element(){
 const nodes=new Map();
 return {dataset:{},listeners:{},value:'',append(){},after(){},focus(){},setAttribute(){},
  addEventListener(k,f){this.listeners[k]=f},
  querySelector(k){if(!nodes.has(k))nodes.set(k,element());return nodes.get(k)},
  querySelectorAll(){return []},replaceChildren(){this.innerHTML=''}};
}

test('Vendas · abre o POS sem argumentos, valida de novo, repõe os filtros e limpa ao bloquear',()=>{
 assert.match(html,/onclick="openDirectSalePOS\(\)"/);
 const db=fixture(),before=structuredClone(db),calls=[],read=element();
 read.dataset.confirmed='true';
 let pending=false;
 const ctx={db,Map,unlocked:true,aeQuickSaleV1:model,productUsableV1803:p=>p.active!==false,
  readyStockInventory:()=>stock(db),aeStockReadPendingV1:()=>pending,stockReadActiveV1:()=>false,
  openDirectSalePOS:(...args)=>calls.push(args),MutationObserver:class{observe(){}},addEventListener(){},
  document:{createElement:element,getElementById:id=>id==='dashboardReadV1'?read:null}};
 ctx.window=ctx;
 vm.runInNewContext(view,ctx);
 const ui=ctx.aeMountSalesV1(element(),element()),el=k=>ui.panel.querySelector(k);
 const open=el('[data-v-native]'),reset=el('[data-v-reset]'),grid=el('.vs-grid');
 ui.reset();ui.panel.hidden=false;ui.refresh();
 assert.match(grid.innerHTML,/Coração/);
 assert.equal(reset.disabled,true);
 el('input').value='x';el('select').value='all';el('input').listeners.input();
 assert.equal(grid.innerHTML,'');
 reset.listeners.click();
 assert.equal(el('input').value,'');
 assert.equal(el('select').value,'ready');
 assert.equal(reset.disabled,true);
 open.listeners.click();
 assert.deepEqual(calls,[[]]);
 pending=true;open.listeners.click();assert.equal(grid.innerHTML,'');
 pending=false;read.dataset.confirmed='false';open.listeners.click();
 read.dataset.confirmed='true';ctx.unlocked=false;open.listeners.click();
 assert.deepEqual(calls,[[]]);
 ctx.unlocked=true;ctx.aeResumeSalesV1();assert.match(grid.innerHTML,/Coração/);
 ctx.aeClearSalesV1();
 assert.equal(grid.innerHTML,'');assert.equal(open.disabled,true);
 assert.deepEqual(db,before);
});
