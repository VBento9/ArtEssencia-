import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCatalogReceipt} from '../supabase/functions/_shared/catalog-order-receipt.mjs';
import {buildCatalogConfirmation} from '../supabase/functions/_shared/catalog-order-confirmation.mjs';
import {processCatalogReceipt,sendCatalogReceipt} from '../supabase/functions/_shared/catalog-receipt-worker.mjs';

const id='12345678-1234-4234-8234-123456789abc';
const request=()=>({request_id:id,email:'TEST@example.invalid',customer_name:'Cliente <teste>',products:['A — Vela','B — Sabonete'],personalization:{source:'catalog',request_kind:'catalog_contact',intent:'order',privacy_consent:true,capacity_mode:'completion_v1',catalogCapacityV1:{estimatedDate:'2026-12-20',quote:false},requested_order:{version:2,items:[{product_ref:'A',quantity:2,price_mode:'fixed',unit_price:5.5,colors:['Branco'],fragrance:'Lavanda'},{product_ref:'B',quantity:1,price_mode:'fixed',unit_price:4}]}}});
const confirmation=()=>({request:{...request(),status:'converted',personalization:{...request().personalization,linked_order_id:'AS-2026-9999'}},order:{id:'AS-2026-9999',sourceCatalogRequestId:id,email:'test@example.invalid',status:'Confirmada',items:[{name:'Vela',qty:2,price:5.5,color:'Branco',fragrance:'Lavanda'},{name:'Sabonete',qty:1,price:4}],discountTotal:3,total:12,delivery:'2026-12-21',payment:'MB Way',notes:'NOTA INTERNA'}});
test('receipt includes validated values and production date',()=>{const r=buildCatalogReceipt(request());assert.equal(r.to,'test@example.invalid');assert.match(r.text,/15,00/);assert.match(r.text,/Lavanda/);assert.match(r.text,/Branco/);assert.match(r.text,/20\/12\/2026/);assert.match(r.text,/A aguardar confirmação/);assert.ok(r.text.endsWith('ArtEssencia — Ateliê Artesanal'));assert.ok(!r.text.includes('Com carinho'));});
test('quote is not shown as a zero-price item',()=>{const x=request();x.personalization.requested_order.items[1].price_mode='quote';x.personalization.requested_order.items[1].unit_price=null;const r=buildCatalogReceipt(x);assert.match(r.text,/Preço sob consulta/);assert.match(r.text,/Total final a confirmar/);});
test('reserved discount',()=>{const x=request();x.personalization.catalogPromotion={state:'reserved',code:'TEST',subtotal:15,discount:3,total:12};assert.match(buildCatalogReceipt(x).text,/12,00/);});
test('invalid recipient and non-order rejected',()=>{assert.throws(()=>buildCatalogReceipt({...request(),email:''}));const x=request();x.personalization.intent='information';assert.throws(()=>buildCatalogReceipt(x));});
test('capacity quote and missing estimate',()=>{const x=request();x.personalization.catalogCapacityV1.quote=true;assert.match(buildCatalogReceipt(x).text,/Sob consulta/);delete x.personalization.catalogCapacityV1;assert.match(buildCatalogReceipt({...x,event_date:'2026-12-10'}).text,/Previsão de conclusão: A confirmar/);});
test('confirmation includes final terms, not internal notes',()=>{const r=buildCatalogConfirmation(confirmation());assert.match(r.text,/12,00/);assert.match(r.text,/21\/12\/2026/);assert.match(r.text,/MB Way/);assert.ok(!r.text.includes('NOTA INTERNA'));assert.ok(r.text.endsWith('ArtEssencia — Ateliê Artesanal'));});
test('confirmation rejects divergence',()=>{const x=confirmation();x.order.total=11;assert.throws(()=>buildCatalogConfirmation(x));x.order.total=12;x.order.email='other@example.invalid';assert.throws(()=>buildCatalogConfirmation(x));x.order.email='test@example.invalid';x.request.status='new';assert.throws(()=>buildCatalogConfirmation(x));});
test('resends have stable distinct keys',async()=>{const keys=[];for(const [kind,build,snapshot] of [['receipt',buildCatalogReceipt,request()],['confirmation',buildCatalogConfirmation,confirmation()]]){for(const send_no of [1,2,2,3]){const result=await processCatalogReceipt({request_id:id,kind,send_no,lease_token:'mock',snapshot},{build,authorize:async()=>true,send:async r=>{keys.push(r.idempotencyKey);return {ok:true,json:async()=>({id:'mock'})}},settle:async()=>true});assert.equal(result,'sent');}}assert.equal(keys[1],keys[2]);assert.equal(keys[5],keys[6]);assert.equal(new Set(keys).size,6);});
test('provider retry and permanent failure',async()=>{for(const [status,expected] of [[429,'retry'],[503,'retry'],[422,'review'],[401,'review']]){let settled;const result=await processCatalogReceipt({request_id:id,snapshot:request(),lease_token:'mock'},{build:buildCatalogReceipt,authorize:async()=>true,send:async()=>({ok:false,status,json:async()=>({})}),settle:async x=>{settled=x;return true}});assert.equal(result,expected);assert.equal(settled.p_outcome,expected);}});
test('timeout, invalid snapshot, missing provider id',async()=>{for(const [snapshot,send,expected] of [[request(),async()=>{throw Error('timeout')},'retry'],[{...request(),email:''},async()=>{throw Error('must not send')},'review'],[request(),async()=>({ok:true,json:async()=>({})}),'retry']]){assert.equal(await processCatalogReceipt({request_id:id,snapshot,lease_token:'mock'},{build:buildCatalogReceipt,authorize:async()=>true,send,settle:async()=>true}),expected);}});
test('transport escapes HTML and never calls real provider in tests',async()=>{let captured;await sendCatalogReceipt(buildCatalogReceipt(request()),{apiKey:'fake',from:'geral@example.invalid',replyTo:'geral@example.invalid'},async(url,options)=>{captured={url,options};return {ok:true}});assert.match(JSON.parse(captured.options.body).html,/&lt;teste&gt;/);assert.equal(captured.options.headers['Idempotency-Key'],'catalog-receipt/'+id);});

test('final authorization blocks transport',async()=>{let sent=0,settled;const job={request_id:id,snapshot:request(),lease_token:'mock'};const deps={build:buildCatalogReceipt,authorize:async()=>false,send:async()=>{sent++;},settle:async x=>{settled=x;return true}};assert.equal(await processCatalogReceipt(job,deps),'review');assert.equal(sent,0);assert.equal(settled.p_error,'send_no_longer_authorized');for(const authorize of [undefined,async()=>{throw Error('offline')}]){let rejected=false;try{await processCatalogReceipt(job,{...deps,authorize})}catch{rejected=true}assert.ok(rejected);assert.equal(sent,0);}});

function bags(){
 return {revision:4,standard:{name:'Embalagem habitual',description:''},
  items:[{id:'a',name:'Saco <kraft>',qty:2,price_cents:50},{id:'b',name:'Saco especial',qty:1,price_cents:150}],
  total_cents:250};
}
test('Os dois emails discriminam as opções e aplicam o desconto só aos artigos',async()=>{
 const x=request(),y=confirmation(),extras=bags();
 x.personalization.catalogPromotion={state:'reserved',code:'TEST',subtotal:15,discount:3,total:12};
 x.personalization.catalogExtrasV1=extras;y.order.catalogExtrasV1=extras;y.order.total=14.5;
 Object.assign(extras.items[0],{stock_ref:'RESERVADO',cost_cents:23,id:'identificador-privado'});
 for(const result of [buildCatalogReceipt(x),buildCatalogConfirmation(y)]){
  assert.match(result.text,/2 × Saco <kraft> · 0,50.*1,00/);
  assert.match(result.text,/1 × Saco especial · 1,50/);
  assert.match(result.text,/Total dos extras · 2,50/);
  assert.match(result.text,/Total (?:estimado da encomenda ·|confirmado:) 14,50/);
  assert.doesNotMatch(result.text,/RESERVADO|identificador-privado|0,23|cost_cents|stock_ref/);
  await sendCatalogReceipt(result,{apiKey:'fake',from:'no@example.invalid'},async(_,opts)=>{
   const html=JSON.parse(opts.body).html;
   assert.match(html,/Saco &lt;kraft&gt;/);
   assert.doesNotMatch(html,/RESERVADO|identificador-privado|0,23|<kraft>/);
   return {ok:true};
  });
 }
});
test('A apresentação incluída não altera o total e os preços sob consulta não inventam um total final',()=>{
 const x=request(),y=confirmation();
 x.personalization.catalogExtrasV1=y.order.catalogExtrasV1={...bags(),items:[],total_cents:0};
 for(const text of [buildCatalogReceipt(x).text,buildCatalogConfirmation(y).text]){
  assert.match(text,/Embalagem habitual · incluída no preço/);
  assert.doesNotMatch(text,/Total dos extras/);
 }
 x.personalization.requested_order.items[0].price_mode='quote';
 x.personalization.catalogExtrasV1=bags();
 const text=buildCatalogReceipt(x).text;
 assert.match(text,/Total dos extras · 2,50/);assert.match(text,/Total final a confirmar/);
 assert.doesNotMatch(text,/Total estimado da encomenda/);
});
test('Os emails rejeitam extras incoerentes ou repetidos e valores finais sem o suplemento',()=>{
 const x=request(),y=confirmation();
 for(const modify of [b=>b.total_cents++,b=>b.items[0].qty=0,b=>b.items[0].price_cents=10.4,
   b=>b.items[0].name={cost:10},b=>b.items[0].id=b.items[1].id,b=>b.revision=0]){
  const extras=bags();modify(extras);
  x.personalization.catalogExtrasV1=y.order.catalogExtrasV1=extras;
  assert.throws(()=>buildCatalogReceipt(x),/invalid_extra/);
  assert.throws(()=>buildCatalogConfirmation(y),/invalid_extra/);
 }
 y.order.catalogExtrasV1=bags();assert.throws(()=>buildCatalogConfirmation(y),/inconsistent_total/);
 x.personalization.catalogExtrasV1=bags();
 x.personalization.catalogPromotion={state:'reserved',code:'TEST',subtotal:17.5,discount:3,total:12};
 assert.throws(()=>buildCatalogReceipt(x),/invalid_promotion/);
});
