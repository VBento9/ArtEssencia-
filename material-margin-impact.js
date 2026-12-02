/* Impacto de alterações de custo: estimativas à data do movimento, sem reescrever preços. */
(function(root){
 'use strict';
 const known=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0;
 function impact({item,before,after,products,recipes,stock,costFor,targetFor,recommendedFor}){
  if(!known(before)||!known(after)||Math.abs(Number(after)-Number(before))<=1e-12)return [];
  const rows=[];
  for(const p of products||[]){
   const recipe=recipes?.[p.code],price=Number(p.price);
   if(p.active===false||!Array.isArray(recipe)||!recipe.some(l=>l.item===item))continue;
   const base={code:p.code,name:p.name,price:Number.isFinite(price)&&price>0?price:null};
   const valid=recipe.every(l=>{const matches=stock.filter(x=>x.name===l.item);return matches.length===1&&known(matches[0].unitCost)&&known(l.qty)&&Number(l.qty)>0;});
   if(!valid){rows.push({...base,status:'unknown'});continue;}
   const b=costFor(p),quantity=recipe.filter(l=>l.item===item).reduce((s,l)=>s+Number(l.qty),0);
   if(!b||!known(b.total)||!known(b.wasteRate)){rows.push({...base,status:'unknown'});continue;}
   const delta=(Number(after)-Number(before))*quantity*(1+b.wasteRate),previous=b.total-delta;
   if(previous < -1e-8){rows.push({...base,status:'unknown'});continue;}
   const costs={...base,costBefore:Math.max(0,previous),costAfter:b.total};
   if(base.price===null){rows.push({...costs,status:'no_price'});continue;}
   const marginBefore=(price-costs.costBefore)/price,marginAfter=(price-b.total)/price,target=targetFor(p),suggested=recommendedFor(p);
   if(!Number.isFinite(target)||target<0||target>=1){rows.push({...costs,status:'unknown'});continue;}
   rows.push({...costs,marginBefore,marginAfter,target,suggestedPrice:known(suggested)&&suggested>0?suggested:null,status:marginAfter<0?'loss':marginAfter+1e-9<target?'below':'ok',crossed:marginBefore+1e-9>=target&&marginAfter+1e-9<target});
  }
  return rows;
 }
 function recentEvents(purchases,moves,isReceived,isVoided){
  return [...(purchases||[]).filter(p=>isReceived(p)&&!isVoided(p)&&Array.isArray(p.marginImpactV20261202)).map(p=>({date:p.costUpdatedAt,item:p.item,rows:p.marginImpactV20261202})),...(moves||[]).filter(m=>m.type==='cost_adjustment'&&Array.isArray(m.marginImpactV20261202)).map(m=>({date:m.date,item:m.item,rows:m.marginImpactV20261202}))].filter(e=>e.rows.length).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
 }
 const api={impact,recentEvents};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.ArtEssenciaMarginImpactV20261202=api;
})(typeof globalThis!=='undefined'?globalThis:this);
