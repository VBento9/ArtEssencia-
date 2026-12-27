'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {configuration,travelFee}=require('../lib/delivery-distance.cjs');
const {administration}=require('../lib/planning-administration.cjs');
const {createMapsClient}=require('../lib/heigit-maps.cjs');
const handler=require('../api/delivery-estimates.js');
const pricing={fixedFeeCents:100,consumptionWhPerKm:163,electricityCentsPerKwh:20,chargingPermille:1100,wearCentsPerKm:5,hourlyCents:1000,serviceSeconds:300,roundingStepCents:50,maxRoundTripMetres:500000,maxFeeCents:100000,routeShareCount:1};
const config={...pricing,enabled:true,revision:'test-only',origin:[-7.5,40.1]};
test('geographic data loads and reviewed Fundão points retain administrative boundaries',()=>{
 const points=require('../data/planning-municipal-references.json').planningPoints;
 assert.ok(Object.keys(points).length>=2);
 for(const p of Object.values(points)){const a=administration(p.coordinates);assert.equal(a?.municipality,'Fundão');assert.equal(a?.district,'Castelo Branco');}
 assert.equal(administration([0,0]),null);
});
test('existing deterministic pricing and maximum limits',()=>{
 const route={outboundMetres:5000,returnMetres:5000,outboundSeconds:600,returnSeconds:600};
 assert.equal(configuration(config).fixedFeeCents,100);
 const fee=travelFee(config,route);
 assert.equal(fee.roundTripMetres,10000);assert.equal(fee.drivingSeconds,1200);assert.equal(fee.feeCents,550);
 assert.throws(()=>travelFee({...config,maxRoundTripMetres:5000},route),/exceeds/);
});
test('routing uses mocked HeiGIT and never calls old shop',async()=>{
 const calls=[];const maps=createMapsClient({apiKey:'synthetic',fetchImpl:async(url,opts)=>{calls.push({url:String(url),body:JSON.parse(opts.body)});return {ok:true,json:async()=>({routes:[{segments:[{distance:5000,duration:600},{distance:5000,duration:600}]}]})};}});
 const route=await maps.roundTrip([-7.5,40.1],[-7.4,40.2],{planningReference:true});
 assert.equal(route.outboundMetres,5000);assert.equal(calls.length,1);assert.match(calls[0].url,/^https:\/\/api\.heigit\.org\//);assert.deepEqual(calls[0].body.radiuses,[30,250,30]);
 assert.doesNotMatch(fs.readFileSync(require.resolve('../api/delivery-estimates.js'),'utf8'),/artessencia-loja|loja\.artessenciatlier/);
});
function response(){return {code:0,data:null,setHeader(){},status(n){this.code=n;return this;},json(x){this.data=x;return this;},end(){return this;}};}
test('disabled service, denied origin and denied owner; fixed Castelejo tariff via mocked owner',async()=>{
 const saved={enabled:process.env.ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED,origin:process.env.ARTESSENCIA_DELIVERY_ORIGIN,fetch:global.fetch};
 const req={method:'POST',headers:{host:'art-essencia.vercel.app',origin:'https://art-essencia.vercel.app',authorization:'Bearer synthetic-token-only-for-test','content-type':'application/json'},body:{locality:'Castelejo',pricing}};
 let calls=0;
 try{
  delete process.env.ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED;let res=response();await handler(req,res);assert.equal(res.code,404);
  process.env.ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED='true';
  process.env.ARTESSENCIA_DELIVERY_ORIGIN=JSON.stringify(config.origin);
  global.fetch=async()=>{calls++;return {ok:true,json:async()=>false};};
  res=response();await handler({...req,headers:{...req.headers,origin:'https://example.invalid'}},res);assert.equal(res.code,403);assert.equal(calls,0);
  res=response();await handler(req,res);assert.equal(res.code,403);assert.equal(calls,1);
  global.fetch=async(url)=>{calls++;assert.match(String(url),/\/rpc\/artessencia_is_owner_v1$/);return {ok:true,json:async()=>true};};
  res=response();await handler(req,res);assert.equal(res.code,200);assert.equal(res.data.fee_cents,100);assert.equal(res.data.notForCheckout,true);assert.equal(calls,2);
 }finally{global.fetch=saved.fetch;for(const [k,v] of [['ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED',saved.enabled],['ARTESSENCIA_DELIVERY_ORIGIN',saved.origin]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});

test('a pré-visualização bloqueia estimativas antes de qualquer pedido externo mesmo com ativação configurada',async()=>{
 const vars=['VERCEL_ENV','ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED'];
 const saved=vars.map(k=>process.env[k]), prior=global.fetch;
 let calls=0;
 try{
  process.env.VERCEL_ENV='preview';
  process.env.ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED='true';
  global.fetch=async()=>{calls++;throw Error('Rede desativada')};
  const res=response();
  await handler({method:'POST',headers:{authorization:'Bearer synthetic-token-only-for-test','content-type':'application/json'},body:{locality:'Localidade fictícia',pricing}},res);
  assert.equal(res.code,404);
  assert.equal(calls,0);
 }finally{
  global.fetch=prior;
  vars.forEach((key,i)=>{if(saved[i]===undefined)delete process.env[key];else process.env[key]=saved[i]});
 }
});
