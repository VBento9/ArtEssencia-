'use strict';
// Estimativas internas de entrega por localidade.
const fail=message=>{throw new Error(message)};
const text=value=>typeof value==='string'?value.normalize('NFKC').trim().replace(/\s+/gu,' '):'';
function integer(value,name,max=1e9){
 if(!Number.isSafeInteger(value)||value<0||value>max)fail('Invalid '+name);
 return BigInt(value);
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
module.exports={configuration,travelFee};
