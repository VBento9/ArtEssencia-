'use strict';
// Server-only adapter. Never returns/logs the API key, raw URL or upstream body.
const BASE='https://api.heigit.org';
const municipalReferences=require('../data/planning-municipal-references.json');
const {administration}=require('./planning-administration.cjs');
class MapsError extends Error {constructor(code){super(code);this.code=code;}}
const norm=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'').trim().toLowerCase().replace(/\s+/g,' ');
function coordinates(p){
 if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>90)throw new MapsError('invalid_coordinates');
 return p;
}
function createMapsClient({apiKey,fetchImpl=fetch,timeoutMs=12000}={}){
 if(typeof apiKey!=='string'||!apiKey.trim())throw new MapsError('maps_key_missing');
 async function request(path,{body,params,retryTemporary=false}={}){
  const url=new URL(path,BASE);if(params)for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  const attempts=retryTemporary?2:1;
  for(let attempt=0;attempt<attempts;attempt++){
   let response;
   try{response=await fetchImpl(url,{method:body?'POST':'GET',headers:{Authorization:apiKey.trim(),Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(body?Math.max(timeoutMs,30000):timeoutMs),redirect:'error'});}
   catch(e){
    const error=new MapsError('maps_connection_unavailable');
    const code=typeof e?.cause?.code==='string'?e.cause.code:typeof e?.code==='string'?e.code:e?.name;
    error.connectionReason=['UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','TimeoutError','AbortError'].includes(code)?code:'network_error';
    if(attempt+1<attempts)continue;
    throw error;
   }
   if(!response.ok){
    if([401,403].includes(response.status))throw new MapsError('maps_key_or_quota_denied');
    if(response.status===429)throw new MapsError('maps_rate_limited');
    if(attempt+1<attempts&&[500,502,503,504].includes(response.status))continue;
    const failure=new MapsError('maps_request_failed');failure.upstreamStatus=response.status;throw failure;
   }
   try{return await response.json()}catch{throw new MapsError('maps_invalid_response')}
  }
 }
 async function search(params){
  const d=await request('/pelias/v1/search',{params:{...params,'boundary.country':'PRT',size:params.size||3}});
  if(!Array.isArray(d.features))throw new MapsError('maps_invalid_response');
  return d.features;
 }
 async function diagnosticLocality(locality){
  const features=await search({text:locality+', Fundão, Portugal',layers:'locality,localadmin'});
  // Public diagnostic window around the Fundão area, not a delivery-area boundary.
  const found=features.filter(f=>norm(f.properties?.name)===norm(locality)&&f.properties?.country_a==='PRT'&&
    ['locality','localadmin','neighbourhood'].includes(f.properties?.layer)&&norm(f.properties?.region)==='castelo branco'&&
    Array.isArray(f.geometry?.coordinates)&&f.geometry.coordinates[0]>=-7.65&&f.geometry.coordinates[0]<=-7.45&&
    f.geometry.coordinates[1]>=40.08&&f.geometry.coordinates[1]<=40.20);
  if(found.length!==1){const error=new MapsError('diagnostic_locality_unresolved');error.diagnosticCandidates=features.map(f=>({name:f.properties?.name,layer:f.properties?.layer,country:f.properties?.country_a,county:f.properties?.county,localadmin:f.properties?.localadmin,region:f.properties?.region,coordinates:f.geometry?.coordinates}));throw error;}
  return coordinates(found[0].geometry?.coordinates);
 }
 async function localityCandidates(locality,{district='',municipality=''}={}){
  if(typeof locality!=='string'||locality.trim().length<2||locality.length>100)throw new MapsError('invalid_locality');
  const features=await search({text:[locality.trim(),municipality,district,'Portugal'].filter(Boolean).filter((v,i,a)=>a.findIndex(x=>norm(x)===norm(v))===i).join(', '),layers:'locality,localadmin,neighbourhood',size:40});
  const found=features.filter(f=>{
   const p=f.properties||{},c=f.geometry?.coordinates;
   return norm(p.name)===norm(locality)&&p.country_a==='PRT'&&
    ['locality','localadmin','neighbourhood'].includes(p.layer)&&
    Array.isArray(c)&&c.length===2&&c.every(Number.isFinite)&&c[0]>=-9.6&&c[0]<=-6.1&&c[1]>=36.8&&c[1]<=42.2;
  }).map(f=>{const admin=administration(f.geometry.coordinates);if(!admin)return null;return {id:String(f.properties.gid||[f.properties.name,admin.district,admin.municipality,...f.geometry.coordinates].join('|')),
   locality:f.properties.name,...admin,parish:f.properties.localadmin||'',coordinates:coordinates(f.geometry.coordinates)};}).filter(c=>c&&(!district||norm(c.district)===norm(district))&&(!municipality||norm(c.municipality)===norm(municipality)));
  const reviewed=municipalReferences.planningPoints?.[norm(locality)];
  if(reviewed&&(!district||norm(district)==='castelo branco')&&(!municipality||norm(municipality)==='fundao'))found.unshift({id:'reviewed-osm:'+reviewed.osmNode,locality:reviewed.name,district:'Castelo Branco',municipality:'Fundão',coordinates:coordinates(reviewed.coordinates)});
  return found.filter((f,i)=>found.findIndex(g=>norm(g.locality)===norm(f.locality)&&norm(g.district)===norm(f.district)&&norm(g.municipality)===norm(f.municipality)&&g.coordinates.every((v,n)=>v===f.coordinates[n]))===i);
 }
 async function referenceLocality(locality,{district='',municipality='',candidateId=''}={}){
  let candidates=await localityCandidates(locality,candidateId?{}:{district,municipality});
  const matches=c=>(!candidateId||c.id===candidateId)&&(!district||norm(c.district)===norm(district))&&(!municipality||norm(c.municipality)===norm(municipality));
  let selected=candidates.filter(matches);
  if(candidateId&&!selected.length&&(district||municipality)){candidates=await localityCandidates(locality,{district,municipality});selected=candidates.filter(matches);}
  if(selected.length!==1){const e=new MapsError('reference_locality_unresolved');e.candidates=candidates.map(({coordinates,...c})=>c);throw e;}
  const chosen=selected[0];
  return {...chosen,label:chosen.locality,precision:'locality',referenceSource:'national_planning_search'};
 }
 async function roundTrip(origin,destination,{planningReference=false}={}){
  coordinates(origin);coordinates(destination);
  // Wider destination snapping is permitted only for indicative settlement planning.
  // Exact-house checkout remains at the original strict 30 m on all three waypoints.
  const radius=planningReference?250:30;
  const d=await request('/openrouteservice/v2/directions/driving-car/json',{body:{coordinates:[origin,destination,origin],instructions:true,geometry:false,radiuses:[30,radius,30],units:'m'},retryTemporary:planningReference});
  const legs=d.routes?.[0]?.segments;
  if(!Array.isArray(legs)||legs.length!==2||legs.some(x=>!Number.isFinite(x.distance)||!Number.isFinite(x.duration)||x.distance<0||x.duration<0))throw new MapsError('maps_invalid_route');
  if(legs.every(x=>x.distance===0))throw new MapsError('maps_zero_route');
  return {provider:'HeiGIT/openrouteservice',origin:[...origin],destination:[...destination],
   outboundMetres:Math.ceil(legs[0].distance),returnMetres:Math.ceil(legs[1].distance),
   outboundSeconds:Math.ceil(legs[0].duration),returnSeconds:Math.ceil(legs[1].duration)};
 }
 // An exact address match is deliberately stricter than a general place search.
 // If absent, checkout must ask for location resolution; no centre fallback.
 async function exactAddress(a){
  if(!a?.address?.trim()||!a?.locality?.trim()||!/^\d{4}-\d{3}$/.test(a.postalCode||''))throw new MapsError('complete_address_required');
  const parsed=a.address.match(/^(.*?)(?:,\s*|\s+)(?:n(?:\.|º|°|úmero)*\s*)?(\d+[a-z]?)\s*$/iu);
  const street=parsed?.[1],number=parsed?.[2];
  if(!number||!street)throw new MapsError('exact_address_unresolved');
  const features=await search({text:[a.address,a.postalCode,a.locality,'Portugal'].join(', '),layers:'address'});
  const found=features.filter(f=>f.properties?.layer==='address'&&f.properties?.country_a==='PRT'&&
   norm(f.properties?.locality)===norm(a.locality)&&f.properties?.postalcode===a.postalCode&&
   norm(f.properties?.housenumber)===norm(number)&&norm(f.properties?.street)===norm(street)&&f.properties?.match_type==='exact'&&
   Number(f.properties?.confidence)>=0.9);
  if(found.length!==1){
   const error=new MapsError('exact_address_unresolved');
   // Fixed protected diagnostic may inspect reasons, never raw private place data.
   error.evidence={candidateCount:features.length,candidates:features.map(f=>({
    addressLayer:f.properties?.layer==='address',countryMatches:f.properties?.country_a==='PRT',
    localityMatches:norm(f.properties?.locality)===norm(a.locality),postalMatches:f.properties?.postalcode===a.postalCode,
    houseNumberMatches:norm(f.properties?.housenumber)===norm(number),streetMatches:norm(f.properties?.street)===norm(street),
    exactMatch:f.properties?.match_type==='exact',confidenceSufficient:Number(f.properties?.confidence)>=0.9
   }))};throw error;
  }
  return {precision:'address',ambiguous:false,requestedAddress:a.address.trim().replace(/\s+/g,' '),
   locality:a.locality,postalCode:a.postalCode,coordinates:coordinates(found[0].geometry?.coordinates)};
 }
 return {diagnosticLocality,localityCandidates,referenceLocality,roundTrip,exactAddress};
}
module.exports={MapsError,createMapsClient};
