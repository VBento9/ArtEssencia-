/* Resumo da Caixa diária. Não reconstruir movimentos a partir das encomendas.
   As quantias dos registos entram em euros e todos os cálculos usam cêntimos. */
(function(root){
 'use strict';
 const methods=Object.freeze(['Dinheiro','MB Way','Transferência','Cartão','Multibanco','Outro']);
 const text=v=>typeof v==='string'?v.normalize('NFC').trim():'';
 const clean=v=>text(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const lisbon=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Europe/Lisbon'});
 const methodNames=new Map(methods.map(m=>[clean(m),m]));
 methodNames.set('mbway','MB Way');
 methodNames.set('transferencia bancaria','Transferência');
 const origins=Object.freeze({manual:'Manual',order_payment:'Venda ou encomenda',quote_payment:'Sinal',
  purchase:'Compra',order_payment_correction:'Correção',gateway_fee:'Comissão'});
 function methodOf(item){
  const raw=clean(item?.method).replace(/\s+/g,' ');
  if(text(item?.source)==='gateway_fee')return raw==='gateway'?'Outro':'';
  return methodNames.get(raw)||'';
 }
 const sourceOf=item=>origins[item.source]||'Movimento';

 function money(raw){
  if(typeof raw!=='string'&&typeof raw!=='number')return null;
  // Operações antigas podem deixar um resíduo binário inferior a um milionésimo de cêntimo.
  if(typeof raw==='number'){
   const cents=Math.round(raw*100);
   return raw>=0&&Number.isSafeInteger(cents)&&Math.abs(raw*100-cents)<1e-6?cents:null;
  }
  const match=/^(\d+)(?:[,.](\d{1,2}))?$/.exec(String(raw).trim());
  if(!match)return null;
  const value=Number(match[1]+(match[2]||'').padEnd(2,'0'));
  return Number.isSafeInteger(value)?value:null;
 }
 // A comissão automática inclui IVA sem arredondamento no livro.
 // Arredondar cada comissão antes de somar, sem reescrever o movimento.
 function amountCents(item){
  const raw=item?.value;
  if(text(item?.source)!=='gateway_fee'||typeof raw!=='number')return money(raw);
  const cents=Math.round(raw*100);
  return raw>=0&&Number.isSafeInteger(cents)?cents:null;
 }
 // Uma data civil já representa o dia local. Um instante com fuso é convertido
 // antes de escolher o dia. A validação explícita impede normalizar 31 de abril.
 function dayOf(value){
  const raw=text(value);
  const match=/^(\d{4}-\d\d-\d\d)(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/.exec(raw);
  if(!match||raw.startsWith('0000-'))return '';
  const day=match[1],date=new Date(day+'T12:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day)return '';
  if(!match[2])return day;
  if(match[2]!=='Z'&&!/^[+-](?:(?:0\d|1[0-3]):?[0-5]\d|14:?00)$/.test(match[2]))return '';
  const instant=new Date(raw.replace(' ','T'));
  return Number.isFinite(instant.getTime())?lisbon.format(instant):'';
 }
 // A consulta e as exportações usam uma cópia e conservam o instante no livro.
 function reportRow(item){
  const n=amountCents(item);
  return {...item,date:dayOf(item.date)||item.date,method:methodOf(item)||item.method,
   desc:item.desc||item.description,value:n===null?null:n/100};
 }
 function paymentKey(c){
  // Um sinal convertido em pagamento tem a mesma referência. Uma comissão
  // ligada a esse pagamento é um movimento distinto.
  const key=text(c?.paymentId);
  if(!key)return '';
  const category=c.source==='gateway_fee'?'fee':c.source==='order_payment_correction'?'correction':'payment';
  return category+'|'+key;
 }
 function summary(cash,day,confirmed){
  const result={ok:false,error:'',day,rows:[],inflow:0,outflow:0,net:0,physical:0,groups:[],issues:[]};
  const fail=(reason,issues=[reason])=>({ok:false,day,rows:[],groups:[],error:reason,issues,
   inflow:null,outflow:null,net:null,physical:null});
  if(confirmed!==true||!Array.isArray(cash))return fail('Movimentos de caixa por confirmar.');
  if(!day||typeof day!=='string'||day.length!==10||dayOf(day)!==day)return fail('Escolhe uma data válida.');
  const ids=new Map(),payments=new Map(),purchases=new Map(),records=new Map(),totals=new Map();
  function track(map,key){
   if(key)map.set(key,(map.get(key)||0)+1);
  }
  for(const item of cash){
   track(ids,text(item?.id));track(payments,paymentKey(item));
   track(purchases,text(item?.purchaseId));track(records,text(item?._rid));
  }
  // A ordem acompanha a Caixa. Uma dúvida impede mostrar qualquer total parcial.
  for(let i=cash.length-1;i>=0;i--){
   const item=cash[i],date=dayOf(item?.date);
   if(date&&date!==day)continue;
   const issue=message=>result.issues.push('Movimento '+(i+1)+' · '+message);
   if(!date){issue('data por confirmar.');continue}
   const id=text(item.id),type=text(item.type),source=text(item.source)||'manual';
   const amount=amountCents(item);
   if(!id){issue('falta a referência.');continue}
   if(ids.get(id)>1||payments.get(paymentKey(item))>1||
      purchases.get(text(item.purchaseId))>1||records.get(text(item._rid))>1){issue('referência repetida.');continue}
   if(!['Entrada','Saída','Despesa'].includes(type)){issue('tipo por confirmar.');continue}
   if(!Number.isSafeInteger(amount)||amount<=0){issue('valor por confirmar.');continue}
   if(!['manual','order_payment','quote_payment','order_payment_correction','gateway_fee','purchase'].includes(source)||
      item.source!=null&&typeof item.source!=='string'){issue('origem por confirmar.');continue}
   if(['order_payment','quote_payment','order_payment_correction','gateway_fee'].includes(source)&&!text(item.paymentId)||
      source==='purchase'&&!text(item.purchaseId)){issue('ligação ao movimento por confirmar.');continue}
   if(['order_payment','quote_payment'].includes(source)&&type!=='Entrada'||
      source==='order_payment_correction'&&type==='Despesa'||
      source==='purchase'&&type==='Entrada'||
      source==='gateway_fee'&&type!=='Despesa'){issue('tipo incompatível com a origem.');continue}
   const method=methodOf(item);
   if(!method){issue('meio de pagamento por confirmar.');continue}
   const group=totals.get(method)||{method,count:0,inflow:0,outflow:0,net:0};
   const direction=type==='Entrada'?'inflow':'outflow',signed=type==='Entrada'?amount:-amount;
   if(!Number.isSafeInteger(result[direction]+amount))return fail('O valor acumulado excede o limite permitido.');
   result[direction]+=amount;
   group.count++;group[direction]+=amount;group.net+=signed;
   totals.set(method,group);
   result.rows.push({id,day,type,method,desc:text(item.desc)||text(item.description)||type,source,
    orderId:text(item.orderId),quoteId:text(item.quoteId),purchaseId:text(item.purchaseId),paymentId:text(item.paymentId),amount,signed});
  }
  result.groups=methods.filter(m=>totals.has(m)).map(m=>totals.get(m));
  result.net=result.inflow-result.outflow;
  result.physical=totals.get('Dinheiro')?.net||0;
  if(result.issues.length)return fail('Há movimentos por confirmar. Revê o livro de Caixa.',result.issues);
  result.ok=true;
  return result;
 }
 function filter(rows,{search='',method='all',type='all'}={}){
  const terms=clean(search).split(/\s+/).filter(Boolean);
  return rows.filter(r=>{
   if(method!=='all'&&r.method!==method)return false;
   if(type==='out'?!['Saída','Despesa'].includes(r.type):type!=='all'&&r.type!==type)return false;
   if(!terms.length)return true;
   const index=clean([r.desc,r.type,r.method,r.method==='MB Way'?'MBWAY':'',r.id,r.orderId,
    r.quoteId,r.purchaseId,r.paymentId,r.source,sourceOf(r)].join(' '));
   return terms.every(t=>index.includes(t));
  });
 }
 const api=Object.freeze({summary,filter,money,amountCents,reportRow,methods,dayOf,methodOf,sourceOf});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.aeDailyCashV1=api;
})(typeof window==='undefined'?null:window);
