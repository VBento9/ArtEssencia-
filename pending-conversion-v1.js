/* A revisão lê as fichas e o planeamento. Só o chamador confirma o documento na Cloud. */
(()=>{
 'use strict';
 const text=value=>typeof value==='string'?value.trim():'';
 const showDay=date=>date.split('-').reverse().join('/');
 const dayMs=86400000;

 function materials(order,checks,warnings){
  try{
   const missing=productionMissingRecipesV1757([order]);
   if(missing.length)warnings.push('Confirma a ficha técnica de '+missing.map(x=>x.name).join(', ')+'.');
   if(productionUnresolvedLinesV148([order]).length||window.aeStockReadPendingV1?.()||window.stockReadActiveV1?.())
    return 'Stock por confirmar. Atualiza a disponibilidade antes de avançar.';
   const needs=productionOrderNeedsV12632(order),committed=productionCommittedNeedsV136(order.delivery);
   const shortages=[];
   for(const [name,qty] of Object.entries(needs)){
    const stock=stockByName(name),prior=Number(committed[name]||0);
    checks.push([name,qty,stock?.qty,prior]);
    if(!stock||!Number.isFinite(stock.qty)||!Number.isFinite(qty)||qty<=0||!Number.isFinite(prior)){
     warnings.push('Verifica a quantidade em stock e a ficha de '+name+'.');
     continue;
    }
    const free=Math.max(0,stock.qty-Math.max(0,prior));
    if(qty>free+1e-7)shortages.push(name+' · '+productionFmtQtyV12632(free)+' de '+productionFmtQtyV12632(qty)+' '+(stock.unit||''));
   }
   if(shortages.length){
    warnings.push(...shortages);
    return 'Materiais insuficientes após os compromissos até à data pretendida. Confirma a reposição.';
   }
   if(warnings.length||!Object.keys(needs).length)return 'Confirma manualmente a disponibilidade dos artigos.';
   return 'Sem faltas nos materiais previstos, contando com os compromissos até à data pretendida.';
  }catch{
   return 'Não foi possível calcular os materiais. Confirma a disponibilidade manualmente.';
  }
 }

 function deadline(order,today,checks,warnings){
  try{
   const inbox=window.ArtEssenciaCatalogCapacityInbox;
   const s=window.ArtEssenciaCapacityAdmin.snapshot(db,isOrderProduced,today,inbox?.requests()||[]);
   const units=rows=>rows.reduce((n,x)=>n+x.units,0);
   const result=window.ArtEssenciaCatalogCapacity.estimate({
    rules:s.c.rules,items:order.items.map(i=>({product:i.code,qty:i.qty})),date:today,
    loadByDate:Object.fromEntries(Array.from(s.byDate,([day,rows])=>[day,units(rows)])),
    unallocated:units(s.unplanned)
   });
   checks.push(result);
   if(!result.configured)warnings.push('Sem regra de capacidade aplicável. Confirma o prazo no planeamento.');
   else{
    if(result.quote)warnings.push('Capacidade sob consulta. Confirma o prazo no planeamento.');
    else if(result.estimatedDate>order.delivery)
     warnings.push('A conclusão estimada em '+showDay(result.estimatedDate)+' é posterior à data pretendida.');
    if(!inbox?.ready())warnings.push('Confirma os compromissos do Catálogo Digital antes de aceitar o prazo.');
   }
  }catch{
   warnings.push('Não foi possível consultar a capacidade. Confirma o prazo no planeamento.');
  }
 }

 function plan(data,kind){
  const errors=[],warnings=[],items=[],checks=[];
  const client=text(data?.client),contact=text(data?.contact),email=text(data?.email);
  const today=productionLisbonTodayV1(),delivery=text(data?.desiredDate);
  if(kind!=='order'&&kind!=='quote')errors.push('Escolhe o destino do pedido.');
  if(data?.status!=='ready')errors.push('Marca o pedido como «Confirmado para conversão».');
  if(!client)errors.push('Indica o cliente.');
  if(!contact&&(kind==='order'||!email))errors.push(kind==='order'?'Indica o telefone do cliente.':'Indica o telefone ou o email do cliente.');
  if(contact&&(!/^[+\d\s().-]+$/.test(contact)||!validCustomerPhone(contact)))errors.push('Confirma o telefone do cliente.');
  if(email&&!validCustomerEmail(email))errors.push('Confirma o email do cliente.');
  const dated=validEventDateV1284(delivery)&&delivery>=today;
  if(!dated)errors.push('Indica uma data pretendida válida a partir de hoje.');
  const days=dated?(Date.parse(delivery)-Date.parse(today))/dayMs:0;
  const validUntil=kind==='quote'&&dated?new Date(Date.parse(today)+Math.min(7,days)*dayMs).toISOString().slice(0,10):'';
  const lines=Array.isArray(data?.items)?data.items:[];
  if(!lines.length)errors.push('Adiciona pelo menos um artigo.');
  let cents=0;
  for(const [i,line] of lines.entries()){
   const code=text(line?.code),label='Artigo '+(i+1)+' · ';
   const rows=code?(db.products||[]).filter(p=>p?.code===code):[];
   const p=rows[0];
   if(rows.length!==1||!text(p.name)||!productUsableV1803(p)){
    errors.push(label+'seleciona uma referência ativa e sem duplicados.');
    continue;
   }
   const raw=typeof line.qty==='number'?String(line.qty):text(line.qty);
   const qty=Number(raw);
   if(!/^[1-9]\d{0,5}$/.test(raw)){
    errors.push(label+'indica uma quantidade inteira entre 1 e 999 999.');
    continue;
   }
   const unit=Math.round((Number(p.price)+Number.EPSILON)*100);
   if(!['number','string'].includes(typeof p.price)||!(unit>0)||unit>100000000||cents+unit*qty>999999999999){
    errors.push(label+'confirma o preço de venda na ficha de '+p.name+'.');
    continue;
   }
   cents+=unit*qty;
   items.push({code,name:p.name,qty,price:unit/100});
   checks.push([p._rid,p.category,p.manufactured]);
  }
  let availability='Completa os dados para verificar a disponibilidade.';
  if(dated&&items.length&&items.length===lines.length){
   const order={items,delivery};
   availability=materials(order,checks,warnings);
   deadline(order,today,checks,warnings);
   if(typeof deliveryClosureIsClosed==='function'&&deliveryClosureIsClosed(delivery))warnings.push('O calendário assinala esta data como encerrada. Revê o dia de entrega.');
   if(days<2)warnings.push('Prazo curto. Confirma a hora e a possibilidade de concluir os artigos a tempo.');
   if(kind==='quote'&&days<3)warnings.push('Revê no orçamento a data de pagamento do saldo antes de enviar.');
  }
  const notes=[text(data?.personalization)?'Personalização: '+text(data.personalization):'',text(data?.notes)].filter(Boolean).join('\n');
  const result={errors,warnings,items,total:cents/100,availability,validUntil};
  // Uma alteração de preços, stock, calendário ou destinatário invalida a revisão em curso.
  const signature=JSON.stringify([kind,today,client,contact,email,delivery,notes,result,checks]);
  return {...result,signature,client,contact,email,delivery,notes,today,balanceDays:Math.min(3,days)};
 }

 function prepare(data,kind,id){
  const r=plan(data,kind);
  if(r.errors.length)throw Error(r.errors[0]);
  if(!text(id))throw Error('Confirma a referência antes de avançar.');
  const quote=kind==='quote';
  const items=r.items.map(line=>{
   const p=db.products.find(x=>x.code===line.code);
   return {...line,...(quote?{type:'product'}:{category:p.category||''}),
    ...productCostSnapshotV134(p,quote?'quote_catalog':'sale_save_v1769')};
  });
  const common={id,clientId:null,created:r.today,client:r.client,contact:r.contact,email:r.email,items,notes:r.notes,
   box:'',boxes:0,boxCostSnapshot:0,paymentHistory:[]};
  if(quote)return {...common,status:'Rascunho',eventDate:r.delivery,validUntil:r.validUntil,orderId:null,
   depositPaid:0,discount:0,discountType:'none',discountValue:0,paymentTerms:'50_50',depositPct:50,
   balanceDays:r.balanceDays,paymentMethod:'MB Way',statusHistory:[{date:new Date().toISOString(),status:'Rascunho',source:'create'}]};
  return {...common,status:'Pedido',delivery:r.delivery,payment:'Dinheiro',paid:0,promoCode:'',discountTotal:0,
   subtotal:r.total,total:r.total};
 }

 window.aePendingConversionV1=Object.freeze({plan,document:prepare});
})();
