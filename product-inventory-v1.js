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
 function record(row,qty,groups,field,sign,movement){
  if(!count(qty)||!qty){row.invalid=true;return}
  if(movement){
   row[movement]+=(movement==='adjusted'?sign:1)*qty;
   if(!Number.isSafeInteger(row[movement]))row.invalid=true;
  }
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
  // Saldos líquidos iguais podem esconder entradas e saídas diferentes.
  if(x.made!==undefined&&(x.made!==row.made||x.sold!==row.sold||
     (x.adjusted??0)!==row.adjusted||(x.damagedReturns??0)!==row.damagedReturns))return pending(inconsistent);
  if(row.reason)return {...t,reason:row.reason};
  const variants=[],exhausted=[];
  for(const v of row.ids.values()){
   v.available=v.physical-v.reserved;
   if(!count(v.available))return {...t,reason:conflict};
   if(v.physical)variants.push(v);else exhausted.push(v.name);
  }
  variants.sort((a,b)=>a.name.localeCompare(b.name,'pt-PT'));
  return {...t,variants,...(variants.length&&exhausted.length?{exhausted}:{})};
 }

 // Tal como na leitura de stock, uma referência repetida não prova
 // dois movimentos distintos. Os registos antigos podem não ter ID.
 function repeated(rows,field){
  const seen=new Set(),duplicates=new Set();
  for(const row of rows){
   const id=row?.[field];
   if(!validText(id))continue;
   if(seen.has(id))duplicates.add(id);
   seen.add(id);
  }
  return duplicates;
 }
 function aeProductInventoryV1(state,inventory,confirmed){
  const result=new Map(),history=new Map(),seen=new Set(),duplicates=new Set();
  const source=inventory instanceof Map?inventory:null;
  const codes=new Set(source?.keys());
  for(const p of Array.isArray(state?.products)?state.products:[]){
   if(!validText(p?.code))continue;
   const code=p.code.trim();
   if(seen.has(code))duplicates.add(code);
   seen.add(code);codes.add(p.code);
  }
  const runs=state?.productionRuns,orders=state?.orders;
  const ready=confirmed===true&&source&&Array.isArray(runs)&&Array.isArray(orders);
  const row=code=>{
   if(!history.has(code))history.set(code,{physical:0,reserved:0,made:0,sold:0,adjusted:0,damagedReturns:0,ids:new Map(),names:new Map(),reason:''});
   return history.get(code);
  };
  if(ready){
   const duplicateLots=repeated(runs.filter(r=>r?.kind==='ready_stock'),'id');
   const duplicateOrders=repeated(orders,'id'),duplicateRows=repeated(orders,'_rid');
   for(const r of runs){
    if(r?.kind!=='ready_stock'||!Array.isArray(r.products))continue;
    const lot=r.products.length===1&&['already','consume'].includes(r.mode);
    const sign=['loss','damage','correct_down'].includes(r.mode)?-1:1;
    for(const p of r.products){
     if(!validText(p?.code))continue;
     const product=row(p.code);
     if(duplicateLots.has(r.id)){product.invalid=true;continue}
     record(product,p.qty,lot?r.fragranceSelectionV1:null,'physical',sign,
      sign<0||r.mode==='correct_up'?'adjusted':'made');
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
     if((sale&&reserve)||item.readyStockTracked!==true||duplicateOrders.has(o.id)||duplicateRows.has(o._rid)){product.invalid=true;continue}
     record(product,item.qty,item.fragranceSelectionV1,reserve?'reserved':'physical',reserve?1:-1,reserve?null:o.voidedAt?'damagedReturns':'sold');
    }
   }
  }
  for(const code of codes){
   if(!validText(code))continue;
   result.set(code,!ready?pending('Stock por confirmar.'):
    code.trim()!==code?pending('Referência por confirmar.'):
    duplicates.has(code)?pending('Existem fichas com o mesmo código.'):
    finish(source.get(code),history.get(code)));
  }
  return result;
 }
 // Se a pesquisa nomeia uma fragrância do histórico, um termo igual
 // na ficha, no produto ou no local não prova disponibilidade dessa opção.
 const term=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 aeProductInventoryV1.matches=function(tokens,index,stock,mode,code=''){
  if(!tokens.length)return true;
  // Retirar uma única referência completa. Se o termo for repetido, a
  // segunda ocorrência continua a identificar a fragrância pesquisada.
  if(code){
   const parts=code.split(/\s+/);
   const start=tokens.findIndex((t,i)=>t===parts[0]&&parts.every((part,j)=>tokens[i+j]===part));
   if(start>=0)tokens=tokens.slice(0,start).concat(tokens.slice(start+parts.length));
   if(!tokens.length)return true;
  }
  const variants=stock.variants||[];
  const byQty=mode==='ready'||mode==='reserved';
  const names=variants.map(v=>term(v.name));
  const history=byQty?names.concat((stock.exhausted||[]).map(term)):names;
  const shared=history.flatMap(name=>name.split(/[^a-z0-9]+/)).filter(word=>word&&index.includes(word));
  const scent=tokens.filter(t=>!index.includes(t)||history.includes(t)||
   t.length>=3&&shared.some(word=>word.includes(t)));
  return !scent.length||variants.some((v,i)=>
   (mode!=='ready'||v.available>0)&&(mode!=='reserved'||v.reserved>0)&&scent.every(t=>names[i].includes(t)));
 };
 if(typeof window!=='undefined')window.aeProductInventoryV1=aeProductInventoryV1;
 if(typeof module==='object'&&module.exports)module.exports={aeProductInventoryV1};
})();
