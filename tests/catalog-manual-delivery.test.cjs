'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const inbox=fs.readFileSync('catalog-contact-inbox-v1.js','utf8');
const calc=vm.runInNewContext(html.slice(html.indexOf('function calcOrder('),html.indexOf('function saleProductFilterOptionsV1754('))+';calcOrder');
const estimate=vm.runInNewContext(inbox.slice(inbox.indexOf('function manualDeliveryEstimateV1('),inbox.indexOf('function reviewOrder('))+';manualDeliveryEstimateV1');
const pricing={consumptionWhPerKm:163,electricityCentsPerKwh:20,chargingPermille:1100,wearCentsPerKm:10,hourlyCents:800,serviceSeconds:300,roundingStepCents:1,maxRoundTripMetres:100000,maxFeeCents:10000};
test('manual calculation and shared route',()=>{
 for(const shares of [1,2,3]){
  const expected=(10*.163*.20*1.1+10*.10+15/60*8)/shares+5/60*8;
  const r=estimate(pricing,10,15,shares);
  assert.equal(r.estimatedCost,Math.round(expected*100)/100);
  assert.equal(r.suggestedFee,Math.ceil(expected*100)/100);
 }
 assert.throws(()=>estimate(pricing,101,15,1));
 assert.throws(()=>estimate(pricing,10,15,0));
 assert.throws(()=>estimate(null,10,15,1));
});
test('delivery revenue and cost counted once, including free delivery',()=>{
 const o={source:'catalog_contact',deliveryMethod:'local_delivery',items:[{qty:2,price:15,cost:6}],fulfillmentFee:4,deliveryFee:4,deliveryEstimatedCost:2.5};
 const r=calc(o);assert.equal(r.total,34);assert.equal(r.cost,14.5);assert.equal(r.profit,19.5);assert.equal(r.qty,2);assert.equal(r.deliveryProfit,1.5);
 const free=calc({...o,fulfillmentFee:0,deliveryFee:0});assert.equal(free.total,30);assert.equal(free.profit,15.5);
 const unknown=calc({...o,deliveryEstimatedCost:null});assert.equal(unknown.deliveryCostKnown,false);assert.equal(unknown.deliveryProfit,null);
});
test('legacy orders and old online orders remain unchanged',()=>{
 const items=[{qty:2,price:15,cost:6}];
 assert.equal(calc({source:'catalog_contact',items}).total,30);
 assert.equal(calc({source:'catalog_contact',items,deliveryMethod:'pickup',fulfillmentFee:0}).total,30);
 assert.equal(calc({source:'online_store',items,subtotal:30,total:34,fulfillmentFee:4}).total,34);
});
