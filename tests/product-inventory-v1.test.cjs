'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {aeProductInventoryV1:read}=require('../product-inventory-v1.js');

const lavender=qty=>({id:'lav',name:'Lavanda',qty});
const orange=qty=>({id:'ora',name:'Laranja',qty});
const lot=(changes={})=>({kind:'ready_stock',mode:'already',id:'P1',products:[{code:'V',qty:8}],
 fragranceSelectionV1:[lavender(5),orange(3)],...changes});
const line=(changes={})=>({code:'V',qty:2,fulfillment:'ready',readyStockTracked:true,
 fragranceSelectionV1:[lavender(2)],...changes});
const fixture=(orders=[],productionRuns=[lot()])=>({products:[{code:'V'},{code:'F'}],productionRuns,orders});
const inventory=(changes={})=>new Map([['V',{made:8,sold:0,available:8,...changes}]]);
const get=(state,x=inventory())=>read(state,x,true).get('V');
const unknown=r=>{
 assert.deepEqual([r.physical,r.reserved,r.available],[null,null,null]);
 assert.deepEqual(r.variants,[]);assert.ok(r.reason);
};

test('Produtos · consulta explícita sem alterar o inventário, as encomendas ou as lojas',()=>{
 const state=fixture([{status:'Pronta',items:[line(),line({fulfillment:'make',qty:12})]}]);
 state.settings={readyShopsV1:[{id:'loja',items:[{code:'V',qty:3}]}]};
 const stock=inventory({physical:8,reserved:2,available:6});
 const before=structuredClone([state,stock]);
 const rows=read(state,stock,true);
 assert.deepEqual(rows.get('V'),{physical:8,reserved:2,available:6,reason:'',variants:[
  {name:'Laranja',physical:3,reserved:0,available:3},
  {name:'Lavanda',physical:5,reserved:2,available:3}
 ]});
 unknown(rows.get('F'));
 assert.deepEqual([state,stock],before);
});

test('Produtos · a ausência de reserva omite physical e reserved no mapa original',()=>{
 const other={kind:'production',products:[{code:'V',qty:12}]};
 const orders=['Cancelado','Cancelada','Entregue'].map(status=>({status,items:[line()]}));
 orders.push({status:'Pedido',items:[line({readyStockTracked:false})]});
 const x=get(fixture(orders,[other,lot({mode:'consume',partialMaterialsV1:'fragrance'})]));
 assert.equal(x.physical,8);assert.equal(x.reserved,0);assert.equal(x.available,8);
 assert.equal(x.variants.length,2);
});

test('Produtos · vários lotes e reservas de uma peça pronta em pedidos mistos',()=>{
 const other=lot({id:'P2',products:[{code:'V',qty:1}],fragranceSelectionV1:[orange(1)]});
 const orders=['Confirmada','Em produção','Pronta','Pedido'].map(status=>({status,items:[
  line({qty:1,fragranceSelectionV1:[orange(1)]}),line({qty:8,fulfillment:'make'})
 ]}));
 const x=get(fixture(orders,[lot(),other]),inventory({made:9,physical:9,reserved:4,available:5}));
 assert.deepEqual(x.variants,[
  {name:'Laranja',physical:4,reserved:4,available:0},
  {name:'Lavanda',physical:5,reserved:0,available:5}
 ]);
});

test('Produtos · vendas diretas, devoluções com e sem reposição, peças sem seguimento',()=>{
 const sale={source:'direct_sale',status:'Entregue',items:[line()]};
 const orders=[sale,{...sale,voidedAt:'2026-12-29',readyRestocked:false},
  {...sale,voidedAt:'2026-12-29',readyRestocked:true,items:[line({fragranceSelectionV1:[]})]},
  {...sale,items:[line({readyStockTracked:false})]}];
 const x=get(fixture(orders),inventory({sold:2,damagedReturns:2,available:4}));
 assert.equal(x.available,4);
 assert.deepEqual(x.variants,[
  {name:'Laranja',physical:3,reserved:0,available:3},
  {name:'Lavanda',physical:1,reserved:0,available:1}
 ]);
});

test('Produtos · sem localização da saída por fragrância mantém apenas o saldo global',()=>{
 for(const mode of ['damage','loss','correct_down','correct_up']){
  const adjustment=lot({id:'P2',mode,products:[{code:'V',qty:1}],fragranceSelectionV1:undefined});
  const adjusted=mode==='correct_up'?1:-1;
  const x=get(fixture([],[lot(),adjustment]),inventory({adjusted,available:8+adjusted}));
  assert.equal(x.available,8+adjusted);assert.deepEqual(x.variants,[]);assert.ok(x.reason);
 }
 const missing=line({fragranceSelectionV1:undefined,fragrance:'Lavanda'});
 for(const [order,map] of [
  [{status:'Pronta',items:[missing]},inventory({physical:8,reserved:2,available:6})],
  [{source:'direct_sale',status:'Entregue',items:[missing]},inventory({sold:2,available:6})]
 ]){
  const x=get(fixture([order]),map);
  assert.equal(x.available,6);assert.deepEqual(x.variants,[]);assert.ok(x.reason);
 }
});

test('Produtos · não deduz fragrâncias da receita, de nomes livres ou de parcelas inválidas',()=>{
 for(const groups of [null,[],[lavender(7)],[lavender(5),lavender(3)],
  [lavender(8),orange(0)],[lavender(7.5),orange(0.5)],[{...lavender(8),name:' '}],
  [{...lavender(8),id:''}],[lavender(5),{...orange(3),name:'lavanda'}]]){
  const state=fixture([],[lot({fragranceSelectionV1:groups})]);
  state.productRecipes={V:[{item:'Fragrância de lavanda',qty:2}]};
  const x=get(state);
  assert.equal(x.physical,8);assert.deepEqual(x.variants,[]);assert.ok(x.reason);
 }
});

test('Produtos · identidade divergente ou reserva superior à contagem de uma variante',()=>{
 for(const group of [{...lavender(2),name:'Lima'},{...lavender(2),id:'outro'},orange(4)]){
  const qty=group.qty;
  const state=fixture([{status:'Confirmada',items:[line({qty,fragranceSelectionV1:[group]})]}]);
  const x=get(state,inventory({physical:8,reserved:qty,available:8-qty}));
  assert.equal(x.reserved,qty);assert.deepEqual(x.variants,[]);assert.ok(x.reason);
 }
});

test('Produtos · distingue ausência de dados, leitura pendente, saldo incoerente e zero confirmado',()=>{
 const state=fixture();
 for(const confirmed of [false,null,undefined,1,'true'])unknown(read(state,inventory(),confirmed).get('V'));
 for(const input of [null,{},new Map(),inventory({available:'8'}),inventory({physical:7}),
  inventory({reserved:-1}),inventory({sold:4}),inventory({adjusted:0.5}),inventory({made:7,available:7}),
  inventory({physical:8,reserved:9,available:-1}),inventory({available:Number.MAX_SAFE_INTEGER+1})]){
  unknown(get(state,input));
 }
 unknown(get({...state,productionRuns:null}));
 unknown(get({...state,products:[{code:'V'},{code:'V'}]}));
 unknown(get(fixture([],[lot(),lot({products:[{code:'V',qty:0}]})])));
 const sale={source:'direct_sale',status:'Entregue',items:[line({qty:8,fragranceSelectionV1:[orange(3),lavender(5)]})]};
 assert.deepEqual(get(fixture([sale]),inventory({sold:8,available:0})),
  {physical:0,reserved:0,available:0,variants:[],reason:''});
});
