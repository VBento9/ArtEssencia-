const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const s=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('order-detail-compact-ui.js','utf8');
test('critical actions remain unchanged',()=>{
 for(const t of ['function showOrder(id)','registerOrderPayment(','printOrderCompleteV12634(','consumeProduction(','orderDialog.showModal()'])assert(s.includes(t),t);
 assert(s.includes('order-detail-compact-ui.js'));assert(s.includes('order-detail-compact-ui.css'));
});
test('secondary panels and material consultation remain read-only',()=>{
 for(const t of ['Histórico de estados','Anulação / eliminação','Materiais previstos'])assert(js.includes(t));
 for(const t of ['supabase','localStorage','save(','saveOrder(','registerOrderPayment(','deleteOrder(','consumeProduction('])assert(!js.includes(t),t);
 // The material consultation can locate the current order, but cannot write it.
 const start=js.indexOf('function materialPreview('),end=js.indexOf('function init()',start);
 assert.ok(start>=0 && end>start);
 const materialPanel=js.slice(start,end);
 assert.deepEqual([...new Set([...materialPanel.matchAll(/\bdb\.(\w+)/g)].map(m=>m[1]))],['orders']);
 assert.doesNotMatch(js,/\bdb\.settings(?:\?\.|\.)\w+\s*(?:=(?!=)|\+=|\+\+)/);
 assert.doesNotMatch(js,/\bdb\.orders\s*(?:=(?!=)|\+=|\+\+)|\bdb\.orders\.(?:push|pop|splice|sort|reverse)\(/);
 assert(js.includes('productionOrderNeedsV12632(o)'));
 assert(js.includes("productionOtherCommitmentsV20261021(o.delivery||'', [o])"));
 assert(js.includes('el.textContent=text'));
});

const personalizationSource=s.slice(s.indexOf('function directOrderLineInstructionsV19158('),s.indexOf('function printOrderCompleteV12634('));
const fixtureDb={products:[{code:'SYNTH',personalization:{colors:{max:1},fragrance:{enabled:true,required:true}}},{code:'OPTIONAL',personalization:{colors:{max:1},fragrance:{enabled:true,required:false}}}],settings:{}};
const instructions=new Function('db',personalizationSource+';return directOrderLineInstructionsV19158;')(fixtureDb);
test('catalogue and historical order characteristics are shown without altering the order',()=>{
 const line={code:'SYNTH',name:'Artigo fictício',qty:2,color:'Azul',fragrance:'Cedro',fragranceSelectionV1:[{name:'Cedro',qty:2}]};
 const before=JSON.stringify(line);
 assert.deepEqual(instructions(line),['Cor: Azul','Fragrância: Cedro']);
 assert.equal(JSON.stringify(line),before);
 assert.deepEqual(instructions({code:'SYNTH',color:'Azul / Verde',fragranceSelectionV1:[{name:'Pinho'},{name:'Pinho'},{name:'Limão'}]}),['Cor: Azul / Verde','Fragrância: Pinho / Limão']);
 assert.deepEqual(instructions({code:'SYNTH',directSaleOptionsV19158:{colors:['Verde'],colorLabels:['Base'],fragrance:'Sem fragrância',notes:'Teste'}}),['Base: Verde','Fragrância: Sem fragrância','Instruções: Teste']);
 assert.deepEqual(instructions({code:'OPTIONAL'}),[]);
 assert.deepEqual(instructions({code:'SYNTH'}),['Fragrância: por definir']);
});
test('production instructions include the saved characteristics of each article',()=>{
 const source=s.slice(s.indexOf('function productionOrderPersonalizationV12653('),s.indexOf('function productionDeliveryLabelV12653('));
 const render=new Function('directOrderLineInstructionsV19158','dynamicPersonalizationLabelsV12658',source+';return productionOrderPersonalizationV12653;')(instructions,()=>[]);
 assert.deepEqual(render({items:[{code:'SYNTH',name:'Artigo fictício',qty:2,color:'Azul',fragrance:'Cedro'},{type:'quote_discount'}]}),['2 × Artigo fictício — Cor: Azul · Fragrância: Cedro']);
});
test('customer PDF generator writes catalogue selections on canvas and returns PDF output',async()=>{
 const source=js.slice(js.indexOf('async function customerOrderPdf('),js.indexOf('function materialPreview('));
 const drawn=[];
 const ctx={fillText:(value)=>drawn.push(String(value)),fillRect:()=>{}};
 const canvas={width:1240,height:1754,getContext:()=>ctx,toBlob:cb=>cb({synthetic:true})};
 const pdf=new Function('calcOrder','onlineRequestedPaymentLabel','mbWayInstructionsForOrderV1800','db','euro','createCatalogPrintCanvas','drawArtEssenciaHeader','wrapCanvasText','directOrderLineInstructionsV19158','productionOrderPersonalizationV12653','jpegBlobsToPDF',source+';return customerOrderPdf;')(()=>({total:20}),()=>'',()=>'',fixtureDb,String,()=>canvas,async()=>{},(_,value)=>[value],instructions,()=>[],(pages,w,h)=>({pages,w,h}));
 const result=await pdf({id:'SYNTH-01',items:[{code:'SYNTH',name:'Artigo fictício',qty:2,color:'Azul',fragrance:'Cedro'}],paid:0});
 assert.equal(result.pages.length,1);
 assert.ok(drawn.includes('Cor: Azul'));assert.ok(drawn.includes('Fragrância: Cedro'));
 assert.ok(!drawn.some(x=>/por definir|a definir/i.test(x)));
 assert.ok(drawn.includes('Valor final'));
});
