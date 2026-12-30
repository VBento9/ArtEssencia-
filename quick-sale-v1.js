/* Consulta do inventário da venda direta. A reserva já integra o saldo livre. */
(function(root){
 'use strict';
 const common=typeof module==='object'&&module.exports;
 const stockOf=common?require('./product-inventory-v1.js').aeProductInventoryV1:root.aeProductInventoryV1;
 const clean=s=>String(s??'').trim();
 const term=s=>clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 function catalog(state,inventory,confirmed,usable=p=>!p.archivedV1803&&p.active!==false,locations){
  if(confirmed!==true||!(inventory instanceof Map)||typeof stockOf!=='function'||
   !Array.isArray(state?.products)||!Array.isArray(state.orders)||!Array.isArray(state.productionRuns))return [];
  const balances=stockOf(state,inventory,true),rows=[];
  for(const p of state.products){
   if(!p||!usable(p)||!Number.isFinite(Number(p.price))||Number(p.price)<=0)continue;
   const code=clean(p.code),name=clean(p.name)||code||'Artigo sem nome';
   const balance=balances.get(p.code);
   const known=!!code&&code===p.code&&Number.isSafeInteger(balance?.available);
   const registered=inventory.has(p.code);
   const row={product:p,code,name,price:Number(p.price),category:clean(p.category),
    available:known?balance.available:null,reserved:known?balance.reserved:null,
    variants:known?balance.variants:[],locations:[],notice:''};
   if(!known)row.notice=!code||code!==p.code?'Referência por confirmar.':
    !registered?'Sem registo de peças prontas.':balance?.reason||'Stock por confirmar.';
   else if(balance.reason)row.notice='Sem detalhe fiável por fragrância.';
   rows.push(row);
  }
  // Consultar todos os locais de uma só vez, com a mesma validação do ponto
  // de venda. A disponibilidade de cada fragrância é global, nunca por loja.
  const shops=state.settings?.readyShopsV1;
  if(shops!=null&&(!Array.isArray(shops)||shops.length)){
   const active=rows.filter(r=>r.available>0);
   let byCode=new Map();
   try{
    if(active.length&&Array.isArray(shops)){
     const list=locations(active.map(r=>({code:r.code,qty:1})));
     byCode=new Map(list.map(r=>[r.code,r]));
    }
   }catch{/* Não atribuir quantidades a locais sem uma contagem válida. */}
   for(const r of active){
    const place=byCode.get(r.code);
    if(!place||place.error||!Array.isArray(place.options)||
     place.options.some(o=>!Number.isSafeInteger(o?.available)||o.available<0)||
     place.options.reduce((n,o)=>n+o.available,0)!==r.available){
     r.available=null;r.variants=[];r.notice='Confirma a distribuição em Produtos acabados.';
    }else r.locations=place.options.filter(o=>o.available>0&&(o.id!=='free'||place.options.length>1));
   }
  }
  return rows;
 }
 function filter(rows,query='',mode='all'){
  const tokens=term(query).split(/\s+/).filter(Boolean);
  return rows.filter(r=>{
   if(mode==='ready'&&!(r.available>0)||mode==='reserved'&&!(r.reserved>0)||mode==='check'&&r.available!==null)return false;
   // Um saldo de outra fragrância não satisfaz a pesquisa de peças livres ou reservadas.
   const variants=mode==='ready'?r.variants.filter(v=>v.available>0):
    mode==='reserved'?r.variants.filter(v=>v.reserved>0):r.variants;
   const text=term([r.code,r.name,r.category,...r.locations.map(l=>l.name)].join(' '));
   const scent=tokens.filter(t=>!text.includes(t));
   return !scent.length||variants.some(v=>{
    const name=term(v.name);
    return scent.every(t=>name.includes(t));
   });
  });
 }
 const api=Object.freeze({catalog,filter});
 if(common)module.exports=api;else root.aeQuickSaleV1=api;
})(typeof window==='undefined'?globalThis:window);
