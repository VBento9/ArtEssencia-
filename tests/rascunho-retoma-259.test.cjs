'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {JSDOM}=require('jsdom');
const html=readFileSync(join(__dirname,'..','index.html'),'utf8');
const slice=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)+1));
const sale=slice('<section id="sale"','<section id="orders"');
const src=slice('window.aeManualTabV1=(()=>','function renderCart()')+slice('function aeSaleDraftV1(){','function aeDiscardSaleV1()');
const key='artessencia:manual-draft:v1:A',rid='ab35020e-4242-4646-a724-6ea069511da9';
function open(t,raw,owner='A'){
 const {window:w}=new JSDOM(sale,{url:'https://local.invalid/',runScripts:'outside-only'});
 t.after(()=>w.close());
 const $=id=>w.document.getElementById(id);
 $('sale').classList.add('active');
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 Object.assign(w,{$,cart:[],KEY:'db',cloudUser:{id:owner},manualOrderDraftsV1:new Map(),
  db:{orders:[],cash:[],clients:[{id:'2'}],products:[{code:'V',price:9.2,_rid:'vela'}]},
  orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false,relUuid:()=>rid,
  todayISO:()=>'2026-12-20',euro:n=>String(n),productUsableV1803:p=>p.active!==false,
  choice:{id:'',independent:false},manualClientChoiceV1:()=>w.choice,
  restoreManualClientChoiceV1:c=>{w.choice=w.db.clients.some(x=>x.id===c.id)?c:{id:'',independent:!!c.independent}},
  aeEditErrorV1:(field,msg)=>w.error=[field.id,msg],clearSalePromoV1813:(_,msg)=>w.promo=msg,
  renderCart:()=>{},renderPicker:()=>{},confirm:()=>false
 });
 $('saleDate').value=w.todayISO();
 if(raw)w.sessionStorage.setItem(key,raw);
 w.eval(src);
 w.tab=w.aeManualTabV1;
 w.saved=()=>w.sessionStorage.getItem(key);
 w.recover=()=>{w.tab.enter();assert.equal($('aeManualResumeV1').hidden,false);$('aeManualRecoverV1').click()};
 return w;
}
function make(t){
 const w=open(t);
 w.$('saleClient').value='Cliente de teste';
 w.choice.id='2';w.$('salePaid').value='5';w.$('salePromoCodeV1813').value='TESTE';
 w.cart.push({name:'Vela',code:'V',qty:1,price:9.2});
 w.$('saleClient').dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(w.tab.id(),rid);
 return w;
}
test('Nova encomenda · só a própria conta pode pedir a retoma e é preciso revalidar o código',t=>{
 const raw=make(t).saved(),b=open(t,raw,'B');
 b.tab.enter();assert(b.$('aeManualResumeV1').hidden);assert.equal(b.cart.length,0);
 const a=open(t,raw);a.tab.enter();
 assert.equal(a.tab.review(),false);
 assert.equal(a.$('saleClient').value,'');
 assert(!a.$('aeManualResumeV1').textContent.includes('Cliente de teste'));
 a.recover();assert.match(a.promo,/Valida novamente/);assert.equal(a.choice.id,'2');
 assert.equal(a.$('salePaid').value,'5');assert.equal(a.cart[0].code,'V');
 assert(!a.db.orders.length&&!a.db.cash.length);
});
test('Nova encomenda · uma data ou método isolado também merece aviso ao fechar',t=>{
 const a=open(t);a.tab.enter();assert.equal(a.saved(),null);
 a.$('saleDate').value='2027-01-15';a.tab.capture();
 const b=open(t,a.saved());b.recover();assert.equal(b.$('saleDate').value,'2027-01-15');
 a.$('saleDate').value=a.todayISO();a.tab.capture();assert.equal(a.saved(),null);
 a.$('salePayment').value='MB Way';a.tab.capture();assert.equal(JSON.parse(a.saved()).values.salePayment,'MB Way');
});
test('Nova encomenda · não repetir um registo de outro separador, mesmo durante a confirmação',t=>{
 const raw=make(t).saved(),a=open(t,raw),b=open(t,raw);
 a.recover();assert(a.tab.review());
 for(const win of [a,b])win.localStorage.setItem(win.KEY,JSON.stringify({orders:[{_rid:rid}]}));
 assert.equal(a.tab.canPersist(rid),false);
 b.tab.enter();assert(b.$('aeManualResumeV1').hidden);assert.equal(b.saved(),null);
});
test('Nova encomenda · preço alterado exige escolha e a confirmação só vale para o preço visto',t=>{
 const w=open(t,make(t).saved());w.db.products[0].price=10;w.recover();
 assert.equal(w.tab.review(),false);assert.equal(w.cart[0].price,9.2);
 const questions=[];w.confirm=msg=>{questions.push(msg);return questions.length===1};
 assert(w.tab.review());assert(w.tab.canPersist(rid));assert.equal(questions.length,1);
 w.db.products[0].price=11;assert.equal(w.tab.canPersist(rid),false);
 assert.match(questions[1],/11/);assert.equal(w.cart[0].price,9.2);
});
test('Nova encomenda · artigo retirado, trocado ou arquivado entretanto impede gravar',t=>{
 const w=open(t,make(t).saved());w.recover();assert(w.tab.review());
 const p=w.db.products[0];
 for(const products of [[],[p,p],[{...p,_rid:'outra'}],[{...p,active:false}]]){
  w.db.products=products;assert.equal(w.tab.canPersist(rid),false);
  assert.match(w.$('saleSaveIssueV1').textContent,/referência/);
 }
 assert(w.saved());assert.equal(w.cart[0].qty,1);
});
test('Nova encomenda · cliente ausente exige nova escolha mesmo depois de outra recarga',t=>{
 const w=open(t,make(t).saved());w.db.clients=[];w.recover();assert.equal(w.tab.review(),false);
 assert.equal(w.error[0],'saleClient');
 const b=open(t,w.saved());b.recover();assert.equal(b.tab.review(),false);
 b.choice.independent=true;b.tab.capture();assert(b.tab.review());
});
test('Nova encomenda · gravação local retira a proposta e rejeição explícita recupera a ficha certa',t=>{
 const w=make(t);w.choice={id:'',independent:false};
 w.tab.commit('A');w.tab.capture();assert.equal(w.saved(),null);
 w.tab.finish('A',true);assert.equal(w.choice.id,'2');
 const b=open(t,w.saved());b.recover();assert.equal(b.choice.id,'2');
 b.tab.commit('A');b.tab.finish('A');assert.equal(b.saved(),null);
});
test('Nova encomenda · falha de espaço elimina a cópia desatualizada e conserva o formulário',t=>{
 const a=make(t),original=a.Storage.prototype.setItem;
 a.Storage.prototype.setItem=()=>{throw new a.DOMException('Limite','QuotaExceededError')};
 a.$('salePaid').value='6';a.tab.capture();assert.equal(a.saved(),null);assert.equal(a.$('salePaid').value,'6');
 assert.match(a.$('aeManualHintV1').textContent,/apenas em memória/);
 a.Storage.prototype.setItem=original;a.tab.capture();assert.equal(JSON.parse(a.saved()).values.salePaid,'6');
});
test('Nova encomenda · uma cópia incompleta, corrompida ou de outra conta não preenche a ficha',t=>{
 const d=JSON.parse(make(t).saved());
 for(const raw of ['{',JSON.stringify({...d,owner:'B'}),JSON.stringify({...d,refs:[]}),JSON.stringify({...d,rid:'-'.repeat(36)})]){
  const w=open(t,raw);w.tab.enter();assert(w.$('aeManualResumeV1').hidden);assert.equal(w.cart.length,0);
  assert.match(w.$('aeManualHintV1').textContent,/verificar o rascunho/);
 }
});
test('Nova encomenda · recuperar quantidade e preço em edição antes de sair do campo',t=>{
 for(const [prop,step,value] of [['qty','1',3],['price','0.01',7.4]]){
  const w=make(t);
  w.$('cart').innerHTML=`<div class="sale-cart-row-v1754"><label class="sale-cart-mini-field-v1754"><input type="number" step="${step}"></label></div>`;
  const input=w.$('cart').querySelector('input');input.focus();input.value=String(value);
  input.dispatchEvent(new w.Event('input',{bubbles:true}));w.dispatchEvent(new w.Event('pagehide'));
  const b=open(t,w.saved());b.recover();assert.equal(b.cart[0][prop],value);
 }
});
