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
 // Batch review is a read-only candidate for the completion dialog. Stock
 // commitments and recipe quantities are reserved before any packaging choice.
 function reviewBatch({orders=[],packaging=[],stock=[],orderRecipeNeeds={},committed={},choices={}}={}){
  const packs=unique(packaging,'name'),items=unique(stock,'name'),ids=unique(orders,'id');
  const rows=[],issues=[],recipeNeeds=Object.create(null),materials=Object.create(null),orderMaterials=Object.create(null),audit=[];
  const add=(target,k,v)=>{if(!name(k)||number(v)===null||!Number.isFinite((target[k]||0)+v))throw Error('Invalid stock requirement');if(v>0)target[k]=(target[k]||0)+v;};
  if(ids.map.size!==orders.length||!orders.length)return {ready:false,rows,issues:['Identificação das encomendas inválida.'],audit,materials,orderMaterials};
  for(const key of Object.keys(choices))if(!ids.map.has(key))issues.push('Escolha para encomenda desconhecida: '+key);
  for(const key of Object.keys(orderRecipeNeeds))if(!ids.map.has(key))issues.push('Ficha de encomenda desconhecida: '+key);
  for(const order of orders){
   const id=name(order.id),original=name(order.box),qty=quantity(order.boxes),hasChoice=own(choices,id),actual=hasChoice?name(choices[id]):original;
   const needs=Object.create(null);
   orderMaterials[id]=needs;
   for(const [k,v] of Object.entries(orderRecipeNeeds[id]||{})){add(recipeNeeds,k,v);add(needs,k,v);}
   if(!original&&!hasChoice){if(Number(order.boxes||0)!==0)issues.push(id+': quantidade sem embalagem identificada.');continue;}
   if(!original||!qty){issues.push(id+': embalagem ou quantidade inválida.');continue;}
   const source=packs.map.get(original),target=packs.map.get(actual),item=items.map.get(actual);
   const row={id,original,actual,qty,chosen:hasChoice,options:[],status:'pending'};
   rows.push(row);
   if(hasChoice){
    if(actual===original||!source||!target||!quantity(source.capacity)||!quantity(target.capacity)||target.capacity<source.capacity||(order.thematicBoxes||[]).length||items.duplicates.has(original)||!item||item.unit!=='un'||number(item.qty)===null||number(item.unitCost)===null){
     row.status='invalid';issues.push(id+': alternativa incompatível ou sem custo/stock válido.');continue;
    }
    const record={orderId:id,original,actual,qty,originalCapacity:source.capacity,actualCapacity:target.capacity,unitCost:item.unitCost,totalCost:item.unitCost*qty,confirmed:true};
    audit.push(record);row.unitCost=record.unitCost;row.totalCost=record.totalCost;
   }else if(!item||item.unit!=='un'||number(item.qty)===null){
    // Never silently treat a registered packaging with missing stock as free.
    row.status='missing';
   }
   if(actual)add(needs,actual,qty);
  }
  for(const needs of Object.values(orderMaterials))for(const [k,v] of Object.entries(needs))add(materials,k,v);
  const shortages=[];
  for(const [k,v] of Object.entries(materials)){
   const item=items.map.get(k),q=number(item?.qty),prior=own(committed,k)?number(committed[k]):0;
   if(prior===null)throw Error('Invalid commitment');
   if(q===null||q-prior+1e-9<v)shortages.push({name:k,needed:v,available:q===null?0:Math.max(0,q-prior)});
  }
  for(const row of rows){
   if(row.status==='invalid')continue;
   const item=items.map.get(row.actual);
   const shortage=shortages.some(x=>x.name===row.actual);
   if(row.chosen){row.status=shortage?'insufficient':'selected';if(shortage)issues.push(row.id+': stock da alternativa já não chega.');continue;}
   if(row.status==='missing'||shortage){
    const r=plan({orders,packaging,stock,recipeNeeds,committed,choices,orderId:row.id});
    row.options=r.options;row.status=r.status==='alternatives'?'choose':'blocked';
    if(row.status==='blocked')issues.push(row.id+': nenhuma alternativa segura; verificar embalagem e stock.');
   }else row.status='original';
  }
  // Non-packaging shortages cannot be resolved by selecting a different box.
  for(const s of shortages){
   if(!rows.some(r=>r.actual===s.name))issues.push(s.name+': stock de matéria-prima insuficiente.');
  }
  const ready=issues.length===0&&shortages.length===0&&rows.every(r=>['original','selected'].includes(r.status));
  return {ready,rows,issues,shortages,audit,materials,orderMaterials};
 }
 return Object.freeze({plan,reviewBatch});
});
