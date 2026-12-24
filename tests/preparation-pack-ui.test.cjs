'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html');
const wait=()=>new Promise(resolve=>setTimeout(resolve,12));
async function setup(t){
 const start=html.indexOf('<section id="production"'),end=html.indexOf('<section id="costs"',start);
 assert.ok(start>0&&end>start);
 const dom=new JSDOM('<div id="authGateV1880" class="hidden"></div>'+html.slice(start,end)+
  '<dialog id="orderDialog" open><h2></h2><div id="orderDetail"></div></dialog>',
  {runScripts:'outside-only',url:'https://ensaio.invalid/'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 t.after(()=>w.close());
 const day='2090-10-25',outputs=[];
 const order={id:'ENS-1',_rid:'ens-1',delivery:day,status:'Pronta',notes:'<em>Texto fictício</em>',
  items:[{code:'V',name:'Vela',qty:2,fragrance:'Rosa'}],catalogExtrasV1:{items:[{name:'Kraft',bag_size:'M',qty:1}],bag_choice:{mode:'joint'}}};
 const db={orders:[order,{...order,id:'ENS-2',_rid:'ens-2'},{...order,id:'ENS-3',status:'Cancelado'}]};
 get('#production').classList.add('active');get('#prodDate').value=day;
 w.HTMLElement.prototype.scrollIntoView=function(){};
 Object.assign(w,{db,structuredClone,cloudUser:{id:'ensaio'},localAccountMismatchV1:()=>false,
  orderEditorAvailableV2:()=>get('#authGateV1880').classList.contains('hidden'),orderDraftV2:()=>[],
  productionDayOrdersV12653:date=>db.orders.filter(o=>o.delivery===date),orderAlreadyProducedIds:()=>new Set(),
  productionLineIgnoredV148:()=>false,productionProductForLineV130:()=>({code:'V',productionType:'wax_mold'}),
  orderSnapshotLineV1757:()=>null,productManufacturedV130:()=>true,productionRecipeForOrderLineV1757:()=>[],
  directOrderLineInstructionsV19158:()=>[],catalogReplacesBoxV1:()=>false,productionOrderBoxesV12653:()=>0,
  isOrderProduced:()=>true,createCatalogPrintCanvas:()=>({getContext:()=>({fillRect(){},fillText(){},strokeRect(){},
   arc(){},beginPath(){},stroke(){},moveTo(){},lineTo(){},measureText:t=>({width:t.length*9})}),toBlob:done=>done(new Blob(['test']))}),
  jpegBlobsToPDF:async()=>new Blob(['test'],{type:'application/pdf'}),downloadBlob:(pdf,name)=>outputs.push({pdf,name})});
 for(const name of ['order-detail-compact-ui.js','production-compact-ui.js','preparation-pack-v1.js'])w.eval(read(name));
 await wait();
 return {w,d,get,all,order,db,outputs,day};
}
test('Os seis separadores são preservados. A listagem diária e os vistos não alteram a base',async t=>{
 const {get,all,db,outputs,w}=await setup(t),before=JSON.stringify(db);
 assert.equal(all('#aeProductionTabs button').length,6);
 assert.equal(all('#ppOpenV1').length,1);
 get('#ppOpenV1').click();await wait();
 assert.equal(get('#aeProductionTabs [aria-pressed=true]').textContent,'Embalagens');
 assert.equal(all('#preparationPackV1 .pp-order').length,2);
 assert.equal(get('#preparationPackV1 .pp-order em'),null);
 assert.match(get('#preparationPackV1').textContent,/Kraft/);
 const first=get('.pp-order');first.open=true;first.querySelector('input').click();
 assert.match(first.querySelector('.pp-progress').textContent,/^1 \/ 2/);
 assert.equal(outputs.length,0);
 first.querySelector('[data-pp-pdf=wicks]').click();await wait();
 assert.equal(outputs[0]?.name,'ArtEssencia_Pavio_ENS-1.pdf');
 assert.equal(JSON.stringify(db),before);
 w.productionListOriginV1915={id:'ENS-1',rid:'ens-1'};get('#orderProductionContextV1915').hidden=false;
 get('#productionPackaging').textContent='Atualização';await wait();
 assert.equal(all('#preparationPackV1 .pp-order').length,1);
 assert.ok(get('#preparationPackV1 .pp-line input').checked);
 get('#prodDate').value='2090-11-02';get('#productionPackaging').textContent='Data nova';await wait();
 assert.equal(all('#preparationPackV1 .pp-order').length,0);
});
test('Na ficha só se gera o PDF da encomenda aberta, com revisão atual e sem edições pendentes',async t=>{
 const {get,all,order,outputs,w}=await setup(t);
 const detail=get('#orderDetail');detail.dataset.orderId=order.id;
 get('#orderDialog').aeOrderEditor={valid:id=>id===order.id};
 detail.innerHTML='<div class="section-title">Produtos</div><div>Artigo de ensaio</div>';
 await wait();assert.equal(all('.pp-detail').length,1);
 get('.pp-detail').open=true;await wait();
 assert.equal(all('.pp-detail .pp-order').length,1);
 const button=get('.pp-detail [data-pp-pdf=labels]');
 assert.ok(button);button.click();await wait();
 assert.equal(outputs.length,1);assert.equal(outputs[0].name,'ArtEssencia_Preparacao_ENS-1.pdf');
 w.orderDraftV2=()=>[{}];button.click();await wait();
 assert.equal(outputs.length,1);assert.match(get('.pp-detail [role=status]').textContent,/Guarda primeiro/);
 w.orderDraftV2=()=>[];order.items[0].qty++;button.click();await wait();
 assert.equal(outputs.length,1);assert.match(get('.pp-detail [role=status]').textContent,/mudou/);
 w.cloudUser={id:'outra'};button.click();await wait();
 assert.equal(outputs.length,1);assert.match(get('.pp-detail [role=status]').textContent,/sessão mudou/);
});
