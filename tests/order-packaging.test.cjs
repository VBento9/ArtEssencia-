'use strict';
// Ensaios privados. Correr a partir da raiz do Backoffice com jsdom instalado.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require(require.resolve('jsdom',{paths:[process.cwd()]}));
const html=fs.readFileSync('index.html','utf8');
function part(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+1);
 assert.ok(i>=0&&j>i,a);
 return html.slice(i,j);
}
const line=name=>part('function '+name+'(','\n');
const editor=[line('isOrderProduced'),part('function updateOrderDetails(','function directSaleCashRecordV19190('),
 part('function calcOrder(','function saleProductFilterOptionsV1754(')].join('\n');
const fields=part(' <div class="section-title">Dados da encomenda</div><div class="form-grid">','<div class="section-title">Produtos</div>');
const box='Caixa de ensaio',premium='Caixa premium';
function fixture({produced=false,delivered=false}={}){
 const order={id:'O-1',status:delivered?'Entregue':produced?'Pronta':'Confirmada',client:'Ensaio',payment:'MB Way',contact:'',delivery:'2027-01-03',box,boxes:1,boxCostSnapshot:.75,
  items:[{name:'Peça de teste',type:'free',price:2,cost:.5,qty:5}]};
 const db={orders:[order],clients:[],productionRuns:produced?[{orders:[order.id]}]:[],packaging:[{name:box,capacity:5,cost:.75},{name:premium,capacity:6,cost:2}],
  stock:[{name:box,qty:2},{name:premium,qty:2}],stockMoves:produced?[{item:box,qty:1}]:[]};
 const noop=()=>{},messages=[];
 const c=vm.createContext({db,o:order,currentBox:box,boxOptions:[box,premium],produced,isOnline:false,currentPayment:order.payment,payOptions:[order.payment],
  escapeAttr:x=>x,escapeHtml:x=>x,knownLineCostV20261202:()=>true,
  orderDialog:{aeOrderEditor:{valid:()=>true}},orderFieldErrorV2:(el,v)=>messages.push(v),operationWarning:v=>messages.push(v),toast:v=>messages.push(v),
  saves:0,clients:0,save(){c.saves++;return true},upsertClientFromOrder:()=>{c.clients++;return 'C'},
  showOrder:noop,orderDraftV2:()=>[]
 });
 vm.runInContext(editor,c);
 const dom=new JSDOM(vm.runInContext('`'+fields+'`',c));c.document=dom.window.document;
 for(const el of c.document.querySelectorAll('[id]'))c[el.id]=el;
 const set=(name,qty)=>{c.detailBox.value=name;c.detailBoxes.value=String(qty)};
 return {c,db,order,set,messages,save:()=>c.updateOrderDetails(order.id)};
}
test('Encomendas · bloquear embalagem e quantidade depois de produzir ou entregar',()=>{
 for(const flags of [{produced:true},{delivered:true}]){
  const s=fixture(flags);
  assert.ok(!s.c.detailBox||s.c.detailBox.disabled);
  assert.ok(!s.c.detailBoxes||s.c.detailBoxes.disabled);
 }
});
for(const [produced,delivered] of [[true,false],[false,true]])test('Encomendas · manter o custo após '+(produced?'produção':'entrega')+' na gravação',()=>{
 const s=fixture({produced,delivered});
 if(s.c.detailBox)s.set(premium,2);
 s.c.detailContact.value='Contacto atualizado';s.save();
 assert.equal(s.c.saves,1);assert.equal(s.order.contact,'Contacto atualizado');
 assert.deepEqual([s.order.box,s.order.boxes,s.c.calcOrder(s.order).boxCost],[box,1,.75]);
});
for(const qty of ['','0','1.5','-1','9007199254740992'])test('Encomendas · impedir uma quantidade de caixas inválida '+JSON.stringify(qty)+' antes de editar o cliente',()=>{
 const s=fixture();s.set(box,qty);s.save();
 assert.deepEqual([s.c.saves,s.c.clients],[0,0]);assert.equal(s.order.boxes,1);
});
test('Encomendas · trocar de caixa antes da produção recalcula apenas o custo das embalagens',()=>{
 const s=fixture();s.set(premium,2);s.save();
 assert.deepEqual([s.c.saves,s.c.clients],[1,1]);
 assert.deepEqual([s.order.box,s.order.boxes,s.c.calcOrder(s.order).boxCost],[premium,2,4]);
});
test('Encomendas · escolher sem embalagem remove a necessidade antes de produzir',()=>{
 const s=fixture();s.set('',0);s.save();
 assert.deepEqual([s.order.box,s.order.boxes,s.c.calcOrder(s.order).boxCost],['',0,0]);
});
test('Encomendas · se a produção terminou durante a edição, manter a embalagem e guardar o contacto',()=>{
 const s=fixture();s.set(premium,2);s.c.detailContact.value='Contacto atualizado';
 s.db.productionRuns.push({orders:[s.order.id]});s.save();
 assert.deepEqual([s.order.box,s.order.boxes,s.order.boxCostSnapshot,s.order.contact],[box,1,.75,'Contacto atualizado']);
});
test('Encomendas · preservar o preço unitário histórico ao alterar a quantidade de uma caixa descontinuada',()=>{
 const s=fixture();s.db.packaging.shift();s.set(box,2);s.save();
 assert.deepEqual([s.order.box,s.order.boxes,s.c.calcOrder(s.order).boxCost],[box,2,1.50]);
});
test('Encomendas · não preencher um custo histórico desconhecido ao editar o contacto',()=>{
 const s=fixture();delete s.order.boxCostSnapshot;
 s.c.detailContact.value='Contacto atualizado';s.save();
 assert.equal(s.order.contact,'Contacto atualizado');
 assert.equal(s.order.boxCostSnapshot,undefined);
});
test('Encomendas · impedir uma nova quantidade sem custo histórico confirmado',()=>{
 const s=fixture();delete s.order.boxCostSnapshot;s.set(box,2);s.save();
 assert.deepEqual([s.c.saves,s.c.clients,s.order.boxes],[0,0,1]);
 assert.equal(s.order.boxCostSnapshot,undefined);
});
test('Encomendas · não atribuir custo zero a uma referência sem preço, em falta ou ambígua',()=>{
 for(const cost of [undefined,null,'','  ',-1,false,'1e4',Infinity,'ausente','duplicada']){
  const s=fixture();s.set(premium,2);
  if(cost==='ausente')s.db.packaging.pop();
  else if(cost==='duplicada')s.db.packaging.push({...s.db.packaging[1]});
  else s.db.packaging[1].cost=cost;
  const before=structuredClone(s.db);s.save();
  assert.deepEqual([s.c.saves,s.c.clients],[0,0]);assert.deepEqual(s.db,before);
 }
});
test('Encomendas · aceitar preço zero explícito e preservar a precisão dos lotes',()=>{
 for(const cost of [0,'0',.03026,'0.03026']){
  const s=fixture();s.db.packaging[1].cost=cost;s.set(premium,2);s.save();
  assert.deepEqual([s.c.saves,s.order.boxCostSnapshot,s.c.calcOrder(s.order).boxCost],[1,Number(cost),Number(cost)*2]);
 }
});
test('Encomendas · se extras do Catálogo substituírem a caixa, ignorar campos antigos',()=>{
 const s=fixture();s.set(premium,2);s.order.catalogExtrasV1={items:[{qty:1,replaces_box:true}]};
 s.c.detailContact.value='Contacto atualizado';s.save();
 assert.deepEqual([s.order.box,s.order.boxes,s.order.boxCostSnapshot,s.order.contact],[box,1,.75,'Contacto atualizado']);
});

test('Encomendas · voltar a escolher uma caixa após remover a do orçamento',()=>{
 const s=fixture();s.order.sourceQuoteId='ORC-1';
 s.set('',0);s.save();s.c.currentBox=s.order.box;
 const doc=new JSDOM(vm.runInContext('`'+fields+'`',s.c)).window.document;
 assert.equal(doc.getElementById('detailBox').value,'');
 assert.equal(doc.getElementById('detailBoxes').disabled,false);
 s.c.document=doc;s.db.packaging[1].cost='2,50';
 doc.getElementById('detailBox').value=premium;doc.getElementById('detailBoxes').value='2';s.save();
 assert.deepEqual([s.order.box,s.order.boxes,s.order.boxCostSnapshot],[premium,2,2.5]);
});
