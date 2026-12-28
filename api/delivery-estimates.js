'use strict';
// Owner-only planning estimates. Never authorizes a zone, signs a quote or writes data.
const {createMapsClient}=require('../lib/heigit-maps.cjs');
const {configuration,travelFee}=require('../lib/delivery-distance.cjs');
const {createHash}=require('node:crypto');
const PUB='sb_publishable_bBAzr698eotgn-QCq0kKWQ_szVceK5x';
const CLOUD='https://ihtsonqnnlrxvorfrarl.supabase.co';
const routes=new Map(),buckets=new Map();let minute=0,total=0,inflight=0;
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Origin');
 if(process.env.VERCEL_ENV==='preview'||process.env.ARTESSENCIA_DELIVERY_ESTIMATES_ENABLED!=='true')return res.status(404).json({ok:false,error:'unavailable'});
 const origin=req.headers?.origin;
 if(origin){try{const u=new URL(origin);if(u.protocol!=='https:'||u.host!==req.headers?.host)return res.status(403).json({ok:false,error:'origin_denied'})}catch{return res.status(403).json({ok:false,error:'origin_denied'})}}
 if(origin)res.setHeader('Access-Control-Allow-Origin',origin);
 if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');return res.status(204).end()}
 if(req.method!=='POST')return res.status(405).json({ok:false,error:'method_not_allowed'});
 const auth=req.headers?.authorization;
 if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9_.-]{20,4096}$/.test(auth))return res.status(401).json({ok:false,error:'owner_session_required'});
 if(!String(req.headers?.['content-type']||'').startsWith('application/json'))return res.status(415).json({ok:false,error:'json_required'});
 let body=req.body;try{if(typeof body==='string'){if(Buffer.byteLength(body)>4096)return res.status(413).json({ok:false,error:'invalid_request'});body=JSON.parse(body)}}catch{return res.status(400).json({ok:false,error:'invalid_request'})}
 if(!body||Array.isArray(body)||JSON.stringify(body).length>4096||typeof body.locality!=='string'||body.locality.trim().length<2||body.locality.length>100)return res.status(400).json({ok:false,error:'invalid_request'});
 const m=Math.floor(Date.now()/60000);if(m!==minute){minute=m;total=0;buckets.clear()}
 const id=createHash('sha256').update(auth).digest('hex'),n=buckets.get(id)||0;
 if(n>=20||total>=100||inflight>=3)return res.status(429).json({ok:false,error:'try_again_later'});buckets.set(id,n+1);total++;inflight++;
 try{
  // Existing owner check runs on Supabase with the caller's verified JWT. No service_role key.
  const owner=await fetch(CLOUD+'/rest/v1/rpc/artessencia_is_owner_v1',{method:'POST',headers:{apikey:PUB,Authorization:auth,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!owner.ok||(await owner.json())!==true)return res.status(403).json({ok:false,error:'owner_required'});
  const privateOrigin=JSON.parse(process.env.ARTESSENCIA_DELIVERY_ORIGIN||'null');
  // Reservar tempo para responder dentro dos 60 s da função, mesmo após os
  // 8 s de validação da conta. A pesquisa e as tentativas partilham este prazo.
  const mapsOptions={apiKey:process.env.ORS_API_KEY,signal:AbortSignal.timeout(45000)};
  // Owner may simulate unsaved numeric costs, never inject the private origin, revision or a route.
  const fields=['fixedFeeCents','consumptionWhPerKm','electricityCentsPerKwh','chargingPermille','wearCentsPerKm','hourlyCents','serviceSeconds','roundingStepCents','maxRoundTripMetres','maxFeeCents','routeShareCount'];
  const input=Object.fromEntries(fields.map(k=>[k,body.pricing?.[k]]));
  let c;try{c=configuration({...input,enabled:true,revision:'planning-only',origin:privateOrigin})}catch{return res.status(400).json({ok:false,error:'invalid_pricing'})}
  if(['district','municipality','candidateId'].some(k=>body[k]!==undefined&&(typeof body[k]!=='string'||body[k].length>(k==='candidateId'?500:100))))return res.status(400).json({ok:false,error:'invalid_request'});
  const candidateId=body.candidateId||'';
  const district=typeof body.district==='string'?body.district.trim():'';
  const municipality=typeof body.municipality==='string'?body.municipality.trim():'';
  if(district.length>100||municipality.length>100)return res.status(400).json({ok:false,error:'invalid_request'});
  const locality=body.locality.trim(),base={ok:true,notForCheckout:true,currency:'EUR',locality,routeShareCount:c.routeShareCount};
  if(body.action==='search'){const maps=createMapsClient(mapsOptions);const candidates=(await maps.localityCandidates(locality,{district,municipality})).map(({coordinates,...c})=>c);return res.status(200).json({...base,candidates});}
  const fixedQuote=()=>{
   if(c.fixedFeeCents>c.maxFeeCents)return res.status(422).json({ok:false,error:'estimate_limit_exceeded'});
   return res.status(200).json({...base,fee_cents:c.fixedFeeCents,referencePrecision:'fixed_locality',referenceLabel:'Tarifa fixa do Castelejo'});
  };
  if(locality.toLocaleLowerCase('pt-PT')===c.fixedLocality&&!candidateId&&!district&&!municipality)return fixedQuote();
  const cacheKey=createHash('sha256').update(JSON.stringify([privateOrigin,locality.toLocaleLowerCase('pt-PT'),district.toLocaleLowerCase('pt-PT'),municipality.toLocaleLowerCase('pt-PT'),candidateId])).digest('hex');
  let entry=routes.get(cacheKey);
  if(!entry||Date.now()-entry.created>12*3600000){
   const maps=createMapsClient(mapsOptions);
   const reference=await maps.referenceLocality(locality,{district,municipality,candidateId});
   // O código do concelho vem dos limites administrativos verificados no servidor.
   // Só Castelejo no Fundão (0504) beneficia da tarifa fixa após a escolha.
   if(reference.locality.toLocaleLowerCase('pt-PT')===c.fixedLocality&&reference.municipalityCode==='0504')return fixedQuote();
   const route=await maps.roundTrip(privateOrigin,reference.coordinates,{planningReference:true});
   entry={created:Date.now(),reference,route};if(routes.size>=100)routes.clear();routes.set(cacheKey,entry);
  }
  let price;try{price=travelFee({...c,enabled:true},entry.route)}catch{return res.status(422).json({ok:false,error:'estimate_limit_exceeded'})}
  return res.status(200).json({...base,fee_cents:price.feeCents,roundTripMetres:price.roundTripMetres,drivingSeconds:price.drivingSeconds,referencePrecision:'locality',referenceLabel:'Ponto de referência da localidade: '+entry.reference.label,municipality:entry.reference.municipality,district:entry.reference.district,candidateId:entry.reference.id,routeCheckedAt:new Date(entry.created).toISOString()});
 }catch(e){const unresolved=e?.code==='reference_locality_unresolved';return res.status(unresolved?422:503).json({ok:false,error:unresolved?'reference_unresolved':'estimate_unavailable',...(unresolved?{candidates:e.candidates||[]}:{})})}
 finally{inflight--}
};
