'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const wait=()=>new Promise(resolve=>setTimeout(resolve,15));
async function setup(t){
 const dom=new JSDOM('<div id="authGateV1880" class="hidden"></div>'+
  '<section id="reports" class="screen active"><div id="reportKpis"></div></section>'+
  '<dialog id="orderDialog" open><h2></h2><div id="orderDetail"></div></dialog>',
  {runScripts:'outside-only',url:'https://ensaio.invalid/'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 t.after(()=>w.close());
 const orders=Array.from({length:12},(_,i)=>({id:'ENS-'+(i+1),delivery:'2090-11-02',
  status:i===11?'Cancelado':i===10?'Em produção':'Entregue',client:'Cliente fictício',
  items:[{name:'Produto',qty:1,price:10,cost:5,costBreakdownSnapshotV1769:{materials:2,labor:1,fixed:1,other:1,total:5}}]}));
 const db={orders,stockMoves:[]};
 let calls=0;
 Object.assign(w,{db,orderEditorAvailableV2:()=>get('#authGateV1880').classList.contains('hidden'),
  localAccountMismatchV1:()=>false,reportPeriodV1927:()=>({pref:'2090-11',matchDate:d=>d.startsWith('2090-11')}),
  calcOrder:o=>{calls++;return {total:10,cost:5,itemCost:5,boxCost:0,subtotal:10,discountTotal:0,
   catalogExtraCost:0,catalogExtraTotal:0,boxReplaced:false,missingCost:o.items[0].cost==null}},
  dashboardOrderCostComponentsV1769:()=>({total:5,plannedMaterials:2,labor:1,fixed:1,other:1,productionMaterials:false,
   recordedMaterials:null,estimated:true}),
  reportDiscounts:()=>({used:0,reserved:0,other:0,unknown:0,total:0}),
  orderGatewaySummaryV12621:()=>({rows:[],fee:0}),
  reportCostLabelV20261202:(n,p)=>n==null?'N/D':p?n*100+'%':n+' €',isOrderProduced:()=>true});
 for(const name of ['order-detail-compact-ui.js','order-profitability-v1.js'])w.eval(read(name));
 await wait();
 return {w,get,all,db,calls:()=>calls};
}
test('Os relatórios só calculam a página visível, respeitam o estado e não alteram a base',async t=>{
 const {w,get,all,db,calls}=await setup(t),before=JSON.stringify(db);
 const panel=get('#orderProfitabilityV1');
 assert.equal(panel.open,false);assert.equal(calls(),0);
 panel.open=true;await wait();
 assert.equal(all('.ae-opv1').length,8);assert.equal(calls(),8);
 assert.match(get('[role="status"]').textContent,/1–8 de 10/);
 get('.op-controls button:last-child').click();
 assert.equal(all('.ae-opv1').length,2);assert.equal(calls(),10);
 const select=get('.op-controls select');select.value='open';select.dispatchEvent(new w.Event('change'));
 assert.equal(all('.ae-opv1').length,1);assert.equal(calls(),11);
 assert.match(get('.ae-opv1').textContent,/ENS-11/);
 assert.doesNotMatch(panel.textContent,/Cliente fictício/);
 get('#reports').classList.remove('active');await wait();
 assert.equal(calls(),11);assert.equal(all('.ae-opv1').length,0);
 get('#reports').classList.add('active');await wait();
 assert.equal(calls(),12);assert.equal(all('.ae-opv1').length,1);
 panel.open=false;get('#reportKpis').textContent='Atualização';await wait();
 assert.equal(calls(),12);assert.equal(all('.ae-opv1').length,0);
 assert.equal(JSON.stringify(db),before);
});
test('A ficha compacta usa uma única margem, omite dados pessoais e protege o detalhe interno',async t=>{
 const {get,all,db}=await setup(t);
 db.stockMoves.push({orderId:'ENS-1',item:'<em>Cera</em>',qty:3,unit:'g',type:'waste'});
 const root=get('#orderDetail');
 async function show(id){
  root.dataset.orderId=id;
  root.innerHTML='<div class="totalbox"><div class="mini"><span>Margem</span><strong>antes</strong></div></div>'+
   '<div class="section-title">Produtos</div><div>Artigo</div>';
  await wait();
 }
 await show('ENS-1');
 assert.equal(all('#orderDetail .ae-opv1').length,1);
 assert.equal(get('.mini strong').textContent,'50%');
 const block=get('.totalbox + .ae-opv1');
 assert.equal(block.open,false);
 assert.equal(get('.op-body'),null);
 block.open=true;await wait();
 assert.match(block.textContent,/Custo total5 €/);assert.match(block.textContent,/Desperdício registado/);
 assert.doesNotMatch(block.textContent,/Cliente fictício/);assert.equal(block.querySelector('em'),null);
 db.orders[0].items[0].cost=null;await show('ENS-1');
 assert.equal(all('#orderDetail .ae-opv1').length,1);
 assert.match(get('.ae-opv1').textContent,/Dados em falta/);assert.equal(get('.mini strong').textContent,'N/D');
 await show('ENS-12');assert.equal(get('.ae-opv1'),null);assert.ok(get('.mini').hidden);
 await show('ENS-2');get('#orderProfitabilityV1').open=true;await wait();
 get('#authGateV1880').classList.remove('hidden');await wait();await wait();
 assert.equal(get('#orderProfitabilityV1').open,false);assert.equal(all('.ae-opv1').length,0);
});
