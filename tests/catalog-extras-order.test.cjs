'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),{test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const inbox=fs.readFileSync('catalog-contact-inbox-v1.js','utf8');
const details=fs.readFileSync('order-detail-compact-ui.js','utf8');
const funds=fs.readFileSync('funds-ledger-v1.js','utf8');
function fx(source,from,to){
 const start=source.indexOf(from),end=source.indexOf(to,start+1);
 assert.ok(start>=0&&end>start,from);
 return source.slice(start,end);
}
const evaluate=(script,scope={})=>vm.runInNewContext(script,scope);
const calcOrder=evaluate(fx(html,'function calcOrder(o){','function saleProductFilterOptionsV1754')+';calcOrder',{knownLineCostV20261202:Number.isFinite});
const euros=n=>n.toFixed(2)+' €';
const standard={revision:3,standard:{name:'Apresentação padrão',description:''},items:[],total_cents:0,cost_cents:0};
const chosen={...standard,items:[
 {id:'a',name:'Saco <kraft>',qty:2,price_cents:50,cost_cents:17,stock_ref:'RESERVADO'},
 {id:'b',name:'Saco especial',qty:1,price_cents:150,cost_cents:51,stock_ref:''}
],total_cents:250,cost_cents:85};
const order={id:'ENS-1',sourceCatalogRequestId:'teste',items:[{name:'Vela',qty:2,price:12.50,cost:5}],campaignPromo:{code:'FICTICIO'},discountTotal:5,total:22.50,paid:3,catalogExtrasV1:chosen};
test('Soma dois tipos de sacos após o desconto, sem alterar artigos ou quantidades',()=>{
 const before=JSON.stringify(order),c=calcOrder(order);
 assert.equal(c.total,22.50);assert.equal(c.subtotal,25);assert.equal(c.qty,2);assert.equal(c.cost,10.85);
 assert.equal(c.profit,11.65);assert.equal(c.catalogExtraCost,.85);assert.equal(c.catalogExtraTotal,2.50);
 assert.equal(calcOrder({...order,catalogExtrasV1:standard}).total,20);
 assert.equal(calcOrder({...order,catalogExtrasV1:undefined}).total,20);
 assert.equal(calcOrder({...order,discountTotal:25}).total,2.5);
 assert.equal(calcOrder({...order,source:'online_store',subtotal:25}).total,22.5);
 assert.equal(JSON.stringify(order),before);
});
test('Mapa de fundos e painel registam o custo dos extras uma única vez',()=>{
 const reserve=evaluate(fx(funds,'function orderReserveCosts(','function paymentBreakdown(')+';orderReserveCosts',{
  calcOrder,historicalLineCost:()=>({materials:6,labor:2,fixed:1,expenses:1,total:10})
 });
 const dashboard=evaluate(fx(html,'function dashboardOrderCostComponentsV1769(','function dashboardCashPeriodV1769(')+';dashboardOrderCostComponentsV1769',{
  calcOrder,dashboardLineCostComponentsV1769:()=>({materials:6,labor:2,fixed:1,other:1}),dashboardProductionMaterialCostV1769:()=>({found:true,cost:6})
 });
 assert.equal(reserve(order).materials,6.85);
 assert.equal(dashboard(order).total,10.85);
 assert.equal(dashboard(order).materialVariance,0);
});
test('A confirmação recusa totais inconsistentes, linhas alteradas e opções repetidas',()=>{
 const {validExtras,extrasMatch,confirmedPromotionMatches}=evaluate(
  fx(inbox,' function confirmedPromotionMatches(',' function renderPromotion(')+fx(inbox,' function validExtras(',' function renderExtras(')+';({validExtras,extrasMatch,confirmedPromotionMatches})'
 );
 assert.ok(validExtras(standard));assert.ok(extrasMatch(chosen,order));
 assert.ok(!validExtras({...chosen,total_cents:200}));
 assert.ok(!validExtras({...chosen,items:[...chosen.items,chosen.items[0]],total_cents:350,cost_cents:119}));
 assert.ok(!extrasMatch(chosen,{...order,total:20}));assert.ok(!extrasMatch(chosen,{...order,catalogExtrasV1:standard}));
 assert.ok(!extrasMatch(chosen,{...order,catalogExtrasV1:{...chosen,items:chosen.items.map(x=>({...x,name:'Troca'}))}}));
 const promo={code:'FICTICIO',total:20,discount:5};
 assert.ok(confirmedPromotionMatches(order,promo,250));assert.ok(!confirmedPromotionMatches(order,promo,249));
});
test('A ficha e os documentos mostram quantidades e preços sem divulgar custos ou referências de stock',async()=>{
 const render=evaluate(fx(html,'function catalogOrderExtrasHtmlV1(','function printOrderCompleteV12634(')+';catalogOrderExtrasHtmlV1',{
  euro:euros,calcOrder,escapeHtml:evaluate(html.match(/^function escapeHtml\(s\).*$/m)[0]+';escapeHtml')
 });
 assert.match(render(order),/2 × Saco &lt;kraft&gt;/);
 assert.match(render({...order,catalogExtrasV1:standard}),/Apresentação padrão/);
 const message=evaluate(fx(html,'function orderMessage(','function openWhatsAppBusinessV1801(')+';orderMessage',{
  db:{orders:[order]},calcOrder,euro:euros,mbWayInstructionsForOrderV1800:()=>''});
 assert.match(message('ENS-1'),/2 × Saco <kraft> \(1.00 €\).*1 × Saco especial \(1.50 €\)/);
 const drawn=[];
 const pdf=evaluate(fx(details,'async function customerOrderPdf(','function materialPreview(')+';customerOrderPdf',{
  euro:euros,calcOrder,mbWayInstructionsForOrderV1800:()=>'',drawArtEssenciaHeader:()=>{},
  createCatalogPrintCanvas:()=>({getContext:()=>({fillText:t=>drawn.push(t),fillRect(){}}),toBlob:fn=>fn({})}),
  directOrderLineInstructionsV19158:()=>[],wrapCanvasText:(_,t)=>[t],jpegBlobsToPDF:pages=>pages.length
 });
 assert.equal(await pdf(order),1);
 for(const t of ['Extra · Saco <kraft>','Extra · Saco especial','25.00 €','−5.00 €','2.50 €','22.50 €','19.50 €'])assert.ok(drawn.some(value=>value.includes(t)),t);
 assert.doesNotMatch([render(order),message('ENS-1'),...drawn].join(' '),/RESERVADO|0\.85 €|0\.17 €|0\.51 €/);
 drawn.length=0;
 await pdf({...order,catalogExtrasV1:{...chosen,items:Array.from({length:30},(_,i)=>({...chosen.items[0],id:'S'+i,name:'Saco '+i})),total_cents:3000,cost_cents:1020}});
 assert.equal(drawn.filter(x=>x.startsWith('Extra · Saco')).length,30);
 assert.ok(drawn.includes('Página 2'));
});
test('A partilha exige preços e quantidades confirmados, mesmo quando falta o custo interno',async()=>{
 const sale=structuredClone(order),db={orders:[sale]},drawn=[],notices=[];
 const scope={db,calcOrder,euro:euros,escapeHtml:String,toast:msg=>notices.push(msg),
  dashboardUniqueOrderV1:()=>sale,mbWayInstructionsForOrderV1800:()=>'',drawArtEssenciaHeader:()=>{},
  createCatalogPrintCanvas:()=>({getContext:()=>({fillText:t=>drawn.push(t),fillRect(){}}),toBlob:fn=>fn({})}),
  directOrderLineInstructionsV19158:()=>[],wrapCanvasText:(_,t)=>[t],jpegBlobsToPDF:pages=>pages.length};
 const ui=evaluate([
  fx(html,'function catalogOrderExtrasHtmlV1(','function printOrderCompleteV12634('),
  fx(html,'function orderMessage(','function renderTrend('),
  fx(html,'function copyOrderMessage(','function saveBusinessSettings('),
  fx(details,'async function customerOrderPdf(','function materialPreview('),
  '({catalogOrderExtrasHtmlV1,customerOrderPdf,orderMessage,sendWhatsApp,sendSMS,copyOrderMessage,shareOrderMessage,sendReadyPaymentWhatsAppV20261013})'
 ].join('\n'),scope);
 const bag=chosen.items[0];
 for(const items of [null,[],[null],[{...bag,price_cents:null}],[{...bag,price_cents:100}],[{...bag,qty:0}],[bag,{...bag,price_cents:75}]]){
  sale.catalogExtrasV1={...chosen,items};
  assert.match(ui.catalogOrderExtrasHtmlV1(sale),/Confirma os preços/);
  assert.equal(ui.orderMessage(sale.id),'');
  await assert.rejects(ui.customerOrderPdf(sale),/preços/);
  notices.length=0;
  for(const action of ['sendWhatsApp','sendSMS','copyOrderMessage','shareOrderMessage','sendReadyPaymentWhatsAppV20261013'])
   await ui[action](sale.id);
  assert.equal(notices.length,5);
 }
 assert.equal(drawn.length,0);
 sale.catalogExtrasV1={...chosen,cost_cents:null};
 assert.equal(calcOrder(sale).margin,null);
 assert.match(ui.catalogOrderExtrasHtmlV1(sale),/2 × Saco/);
 assert.match(ui.orderMessage(sale.id),/22.50 €/);
 assert.equal(await ui.customerOrderPdf(sale),1);
 assert.ok(drawn.includes('22.50 €'));
 assert.doesNotMatch(drawn.join(' '),/histórico|custo|RESERVADO/i);
});
test('Alterar ou retirar artigos mantém os sacos e atualiza os valores que seguem para a Cloud',()=>{
 const o={...structuredClone(order),campaignPromo:undefined,discountTotal:0};
 o.items.push({name:'Outro artigo',qty:1,price:8,cost:4});
 const {editOrderQty,removeOrderItem}=evaluate(fx(html,'function refreshCatalogItemAmountsV1(','const DEFAULT_PRODUCT_RECIPES=')+';({editOrderQty,removeOrderItem})',{
  db:{orders:[o]},calcOrder,save:()=>true,isOrderProduced:()=>false,showOrder:()=>{}
 });
 editOrderQty(o.id,0,'3');assert.equal(o.subtotal,45.50);assert.equal(o.total,48);
 removeOrderItem(o.id,1);assert.equal(o.subtotal,37.50);assert.equal(o.total,40);
 assert.deepEqual(o.catalogExtrasV1,chosen);assert.equal(calcOrder(o).qty,3);
});
test('Apresentação padrão mantém o total ao cêntimo após editar e reabrir a encomenda',()=>{
 const o={...structuredClone(order),campaignPromo:undefined,promoCode:'INDICADO',discountTotal:0,catalogExtrasV1:standard};
 o.items[0].price=1.10;
 const edit=evaluate(fx(html,'function refreshCatalogItemAmountsV1(','const DEFAULT_PRODUCT_RECIPES=')+';editOrderQty',{
  db:{orders:[o]},calcOrder,save:()=>true,isOrderProduced:()=>false,showOrder:()=>{}
 });
 edit(o.id,0,'3');
 assert.equal(o.subtotal,3.30);assert.equal(o.total,3.30);
 assert.equal(calcOrder(JSON.parse(JSON.stringify(o))).total,3.30);
});
test('A promoção reservada fixa só as linhas e permite guardar os restantes dados',()=>{
 const o=structuredClone(order),warnings=[];
 o.items.push({name:'Oferta',qty:1,price:0,cost:1});
 const before=structuredClone(o);let saves=0;
 const {editOrderQty,removeOrderItem,updateOrderDetails}=evaluate(
  fx(html,'function refreshCatalogItemAmountsV1(','const DEFAULT_PRODUCT_RECIPES=')+
  fx(html,'function updateOrderDetails(id)','function directSaleCashRecordV19190(')+';({editOrderQty,removeOrderItem,updateOrderDetails})',{
   db:{orders:[o]},calcOrder,save:()=>{saves++;return true},isOrderProduced:()=>false,showOrder:()=>{},toast:m=>warnings.push(m),
   orderDialog:{aeOrderEditor:{valid:()=>true}},orderDraftV2:()=>[],upsertClientFromOrder:()=>1,
   detailClient:{value:'Exemplo'},detailContact:{value:'000'},detailDelivery:{value:'2090-11-25'},
   detailPayment:{value:'MB Way'},detailNotes:{value:'Teste'},document:{getElementById:id=>id==='detailNotes'}
  });
 editOrderQty(o.id,0,'2');assert.equal(warnings.length,0);
 editOrderQty(o.id,0,'3');removeOrderItem(o.id,1);
 assert.equal(warnings.length,2);assert.ok(warnings.every(m=>/promoção/.test(m)));
 assert.equal(saves,0);assert.deepEqual(o,before);
 updateOrderDetails(o.id);
 assert.equal(saves,1);assert.equal(o.notes,'Teste');assert.equal(o.contact,'000');
 assert.equal(o.payment,'MB Way');assert.equal(o.delivery,'2090-11-25');
 assert.deepEqual(o.items,before.items);assert.equal(o.total,22.50);assert.deepEqual(o.catalogExtrasV1,chosen);
});
