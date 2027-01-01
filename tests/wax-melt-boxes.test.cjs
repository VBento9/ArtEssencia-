'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const ledger=require('../fragrance-ledger.js');
const {plan}=require('../wax-melt-boxes-v1.js');
const vial=(id,name)=>ledger.apply({id,name,catalogMinimumUnitsV1:0,movements:[]},
 {id:'ensaio-'+id,type:'refill',quantity:'4',date:'2027-01-05'});
const sample=()=>({
 orderId:'Ensaio-1',product:{name:'Wax melt de ensaio',code:'WM-TEST'},
 library:[vial('a','Algodão'),vial('b','Brisa')],
 recipe:[{item:'Fragrância',qty:0.5,unit:'ml'},{item:'Cera',qty:5,unit:'g'}],
 boxes:[
  {box:'Caixa ensaio',capacity:6,doses:[{id:'a',qty:2},{id:'b',qty:3}]},
  {box:'Caixa ensaio',capacity:6,doses:[{id:'b',qty:1},{id:'a',qty:5}]}
 ],totalDoses:11,state:{orders:[],productionRuns:[],productRecipes:{},stock:[]}
});
const committed=()=>({id:'anterior',status:'Confirmada',items:[
 {code:'WM-TEST',qty:2,fragranceSelectionV1:[{id:'a',qty:2,quantityPerUnit:0.5,unit:'ml'}]}
]});
function reject(change,pattern){
 const x=sample();change(x);const before=structuredClone(x);
 assert.throws(()=>plan(x),pattern);assert.deepEqual(x,before);
}

test('duas caixas parcialmente preenchidas, uma linha agregada e mensagens por caixa',()=>{
 const x=sample(),before=structuredClone(x),o=plan(x);
 assert.deepEqual(x,before);assert.deepEqual(plan(x),o);
 assert.equal(o.id,x.orderId);assert.equal(o.box,'Caixa ensaio');assert.equal(o.boxes,2);
 assert.deepEqual(o.items,[{...x.product,qty:11,fragranceSelectionV1:[
  {id:'a',name:'Algodão',qty:7,quantityPerUnit:0.5,unit:'ml'},
  {id:'b',name:'Brisa',qty:4,quantityPerUnit:0.5,unit:'ml'}
 ]}]);
 assert.deepEqual(o.thematicBoxes.map(b=>b.personalization.message),['Caixa 1 · 2 × Algodão · 3 × Brisa','Caixa 2 · 1 × Brisa · 5 × Algodão']);
 assert.deepEqual(o.thematicBoxes.map(b=>b.unidades),[[{name:x.product.name,qty:5}],[{name:x.product.name,qty:6}]]);
 const stored=JSON.parse(JSON.stringify(o));
 const boxes=stored.thematicBoxes.map(({box,capacity,waxMeltDosesV1})=>({box,capacity,doses:waxMeltDosesV1}));
 assert.deepEqual(plan({...x,boxes}),stored);
 stored.thematicBoxes[0].waxMeltDosesV1[0].qty=55;
 assert.equal(o.items[0].fragranceSelectionV1[0].qty,7);
});
test('uma caixa, apenas uma dose e unidade lida da ficha de stock',()=>{
 const x=sample();x.boxes.length=1;x.boxes[0].doses=[{id:'b',qty:1}];x.totalDoses=1;
 delete x.recipe[0].unit;x.state.stock=[{name:'Fragrância',unit:'ml'}];
 const o=plan(x);
 assert.equal(o.boxes,1);assert.equal(o.items[0].fragranceSelectionV1[0].unit,'ml');
 assert.deepEqual(o.thematicBoxes[0].waxMeltDosesV1,[{id:'b',name:'Brisa',qty:1}]);
});
test('a confirmação compromete uma vez, a produção consome uma vez e a repetição preserva o saldo',()=>{
 const x=sample(),o=plan(x),line=o.items[0];
 const needs=ledger.fragranceCommitments(x.state,[{...o,status:'Confirmada'}]);
 assert.deepEqual([...needs],[['a',3500],['b',2000]]);
 const event={id:'produção-ensaio',kind:'production',date:'2027-01-06'};
 const consume=(rows,opt={})=>ledger.planLinkedConsumption(rows,line.fragranceSelectionV1,{...event,...opt},ledger.apply);
 const after=consume(x.library);
 assert.deepEqual(after.map(ledger.balance),[500,2000]);
 assert.deepEqual(consume(after),after);
 assert.deepEqual(consume(after,{alreadyAccounted:true,id:'repetição'}),after);
 assert.deepEqual(x.library.map(ledger.balance),[4000,4000]);
});
test('saldo livre insuficiente no agregado das caixas e saldo exato aceite',()=>{
 reject(x=>x.library[0].movements[0].delta=3499,/saldo/);
 const x=sample();x.library[0].movements[0].delta=3500;assert.equal(plan(x).boxes,2);
});
test('reservas ativas, produção já descontada e linhas já contabilizadas',()=>{
 reject(x=>x.state.orders=[committed()],/saldo/);
 const x=sample();x.state.orders=[committed()];
 x.state.productionRuns=[{orders:['anterior']}];assert.equal(plan(x).boxes,2);
 x.state.productionRuns=[];x.state.orders[0].items[0].fragranceLibraryPolicyV1='already_accounted';
 assert.equal(plan(x).boxes,2);
});
test('reservas indeterminadas, identificador já utilizado e origem de produção repetida',()=>{
 reject(x=>{x.state.orders=[committed()];x.state.orders[0].items[0].qty=3},/reservas/);
 reject(x=>x.state.orders=[{id:x.orderId}],/referência/);
 reject(x=>x.state.productionRuns=[{orders:{[x.orderId]:true}}],/produção/);
 reject(x=>x.product.fragranceLibraryPolicyV1='already_accounted',/produto/);
});
test('nenhuma caixa, mais de duas, caixa vazia, excesso, total divergente e repetição interna',()=>{
 reject(x=>x.boxes=[],/caixas/);
 reject(x=>x.boxes.push(x.boxes[0]),/caixas/);
 reject(x=>x.boxes[1].doses=[],/conteúdo/);
 reject(x=>x.boxes[1].capacity=5,/capacidade/);
 for(const n of [10,12])reject(x=>x.totalDoses=n,/total/);
 reject(x=>x.boxes[1].doses[1].id='b',/Agrupa/);
});
test('mesma referência obrigatória e rejeição de embalagens repetidas na receita',()=>{
 reject(x=>x.boxes[1].box='Outra caixa',/referência/);
 reject(x=>x.recipe.push({item:'CAIXA  ENSAIO',qty:1,unit:'un'}),/incluída/);
});
test('A capacidade deve ser única por referência, mesmo quando cada caixa cabe isoladamente',()=>{
 reject(x=>x.boxes[1].capacity=7,/capacidade/);
 const x=sample();
 x.state.packaging=[{name:x.boxes[0].box,capacity:6,cost:.75}];
 assert.deepEqual(plan(x),plan(sample()));
 for(const change of [
  x=>x.state.packaging[0].capacity=5,
  x=>x.state.packaging[0].capacity='6',
  x=>x.state.packaging.push({name:'CAIXA ENSAIO',capacity:6}),
  x=>x.state.packaging=[],
  x=>x.state.packaging=null,
  x=>x.boxes.forEach(b=>b.capacity=7)
 ]){
  const y=structuredClone(x);change(y);
  const before=structuredClone(y);
  assert.throws(()=>plan(y),/capacidade/);assert.deepEqual(y,before);
 }
});
test('contagens inteiras e positivas, sem coerção de texto ou de booleanos',()=>{
 for(const n of [NaN,Infinity,-Infinity,-1,0,1.5,null,true,'2',Number.MAX_SAFE_INTEGER+1]){
  reject(x=>x.totalDoses=n,/total/);
  reject(x=>x.boxes[0].capacity=n,/capacidade/);
  reject(x=>x.boxes[0].doses[0].qty=n,/doses/);
 }
});
test('ficha ausente, gramas sem densidade e frações incompatíveis com o registo em microlitros',()=>{
 reject(x=>x.recipe=[],/ficha/);
 reject(x=>x.recipe.shift(),/fragrância/);
 reject(x=>x.recipe[0].unit='g',/densidade/);
 reject(x=>x.recipe[0].qty=0.0001,/precisão/);
 for(const n of [NaN,Infinity,0,-1,true,'0.5'])reject(x=>x.recipe[0].qty=n,/ficha/);
});
test('fragrância desconhecida, repetida, ambígua, arquivada, sem saldo ou abaixo do mínimo',()=>{
 reject(x=>x.boxes[0].doses[0].id='inexistente',/desconhecida/);
 reject(x=>x.library.push({...x.library[0]}),/repetida/);
 reject(x=>x.library[1].name='ALGODAO',/mesmo nome/);
 reject(x=>x.library[1].archived=true,/arquivada/);
 reject(x=>x.library[1].movements=[],/indisponível/);
 reject(x=>x.library[1].catalogMinimumUnitsV1=4001,/indisponível/);
 reject(x=>delete x.library[1].catalogMinimumUnitsV1,/indisponível/);
});
test('o módulo para navegador usa o mesmo contrato e deixa a biblioteca intacta',()=>{
 const context={window:{FragranceLedger:ledger}};
 require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../wax-melt-boxes-v1.js'),'utf8'),context);
 assert.deepEqual(JSON.parse(JSON.stringify(context.window.WaxMeltBoxes.plan(sample()))),plan(sample()));
});
test('ficha técnica desatualizada, referências de stock ambíguas e unidades incompatíveis',()=>{
 reject(x=>x.state.productRecipes[x.product.code]=[{item:'Fragrância',qty:0.75,unit:'ml'}],/mudou/);
 reject(x=>x.state.stock=[{name:'Caixa ensaio'},{name:'Caixa ensaio'}],/embalagens/);
 reject(x=>x.state.stock=[{name:'Fragrância'},{name:'fragrancia'}],/matérias-primas/);
 reject(x=>x.state.stock=[{name:'Fragrância',unit:'g'}],/unidade/);
 reject(x=>x.recipe[0].qty=0.5000001,/precisão/);
});
test('não importa marcadores de stock pronto ou linhas extra ao preparar produção',()=>{
 const x=sample(),expected=plan(x);
 Object.assign(x.product,{fulfillment:'ready',type:'quote_extra',qty:99,fragranceSelectionV1:[]});
 assert.deepEqual(plan(x),expected);
});
test('O carrinho preserva os valores por dose, isola o rascunho e prepara a seleção nativa',()=>{
 const {cartLine}=require('../wax-melt-boxes-v1.js'),x=sample();
 x.state.packaging=[{name:'Caixa ensaio',capacity:6,cost:0.75}];
 const line={...x.product,qty:11,price:2,cost:.35};
 const pending=cartLine(line,x);
 const selected=ledger.lineSelection(pending,ledger.recipeFragrance(x.recipe,x.state.stock),x.library);
 assert.deepEqual(selected.fragranceSelectionV1,plan(x).items[0].fragranceSelectionV1);
 assert.equal(selected.qty*selected.price,22);assert.equal(selected.cost,.35);
 assert.equal(selected.waxMeltDraftV1.boxCost,.75);
 assert.ok(!('fragranceGroupsV1' in selected));assert.ok(!('waxMeltDraftV1' in line));
 x.boxes[0].doses[0].qty=99;assert.equal(selected.waxMeltDraftV1.boxes[0].doses[0].qty,2);
 for(const wrong of [{qty:1},{price:NaN},{fulfillment:'ready'},{code:'outro'}])
  assert.throws(()=>cartLine({...line,...wrong},x),/carrinho/);
});
test('O plano não aceita uma composição que o cartão A6 ainda não consegue imprimir',()=>{
 const x=sample();
 x.library=Array.from('abcdef',id=>vial(id,'Aroma '+id));x.totalDoses=6;
 x.boxes=[{...x.boxes[0],doses:x.library.map(row=>({id:row.id,qty:1}))}];
 assert.throws(()=>plan(x),/cinco fragrâncias/);
});
