/* Uma ficha já associada a um cliente. Valores em cêntimos e datas civis de Lisboa. */
(function(root){
 'use strict';
 const lisbon=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'});
 function day(value){
  if(typeof root.aeDailyCashV1?.dayOf==='function')return root.aeDailyCashV1.dayOf(value);
  const raw=String(value||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/.test(raw)||raw.startsWith('0000-'))return '';
  const local=raw.slice(0,10),check=new Date(local+'T12:00:00Z');
  if(!Number.isFinite(check.getTime())||check.toISOString().slice(0,10)!==local)return '';
  if(raw.length===10)return local;
  // Um instante sem zona explícita foi registado como hora local.
  const instant=new Date(raw);
  if(!Number.isFinite(instant.getTime()))return '';
  return /(?:Z|[+-]\d\d:?\d\d)$/i.test(raw)?lisbon.format(instant):local;
 }
 function deliveryDay(order){
  const pickup=root.ArtEssenciaOrderPickupNotice?.appointment?.(order);
  return (order.status==='Entregue'&&day(order.deliveredAt))||day(pickup?.date)||day(order.delivery);
 }
 const numeric=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v));
 function cents(v){
  const n=Math.round(Number(v)*100);
  return numeric(v)&&Number(v)>=0&&Number.isSafeInteger(n)?n:null;
 }
 function totalCents(o){
  // Não transformar uma linha sem preço num artigo gratuito. Um total do servidor já inclui os extras.
  const server=o.source==='online_store'&&cents(o.total)!=null;
  if(!server){
   if(o.source==='online_store'&&(o.total!==undefined||o.subtotal!==undefined&&cents(o.subtotal)==null))return null;
   if(!Array.isArray(o.items)||!o.items.length||Array.from(o.items).some(l=>
    !numeric(l?.qty)||Number(l.qty)<=0||!numeric(l?.price)||
    (Number(l.price)<0&&!['quote_discount','quote_adjustment'].includes(l.type))))return null;
  }
  try{return cents(calcOrder(o).total)}catch{return null}
 }

 const label=v=>typeof v==='string'?v.normalize('NFC').trim().replace(/\s+/g,' '):'';
 const key=v=>v.toLocaleLowerCase('pt-PT');
 const unnamed=name=>!name||/^(?:sem (?:aroma|fragrância|perfume)|por definir|a definir|não aplicável|não se aplica|—|-)$/i.test(name);
 const quantity=v=>numeric(v)&&Number.isSafeInteger(Number(v))&&Number(v)>0;
 function addScents(order,scents,issues){
  const perOrder=new Map();
  const flag=()=>issues.add('Há linhas com fragrâncias por confirmar, excluídas da contagem.');
  for(const line of Array.isArray(order.items)?order.items:[]){
   if(!line||['quote_discount','quote_adjustment','quote_extra'].includes(line.type))continue;
   const groups=line.fragranceSelectionV1,qty=Number(line.qty);
   if(groups!=null&&!Array.isArray(groups)){flag();continue}
   // A seleção por unidades prevalece sobre a descrição, que pode repetir a mesma escolha.
   let parts;
   if(groups?.length){
    const ids=new Set(),names=new Set();
    let sum=0;
    parts=[];
    for(const entry of groups){
     const name=label(entry?.name),id=label(entry?.id);
     if(unnamed(name)||!quantity(entry?.qty)||names.has(key(name))||(id&&ids.has(id)))break;
     names.add(key(name));if(id)ids.add(id);
     sum+=Number(entry.qty);
     parts.push({name,qty:Number(entry.qty)});
    }
    if(!quantity(line.qty)||parts.length!==groups.length||sum!==qty){flag();continue}
   }else{
    const name=label(line.directSaleOptionsV19158?.fragrance)||label(line.fragrance);
    if(unnamed(name))continue;
    if(!quantity(line.qty)||/\s\/\s/.test(name)){flag();continue}
    parts=[{name,qty}];
   }
   for(const part of parts){
    const k=key(part.name),value=perOrder.get(k)||{name:part.name,qty:0};
    value.qty+=part.qty;
    perOrder.set(k,value);
   }
  }
  for(const [k,v] of perOrder){
   const value=scents.get(k)||{name:v.name,qty:0,orders:0};
   value.qty+=v.qty;value.orders++;
   scents.set(k,value);
  }
 }

 function repeated(orders,field){
  const seen=new Set(),duplicates=new Set();
  for(const order of orders){
   const ref=String(order?.[field]??'').trim();
   if(!ref)continue;
   if(seen.has(ref))duplicates.add(ref);
   seen.add(ref);
  }
  return duplicates;
 }
 function aeClientHistoryV1(orders){
  const items=[],scents=new Map(),issues=new Set();
  let active=0,delivered=0,spent=0,paid=0,due=0,last='';
  const source=Array.isArray(orders)?orders:[];
  const refs=repeated(source,'id'),records=repeated(source,'_rid');
  for(const order of source){
   if(!order||typeof order!=='object')continue;
   const done=order.status==='Entregue';
   const delivery=deliveryDay(order);
   const item={order,date:delivery||day(order.created),total:null,paid:null,due:null};
   items.push(item);
   if(order.voidedAt||['Cancelado','Cancelada','Pedido'].includes(order.status))continue;
   if(order.promoReconciliationPending?.newOrder){
    issues.add('Há encomendas a aguardar confirmação da promoção, excluídas dos totais.');
    continue;
   }
   if(refs.has(String(order.id??'').trim())||records.has(String(order._rid??'').trim())){
    issues.add('Há encomendas com referência repetida, excluídas dos totais.');
    continue;
   }
   if(!done&&!['Confirmada','Em produção','Pronta'].includes(order.status)){
    issues.add('Há encomendas com estado por confirmar, excluídas dos totais.');
    continue;
   }
   item.total=totalCents(order);
   if(done){
    delivered++;
    if(delivery>last)last=delivery;
    if(!delivery)issues.add('Há entregas sem data válida.');
    if(item.total!=null)spent+=item.total;
    addScents(order,scents,issues);
   }else active++;
   const received=cents(order.paid);
   if(item.total==null||received==null){
    issues.add('Totais parciais. Há preços ou pagamentos por confirmar.');
    continue;
   }
   // Os pagamentos da Caixa e os sinais de orçamentos convertidos já estão em order.paid.
   const balance=receivablesPositionV19223([order],()=>({total:item.total/100}));
   if(balance.invalid){
    issues.add('Totais parciais. Há saldos por confirmar.');
    continue;
   }
   if(received>item.total)issues.add('Pagamento superior ao total. Só foi contado o valor da encomenda.');
   item.paid=Math.min(received,item.total);
   item.due=balance.total;
   paid+=item.paid;due+=item.due;
  }
  items.sort((a,b)=>b.date.localeCompare(a.date)||String(b.order.id||'').localeCompare(String(a.order.id||''),'pt-PT',{numeric:true}));
  return {delivered,spent,paid,due,active,recurring:delivered>=2,last,items,
   scents:[...scents.values()].sort((a,b)=>b.qty-a.qty||b.orders-a.orders||a.name.localeCompare(b.name,'pt-PT')),
   issues:[...issues]};
 }
 // O extrato usa a mesma leitura do histórico e mantém a repartição dos pagamentos.
 aeClientHistoryV1.orderDay=order=>deliveryDay(order)||day(order.created);
 aeClientHistoryV1.totalCents=totalCents;
 root.aeClientHistoryV1=aeClientHistoryV1;
 if(typeof module==='object'&&module.exports)module.exports={aeClientHistoryV1};
})(typeof window==='undefined'?globalThis:window);
