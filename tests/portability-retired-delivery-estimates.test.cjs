'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
test('retired endpoint returns 410 without external requests or provider imports',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../api/delivery-estimates.js'),'utf8');
 const context={module:{exports:{}},require(){throw Error('Unexpected dependency')},fetch(){throw Error('Unexpected network request')}};
 vm.runInNewContext(source,context);
 for(const method of ['GET','POST','OPTIONS']){
  let status,body;const headers={};
  const res={setHeader(k,v){headers[k]=v;return this},status(v){status=v;return this},json(v){body=v;return this}};
  context.module.exports({method},res);
  assert.equal(status,410);assert.equal(body.ok,false);assert.equal(body.error,'delivery_estimates_retired');assert.equal(headers['Cache-Control'],'no-store');
 }
});
test('retired simulator absent, operational delivery controls retained',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.doesNotMatch(html,/\/api\/delivery-estimates|deliveryEstimatesCardV1911|calculateDeliveryEstimateV1911|renderDeliveryEstimateRowsV1911/);
 for(const name of ['deliveryPricingCardV199','readDeliveryPricingV199','renderShopDeliverySettings','renderDeliveryOverview','setLocalEnabled','setLocalMin'])assert.ok(html.includes(name),name);
});
