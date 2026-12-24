'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html');
const wait=()=>new Promise(resolve=>setTimeout(resolve,12));
async function setup(t){
 const start=html.indexOf('<section id="purchases"'),end=html.indexOf('<section id="visualCatalogs"',start);
 assert.ok(start>0&&end>start);
 const dom=new JSDOM('<div id="authGateV1880" class="hidden"></div>'+html.slice(start,end),
  {runScripts:'outside-only',url:'https://ensaio.invalid/'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 t.after(()=>w.close());
 const db={stock:[
  {name:'Cera',min:100,qty:200,unit:'g',unitCost:.01,preferredSupplier:'Ateliê <b>Ensaio</b>'},
  {name:'Caixa',min:0,qty:0,unit:'un'}],
  purchases:[{item:'Cera',qty:50,status:'ordered',baseUnit:'g'}],orders:[],productionRuns:[]};
 let calls=0;
 Object.assign(w,{db,unlocked:true,cloudUser:{id:'ensaio'},localAccountMismatchV1:()=>false,
  orderEditorAvailableV2:()=>get('#authGateV1880').classList.contains('hidden'),
  cloudMeta:()=>({verified:true}),aeStockReadPendingV1:()=>false,
  orderAlreadyProducedIds:()=>new Set(),productionCommittedNeedsV136:()=>{calls++;return {Cera:300,Caixa:2}},
  productionOrderNeedsV12632:()=>({}),productionMissingRecipesV1757:()=>[],productionUnresolvedLinesV148:()=>[],
  purchaseIsTestVoidedV1770:p=>!!p.testVoidedV1770,purchaseStatusV135:p=>p.status,
  stockTargetValueV135:s=>s.target||2*s.min});
 get('#purchases').classList.add('active');
 get('#purchaseSupplier').value='Rascunho';
 for(const name of ['purchases-compact-ui.js','purchase-planner-v1.js'])w.eval(read(name));
 await wait();
 const change=(field,value,event='input')=>{field.value=value;field.dispatchEvent(new w.Event(event))};
 const toggle=get('#aePurchasesToolbar [aria-controls="purchasePlannerV1"]');
 return {w,get,all,db,calls:()=>calls,change,toggle,host:get('#purchasePlannerV1')};
}
test('Simular em Compras preserva o formulário e os dados. Preço incompleto, filtros e campos inválidos ficam explícitos',async t=>{
 const {w,get,all,db,calls,change,toggle,host}=await setup(t),before=JSON.stringify(db);
 assert.ok(host.hidden);assert.equal(calls(),0);
 toggle.click();assert.equal(calls(),1);assert.equal(toggle.getAttribute('aria-expanded'),'true');
 assert.equal(all('.rp-supplier').length,2);
 assert.equal(get('.rp-supplier h4').textContent,'Ateliê <b>Ensaio</b>');
 assert.equal(get('.rp-supplier h4 b'),null);
 const total=get('.rp-total'),search=get('.rp-controls input[type=search]');
 assert.match(total.textContent,/Subtotal conhecido 2,50/);
 assert.match(total.textContent,/Sem custo confirmado em 1/);
 assert.equal(get('.rp-edit input').value,'250');
 change(get('.rp-edit input'),'125,5');assert.match(total.textContent,/1,26/);
 change(search,'ATELIE');assert.equal(all('.rp-supplier').length,1);assert.match(total.textContent,/Estimativa 1,26/);
 change(search,'');assert.equal(get('.rp-edit input').value,'125,5');
 const units=all('.rp-edit input')[1];change(units,'1,1');
 assert.equal(units.getAttribute('aria-invalid'),'true');assert.match(total.textContent,/inválidas/);
 get('.rp-controls button').click();assert.equal(get('.rp-edit input').value,'250');
 get('.rp-check input').click();assert.equal(get('.rp-edit input').value,'300');
 change(all('.rp-controls select')[2],'orders','change');assert.equal(get('.rp-edit input').value,'100');
 toggle.click();assert.equal(host.textContent,'');assert.equal(get('#purchaseSupplier').value,'Rascunho');
 assert.equal(JSON.stringify(db),before);assert.equal(w.localStorage.length,0);
});
test('Atualização de saldos, mudança de ecrã e bloqueio descartam estimativas anteriores',async t=>{
 const {w,get,db,change,toggle,host}=await setup(t);
 toggle.click();change(get('.rp-edit input'),'800');
 get('#purchasesBody').replaceChildren(w.document.createElement('tr'));await wait();
 assert.equal(get('.rp-edit input').value,'800');
 db.stock[0].qty+=10;
 get('#purchasePlannerV1 .rp-heading button').click();
 assert.equal(get('.rp-edit input').value,'240');assert.match(host.textContent,/Recalculámos/);
 get('#purchases').classList.remove('active');await wait();
 assert.ok(host.hidden);assert.equal(host.textContent,'');
 get('#purchases').classList.add('active');toggle.click();assert.equal(host.hidden,false);
 get('#authGateV1880').classList.remove('hidden');await wait();
 assert.ok(host.hidden);assert.equal(host.textContent,'');toggle.click();assert.ok(host.hidden);
});
