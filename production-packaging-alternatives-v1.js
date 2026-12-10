'use strict';
// Candidate planning helper. Pure calculation; never writes orders, stock, costs or the cloud.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtEssenciaProductionPackagingV1=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
 const number=x=>{const n=typeof x==='number'?x:NaN;return Number.isFinite(n)&&n>=0?n:null;};
 const quantity=x=>{const n=number(x);return Number.isInteger(n)&&n>0?n:null;};
 const name=x=>String(x??'').trim();
 function unique(rows,key){const map=new Map(),duplicates=new Set();for(const row of rows||[]){const k=name(row?.[key]);if(!k)continue;if(map.has(k))duplicates.add(k);else map.set(k,row);}for(const k of duplicates)map.delete(k);return {map,duplicates};}
 function plan({orders=[],packaging=[],stock=[],recipeNeeds={},committed={},choices={},orderId}={}){
  const packs=unique(packaging,'name'),items=unique(stock,'name'),ordersById=unique(orders,'id');
  const current=ordersById.map.get(name(orderId));
  if(!current)return {status:'invalid-order',options:[]};
  const original=name(current.box),qty=quantity(current.boxes),originalPack=packs.map.get(original);
  if(!original||!qty||!originalPack||!quantity(originalPack.capacity)||(current.thematicBoxes||[]).length)return {status:'manual-review',options:[]};
  const reserved=new Map();
  function add(k,v){const n=number(v);if(n===null)throw new Error('Invalid stock requirement');reserved.set(k,(reserved.get(k)||0)+n);}
  for(const [k,v] of Object.entries(recipeNeeds))add(k,v);
  for(const [k,v] of Object.entries(committed))add(k,v);
  // Exclude the current order's packaging only. All other selected orders retain
  // their original allocation or the operator's explicit valid alternative.
  for(const other of orders){
   if(other===current)continue;
   const o=name(other.box),q=quantity(other.boxes);if(!o||!q)continue;
   const chosen=own(choices,name(other.id))?name(choices[name(other.id)]):o;
   if(chosen!==o){
    const from=packs.map.get(o),to=packs.map.get(chosen);
    if((other.thematicBoxes||[]).length||!from||!to||!quantity(from.capacity)||!quantity(to.capacity)||Number(to.capacity)<Number(from.capacity))return {status:'invalid-allocation',options:[]};
   }
   add(chosen,q);
  }
  function available(k){
   const item=items.map.get(k),q=number(item?.qty);
   if(!item||String(item.unit)!=='un'||q===null)return null;
   return Math.max(0,Math.floor(q-(reserved.get(k)||0)+1e-9));
  }
  const originalAvailable=available(original);
  if(items.duplicates.has(original))return {status:'manual-review',options:[]};
  if(originalAvailable!==null&&originalAvailable>=qty)return {status:'original-available',original,qty,available:originalAvailable,options:[]};
  const options=[];
  for(const [k,p] of packs.map){
   const cap=quantity(p.capacity),free=available(k),cost=number(items.map.get(k)?.unitCost);
   if(k===original||!cap||cap<Number(originalPack.capacity)||free===null||free<qty||cost===null)continue;
   options.push({name:k,qty,capacity:cap,available:free,unitCost:cost,totalCost:cost*qty});
  }
  options.sort((a,b)=>a.capacity-b.capacity||a.totalCost-b.totalCost||a.name.localeCompare(b.name,'pt'));
  return {status:options.length?'alternatives':'unavailable',original,qty,available:originalAvailable??0,options};
 }
 return Object.freeze({plan});
});
