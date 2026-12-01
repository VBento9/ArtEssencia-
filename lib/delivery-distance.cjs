'use strict';
// Private server-side pricing primitive. No client distances or fees are trusted.
// Checkout integration must enforce the signed quote again during server submission.
const {createHash, createHmac, timingSafeEqual}=require('node:crypto');
const fail=message=>{throw new Error(message)};
const text=value=>typeof value==='string'?value.normalize('NFKC').trim().replace(/\s+/gu,' '):'';
const key=value=>text(value).toLocaleLowerCase('pt-PT');
function integer(value,name,max=1e9){
 if(!Number.isSafeInteger(value)||value<0||value>max)fail('Invalid '+name);
 return BigInt(value);
}
function address(input){
 const result={address:text(input?.address),locality:text(input?.locality),postalCode:text(input?.postalCode)};
 if(!result.address||!result.locality||!/^\d{4}-\d{3}$/.test(result.postalCode))fail('Complete delivery address required');
 if(result.address.length>500||result.locality.length>150)fail('Invalid delivery address');
 return result;
}
function point(value){
 if(!Array.isArray(value)||value.length!==2||!value.every(Number.isFinite)||Math.abs(value[0])>180||Math.abs(value[1])>90)fail('Exact origin coordinates required');
 return value;
}
function configuration(config){
 if(config?.enabled!==true||!text(config.revision))fail('Distance pricing unavailable');
 point(config.origin);
 const result={revision:text(config.revision),origin:config.origin,fixedLocality:'castelejo',
  routeShareCount:Number(integer(config.routeShareCount??1,'expected deliveries per route',20)),
  fixedFeeCents:Number(integer(config.fixedFeeCents,'Castelejo base fee',100000)),
  consumptionWhPerKm:Number(integer(config.consumptionWhPerKm,'energy consumption',5000)),
  electricityCentsPerKwh:Number(integer(config.electricityCentsPerKwh,'electricity price',10000)),
  chargingPermille:Number(integer(config.chargingPermille,'charging factor',3000)),
  wearCentsPerKm:Number(integer(config.wearCentsPerKm,'wear cost',10000)),
  hourlyCents:Number(integer(config.hourlyCents,'hourly cost',100000)),
  serviceSeconds:Number(integer(config.serviceSeconds,'delivery stop duration',86400)),
  roundingStepCents:Number(integer(config.roundingStepCents,'rounding step',100)),
  maxRoundTripMetres:Number(integer(config.maxRoundTripMetres,'maximum route',1000000)),
  maxFeeCents:Number(integer(config.maxFeeCents,'maximum fee',1000000))};
 if(result.routeShareCount<1||result.chargingPermille<1000||!result.roundingStepCents||!result.maxRoundTripMetres||!result.maxFeeCents)fail('Incomplete distance pricing configuration');
 return result;
}
function quote(input,config,zone,verifiedAddress,route){
 const a=address(input),c=configuration(config);
 // zone comes from the authenticated server's current Cloud lookup, not the browser.
 if(zone?.globalDeliveryEnabled!==true||zone?.active!==true||zone?.postalConfirmed!==true||key(zone.locality)!==key(a.locality))fail('Delivery area unavailable');
 // Locality/postal/centre or street-only geocodes must never silently price a house.
 if(!verifiedAddress||!['address','entrance'].includes(verifiedAddress.precision)||
    verifiedAddress.ambiguous!==false||key(verifiedAddress.locality)!==key(a.locality)||
    text(verifiedAddress.postalCode)!==a.postalCode||
    text(verifiedAddress.requestedAddress)!==a.address)fail('Exact delivery location must be confirmed');
 point(verifiedAddress.coordinates);
 if(key(a.locality)===c.fixedLocality){
  if(c.fixedFeeCents>c.maxFeeCents)fail('Delivery fee exceeds configured limit');
  return {mode:'fixed',feeCents:c.fixedFeeCents,currency:'EUR',configuration:c,address:a};
 }
 if(!route||!text(route.provider)||JSON.stringify(route.origin)!==JSON.stringify(c.origin)||
    JSON.stringify(route.destination)!==JSON.stringify(verifiedAddress.coordinates))fail('Verified road route required');
 return {...travelFee(config,route),configuration:c,address:a};
}
function travelFee(config,route){
 const c=configuration(config);
 // Obtain two real road legs: the return may differ because of one-way streets.
 const metres=integer(route.outboundMetres,'outbound distance')+integer(route.returnMetres,'return distance');
 const seconds=integer(route.outboundSeconds,'outbound duration')+integer(route.returnSeconds,'return duration');
 if(metres<=0n||seconds<=0n)fail('Verified road route required');
 if(metres>BigInt(c.maxRoundTripMetres))fail('Delivery route exceeds configured limit');
 // All costs combined as exact rationals, rounded once at the end (no float drift).
 const energy=metres*BigInt(c.consumptionWhPerKm)*BigInt(c.electricityCentsPerKwh)*BigInt(c.chargingPermille);
 const wear=metres*BigInt(c.wearCentsPerKm);
 const share=BigInt(c.routeShareCount);
 const driving=seconds*BigInt(c.hourlyCents),stop=BigInt(c.serviceSeconds)*BigInt(c.hourlyCents);
 const denominator=9000000000n*share;
 const numerator=energy*9n+wear*9000000n+driving*2500000n+stop*2500000n*share;
 const step=BigInt(c.roundingStepCents);
 const fee=Number(((numerator+denominator*step-1n)/(denominator*step))*step);
 if(fee>c.maxFeeCents)fail('Delivery fee exceeds configured limit');
 return {mode:'distance',feeCents:fee,currency:'EUR',roundTripMetres:Number(metres),
  drivingSeconds:Number(seconds),serviceSeconds:c.serviceSeconds};
}

function secret(value){if(typeof value!=='string'||Buffer.byteLength(value)<32)fail('Server quote secret unavailable');return value;}
function fingerprint(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
const costFields=['fixedFeeCents','consumptionWhPerKm','electricityCentsPerKwh','chargingPermille','wearCentsPerKm','hourlyCents','serviceSeconds','roundingStepCents','maxRoundTripMetres','maxFeeCents'];
function pricingStamp(c){return costFields.map(k=>String(c[k])).concat(c.routeShareCount>1?[String(c.routeShareCount)]:[]).join(',');}
function binding(input,config){
 const a=address(input),c=configuration(config);
 const values=[a.address,a.locality,a.postalCode,c.revision,pricingStamp(c)];
 return createHash('sha256').update(values.map(v=>Buffer.byteLength(v,'utf8')+':'+v).join('')).digest('hex');
}
function signQuote(result,input,config,signingSecret,nowSeconds){
 secret(signingSecret);integer(nowSeconds,'quote timestamp',1e12);
 integer(result?.feeCents,'quoted fee',1000000);
 if(!['fixed','distance'].includes(result?.mode)||result.currency!=='EUR'||
    JSON.stringify(result.address)!==JSON.stringify(address(input))||
    JSON.stringify(result.configuration)!==JSON.stringify(configuration(config)))fail('Quote binding mismatch');
 const payload={v:2,feeCents:result.feeCents,currency:'EUR',mode:result.mode,
  revision:configuration(config).revision,
  roundTripMetres:result.roundTripMetres||0,drivingSeconds:result.drivingSeconds||0,
  binding:binding(input,config),issuedAt:nowSeconds,expiresAt:nowSeconds+300};
 const body=Buffer.from(JSON.stringify(payload)).toString('base64url');
 return body+'.'+createHmac('sha256',signingSecret).update(body).digest('base64url');
}
function verifyQuote(token,input,config,signingSecret,nowSeconds){
 secret(signingSecret);integer(nowSeconds,'quote timestamp',1e12);
 if(typeof token!=='string'||token.length>4096)fail('Invalid delivery quote');
 const pieces=token.split('.');if(pieces.length!==2)fail('Invalid delivery quote');
 const expected=createHmac('sha256',signingSecret).update(pieces[0]).digest();
 const actual=Buffer.from(pieces[1],'base64url');
 if(actual.length!==expected.length||!timingSafeEqual(actual,expected))fail('Invalid delivery quote');
 let payload;try{payload=JSON.parse(Buffer.from(pieces[0],'base64url').toString())}catch{fail('Invalid delivery quote')}
 integer(payload.feeCents,'quoted fee',1000000);
 if(payload.v!==2||payload.currency!=='EUR'||!['fixed','distance'].includes(payload.mode)||
    !Number.isSafeInteger(payload.issuedAt)||!Number.isSafeInteger(payload.expiresAt)||
    payload.expiresAt!==payload.issuedAt+300||payload.issuedAt>nowSeconds||payload.expiresAt<=nowSeconds||
    payload.binding!==binding(input,config))fail('Delivery quote expired or changed');
 return payload;
}
module.exports={address,configuration,travelFee,quote,signQuote,verifyQuote};
