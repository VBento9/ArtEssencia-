/* Motor puro de capacidade do Catálogo Digital. Não contém dados reais nem regras predefinidas. */
function createCatalogCapacity(){
"use strict";
const int=(v,n)=>Number.isSafeInteger(v)&&v>=n;
const date=s=>{if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))throw Error("Data inválida");const d=new Date(s+"T00:00:00Z");if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s)throw Error("Data inválida");return d};
const add=(s,n)=>{let d=date(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const week=s=>add(s,-((date(s).getUTCDay()+6)%7));
const minLimit=a=>{const b=a.filter(x=>x!=null);return b.length?Math.min(...b):null};
function validate(r){
 if(!r||typeof r.id!=="string"||!r.id.trim()||typeof r.enabled!=="boolean")throw Error("Identificação da regra inválida");
 if(!["general","monthly","period"].includes(r.scope))throw Error("Âmbito inválido");
 if(r.scope==="monthly"&&(!int(r.month,1)||r.month>12))throw Error("Mês inválido");
 if(r.scope==="period"&&(date(r.start)>date(r.end)))throw Error("Período inválido");
 if(r.product!=null&&(typeof r.product!=="string"||!r.product.trim()))throw Error("Produto inválido");
 for(const k of ["minQty","maxQty","daily","weekly"])if(r[k]!=null&&!int(r[k],1))throw Error("Limite inválido: "+k);
 if(r.minQty!=null&&r.maxQty!=null&&r.minQty>r.maxQty)throw Error("Escalão inválido");
 if(r.days!=null&&(!int(r.days,0)||r.days>365))throw Error("Antecedência inválida");
 if(r.weekdays!=null&&(!Array.isArray(r.weekdays)||r.weekdays.some(x=>!int(x,0)||x>6)))throw Error("Dias de produção inválidos");
 for(const k of ["quote","closed"])if(r[k]!=null&&typeof r[k]!=="boolean")throw Error("Opção inválida");
 if((r.product!=null||r.minQty!=null||r.maxQty!=null)&&["daily","weekly","weekdays","closed"].some(k=>r[k]!=null))throw Error("Capacidade de calendário requer regra global sem escalão");
 return r;
}
function rulesOf(rules){if(!Array.isArray(rules))throw Error("Regras inválidas");let ids=new Set();return rules.map(r=>{validate(r);if(ids.has(r.id))throw Error("Regra duplicada");ids.add(r.id);return r})}
const priority=r=>({general:1,monthly:2,period:3})[r.scope];
const active=(r,s)=>r.enabled&&(r.scope==="general"||r.scope==="monthly"&&date(s).getUTCMonth()+1===r.month||r.scope==="period"&&r.start<=s&&s<=r.end);
function choose(rs,key){const a=rs.filter(r=>r[key]!=null);if(!a.length)return [];const p=Math.max(...a.map(priority));return a.filter(r=>priority(r)===p).map(r=>r[key])}
function calendar(rules,s){date(s);const rs=rules.filter(r=>active(r,s)&&r.product==null&&r.minQty==null&&r.maxQty==null);const weekdays=choose(rs,"weekdays"),day=date(s).getUTCDay();return {daily:minLimit(choose(rs,"daily")),weekly:minLimit(choose(rs,"weekly")),closed:choose(rs,"closed").some(Boolean)||weekdays.some(w=>!w.includes(day))}}
function quantities(items){const m=new Map();if(!Array.isArray(items))throw Error("Artigos inválidos");for(const i of items){if(typeof i.product!=="string"||!i.product.trim()||!int(i.qty,1))throw Error("Artigo inválido");const q=(m.get(i.product)||0)+i.qty;if(!Number.isSafeInteger(q))throw Error("Quantidade inválida");m.set(i.product,q)}return m}
function estimate({rules=[],items,date:requestDate,stock={},committedStock={},loadByDate={},unallocated=0,horizon=366}){
 date(requestDate);rules=rulesOf(rules);if(!int(horizon,1)||horizon>730||!int(unallocated,0))throw Error("Capacidade inválida");
 const m=quantities(items),total=[...m.values()].reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(total))throw Error("Quantidade inválida");if(!total)return {configured:false,additionalDays:0,quote:false,estimatedDate:null};
 const match=(product,q)=>rules.filter(r=>active(r,requestDate)&&(r.product??null)===product&&q>=(r.minQty??1)&&q<=(r.maxQty??Infinity));
 const groups=[match(null,total),...[...m].map(([p,q])=>match(p,q))];
 const additionalDays=Math.max(0,...groups.flatMap(rs=>choose(rs,"days")));
 const quote=groups.some(rs=>choose(rs,"quote").some(Boolean));
 const configured=groups.some(rs=>rs.length);
 if(!configured)return {configured:false,additionalDays:0,quote:false,estimatedDate:null};
 if(quote)return {configured:true,additionalDays,quote:true,estimatedDate:null};
 let remaining=0;for(const [p,q] of m){const a=Object.hasOwn(stock,p)?stock[p]:0,b=Object.hasOwn(committedStock,p)?committedStock[p]:0;if(!int(a,0)||!int(b,0))throw Error("Stock inválido");remaining+=Math.max(0,q-Math.max(0,a-b))}
 const pending=remaining;let unplanned=unallocated;
 for(const [s,n] of Object.entries(loadByDate)){date(s);if(!int(n,0))throw Error("Carga inválida")}
 if(!remaining)return {configured:true,additionalDays,quote:false,estimatedDate:add(requestDate,additionalDays),pendingUnits:0};
 let assigned=new Map();
 for(let offset=0;offset<=horizon;offset++){
   const s=add(requestDate,offset),c=calendar(rules,s);
   if(c.closed)continue;
   const w=week(s);let weeklyUsed=assigned.get(w)||0;
   for(let j=0;j<7;j++)weeklyUsed+=loadByDate[add(w,j)]||0;
   let free=Math.max(0,Math.min(c.daily==null?Infinity:c.daily-(loadByDate[s]||0),c.weekly==null?Infinity:c.weekly-weeklyUsed));
   const prior=Math.min(free,unplanned);unplanned-=prior;free-=prior;const used=Math.min(free,remaining);remaining-=used;assigned.set(w,(assigned.get(w)||0)+used+prior);
   if(!remaining)return {configured:true,additionalDays,quote:false,estimatedDate:add(requestDate,Math.max(offset,additionalDays)),pendingUnits:pending};
 }
 return {configured:true,additionalDays,quote:true,estimatedDate:null,pendingUnits:pending};
}
return Object.freeze({validate,rulesOf,calendar,estimate,add,week});
}
const catalogCapacity=createCatalogCapacity();
if(typeof module==='object'&&module.exports)module.exports=catalogCapacity;
if(typeof window!=='undefined')window.ArtEssenciaCatalogCapacity=catalogCapacity;
