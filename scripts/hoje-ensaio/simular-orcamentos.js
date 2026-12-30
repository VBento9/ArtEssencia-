/* Exclusivo da demonstração autónoma. Apenas os exemplos em memória são alterados. */
(function(root){
 'use strict';
 const fail=message=>({ok:false,message});
 const cents=n=>Math.round(Number(n)*100);
 function fresh(prefix,used,start=1){
  let n=start;
  while(used.has(prefix+n))n++;
  return prefix+n;
 }
 // O sinal recebido já tem uma entrada de Caixa. Cada prestação tem de corresponder a uma só entrada.
 function matchedPayments(q,cash,paid){
  const history=q.paymentHistory??[];
  if(!Array.isArray(history))return false;
  const ids=new Set();
  let sum=0;
  for(const p of history){
   if(!p?.id||ids.has(p.id)||!(cents(p.amount)>0))return false;
   ids.add(p.id);
   const moves=cash.filter(c=>c.paymentId===p.id);
   const m=moves[0];
   if(moves.length!==1||m.orderId||m.quoteId!==q.id||m.source!=='quote_payment'||m.type!=='Entrada'||cents(m.value)!==cents(p.amount))return false;
   sum+=cents(p.amount);
  }
  return sum===paid&&cash.every(c=>c.quoteId!==q.id||ids.has(c.paymentId));
 }
 function aeQuoteSimulationV1(data,q,action,today,amount){
  if(!q?.id||!Array.isArray(data?.quotes)||!Array.isArray(data.orders)||!Array.isArray(data.cash)||
   !data.quotes.includes(q)||data.quotes.filter(t=>t?.id===q.id).length!==1)return fail('Confirma a referência do orçamento.');
  if(q.orderId||data.orders.some(o=>o?.sourceQuoteId===q.id))return fail('Já existe uma encomenda ligada a este orçamento.');
  const row=root.aeQuoteTrackingV1(data,today).find(r=>r.q===q);
  if(!row||row.order||!['sent','deposit','ready'].includes(row.stage))return fail('Revê os dados e os prazos do orçamento.');
  const date=today+'T12:00:00Z';
  if(action==='accept'){
   if(q.status!=='Enviado'||row.stage!=='sent'||!row.validUntil||row.validUntil<today)return fail('Só pode ser aceite um orçamento enviado e ainda válido.');
   q.statusHistory=[...(q.statusHistory||[]),{date,from:q.status,to:'Aceite',status:'Aceite',source:'manual'}];
   q.status='Aceite';
   return {ok:true,message:'Aceitação simulada. Nenhuma mensagem foi enviada.'};
  }
  if(q.status!=='Aceite'||!['deposit','ready'].includes(row.stage))return fail('Confirma primeiro a aceitação do orçamento.');
  if(!Number.isSafeInteger(row.paid)||row.paid<0||row.paid>row.total||!matchedPayments(q,data.cash,row.paid))
   return fail('Confirma a correspondência entre pagamentos e entradas de caixa.');
  const method=q.paymentMethod||'MB Way';
  if(action==='pay'){
   if(!Number.isSafeInteger(amount)||amount<=0||amount>row.balance)return fail('Indica um montante positivo até ao valor em falta.');
   const paymentId=fresh('DEMO-PAG-',new Set(data.cash.map(c=>c.paymentId)));
   const payment={id:paymentId,date,amount:amount/100,method,type:'payment'};
   const move={id:fresh('DEMO-CX-',new Set(data.cash.map(c=>c.id))),date:today,type:'Entrada',
    desc:'Pagamento orçamento '+q.id+' · '+q.client,method,value:payment.amount,source:'quote_payment',quoteId:q.id,paymentId};
   q.paymentHistory=[...(q.paymentHistory||[]),payment];
   q.depositPaid=(row.paid+amount)/100;
   data.cash.push(move);
   return {ok:true,message:'Pagamento simulado. A caixa do exemplo foi atualizada.'};
  }
  if(action!=='convert'||!row.ready||row.stage!=='ready'||row.paid<row.required||!row.eventDate||row.eventDate<today)
   return fail('Confirma o sinal e a data de entrega antes de converter.');
  const used=new Set([...data.orders.map(o=>o.id),...data.quotes.map(t=>t.orderId),...data.cash.map(c=>c.orderId)]);
  const id=fresh('DEMO-',used,901);
  const items=structuredClone(q.items).map((i,n)=>i.type==='free'?
   {...i,code:'ORC-EXTRA-'+String(n+1).padStart(2,'0'),type:'quote_extra'}:i);
  if(row.discount>0)items.push({type:'quote_discount',code:'ORC-DESCONTO',name:'Desconto do orçamento',qty:1,price:-row.discount/100,cost:0});
  const current=cents(items.reduce((sum,i)=>sum+i.qty*i.price,0));
  const adjustment=row.total-current;
  if(!Number.isSafeInteger(adjustment)||Math.abs(adjustment)>1)return fail('Revê o total das linhas e o desconto.');
  if(adjustment)items.push({type:'quote_adjustment',code:'ORC-AJUSTE',name:'Ajuste do orçamento',qty:1,price:adjustment/100,cost:0});
  const order={id,client:q.client,clientId:q.clientId,contact:q.contact,delivery:row.eventDate,payment:method,paid:row.paid/100,
   box:q.box||'',boxes:q.box?Math.max(1,Number(q.boxes)||1):0,boxCostSnapshot:q.boxCostSnapshot??0,
   status:'Confirmada',created:today,items,sourceQuoteId:q.id,notes:q.notes||'',
   quotePaymentTerms:q.paymentTerms,quoteBalanceDue:row.dueDate,
   paymentHistory:(q.paymentHistory||[]).map(p=>({...p,source:'quote'})),
   statusHistory:[{date,from:'—',to:'Confirmada',status:'Confirmada',source:'quote_conversion',quoteId:q.id}]};
  q.statusHistory=[...(q.statusHistory||[]),{date,from:q.status,to:'Convertido',status:'Convertido',source:'quote_conversion',orderId:id}];
  q.status='Convertido';q.orderId=id;
  data.orders.push(order);
  for(const move of data.cash){
   if(move.quoteId!==q.id)continue;
   move.orderId=id;
   move.desc='Sinal '+q.id+' → Encomenda '+id+' · '+q.client;
  }
  return {ok:true,message:'Encomenda '+id+' criada no exemplo. O pagamento não foi repetido.',order};
 }
 root.aeQuoteSimulationV1=aeQuoteSimulationV1;
 if(typeof module==='object'&&module.exports)module.exports={aeQuoteSimulationV1};
})(typeof window==='undefined'?globalThis:window);
