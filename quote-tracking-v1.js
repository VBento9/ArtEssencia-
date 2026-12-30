/* Acompanhamento de orçamentos. Leitura pura, datas civis e montantes em cêntimos. */
(function(root){
 'use strict';
 const text=x=>typeof x==='string'||Number.isSafeInteger(x)?String(x).trim():'';
 const list=x=>Array.isArray(x)?x.filter(r=>r&&typeof r==='object'&&!Array.isArray(r)):[];
 const number=x=>(typeof x==='number'||typeof x==='string'&&x.trim()!=='')&&Number.isFinite(Number(x));
 const validDate=x=>{
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return '';
  const d=new Date(x+'T12:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===x?x:'';
 };
 function cents(x){
  if(!number(x)||Number(x)<0)return null;
  const n=Math.round(Number(x)*100);
  return Number.isSafeInteger(n)?n:null;
 }
 function index(rows,key){
  const map=new Map();
  for(const row of rows){
   const id=text(row[key]);
   if(!id)continue;
   if(!map.has(id))map.set(id,[]);
   map.get(id).push(row);
  }
  return value=>map.get(text(value))||[];
 }
 function aeQuoteTrackingV1(data,today){
  const quotes=list(data?.quotes),orders=list(data?.orders);
  const byQuote=index(quotes,'id'),byClaim=index(quotes,'orderId');
  const byOrder=index(orders,'id'),bySource=index(orders,'sourceQuoteId');
  const products=index(list(data?.products),'code'),now=validDate(today);
  return quotes.map(q=>{
   const issues=new Set(),warn=message=>issues.add(message);
   const id=text(q.id),oid=text(q.orderId),status=text(q.status)||'Rascunho';
   const closed=['Expirado','Recusado','Cancelado','Cancelada'].includes(status);
   const claims=bySource(id),direct=byOrder(oid);
   const convertedBefore=!!q.convertedAt||list(q.statusHistory).some(h=>h.status==='Convertido'||h.to==='Convertido');
   const linked=!!(oid||claims.length||status==='Convertido'||convertedBefore||q.orderId!=null&&q.orderId!=='');
   let order=null;
   if(!id||byQuote(id).length!==1)warn('Referência de orçamento em falta ou repetida.');
   if(linked){
    if(oid&&direct.length===1&&claims.length===1&&direct[0]===claims[0]&&byClaim(oid).length===1&&
     byQuote(id).length===1&&direct[0].id===q.orderId&&direct[0].sourceQuoteId===q.id)order=direct[0];
    else warn('Ligação à encomenda em falta, repetida ou incoerente.');
    // O vínculo continua declarado, mas a ficha não pode exibir dados de outro cliente.
    if(order&&text(q.clientId)&&text(order.clientId)&&text(q.clientId)!==text(order.clientId)){
     warn('A encomenda indica outro cliente.');
     order=null;
    }
   }
   if(!now)warn('Data de referência por confirmar.');
   const validUntil=validDate(q.validUntil),eventDate=validDate(q.eventDate);
   const expired=!!(!linked&&['Enviado','Rascunho'].includes(status)&&validUntil&&validUntil<now);
   if(!closed&&!linked){
    if(!['Rascunho','Enviado','Aceite'].includes(status))warn('Estado por confirmar.');
    if(!text(q.client))warn('Cliente por identificar.');
    if(!validUntil)warn('Validade por confirmar.');
    if(expired)warn('A validade terminou sem aceitação registada.');
    if(!eventDate)warn('Definir a data de entrega ou do evento.');
    else if(eventDate<now)warn('A data de entrega ou do evento já passou.');
   }
   const lines=Array.isArray(q.items)?q.items:[];
   const amountsOK=!!lines.length&&lines.every(l=>number(l?.qty)&&Number(l.qty)>0&&cents(l.price)!=null);
   if(!amountsOK)warn('Artigos, quantidades ou preços por confirmar.');
   if(!linked&&!closed)for(const l of lines){
    if(!l)continue;
    if(l.type==='free'){
     if(!text(l.name))warn('Linha personalizada sem descrição.');
    }else{
     const found=products(l.code),p=found[0];
     if(found.length!==1||p.code!==l.code||p.archivedV1803||p.active===false)warn('Artigo em falta, inativo ou com referência ambígua.');
    }
   }
   const dt=q.discountType||'fixed',dv=q.discountValue??q.discount??0;
   const discountOK=dt==='none'||(['fixed','percent'].includes(dt)&&cents(dv)!=null&&(dt!=='percent'||Number(dv)<=100));
   if(!discountOK)warn('Desconto por confirmar.');
   const calc=amountsOK&&discountOK?quoteCalc(q):null;
   const sub=cents(calc?.sub),discount=cents(calc?.disc),quoteTotal=cents(calc?.total),quotePaid=cents(q.depositPaid);
   if(sub==null||discount==null||quoteTotal==null||!quoteTotal)warn('Total do orçamento por confirmar.');
   if(quotePaid==null||quoteTotal!=null&&quotePaid>quoteTotal)warn('Montante recebido por confirmar.');
   const history=new Set();
   let recorded=0;
   if(q.paymentHistory!=null&&(!Array.isArray(q.paymentHistory)||list(q.paymentHistory).length!==q.paymentHistory.length))warn('Histórico de pagamentos por confirmar.');
   for(const p of list(q.paymentHistory)){
    const ref=text(p.id),amount=cents(p.amount);
    if(ref&&history.has(ref)||amount==null)warn('Histórico de pagamentos por confirmar.');
    if(ref)history.add(ref);
    recorded+=amount||0;
   }
   // Os registos antigos podem ter pagamentos anteriores ao histórico detalhado.
   if(quotePaid!=null&&recorded>quotePaid)warn('O histórico excede o valor recebido.');
   const terms=q.paymentTerms||'50_50',days=q.balanceDays??(terms==='100_upfront'?0:3);
   const model={...q,paymentTerms:terms,balanceDays:days};
   const pct=quoteDepositPct(model);
   const termsOK=['50_50','100_upfront','custom'].includes(terms)&&
    (terms!=='custom'||number(q.depositPct)&&Number(q.depositPct)>0&&Number(q.depositPct)<=100);
   const daysOK=number(days)&&Number.isSafeInteger(Number(days))&&Number(days)>=0;
   if(!termsOK||!daysOK)warn('Condições de pagamento por confirmar.');
   // A conversão nativa aceita pago + 0,001 € >= sinal. Mostrar o menor valor inteiro
   // em cêntimos que satisfaz a mesma condição, mesmo com percentagens fracionárias.
   const threshold=termsOK&&quoteTotal!=null?quoteDepositRequired(model):NaN;
   const base=Math.floor(threshold*100);
   const required=Number.isSafeInteger(base)?base+(base/100+.001<threshold?1:0):null;
   if(quoteTotal!=null&&required!=null&&required>quoteTotal)warn('Rever o arredondamento do sinal.');
   // Comparar também o valor efetivo usado na conversão. Arredondar o recebido
   // a cêntimos pode esconder uma insuficiência num pagamento antigo.
   const uncertainDeposit=!linked&&status==='Aceite'&&quotePaid!=null&&required!=null&&
    (quotePaid>=required)!==(Number(q.depositPaid)+.001>=threshold);
   if(uncertainDeposit)warn('Confirma o valor recebido antes de converter. O arredondamento altera o sinal em falta.');
   // A conversão guarda o prazo acordado. Só as fichas antigas precisam do cálculo original.
   const savedDue=order?.quoteBalanceDue,delivery=validDate(order?.delivery);
   const dueDate=pct===100?'':savedDue?validDate(savedDue):eventDate&&daysOK?validDate(quoteBalanceDueDate(model)):'';
   if((eventDate||savedDue)&&pct<100&&!dueDate)warn('Prazo de pagamento por confirmar.');
   if(order?.delivery&&!delivery)warn('Data de entrega da encomenda por confirmar.');
   let total=quoteTotal,paid=quotePaid;
   if(linked){
    // A encomenda já traz o sinal. Não adicionar pagamentos, histórico ou movimentos da caixa.
    total=null;paid=null;
    if(order){
     if(closed||order.voidedAt||order.promoReconciliationPending?.newOrder||
        !['Confirmada','Em produção','Pronta','Entregue'].includes(order.status))warn('Estado da encomenda por confirmar.');
     else{
      if(Array.isArray(order.items)&&order.items.length&&order.items.every(l=>number(l?.qty)&&Number(l.qty)>0&&number(l.price))){
       try{total=cents(calcOrder(order).total)}catch{total=null}
      }
      paid=cents(order.paid);
      if(total==null||paid==null||paid>total||paid<quotePaid)warn('Valores da encomenda por confirmar.');
     }
    }
   }
   const missing=uncertainDeposit||required==null||paid==null?null:Math.max(0,required-paid);
   const balance=total==null||paid==null||paid>total||closed?null:total-paid;
   const stage=issues.size?'review':linked?'converted':closed?'closed':
    status==='Rascunho'?'draft':status==='Enviado'?'sent':missing?'deposit':'ready';
   const ready=stage==='ready';
   let nextDate='',nextLabel='Sem prazo ativo';
   if(expired){nextDate=validUntil;nextLabel='Validade ultrapassada'}
   else if(stage==='review'){
    if(!linked&&eventDate&&eventDate<now){nextDate=eventDate;nextLabel='Entrega ultrapassada'}
    else nextLabel='Rever orçamento';
   }else if(stage==='draft'||stage==='sent'){
    nextDate=validUntil;nextLabel='Validade';
    if(eventDate<validUntil){nextDate=eventDate;nextLabel='Entrega'}
   }else if(!closed){
    const remainingDelivery=order?.status==='Entregue'?'':delivery||eventDate;
    if(balance&&dueDate&&(!remainingDelivery||dueDate<=remainingDelivery)){nextDate=dueDate;nextLabel='Saldo até'}
    else if(remainingDelivery){nextDate=remainingDelivery;nextLabel='Entrega'}
   }
   const overdue=!!(nextDate&&nextDate<now);
   return {q,total,sub,discount,paid,required,missing,balance,dueDate,validUntil,eventDate,delivery,stage,ready,order,
    issues:[...issues],nextDate,nextLabel,overdue,quoteTotal,quotePaid,pct,linked,expired,status};
  });
 }
 root.aeQuoteTrackingV1=aeQuoteTrackingV1;
 if(typeof module==='object'&&module.exports)module.exports={aeQuoteTrackingV1};
})(typeof window==='undefined'?globalThis:window);
