/* Consulta de produtos acabados. O inventário inclui as lojas e não garante
   a quantidade elegível para uma nova reserva na Cloud. */
(function(){
 'use strict';
 const validText=s=>typeof s==='string'&&s.trim().length>0;
 const count=n=>Number.isSafeInteger(n)&&n>=0;
 const pending=reason=>({physical:null,reserved:null,available:null,variants:[],reason});
 const inconsistent='Confirma as quantidades em Produtos acabados.';
 const unidentified='O histórico não identifica todas as fragrâncias.';
 const conflict='Confirma as quantidades por fragrância nos lotes, vendas e reservas.';

 // Só ler os totais de readyStockInventory. As linhas sem reservas omitem
 // physical e reserved. A localização das peças não altera estes totais.
 function totals(x){
  if(!x)return null;
  const {available,physical=available,reserved=0}=x;
  if(![physical,reserved,available].every(count)||physical-reserved!==available)return null;
  if(x.made!==undefined||x.sold!==undefined){
   const {made,sold,adjusted=0,damagedReturns=0}=x;
   if(![made,sold,damagedReturns].every(count)||!Number.isSafeInteger(adjusted)||
      !count(made+adjusted)||made+adjusted-sold-damagedReturns!==physical)return null;
  }
  return {physical,reserved,available,variants:[],reason:''};
 }

 // Uma seleção incompleta, repetida ou ambígua invalida o detalhe inteiro
 // desse produto. Nunca repartir uma saída pelo saldo ou pela receita atual.
 function record(row,qty,groups,field,sign){
  if(!count(qty)||!qty){row.invalid=true;return}
  row[field]+=sign*qty;
  if(!Number.isSafeInteger(row[field]))row.invalid=true;
  if(row.reason||row.invalid)return;
  if(!Array.isArray(groups)||!groups.length){row.reason=unidentified;return}
  const seen=new Set();
  let sum=0;
  for(const entry of groups){
   const {id,name,qty:n}=entry||{};
   if(!validText(id)||id.trim()!==id||!validText(name)||!count(n)||!n||seen.has(id)){
    row.reason=conflict;return;
   }
   seen.add(id);sum+=n;
   const label=name.trim().normalize('NFC'),key=label.toLocaleLowerCase('pt-PT');
   const v=row.ids.get(id)||{name:label,physical:0,reserved:0,available:0};
   if(v.name!==label||(row.names.has(key)&&row.names.get(key)!==id)){
    row.reason=conflict;return;
   }
   v[field]+=sign*n;
   if(!Number.isSafeInteger(v[field])){row.reason=conflict;return}
   row.ids.set(id,v);row.names.set(key,id);
  }
  if(sum!==qty)row.reason=conflict;
 }
 function finish(x,row){
  if(!x||!row)return pending('Sem registo no inventário de produtos acabados.');
  const t=totals(x);
  if(!t||row.invalid||row.physical!==t.physical||row.reserved!==t.reserved)return pending(inconsistent);
  if(row.reason)return {...t,reason:row.reason};
  const variants=[];
  for(const v of row.ids.values()){
   v.available=v.physical-v.reserved;
   if(!count(v.available))return {...t,reason:conflict};
   if(v.physical)variants.push(v);
  }
  variants.sort((a,b)=>a.name.localeCompare(b.name,'pt-PT'));
  return {...t,variants};
 }

 function aeProductInventoryV1(state,inventory,confirmed){
  const result=new Map(),history=new Map(),seen=new Set(),duplicates=new Set();
  const source=inventory instanceof Map?inventory:null;
  const codes=new Set(source?.keys());
  for(const p of Array.isArray(state?.products)?state.products:[]){
   if(!validText(p?.code))continue;
   if(seen.has(p.code))duplicates.add(p.code);
   seen.add(p.code);codes.add(p.code);
  }
  const runs=state?.productionRuns,orders=state?.orders;
  const ready=confirmed===true&&source&&Array.isArray(runs)&&Array.isArray(orders);
  const row=code=>{
   if(!history.has(code))history.set(code,{physical:0,reserved:0,ids:new Map(),names:new Map(),reason:''});
   return history.get(code);
  };
  if(ready){
   for(const r of runs){
    if(r?.kind!=='ready_stock'||!Array.isArray(r.products))continue;
    const lot=r.products.length===1&&['already','consume'].includes(r.mode);
    const sign=['loss','damage','correct_down'].includes(r.mode)?-1:1;
    for(const p of r.products){
     if(!validText(p?.code))continue;
     record(row(p.code),p.qty,lot?r.fragranceSelectionV1:null,'physical',sign);
    }
   }
   for(const o of orders){
    if(!Array.isArray(o?.items))continue;
    const sale=o.source==='direct_sale'&&(!o.voidedAt||o.readyRestocked!==true);
    const open=!['Cancelado','Cancelada','Entregue'].includes(o.status);
    for(const item of o.items){
     if(!item?.readyStockTracked||!validText(item.code))continue;
     const reserve=open&&item.fulfillment==='ready';
     if(!sale&&!reserve)continue;
     const product=row(item.code);
     if((sale&&reserve)||item.readyStockTracked!==true){product.invalid=true;continue}
     record(product,item.qty,item.fragranceSelectionV1,reserve?'reserved':'physical',reserve?1:-1);
    }
   }
  }
  for(const code of codes){
   if(!validText(code))continue;
   result.set(code,!ready?pending('Stock por confirmar.'):
    duplicates.has(code)?pending('Existem fichas com o mesmo código.'):
    finish(source.get(code),history.get(code)));
  }
  return result;
 }
 if(typeof window!=='undefined')window.aeProductInventoryV1=aeProductInventoryV1;
 if(typeof module==='object'&&module.exports)module.exports={aeProductInventoryV1};
})();
