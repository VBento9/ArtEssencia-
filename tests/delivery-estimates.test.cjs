const assert=require('node:assert/strict');
process.env.ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED='true';process.env.ARTESSENCIA_DELIVERY_ORIGIN='[-7.6,40.1]';process.env.ORS_API_KEY='fixture';
const handler=require('../api/delivery-estimates.js');
let owner=true,roadCalls=0,features=[{properties:{name:'Belmonte',county:'Belmonte',region:'Castelo Branco',gid:'belmonte',country_a:'PRT',layer:'locality'},geometry:{coordinates:[-7.35,40.35]}}];
global.fetch=async(url,options)=>{if(String(url).includes('supabase.co'))return {ok:true,json:async()=>owner};if(String(url).includes('/pelias/'))return {ok:true,json:async()=>({features})};roadCalls++;const body=JSON.parse(options.body);assert.deepEqual(body.radiuses,[30,250,30]);assert.deepEqual(body.coordinates[0],body.coordinates[2]);return {ok:true,json:async()=>({routes:[{segments:[{distance:10000,duration:900},{distance:11000,duration:950}]}]})}};
const pricing={fixedFeeCents:100,consumptionWhPerKm:163,electricityCentsPerKwh:20,chargingPermille:1100,wearCentsPerKm:10,hourlyCents:600,serviceSeconds:180,roundingStepCents:1,maxRoundTripMetres:1000000,maxFeeCents:100000,routeShareCount:3};
async function call(body,headers={}){const res={setHeader(){},status(n){this.statusCode=n;return this},json(d){this.data=d;return this}};await handler({method:'POST',headers:{authorization:'Bearer '+'a'.repeat(30),'content-type':'application/json',...headers},body:{locality:'Belmonte',pricing,...body}},res);return res}
(async()=>{let r=await call({action:'search'});assert.equal(r.statusCode,200);assert.equal(r.data.candidates[0].id,'belmonte');assert(!JSON.stringify(r.data).includes('coordinates'));assert.equal(roadCalls,0);
r=await call({candidateId:'belmonte',municipality:'Belmonte',district:'Castelo Branco'});assert.equal(r.statusCode,200);assert.equal(r.data.roundTripMetres,21000);assert.equal(roadCalls,1);assert.equal(r.data.notForCheckout,true);
r=await call({candidateId:'belmonte',municipality:'Belmonte',district:'Castelo Branco'});assert.equal(roadCalls,1);
r=await call({candidateId:'fake'});assert.equal(r.statusCode,422);assert.equal(roadCalls,1);
r=await call({district:23});assert.equal(r.statusCode,400);
r=await call({}, {origin:'https://attacker.test'});assert.equal(r.statusCode,403);
owner=false;r=await call({action:'search'});assert.equal(r.statusCode,403);owner=true;
r=await call({locality:'Castelejo'});assert.equal(r.data.fee_cents,100);assert.equal(roadCalls,1);
console.log('PASS owner endpoint: search without routing/coordinates, return journey, cached route, forged choice rejected, strict inputs, origin, owner authorization, fixed Castelejo');})().catch(e=>{console.error(e);process.exitCode=1});
