'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const {snapshot,suggest,estimate,totals,groups}=require('../purchase-planner-v1.js');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const api={done:()=>new Set(),committed:()=>({}),missing:()=>[],unresolved:()=>[],
 target:s=>s.target||2*s.min,status:p=>p.status,voided:()=>false,today:()=>'2027-01-01'};
const box={name:'Caixa kraft',preferredSupplier:'Armazém',unit:'un',qty:1,min:2,target:6,unitCost:.45};
const details={supplierReference:'  CX-07  ',supplierDimensions:'  10 × 10 × 6,4 cm  '};
const state=stock=>({stock,orders:[],purchases:[]});
const rows=stock=>snapshot(state(stock),api).rows.map(r=>suggest(r));

test('Reposição · lê referências antigas apenas na ausência do campo e não deduz medidas',()=>{
 const values=[details,{reference:0,code:'X'},{reference:' ',code:'  007 '},{reference:[],code:27},
  {supplierReference:'',reference:'antiga'},{supplierReference:0,reference:'antiga'},
  {supplierReference:null,code:4},{supplierReference:{},supplierDimensions:18,dimensions:'outras'}];
 const result=rows(values.map((value,i)=>({...box,name:'Caixa '+i,...value})));
 assert.deepEqual(result.map(r=>[r.supplierReference,r.supplierDimensions]),[
  ['CX-07','10 × 10 × 6,4 cm'],['0',''],['007',''],['27',''],['',''],['0',''],['',''],['','']]);
});

test('Reposição · pesquisa por termos em qualquer ordem no mesmo material e mantém os filtros',()=>{
 const data=rows([{...box,...details},{...box,name:'Saco',code:'SC-03',preferredSupplier:'Loja'}]);
 const names=(...args)=>groups(data,...args).flatMap(([,items])=>items.map(r=>r.name));
 assert.deepEqual(names(' 10x10x6.4   armazem CX-07 un kraft '),['Caixa kraft']);
 assert.deepEqual(names('cx-07 10 X 10'),['Caixa kraft']);
 assert.deepEqual(names('sc-03'),['Saco']);
 assert.deepEqual(names('CX-07 saco'),[]);
 assert.deepEqual(names('CX-07','Loja'),[]);
 assert.deepEqual(names('CX-07','','incoming'),[]);
 assert.deepEqual(names('.*'),[]);
});

test('Reposição · mantém compromissos, receções, custos e sugestões em todos os modos',()=>{
 const db={stock:[box],orders:[{id:'E1',status:'Confirmada',delivery:'2027-01-07',items:[]}],
  purchases:[{id:'P1',item:box.name,qty:2,baseUnit:'un',date:'2027-01-01',expectedReceiptV1:'2027-01-02',status:'ordered'}]};
 const plan=data=>{
  const {rows:[row],alerts}=snapshot(data,{...api,orderNeeds:()=>({[box.name]:5})});
  assert.deepEqual(alerts,[]);
  assert.deepEqual([row.held,row.short,row.incoming],[5,4,2]);
  return ['minimum','target','orders'].flatMap(mode=>[false,true].map(include=>{
   const {supplierReference,supplierDimensions,...result}=estimate(suggest(row,include,mode));
   return {result,total:totals([result])};
  }));
 };
 const updated={...db,stock:[{...box,...details}]},before=structuredClone(updated);
 const results=plan(updated);
 assert.deepEqual(results,plan(db));
 assert.deepEqual(results.map(r=>r.total.cents),[450,360,450,360,180,90]);
 assert.deepEqual(updated,before);
});

const html=read('index.html');
const helpers=['escapeHtml','materialQueryV1','normalizeOrderSearchV1928','stockTargetValueV135',
 'stockMatchesLevelV1','purchaseStatusV135','purchaseIsTestVoidedV1770'].map(name=>{
 const start=html.indexOf('function '+name+'('),end=html.indexOf('\n',start);
 assert.ok(start>=0,name);
 return html.slice(start,html[end-1]==='}'?end:html.indexOf('\n}',start)+2);
}).join('\n');
function setup(t,stock){
 const dom=new JSDOM('<div id="dashboardReadV1" data-confirmed="true"></div><div id="tabs"></div><section id="purchases" class="active"><div id="aePurchasesToolbar"></div></section>',{runScripts:'outside-only'});
 const w=dom.window,get=s=>w.document.querySelector(s),db=state(stock),before=structuredClone(db);
 t.after(()=>{w.close();assert.deepEqual(db,before)});
 const needs=new Map(stock.map(s=>[s.name,5]));
 Object.assign(w,{db,unlocked:true,orderAlreadyProducedIds:api.done,productionCommittedNeedsV136:()=>Object.fromEntries(needs),
  productionOrderNeedsV12632:()=>({}),productionMissingRecipesV1757:api.missing,productionUnresolvedLinesV148:api.unresolved,
  aeWorkshopTotalsV1:()=>({needs,issues:[],orders:[],blocked:false,missingDates:0})});
 w.eval(helpers);
 w.eval(read('purchase-planner-v1.js'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 get('[aria-controls="purchasePlannerV1"]').click();
 w.eval(read('dashboard-supplies-v1.js'));
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 const view=w.aeMountSuppliesV1(get('#dashboardReadV1'),get('#tabs'),api.today);
 view.panel.hidden=false;view.refresh();
 const search=(selector,query)=>{
  const field=get(selector);field.value=query;field.dispatchEvent(new w.Event('input'));
 };
 return {get,search};
}

test('Economato · mostra a referência e as medidas como texto na reposição, no painel e na lista',t=>{
 const {get,search}=setup(t,[{...box,...details,supplierReference:'  CX-07 <i> &  ',supplierDimensions:'  10 × 10 × 6,4 cm <img>  '},
  {...box,name:'Saco',reference:37},{...box,name:'Fita',supplierReference:'',code:'Antiga'}]);
 for(const [field,container] of [['.rp-controls input[type=search]','.rp-results'],['#aeSupplySearch','.sp-rows']]){
  search(field,'10x10x6.4 armazem CX-07');
  assert.match(get(container).textContent,/Ref\. CX-07 <i> & · Medidas 10 × 10 × 6,4 cm <img>/);
  assert.doesNotMatch(get(container).textContent,/Saco|Fita/);
  assert.equal(get(container+' img,'+container+' i:not(.sp-left i)'),null);
  search(field,'37');
  assert.match(get(container).textContent,/Ref\. 37/);
  assert.doesNotMatch(get(container).textContent,/Medidas/);
  search(field,'Antiga');
  assert.doesNotMatch(get(container).textContent,/Fita/);
 }
 get('[data-sp-list]').click();
 assert.match(get('.sp-buy-items').textContent,/Ref\. CX-07 <i> & · Medidas 10 × 10 × 6,4 cm <img>/);
 assert.equal(get('.sp-buy-items img,.sp-buy-items i'),null);
 assert.match(get('[data-sp-buy="Caixa kraft"] strong').textContent,/4\s+un/);
 assert.doesNotMatch(get('[data-sp-buy="Fita"]').textContent,/Ref\.|Medidas|Antiga/);
});

test('Economato · não associa referências ambíguas a um material repetido na lista de revisão',t=>{
 const {get}=setup(t,[{...box,...details},{...box,code:'Outra'},{...box,name:'Saco',qty:-1,code:'SC-03'}]);
 get('[data-sp-list]').click();
 const review=get('.sp-review').textContent;
 assert.match(review,/Artigo repetido/);
 assert.doesNotMatch(review,/CX-07|Outra|Medidas/);
 assert.match(review,/Ref\. SC-03/);
 assert.equal(get('[data-sp-buy]'),null);
});
