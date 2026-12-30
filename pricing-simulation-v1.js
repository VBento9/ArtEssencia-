/* Simulação por unidade e por lote, sem alterar a ficha guardada.
   Entrada e saída em euros e percentagem. Internamente, preservar todas as
   casas do custo da ficha até calcular a margem e os resultados do lote. */
(function(root){
 'use strict';
 // Manter a resolução de um cêntimo também na conversão final para euros.
 const limit=Math.floor(Number.MAX_SAFE_INTEGER/2);
 function hundredths(raw){
  if(typeof raw!=='string'&&typeof raw!=='number')return null;
  const m=/^(\d+)(?:[,.](\d{1,2}))?$/.exec(String(raw).trim());
  if(!m)return null;
  const n=Number(m[1]+(m[2]||'').padEnd(2,'0'));
  return Number.isSafeInteger(n)&&n<=limit?n:null;
 }
 function units(raw){
  if(typeof raw!=='string'&&typeof raw!=='number')return null;
  const text=String(raw).trim(),q=Number(text);
  return /^\d+$/.test(text)&&q>=1&&q<=9999?q:null;
 }
 // Trabalhar com a precisão decimal de review.cost. Assim, 4,80 / 0,60
 // dá exatamente 8,00 e 4,800001 não passa indevidamente pela mesma meta.
 function scale(cost){
  const [base,exp=0]=String(cost).split('e');
  const [whole,fraction='']=base.split('.');
  const places=fraction.length-Number(exp),digits=Math.max(2,places);
  const cent=10n**BigInt(digits-2);
  const value=BigInt(whole+fraction)*10n**BigInt(digits-places);
  const euros=n=>Number(n.toString()+'e-'+digits);
  return {value,cent,euros};
 }
 const ceil=(n,d)=>(n+d-1n)/d;
 function simulate(review,inputs){
  const errors={};
  const r={ok:false,errors,price:null,cost:null,target:null,quantity:null,suggested:null,minimum:null,
   unitProfit:null,margin:null,revenue:null,totalCost:null,profit:null,difference:null,health:'incomplete'};
  const cost=review?.cost;
  if(!Number.isFinite(cost)||cost<=0||cost*100>limit){
   errors.cost='Confirma o custo completo da unidade antes de simular.';
   return r;
  }
  const {value,cent,euros}=scale(cost);
  r.cost=cost;
  r.minimum=Number(ceil(value,cent))/100;
  const price=hundredths(inputs?.price),target=hundredths(inputs?.target),quantity=units(inputs?.quantity);
  const step=typeof inputs?.step==='number'?hundredths(inputs.step):null;
  if(!price)errors.price='Indica um preço positivo com até duas casas decimais.';
  else r.price=price/100;
  if(target===null||target>9500)errors.target='Indica uma margem de 0 a 95% com até duas casas decimais.';
  else r.target=target/100;
  if(!quantity)errors.quantity='Indica uma quantidade inteira entre 1 e 9 999.';
  else r.quantity=quantity;
  if(!step)errors.step='Confirma o arredondamento do preço na Precificação.';
  if(errors.target||errors.step)return r;
  // Mesma regra de pricingSalePriceV1744. A margem incide sobre a venda.
  const keep=BigInt(10000-target),increment=BigInt(step);
  const proposed=ceil(value*10000n,cent*keep*increment)*increment;
  if(proposed>limit){
   errors.target='O preço para esta margem é demasiado elevado.';
   return r;
  }
  r.suggested=Number(proposed)/100;
  if(errors.price||errors.quantity)return r;
  const count=BigInt(quantity),selling=BigInt(price)*cent;
  const current=hundredths(review.price);
  if(price*quantity>limit||value*count>BigInt(limit)*cent||(current&&current*quantity>limit)){
   errors.quantity='O valor do lote é demasiado elevado. Reduz a quantidade.';
   return r;
  }
  const unitProfit=euros(selling-value),margin=Number((selling-value)*100n)/Number(selling);
  if(!Number.isFinite(margin)||margin>=100){
   errors.price='Confirma o preço em relação ao custo da unidade.';
   return r;
  }
  return {...r,ok:true,unitProfit,margin,revenue:price*quantity/100,totalCost:euros(value*count),
   profit:euros((selling-value)*count),difference:current?(price-current)*quantity/100:null,
   health:selling<value?'loss':selling*keep<value*10000n?'warn':'good'};
 }
 const api=Object.freeze({simulate});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.aePricingSimulationV1=api;
})(typeof window==='undefined'?globalThis:window);
