'use strict';
const fs=require('node:fs'),test=require('node:test'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
function setup(t){
 const dom=new JSDOM('<dialog id="orderDialog" open></dialog>',{runScripts:'outside-only'});
 t.after(()=>dom.window.close());
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),parent=get('#orderDialog');
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 const order={id:'AE-02',_rid:'original',status:'Pedido',paid:2,items:[{code:'V',name:'Vela',qty:1,price:9}]};
 const product={_rid:'prod',name:'Base',price:5,code:'B'},saves=[];
 Object.assign(w,{db:{orders:[order],products:[product]},structuredClone,
  isOrderProduced:()=>false,toast:()=>{},relMarkOrderPending:()=>{},showOrder:()=>{},
  calcOrder:o=>({total:o.items.reduce((v,i)=>v+i.qty*i.price,0),margin:0.2}),
  effectiveProduct:p=>p,ensureLineCostSnapshotV134:x=>x,ensureLineDetailedCostSnapshotV1769:x=>x,
  save:()=>{saves.push(1);return true}});
 for(const file of ['order-add-products-ui','order-price-edit-v19168'])w.eval(fs.readFileSync(file+'.js','utf8'));
 function as(account){parent.aeOrderEditor={key:JSON.stringify([account,order.id]),order,valid(id){return parent.aeOrderEditor===this&&id===order.id}}}
 as('A');
 function lock(){
  const editor=parent.aeOrderEditor;parent.aeOrderEditor=null;
  const dlg=get('dialog:not(#orderDialog)');dlg.parkOrderDraftV2(editor);dlg.dispatchEvent(new w.Event('cancel',{cancelable:true}));
  assert.equal(dlg.isConnected,false);
 }
 const input=(s,v)=>{const el=get(s);el.value=v;el.dispatchEvent(new w.Event('input'))};
 return {w,get,order,product,saves,as,lock,input,add:()=>w.openExistingOrderAddProductsV19160(order.id),
  price:()=>w.AeOrderPriceEditV19168.open(order.id,0)};
}
const pick='.ae-order-add-product-v19160',addSave='[data-ae-order-confirm-v19160]',qty='article input',note='article textarea';
const amount='form input[type=text]',reason='form input[required]',ack='form input[type=checkbox]',priceSave='form button[type=submit]';
test('artigos e opções voltam só à conta de origem, com preços atuais e sem gravação automática',t=>{
 const {w,get,product,saves,as,lock,input,add,order}=setup(t);
 add();get(pick).click();input(qty,'3');input(note,'Laço azul');
 const old=get(addSave);lock();assert.ok(w.hasAddDraftV2());
 as('B');add();assert.equal(get(note),null);get('[data-ae-order-cancel-v19160]').click();
 as('A');product.price=6;add();
 assert.equal(get(qty).value,'3');assert.equal(get(note).value,'Laço azul');assert.match(get('[role=status]').textContent,/preço mudou/);
 old.click();assert.equal(saves.length,0);get(addSave).click();assert.equal(saves.length,1);
 assert.equal(order.items[1].price,6);assert.equal(order.items[1].directSaleOptionsV19158.notes,'Laço azul');assert.equal(w.hasAddDraftV2(),false);
});
test('um artigo substituído não entra na encomenda através do rascunho',t=>{
 const {get,product,saves,lock,add}=setup(t);add();get(pick).click();lock();
 product._rid='outro';add();assert.equal(get(addSave).disabled,true);get(addSave).click();assert.equal(saves.length,0);
});
test('preço e motivo recuperados não recuperam a confirmação nem aceitam o formulário anterior',t=>{
 const {w,get,saves,as,lock,input,price,order}=setup(t);
 price();input(amount,'8,50');input(reason,'Preço acordado');get(ack).click();
 const old=get('form');lock();assert.ok(w.hasPriceDraftV2());
 as('B');price();assert.equal(get(reason).value,'');get('form button[type=button]').click();
 as('A');price();assert.equal(get(amount).value,'8,50');assert.equal(get(reason).value,'Preço acordado');
 assert.equal(get(ack).checked,false);assert.equal(get(priceSave).disabled,true);
 old.dispatchEvent(new w.Event('submit'));assert.equal(saves.length,0);get(ack).click();get(priceSave).click();
 assert.equal(saves.length,1);assert.equal(order.items[0].price,8.5);assert.equal(w.hasPriceDraftV2(),false);
});
test('a mesma referência com outra identidade ou preço não recebe o rascunho anterior',t=>{
 const {get,saves,as,lock,input,price,order,add}=setup(t);
 price();input(amount,'8,50');input(reason,'Especial');lock();order.items[0].price=10;as('A');price();
 assert.equal(get(amount).value,'10,00');assert.equal(get(reason).value,'');get('form button[type=button]').click();
 add();get(pick).click();lock();order._rid='outra';as('A');add();assert.equal(get(note),null);assert.equal(saves.length,0);
});
test('cancelar pergunta antes de descartar o preço ou os artigos por guardar',t=>{
 const {w,get,add,price,input,saves}=setup(t);let asked=0,discard=false;
 w.confirm=()=>{asked++;return discard};
 add();get(pick).click();input(note,'Laço azul');get('[data-ae-order-cancel-v19160]').click();
 assert.equal(get(note).value,'Laço azul');
 discard=true;get('[data-ae-order-cancel-v19160]').click();assert.equal(get(note),null);
 price();input(amount,'8,50');input(reason,'Ensaio');discard=false;
 get('form button[type=button]').click();assert.equal(get(amount).value,'8,50');
 discard=true;get('form button[type=button]').click();assert.equal(get(amount),null);
 assert.equal(asked,4);assert.equal(saves.length,0);
});
