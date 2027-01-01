'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const read=name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.indexOf('\n',start);
 return html.slice(start,html[first-1]==='}'?first:html.indexOf('\n}',first)+2);
};
const native=['orderDeliverySortKeyV1940','orderPaymentPositionV19164','orderAlreadyProducedIds',
 'catalogReplacesBoxV1','catalogBagChoiceTextV1','directOrderLineInstructionsV19158','dynamicPersonalizationLabelsV12658',
 'productionProductForLineV130','productionLineIgnoredV148','productionReadyOnlyV1','dashboardProductionPendingV1',
 'dashboardUniqueOrderV1','calcOrder','escapeHtml','productionSelectionV2','readyStockInputsV1','stableStringify',
 'productionLisbonTodayV1','productionActiveCommitmentOrdersV136'].map(read).join('\n')+'\n'+
 html.slice(html.indexOf('function productionDayOrdersV12653('),html.indexOf('function previewProductionPDFV12653('));
const day='2027-01-02';
const order=(id,change={})=>({id,delivery:day,status:'Confirmada',client:'Teste',items:[{name:'Peça',qty:1,price:8}],paid:0,...change});
function setup(orders){
 const nodes={},calls=[];
 const c={ArtEssenciaOrderPickupNotice:require('../order-pickup-notice-v1.js'),db:{orders,productionRuns:[],products:[]},prodDate:{value:day},nodes,calls,
  document:{getElementById:id=>nodes[id]??={hidden:true,contains:()=>true}},
  knownLineCostV20261202:()=>true,euro:n=>n.toFixed(2),catalogBagNeedsV1:()=>({}),orderPackagingStockNeedV1757:()=>false,
  showOrder:id=>calls.push(id),setOrderStatus:id=>calls.push(id),renderProduction:()=>calls.push('refresh')};
 vm.runInNewContext(native,c);return c;
}
test('agenda, seleção e compromissos não apresentam vendas nem encomendas anuladas como trabalho',()=>{
 const orders=[order('A',{status:'Em produção'}),order('B',{status:'Pronta'}),order('C',{status:'Pedido'}),
  order('D',{status:'Entregue'}),order('E',{status:'Cancelada'}),order('F',{status:'Cancelado'}),
  order('G',{status:'Em produção',source:'direct_sale'}),order('H',{status:'Em produção',voidedAt:day}),
  order('I',{status:'Em produção',deliveredAt:day}),order('J',{delivery:'2027-01-03'})];
 const c=setup(orders),snapshot=JSON.stringify(c.db);
 assert.deepEqual(Array.from(c.productionDayOrdersV12653(day),o=>o.id),['A','B','C']);
 assert.deepEqual(Array.from(c.productionSelectionV2(day).orders,o=>o.id),['A']);
 assert.ok(!c.productionActiveCommitmentOrdersV136(day).some(o=>['G','H'].includes(o.id)));
 assert.equal(JSON.stringify(c.db),snapshot);
});
test('a hora combinada prevalece sem mover a data de produção',()=>{
 const o=order('A',{status:'Pronta',deliveryMethod:'local_pickup',deliveryTime:'08:00',pickupNoticeV1:{state:'agendado',date:'2027-01-04',time:'12:00'}});
 const c=setup([o,order('B',{deliveryTime:'14:30'})]);
 assert.equal(c.productionDayOrdersV12653(day)[0].id,'B');
 assert.equal(c.productionDeliveryLabelV12653(o),'Levantamento · 04/01/2027 · 12:00');
 assert.match(c.productionDeliveryLabelV12653({...o,pickupNoticeV1:{state:'aguardar_resposta'}}),/aguardar resposta/);
 assert.equal(c.productionDeliveryLabelV12653({...o,pickupNoticeV1:null}),'Levantamento · 08:00');
});
test('só conta artigos, distingue reservas, mantém extras e quantidades de cada fragrância e caixa',()=>{
 const line={qty:3,name:'Vela',fragranceSelectionV1:[{name:'Figo',qty:1},{name:'Coco',qty:2}]};
 const o=order('A',{items:[line,{name:'Base',qty:2,fulfillment:'ready'},{type:'quote_extra',qty:5,name:'Cartão'},
  {type:'quote_discount',name:'Desconto',qty:1},{type:'quote_adjustment',qty:2}],thematicBoxes:[{qty:3},{}],catalogExtrasV1:{}});
 const c=setup([o]),snapshot=JSON.stringify(o),r=c.productionDaySummaryV1([o]).rows[0];
 assert.equal(r.qty,5);assert.equal(r.reserved,2);assert.equal(c.productionOrderBoxesV12653(o),4);
 assert.match(r.products,/2 × Base \(stock acabado\)/);assert.doesNotMatch(r.products,/Cartão|Desconto/);
 assert.match(r.pers.join(' '),/1 × Figo · 2 × Coco/);assert.match(r.pers.join(' '),/5 × Cartão/);
 assert.equal(JSON.stringify(o),snapshot);
 assert.match(c.productionOrderPersonalizationV12653({items:[{...line,qty:4}]}).join(' '),/quantidades por confirmar/);
});
test('pagamento desconhecido não é um recebimento nem um valor em dívida',()=>{
 const c=setup([]),payment=patch=>c.productionPaymentStateV12653(order('A',patch));
 assert.equal(payment({paid:3.01}).label,'Falta 4.99');
 assert.equal(payment({paid:8}).label,'Pago');
 for(const patch of [{paid:null},{paid:'?'},{paid:-1},{items:[],paid:5},{status:'Pedido'},{promoReconciliationPending:{newOrder:true}}])
  assert.equal(payment(patch).remaining,null);
});
test('a referência não é código executável e um cartão antigo ou ambíguo não permite iniciar',()=>{
 const a=order("A'B"),c=setup([a]);c.renderProductionDailyCenterV12653(day);
 const el=c.nodes.productionDayAgendaV12653;
 const click=action=>el.onclick({target:{closest:()=>({dataset:{row:'0',action}})}});
 assert.doesNotMatch(el.innerHTML,/onclick=/);click('detail');assert.deepEqual(c.calls,[a.id]);
 c.db.orders.push(order(a.id));click('start');assert.equal(c.calls[1],'refresh');
 c.renderProductionDailyCenterV12653(day);assert.doesNotMatch(el.innerHTML,/data-action/);
 a.status='Em produção';
 assert.match(c.productionSelectionV2(day).reason,/referências/);
 c.db.orders.pop();c.db.productionRuns=[{orders:[a.id]}];c.renderProductionDailyCenterV12653(day);
 assert.match(el.innerHTML,/Produção concluída/);assert.doesNotMatch(el.innerHTML,/Iniciar/);
});
test('reconciliação de voucher não oferece início, conclusão nem instruções de fabrico',()=>{
 const a=order('A',{status:'Em produção',promoReconciliationPending:{newOrder:true}});
 const c=setup([a]);c.renderProductionDailyCenterV12653(day);
 assert.match(c.nodes.productionDayAgendaV12653.innerHTML,/Confirmar voucher/);
 assert.equal(c.productionDaySummaryV1([a]).rows[0].pending,false);
 assert.equal(c.productionSelectionV2(day).orders.length,0);
});
test('PDF pagina sem sobrepor o rodapé, repete a referência e preserva notas e palavras compridas',async()=>{
 const notes=Array.from({length:109},(_,i)=>'Nota '+i).join('\n')+'\n'+'X'.repeat(243)+'\nFIM';
 const orders=[order('A',{notes}),order('B')],c=setup(orders),initial=JSON.stringify(c.db);
 const output=[],ctx={measureText:s=>({width:s.length*10}),fillRect(){},strokeRect(x,y,w,h){assert.ok(y+h<=1610)},
  fillText(text,x,y){assert.ok(y<1610&&text.length<=104);output.push(text)}};
 const canvas={getContext:()=>ctx,toBlob:resolve=>resolve('jpg')};
 Object.assign(c,{createCatalogPrintCanvas:()=>canvas,drawArtEssenciaHeader:(ctx,title,sub)=>output.push(sub),
  drawCatalogFooter:()=>{},jpegBlobsToPDF:pages=>pages.length});
 assert.equal(await c.buildProductionDailyPdfBlobV12653(),3);
 assert.equal(output.filter(x=>x==='A · continuação').length,2);
 assert.ok(output.includes('02/01/2027 · página 3/3'));
 assert.equal(output.filter(x=>/^X+$/.test(x)).join(''),'X'.repeat(243));
 assert.ok(output.indexOf('Nota 108')<output.indexOf('FIM')&&output.indexOf('FIM')<output.indexOf('B'));
 assert.ok(output.includes('Nota 108'));assert.equal(JSON.stringify(c.db),initial);
});
test('mesma peça e quantidade com outra fragrância não confirmam o mesmo stock',()=>{
 const c=setup([]),sale={id:'VD',_rid:'U',source:'direct_sale'};
 const signature=id=>c.readyStockInputsV1({productionRuns:[],stock:[]},[{...sale,items:[
  {readyStockTracked:true,code:'A',qty:1,fragranceSelectionV1:[{id,qty:1}]}]}]);
 assert.notEqual(signature('Figo'),signature('Coco'));
});
function setupProductionStock(){
 const nodes={productionSummary:{},productionStockCheck:{}};
 const c=setup([]);
 Object.assign(c,{
  document:{getElementById:key=>nodes[key]},setTimeout(){},renderProductionFlowV147(){},
  renderOrderAgendaContext(){},renderProductionDailyCenterV12653(){},todayISO:()=>day,
  productionReadyOnlyV1:()=>false,productionMissingRecipesV1757:()=>[],productionUnresolvedLinesV148:()=>[],
  productionOrderNeedsV12632:o=>({Cera:o.grams}),stockByName:name=>c.db.stock.find(x=>x.name===name)
 });
 vm.runInNewContext(['productionOtherCommitmentsV20261021','productionFmtQtyV12632','productionStockIssueV1','renderProduction'].map(read).join('\n'),c);
 return {c,nodes};
}
test('o resumo e o detalhe de stock descontam as outras encomendas uma única vez',()=>{
 const {c,nodes}=setupProductionStock();
 for(const [stock,prior,need,free,ok] of [[100,60,50,40,false],[110,60,50,50,true],
   [19.999,0,20,19.999,false],[30,10.0004,20,19.9996,false],[0.3,0,0.1+0.2,0.3,true],
   [100,130,50,0,false],[50,27.3,22.7,22.7,true],[50,27.3,22.71,22.7,false],[50,0,50,50,true]]){
  c.db.stock=[{name:'Cera',unit:'g',qty:stock}];
  c.db.orders=[order('Lote',{items:[],grams:need}),order('Outra',{items:[],delivery:'2027-01-01',grams:prior})];
  const before=JSON.stringify(c.db);
  c.renderProduction();
  const line=nodes.productionStockCheck.innerHTML;
  const amounts=Array.from(line.matchAll(/([\d,]+)&nbsp;g/g),m=>Number(m[1].replace(',','.')));
  assert.deepEqual(amounts,[Number(need.toFixed(9)),prior,free]);
  assert.ok(line.includes(ok?'>OK</span>':'>FALTA</span>'));
  assert.ok(nodes.productionSummary.innerHTML.includes(ok?'>OK</strong>':'>1 falta</strong>'));
  assert.equal(JSON.stringify(c.db),before);
 }
});
test('a precisão das quantidades preserva faltas pequenas e omite o ruído de cálculo',()=>{
 const {c}=setupProductionStock();
 for(const [v,expected] of [[0,'0'],[20,'20'],[0.1+0.2,'0,30'],[1.20,'1,20'],[19.9996,'19,9996'],
  [20-19.999,'0,001'],[20-19.9996,'0,0004'],[2e-9,'0,000000002'],[1e-10,'menos de 0,000000001'],
  [null,'—'],['','—'],[Infinity,'—']])assert.equal(c.productionFmtQtyV12632(v),expected);
});
test('um registo ausente ou inválido não equivale a zero em stock',()=>{
 const {c,nodes}=setupProductionStock();
 c.db.orders=[order('Lote',{items:[],grams:20})];
 for(const qty of [undefined,null,'','  ',-1,'erro',NaN,Infinity,false,[],0,'0']){
  c.db.stock=qty===undefined?[]:[{name:'Cera',unit:'g',qty}];
  const before=structuredClone(c.db);
  c.renderProduction();
  const line=nodes.productionStockCheck.innerHTML,summary=nodes.productionSummary.innerHTML;
  if(qty===0||qty==='0'){
   assert.match(line,/Disponível <strong>0&nbsp;g/);
   assert.match(line,/>FALTA</);
   assert.match(summary,/>1 falta</);
  }else{
   assert.match(line,/Disponível <strong>—/);
   assert.match(line,/>REVER</);
   assert.match(line,qty===undefined?/Material não encontrado/:/Stock inválido/);
   assert.match(summary,/>1 por confirmar</);
  }
  assert.deepEqual(c.db,before);
 }
});
test('o resumo separa materiais em falta de registos por confirmar',()=>{
 const {c,nodes}=setupProductionStock();
 c.db.orders=[order('Lote',{items:[]})];
 c.db.stock=[{name:'Cera',unit:'g',qty:0},{name:'Pavio',unit:'un',qty:1}];
 c.productionOrderNeedsV12632=()=>({Cera:20,Pavio:2,Corante:0.0004});
 c.renderProduction();
 assert.match(nodes.productionSummary.innerHTML,/>2 faltas · 1 por confirmar</);
 assert.equal(nodes.productionStockCheck.innerHTML.match(/>FALTA</g).length,2);
 assert.equal(nodes.productionStockCheck.innerHTML.match(/>REVER</g).length,1);
});
