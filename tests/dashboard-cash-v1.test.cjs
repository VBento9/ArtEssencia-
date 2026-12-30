'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const {rowHTML,detailHTML}=require('../dashboard-cash-v1.js');
const day='2026-07-01';
const move={id:'M1',type:'Entrada',method:'Dinheiro',value:15.23,desc:'Descrição A',date:day};
class Clock extends Date{
 constructor(...args){super(...(args.length?args:['2026-06-30T23:15:00Z']))}
}
function screen(){
 const elements=new Map(),routes=[];
 const node=()=>({dataset:{},events:{},value:'',innerHTML:'',open:false,
  setAttribute(k,v){this[k]=v},addEventListener(k,f){this.events[k]=f},
  querySelector:k=>get(k),querySelectorAll:()=>[],replaceChildren(){this.innerHTML=''},
  close(){this.open=false},showModal(){this.open=true},focus(){},scrollIntoView(){},
  click(){this.events.click?.()},append(child){this.child=child}
 });
 function get(k){if(!elements.has(k))elements.set(k,node());return elements.get(k)}
 const readStatus=get('dashboardReadV1');
 readStatus.dataset.confirmed='true';
 get('[data-k-type]').value=get('[data-k-filter]').value='all';
 const window={},document={getElementById:k=>elements.get(k),querySelector:k=>get(k),createElement:node,addEventListener(){}};
 const db={cash:[{...move}]};
 const ctx=vm.createContext({window,document,db,Date:Clock,go:k=>routes.push(k),
  MutationObserver:class{constructor(f){this.f=f}observe(){}}});
 for(const name of ['daily-cash-v1.js','dashboard-cash-v1.js'])vm.runInContext(read(name),ctx,{filename:name});
 const switcher=node(),nav=get('[data-view-finance]');
 nav.events.click=()=>routes.push('finance');
 const {panel,refresh}=window.aeMountCashDayV1({after(){}},switcher);
 panel.hidden=false;refresh();
 const click=dataset=>panel.events.click({target:{closest:()=>({dataset})}});
 return {db,window,get,click,refresh,panel,routes,tab:switcher.child,readStatus};
}

test('A lista e a ficha apresentam descrições e referências como texto',()=>{
 const r={desc:'<img src=x>',type:'Saída',method:'Caixa & "Banco"',id:'<em>A</em>',orderId:'<B>',signed:-505};
 for(const rendered of [rowHTML(r,0),detailHTML(r)]){
  assert.doesNotMatch(rendered,/<img|<em>|<B>/);assert.match(rendered,/&lt;img/);
  assert.match(rendered,/&amp;/);assert.match(rendered,/−5,05/);
 }
});

test('A consulta diária lê o dia de Lisboa e abre apenas os módulos existentes',()=>{
 const u=screen();
 assert.equal(u.panel.id,'aeCashDay');assert.equal(u.tab.dataset.viewCash,'');
 assert.equal(u.tab['aria-controls'],'aeCashDay');
 assert.equal(u.get('time').dateTime,day);
 assert.match(u.get('.kd-totals').innerHTML,/15,23/);
 u.click({kRow:'0'});assert.equal(u.get('dialog').open,true);
 assert.match(u.get('.kd-body').innerHTML,/Descrição A/);
 u.click({kClose:''});u.click({kNative:''});u.click({kFinance:''});
 assert.deepEqual(u.routes,['cash','finance']);assert.deepEqual(u.db.cash,[move]);
});

test('Uma leitura incerta ou bloqueada limpa a ficha, a pesquisa e todos os montantes',()=>{
 for(const change of [u=>u.readStatus.dataset.confirmed='false',u=>u.get('.app').inert=true,
  u=>u.window.localAccountMismatchV1=()=>true,u=>u.window.fullReadConfirmedV1=()=>false,
  u=>u.db.cash.push({...move})]){
  const u=screen();u.click({kRow:'0'});u.get('[data-k-search]').value='Descrição';
  change(u);u.refresh();
  assert.equal(u.get('dialog').open,false);assert.equal(u.get('[data-k-search]').value,'');
  assert.equal(u.get('[data-k-state]').textContent,'Por confirmar');
  for(const key of ['hero','totals','rows','sub','groups','body']){
   assert.doesNotMatch(u.get('.kd-'+key).innerHTML,/€|15,23|Descrição/);
  }
 }
 const u=screen();u.click({kRow:'0'});u.window.aeClearCashV1();
 assert.equal(u.get('dialog').open,false);assert.equal(u.get('.kd-totals').innerHTML,'');
});

test('A ficha recusa dados entretanto alterados e a pesquisa não altera o total diário',()=>{
 const u=screen(),field=u.get('[data-k-search]');
 field.value='inexistente';field.events.input();
 assert.match(u.get('.kd-rows').innerHTML,/Sem resultados/);assert.match(u.get('.kd-totals').innerHTML,/15,23/);
 u.click({kReset:''});u.db.cash[0].value=28;
 u.click({kRow:'0'});assert.equal(u.get('dialog').open,false);
 assert.match(u.get('.kd-totals').innerHTML,/28,00/);
});

test('Consulta local sem persistência nem alterações no livro de movimentos',()=>{
 for(const f of ['daily-cash-v1.js','dashboard-cash-v1.js']){
  assert.doesNotMatch(read(f),/\b(fetch|setItem|localStorage|sessionStorage|sendBeacon|indexedDB|cloudClient|save|persistCashRowsV1|addCash|editCash|deleteCash|ensureOrderPaymentCashLedger|renderCash)\b/);
 }
});
