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

test('pickup and campaign voucher panels stay visible before payment and outside cancellation after compact decoration',()=>{
 class Node{
  constructor(tag,text='',cls=''){this.tagName=tag;this.textContent=text;this.className=cls;this.dataset={};this.children=[];this.classList={contains:name=>this.className.split(' ').includes(name)}}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  querySelector(){return null}
  addEventListener(){}
 }
 const root=new Node('div');root.dataset.orderId='SYNTH-01';
 const payment=new Node('div','Entrega e pagamento','section-title'),payButton=new Node('button','Receber e entregar');
 const cancellation=new Node('div','Anulação / eliminação','section-title'),cancelButton=new Node('button','Anular');
 const pickup=new Node('section');pickup.dataset.pickupNotice='v1';
 const action=new Node('button','Avisar cliente / combinar levantamento');pickup.append(action);
 const promo=new Node('section');promo.dataset.orderPromotions='v1';
 const validate=new Node('button','Validar código'),apply=new Node('button','Aplicar à encomenda');promo.append(validate,apply);
 root.append(payment,payButton,cancellation,cancelButton,pickup,promo);
 const document={readyState:'complete',getElementById:id=>id==='orderDetail'?root:null,createElement:tag=>new Node(tag)};
 class MutationObserver{observe(){} disconnect(){}}
 new Function('document','MutationObserver','db',js)(document,MutationObserver,{orders:[{id:'SYNTH-01',status:'Pronta'}]});
 const layout=root.children[0],sections=layout.children.filter(n=>n.dataset.section);
 const lookup=name=>sections.find(n=>n.dataset.section===name);
 const visible=lookup('Aviso de levantamento'),pay=lookup('Entrega e pagamento'),cancel=lookup('Anulação / eliminação');
 assert.ok(visible);assert.equal(visible.tagName,'section');
 assert.equal(visible.children[0],pickup);assert.equal(pickup.children[0],action);
 assert.ok(sections.indexOf(visible)<sections.indexOf(pay));
 assert.ok(!cancel.children.includes(pickup));assert.ok(cancel.children.includes(cancelButton));assert.ok(pay.children.includes(payButton));
 const vouchers=lookup('Códigos promocionais e vouchers');
 assert.ok(vouchers);assert.equal(vouchers.tagName,'section');assert.equal(vouchers.children[0],promo);
 assert.deepEqual(promo.children,[validate,apply]);
 assert.ok(sections.indexOf(vouchers)<sections.indexOf(pay));
 assert.ok(!cancel.children.includes(promo));
});

test('customer PDF itemises the actual discount and preserves the final total, including pagination',async()=>{
 const source=js.slice(js.indexOf('async function customerOrderPdf('),js.indexOf('function materialPreview('));
 const render=async(order,calculated)=>{
  const drawn=[];let page=1;
  const ctx={fillText:(value,x,y)=>drawn.push({value:String(value),x,y,page}),fillRect:()=>{}};
  const canvas={width:1240,height:1754,getContext:()=>ctx,toBlob:cb=>{cb({synthetic:true});page++;}};
  const pdf=new Function('calcOrder','onlineRequestedPaymentLabel','mbWayInstructionsForOrderV1800','db','euro','createCatalogPrintCanvas','drawArtEssenciaHeader','wrapCanvasText','directOrderLineInstructionsV19158','productionOrderPersonalizationV12653','jpegBlobsToPDF',source+';return customerOrderPdf;')(()=>calculated,()=>'',()=>'',fixtureDb,n=>Number(n).toFixed(2)+' EUR',()=>canvas,async()=>{},(_,value)=>[value],()=>[],()=>[],(pages,w,h)=>({pages,w,h}));
  const before=JSON.stringify(order);
  const result=await pdf(order);
  assert.equal(JSON.stringify(order),before);
  return {drawn,result};
 };
 const order={id:'SYNTH-PROMO',items:[{name:'Produto fictício',qty:1}],paid:0,campaignPromo:{code:'SYNTHETIC'}};
 const a=await render(order,{total:14.85,discountTotal:1.65});
 const values=a.drawn.map(x=>x.value);
 assert.ok(values.includes('Subtotal antes do desconto'));
 assert.ok(values.includes('16.50 EUR'));
 assert.ok(values.includes('Desconto promocional'));
 assert.ok(values.includes('−1.65 EUR'));
 assert.ok(values.includes('14.85 EUR'));
 assert.ok(!values.includes('SYNTHETIC'));
 const b=await render({...order,campaignPromo:undefined},{total:16.5,discountTotal:0});
 assert.ok(!b.drawn.some(x=>x.value==='Subtotal antes do desconto'||x.value==='Desconto promocional'));
 const c=await render({...order,promoPreviousCode:'PREVIOUS'},{total:12,discountTotal:4.5});
 assert.ok(c.drawn.some(x=>x.value==='Desconto'));
 assert.ok(!c.drawn.some(x=>x.value==='Desconto promocional'));
 const d=await render({...order,items:Array.from({length:22},(_,i)=>({name:'Artigo fictício '+i,qty:1}))},{total:14.85,discountTotal:1.65});
 const summary=d.drawn.filter(x=>['Subtotal antes do desconto','Desconto promocional','Valor final'].includes(x.value));
 assert.equal(summary.length,3);
 assert.equal(new Set(summary.map(x=>x.page)).size,1);
 assert.ok(summary.every(x=>x.y<1590));
 assert.ok(d.result.pages.length>1);
});

test('customer PDF prints historical unit prices and line totals without exposing costs',async()=>{
 const source=js.slice(js.indexOf('async function customerOrderPdf('),js.indexOf('function materialPreview('));
 const drawn=[];
 const ctx={fillText:(value,x,y)=>drawn.push({value:String(value),x,y}),fillRect:()=>{}};
 const canvas={width:1240,height:1754,getContext:()=>ctx,toBlob:cb=>cb({synthetic:true})};
 const pdf=new Function('calcOrder','onlineRequestedPaymentLabel','mbWayInstructionsForOrderV1800','db','euro','createCatalogPrintCanvas','drawArtEssenciaHeader','wrapCanvasText','directOrderLineInstructionsV19158','productionOrderPersonalizationV12653','jpegBlobsToPDF',source+';return customerOrderPdf;')(()=>({total:14.85,discountTotal:1.65}),()=>'',()=>'',fixtureDb,n=>Number(n).toFixed(2)+' EUR',()=>canvas,async()=>{},(_,value)=>[value],()=>[],()=>[],(pages,w,h)=>({pages,w,h}));
 const order={id:'SYNTH-PRICES',paid:0,campaignPromo:{code:'SYNTHETIC'},items:[{name:'Produto A',code:'SYNTH',qty:2,price:5.25,cost:3.71},{name:'Produto B',qty:1,price:6,cost:2.81}]};
 const before=JSON.stringify(order);
 await pdf(order);
 const row=label=>{const y=drawn.find(x=>x.value===label).y;return drawn.filter(x=>x.y===y).map(x=>x.value)};
 assert.deepEqual(row('Produto'),['Produto','Qtd.','Preço unitário','Total']);
 assert.deepEqual(row('Produto A'),['Produto A','2','5.25 EUR','10.50 EUR']);
 assert.deepEqual(row('Produto B'),['Produto B','1','6.00 EUR','6.00 EUR']);
 assert.ok(drawn.some(x=>x.value==='−1.65 EUR'));
 assert.ok(drawn.some(x=>x.value==='14.85 EUR'));
 assert.ok(!drawn.some(x=>/3.71|2.81/.test(x.value)));
 assert.equal(JSON.stringify(order),before);
});
