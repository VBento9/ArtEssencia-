'use strict';
// Ensaios de interface com DOM, dados em memória e diálogos simulados.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const {distribution,references}=require('../wax-melt-order-ui.js');
const src=fs.readFileSync(path.join(__dirname,'..','wax-melt-order-ui.js'),'utf8');
const aromas=[{id:'a',name:'Aroma A'},{id:'b',name:'Aroma B'}];
const product={name:'Wax melt de ensaio',code:'WM-1',productionType:'wax_melt'};
const packages=[{name:'Pequena',capacity:3,cost:.45},{name:'Grande',capacity:6,cost:.75}];
const initial=[{box:'Pequena',capacity:3,doses:[{id:'a',qty:2},{id:'b',qty:1}]},
 {box:'Pequena',capacity:3,doses:[{id:'a',qty:1},{id:'b',qty:2}]}];
function simulate(t,overrides={}){
 const dom=new JSDOM('<section id="sale" class="active"><div id="actions"></div></section>',{runScripts:'outside-only'});
 const w=dom.window;t.after(()=>w.close());
 const one=s=>w.document.querySelector(s),all=s=>[...w.document.querySelectorAll(s)];
 const change=(selector,value,event='input')=>{
  const e=one(selector);e.value=String(value);e.dispatchEvent(new w.Event(event,{bubbles:true}));
 };
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 w.confirm=()=>true;
 Object.assign(w,{db:{products:[product]},productManufacturedV130:()=>true,productUsableV1803:()=>true,
  productProductionTypeV130:p=>p.productionType});
 w.eval(src);
 const commits=[],line={...product,qty:6,price:2};
 const config={line,product,library:aromas,packages,initial:structuredClone(initial),check:()=>true,
  prepare:(boxes,qty)=>({boxes,qty}),apply:x=>commits.push(structuredClone(x)),...overrides};
 return {w,ui:w.WaxMeltOrderUI,config,one,all,commits,change,select:(id,value)=>change(id,value,'change')};
}
test('Referências compatíveis e ativas, sem separar nomes com vírgula',()=>{
 const rows=[...aromas,{id:'c',name:'B, C e D'},{id:'d',name:'Antiga',archived:true}];
 assert.deepEqual(references({},rows),rows.slice(0,3));
 const matches=fragrance=>references({personalizationV1773:{fragrance}},rows);
 assert.deepEqual(matches({enabled:true,referenceIdsV1:['c','d']}),[rows[2]]);
 assert.throws(()=>matches({enabled:true,options:['Aroma B']}),/referências/);
 assert.throws(()=>matches({enabled:true,referenceIdsV1:'abc'}),/referências/);
});
test('A distribuição por identificador exige quantidades e caixas completas',()=>{
 const validate=(a,b,count=2,total=6,capacity=3)=>distribution(aromas,[new Map([['a',a]]),new Map([['b',b]])],count,capacity,total,'X');
 for(const n of [-1,.5,Infinity,NaN])assert.throws(()=>validate(n,3),/inteiras/);
 assert.throws(()=>validate(3,3,3),/embalagem/);
 assert.throws(()=>validate(3,3,2,7),/capacidade/);
 assert.throws(()=>validate(4,2),/caixa 1/);
 assert.throws(()=>validate(3,0,2,3),/vazia/);
 assert.throws(()=>validate(3,2),/Falta/);
 assert.throws(()=>validate(3,3,2,5),/Retira/);
 assert.deepEqual(validate(3,3).map(b=>b.doses),[[{id:'a',qty:3}],[{id:'b',qty:3}]]);
});
test('Num pedido, voltar de uma para duas caixas repõe as divisões originais até nova edição',t=>{
 const {ui,config,one,select,commits}=simulate(t,{order:{status:'Pedido'}});
 ui.open(config);
 assert(one('#wm-total').disabled);assert(!one('#wm-pack').disabled);
 select('#wm-count',1);assert(one('[data-wm-save]').disabled);
 select('#wm-pack','Grande');assert.equal(one('[data-wm-id="a"]').value,'3');
 select('#wm-count',2);assert.equal(one('[data-wm-id="a"]').value,'2');
 select('#wm-count',1);one('[data-wm-save]').click();
 assert.deepEqual(commits,[{qty:6,boxes:[{box:'Grande',capacity:6,doses:[{id:'a',qty:3},{id:'b',qty:3}]}]}]);
 assert.deepEqual(config.initial,initial);
});
test('Uma encomenda confirmada permite redistribuir sem mudar o formato, o preço ou o número de doses',t=>{
 const {ui,config,one,change,commits}=simulate(t,{order:{status:'Confirmada',box:'Pequena',boxCostSnapshot:.35}});
 ui.open(config);
 for(const key of ['#wm-pack','#wm-count','#wm-total'])assert(one(key).disabled);
 assert.match(one('.wm-metrics').textContent,/0,70/);
 change('[data-wm-box="0"][data-wm-id="a"]',1);
 assert(one('[data-wm-save]').disabled);
 change('[data-wm-box="0"][data-wm-id="b"]',2);
 one('[data-wm-save]').click();
 assert.equal(commits.length,1);assert.equal(commits[0].boxes[0].doses[0].qty,1);
 assert.equal(commits[0].qty,6);assert.equal(config.line.price,2);
});
test('O editor de carrinho bloqueia totais inválidos, doses fracionárias e alterações incompletas',t=>{
 const {ui,config,one,change,commits}=simulate(t);ui.open(config);
 const save=one('[data-wm-save]');
 for(const qty of ['',0,7,'5.5',-1]){change('#wm-total',qty);assert(save.disabled)}
 change('#wm-total',5);
 for(const qty of ['1.5',-1,4]){change('[data-wm-box="0"][data-wm-id="a"]',qty);assert(save.disabled)}
 change('[data-wm-box="0"][data-wm-id="a"]',1);assert(!save.disabled);
 save.click();save.click();assert.equal(commits.length,1);assert.equal(commits[0].qty,5);
});
test('Ao fechar um rascunho alterado, recusar a saída mantém a edição e confirmar descarta só a proposta',t=>{
 const {ui,config,one,w,commits}=simulate(t);ui.open(config);
 one('[data-wm-minus]').click();w.confirm=()=>false;
 one('[data-wm-close]').click();assert(one('dialog').open);
 w.confirm=()=>true;one('[data-wm-close]').click();assert(!one('dialog'));assert.equal(commits.length,0);
 ui.open(config);assert.equal(one('[data-wm-id="a"]').value,'2');ui.close();
});
test('Uma mudança durante a edição impede gravar o rascunho anterior',t=>{
 let valid=true;
 const {ui,config,one,select,commits}=simulate(t,{check:()=>{if(!valid)throw Error('Ficha alterada')}});
 ui.open(config);select('#wm-pack','Grande');valid=false;one('[data-wm-save]').click();
 assert.equal(commits.length,0);assert(one('[data-wm-save]').disabled);
 assert.match(one('.wm-error').textContent,/Ficha alterada/);
});
test('Embalar apenas produtos elegíveis sem expor o editor em encomendas canceladas ou externas',t=>{
 const {ui,w,one,config}=simulate(t),host=one('#actions');
 const order={status:'Pedido',items:[config.line]};
 for(const extra of [{source:'direct_sale'},{source:'online_store'},{status:'Cancelado'},{voidedAt:'2090-02-02'},
  {box:'Outra'},{status:'Confirmada'},{items:[config.line,config.line]},{items:[{...config.line,fulfillment:'ready'}]}]){
  ui.mountOrder(host,{...order,...extra},false);assert.equal(host.childElementCount,0);
 }
 w.db.products[0]={...product,productionType:'wax_mold'};
 ui.mountOrder(host,order,false);assert.equal(host.childElementCount,0);
 w.db.products[0]=product;
 ui.mountOrder(host,order,false);assert(one('[data-wax-edit]'));
 host.replaceChildren();ui.mountOrder(host,{...order,waxMeltProductCodeV1:'WM-1',status:'Pronta'},true);
 assert(one('[data-wax-card]'));assert(!one('[data-wax-edit]'));
});
test('Um cartão concluído depois de fechar a janela não volta a aparecer',async t=>{
 const {ui,w,one}=simulate(t);
 let finish;
 w.WaxMeltCard={render:()=>new Promise(resolve=>{finish=resolve})};
 const p=ui.card({id:'ENSAIO-1'},()=>true);
 assert(one('dialog').open);ui.close();finish({pages:[],pdf:{}});await p;
 assert(!one('[data-wm-download]'));assert(!one('dialog'));
});
test('A revisão do pedido é verificada de novo depois de preparar o cartão',async t=>{
 const {ui,w,one}=simulate(t);
 let n=0;w.WaxMeltCard={render:async()=>({pages:[],pdf:{}})};
 await ui.card({id:'ENSAIO-1'},()=>{if(++n>1)throw Error('Composição alterada')});
 assert(!one('[data-wm-download]'));assert.match(one('.wm-state').textContent,/alterada/);
});
