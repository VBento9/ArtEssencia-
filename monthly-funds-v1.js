/* Leitura do mês sem alterar o período, a classificação ou os objetivos do Mapa de Fundos. */
(function(root){
 'use strict';
 const keys=['materials','expenses','fixed','labor','profit'],all=[...keys,'unclassified'];
 const monthOK=m=>typeof m==='string'&&/^(20\d\d|21\d\d|2200)-(0[1-9]|1[012])$/.test(m);
 const cents=Number.isSafeInteger;
 const positiveOrZero=n=>cents(n)&&n>=0;
 const clean=s=>typeof s==='string'?s.trim():'';
 const invalid='Confirma os movimentos de caixa antes de consultar os saldos.';
 function shift(month,delta){
  if(!monthOK(month)||!cents(delta))return null;
  const [y,m]=month.split('-').map(Number);
  const index=Math.max(2000*12,Math.min(2200*12+11,y*12+m-1+delta));
  return Math.floor(index/12)+'-'+String(index%12+1).padStart(2,'0');
 }
 function money(raw,source){
  if(typeof raw==='number'&&raw>=0){
   const amount=Math.round(raw*100);
   return cents(amount)&&(source==='gateway_fee'||Math.abs(raw*100-amount)<1e-6)?amount:null;
  }
  if(typeof raw!=='string'&&typeof raw!=='number')return null;
  const parts=/^(\d+)(?:[,.](\d{1,2}))?$/.exec(String(raw).trim());
  if(!parts)return null;
  const n=Number(parts[1]+(parts[2]||'').padEnd(2,'0'));
  return cents(n)?n:null;
 }
 function validCoverage(v){
  if(!v||v.months!==1||!positiveOrZero(v.pool)||!positiveOrZero(v.pending)||typeof v.hourly!=='boolean')return false;
  let remaining=v.pool;
  for(const k of ['fixed','labor']){
   const {goal,covered,missing}=v[k]||{};
   if(goal!==null&&(!positiveOrZero(goal)||k==='labor'&&goal===0))return false;
   if(goal===null||remaining===null){
    if(covered!==null||missing!==null)return false;
    remaining=null;
   }else{
    if(covered!==Math.min(goal,remaining)||missing!==goal-covered)return false;
    remaining-=covered;
   }
  }
  return remaining===null?v.missing===null:positiveOrZero(v.missing)&&v.missing===v.fixed.missing+v.labor.missing;
 }
 function parsePeriod(month){
  const [year,m]=month.split('-').map(Number);
  const until=month+'-'+new Date(Date.UTC(year,m,0)).getUTCDate();
  const label=new Date(year,m-1,15).toLocaleDateString('pt-PT',{month:'long',year:'numeric'});
  return {year,firstMonth:m,lastMonth:m,from:month+'-01',until,label};
 }
 function add(a,b){
  if(!cents(a)||!cents(b)||!cents(a+b))throw RangeError(invalid);
  return a+b;
 }
 function sum(list){return list.reduce(add,0)}
 function validMovement(m){
  const {date,c,signed,amounts}=m||{};
  if(!c||!clean(c.id)||!/^\d{4}-\d\d-\d\d$/.test(date)||
     !['Entrada','Saída','Despesa'].includes(c.type)||!cents(signed)||!signed)return false;
  const daily=globalThis.aeDailyCashV1;
  const day=daily?.dayOf?daily.dayOf(c.date):String(c.date).slice(0,10);
  const amount=daily?.amountCents?daily.amountCents(c):money(c.value,c.source);
  if(date!==day||amount===null||signed!==(c.type==='Entrada'?1:-1)*amount)return false;
  const d=new Date(date+'T12:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)return false;
  return !!amounts&&Object.keys(amounts).every(k=>all.includes(k))&&sum(Object.values(amounts))===signed&&
   (!amounts.unclassified||amounts.unclassified===signed&&Object.keys(amounts).length===1);
 }
 function detail(m,key){
  const {c}=m;
  return {id:clean(c.id),day:m.date,desc:clean(c.desc)||clean(c.description)||c.type,
   source:clean(c.source)||'manual',orderId:clean(c.orderId),amount:m.amounts[key],signed:m.signed,why:clean(m.why)};
 }
 function summary(month,confirmed,snapshot=root?.aeFundsSnapshotV1){
  const period=monthOK(month)?parsePeriod(month):null;
  const empty=(error,issues=[error])=>({ok:false,error,month,label:period?.label||'',distributed:null,balance:null,
   opening:null,net:null,inflow:null,outflow:null,unclassified:null,departments:[],coverage:null,pending:[],issues});
  if(!period)return empty('Escolhe um mês válido.');
  if(confirmed!==true||typeof snapshot!=='function')return empty('Saldos do mapa por confirmar.');
  try{
   // O livro chama a validação para o histórico completo. Uma duplicação
   // antiga também falsearia o saldo de abertura do período consultado.
   const seen=new Set(),payments=new Set(),issues=[];
   const inMonth=new Set(),waitingIds=new Set();
   function valid(m){
    if(!validMovement(m)){issues.push('Movimento com data, valor ou repartição inválida.');return false}
    const id=clean(m.c.id),payment=clean(m.c.paymentId);
    const category=['gateway_fee','order_payment_correction'].includes(m.c.source)?m.c.source:'payment';
    const key=category+'|'+payment;
    if(seen.has(id)||payment&&payments.has(key)){issues.push('Referência repetida na Caixa.');return false}
    seen.add(id);if(payment)payments.add(key);
    if(m.date<=period.until){
     if(m.date>=period.from)inMonth.add(id);
     if(m.amounts.unclassified)waitingIds.add(id);
    }
    return true;
   }
   const {r,pending,coverage}=snapshot(period,valid);
   if(issues.length)return empty(invalid,[...new Set(issues)]);
   if(!Array.isArray(r?.rows)||!Array.isArray(pending)||!Array.isArray(r.invalid)||r.invalid.length||
      !validCoverage(coverage)||r.period?.from!==period.from||r.period?.until!==period.until)return empty(invalid);
   if(inMonth.size!==r.rows.length||waitingIds.size!==pending.length)return empty(invalid);
   let inflow=0,outflow=0;
   for(const m of r.rows){
    if(!validMovement(m)||m.date<period.from||m.date>period.until||!inMonth.delete(clean(m.c.id)))return empty(invalid);
    if(m.signed>0)inflow=add(inflow,m.signed);else outflow=add(outflow,-m.signed);
   }
   const lines=Array.from(r.rows).reverse().sort((a,b)=>b.date.localeCompare(a.date));
   const departments=[];
   for(const key of all){
    const from=r.opening[key],to=r.closing[key],plus=r.inflow[key],minus=r.outflow[key];
    const rows=lines.filter(m=>m.amounts[key]).map(m=>detail(m,key));
    if(add(add(from,plus),-minus)!==to||!positiveOrZero(plus)||!positiveOrZero(minus)||
       sum(rows.map(x=>Math.max(0,x.amount)))!==plus||sum(rows.map(x=>Math.max(0,-x.amount)))!==minus)return empty(invalid);
    if(key!=='unclassified')departments.push({key,opening:from,inflow:plus,outflow:minus,closing:to,rows});
   }
   for(const m of pending){
    if(!validMovement(m)||!m.amounts.unclassified||m.date>period.until||!waitingIds.delete(clean(m.c.id)))return empty(invalid);
   }
   const waiting=Array.from(pending,m=>detail(m,'unclassified')).reverse().sort((a,b)=>b.day.localeCompare(a.day));
   const distributed=sum(departments.map(d=>d.closing)),unclassified=r.closing.unclassified;
   const balance=add(distributed,unclassified),opening=sum(all.map(k=>r.opening[k])),net=add(inflow,-outflow);
   if(add(opening,net)!==balance||sum(waiting.map(x=>x.amount))!==unclassified)return empty(invalid);
   return {ok:true,error:'',month,label:period.label,distributed,balance,opening,net,inflow,outflow,unclassified,
    departments,coverage,pending:waiting,issues:[]};
  }catch{return empty(invalid)}
 }
 // O mapa nativo procura a primeira ficha associada. Não mostrar a repartição
 // quando houver mais de uma encomenda possível para o mesmo movimento.
 function readable(data){
  if(!Array.isArray(data?.cash)||!Array.isArray(data.orders))return false;
  const byOrder=new Map(),byQuote=new Map();
  function link(map,key,o){
   if(key==null||key==='')return;
   const id=String(key);
   map.set(id,map.has(id)?null:o);
  }
  for(const o of data.orders){
   if(!o)return false;
   link(byOrder,o.id,o);link(byQuote,o.sourceQuoteId,o);
  }
  return data.cash.every(c=>{
   if(!c)return false;
   if(!['order_payment','order_payment_correction','quote_payment'].includes(c.source))return true;
   const order=c.orderId?byOrder.get(String(c.orderId)):undefined;
   const quote=c.quoteId?byQuote.get(String(c.quoteId)):undefined;
   return order!==null&&quote!==null&&(!order||!quote||order===quote);
  });
 }
 const api=Object.freeze({summary,shift,readable});
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.aeMonthlyFundsV1=api;
})(typeof window==='undefined'?globalThis:window);
