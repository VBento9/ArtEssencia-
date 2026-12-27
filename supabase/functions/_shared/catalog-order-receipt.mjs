// Only public labels, quantities and sale prices may appear in either email.
export function catalogExtrasEmail(extras, money){
 if(extras==null)return {lines:[],total:0};
 const label=v=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').trim():'';
 const name=label(extras.standard?.name);
 if(!Number.isInteger(extras.revision)||extras.revision<1||!name||Array.from(name).length>80||
    !Array.isArray(extras.items)||extras.items.length>30)throw Error('invalid_extras');
 const seen=new Set(),lines=['','Embalagens e extras'];
 let total=0;
 if(!extras.items.length)lines.push(name+' · incluída no preço');
 for(const item of extras.items){
  const title=label(item?.name);
  if(!title||Array.from(title).length>80||typeof item.id!=='string'||!item.id.trim()||seen.has(item.id)||
     !Number.isInteger(item.qty)||item.qty<1||item.qty>99||!Number.isInteger(item.price_cents)||
     item.price_cents<0||item.price_cents>999999)throw Error('invalid_extra_item');
  seen.add(item.id);
  const amount=item.qty*item.price_cents;
  total+=amount;
  lines.push(item.qty+' × '+title+' · '+money(item.price_cents)+' por unidade · '+money(amount));
 }
 if(total!==extras.total_cents)throw Error('invalid_extras_total');
 if(extras.items.length)lines.push('Total dos extras · '+money(total));
 return {lines,total};
}

// Server-only receipt formatter. Never accepts arbitrary recipient or unvalidated catalogue payload.
export function buildCatalogReceipt(request){
 const p=request?.personalization;
 if(p?.source!=='catalog'||p?.request_kind!=='catalog_contact'||p?.intent!=='order'||p?.privacy_consent!==true)throw Error('not_catalog_order');
 const to=String(request.email??'').trim().toLowerCase();
 if(to.length>180||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))throw Error('invalid_email');
 const id=String(request.request_id??'');
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw Error('invalid_request_id');
 const clean=(v,max=300)=>String(v??'').replace(/[\r\n\u0000-\u001f]+/g,' ').trim().slice(0,max);
 const money=c=>new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'}).format(c/100);
 const cents=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&Number.isSafeInteger(Math.round(v*100))?Math.round(v*100):null;
 const items=p.requested_order?.items;
 if(p.requested_order?.version!==2||!Array.isArray(items)||items.length<1||items.length>50)throw Error('invalid_order');
 let subtotal=0,quote=false;
 const ref=id.slice(0,8).toUpperCase();
 const lines=['Olá '+(clean(request.customer_name,120)||'')+',','','Recebemos o teu pedido. A ArtEssencia irá confirmar a disponibilidade, os valores e o prazo de produção.','','Referência do pedido: '+ref,'Estado: A aguardar confirmação.','','Resumo do pedido:'];
 for(let i=0;i<items.length;i++){
  const item=items[i],code=clean(item.product_ref,45),qty=item.quantity;
  if(!code||!Number.isInteger(qty)||qty<1||qty>9999)throw Error('invalid_line');
  const label=clean(request.products?.[i],200);
  const title=label.startsWith(code+' — ')?label:code;
  const unit=item.price_mode==='fixed'?cents(item.unit_price):null;
  if(unit===null||unit===0){quote=true;}else{subtotal+=unit*qty;if(!Number.isSafeInteger(subtotal))throw Error('invalid_total');}
  lines.push('',qty+' × '+title,unit!==null&&unit>0?'Preço unitário: '+money(unit)+' | Subtotal: '+money(unit*qty):'Preço sob consulta');
  if(Array.isArray(item.colors)&&item.colors.length)lines.push('Cores: '+item.colors.map(x=>clean(x,100)).filter(Boolean).join(', '));
  if(clean(item.fragrance))lines.push('Fragrância: '+clean(item.fragrance,200));
 }
 const promo=p.catalogPromotion;
 let total=subtotal;
 if(promo?.state==='reserved'){
  const discount=cents(promo.discount),promototal=cents(promo.total);
  if(discount===null||promototal===null||discount>subtotal||promototal!==subtotal-discount||
     (promo.subtotal!=null&&cents(promo.subtotal)!==subtotal))throw Error('invalid_promotion');
  total=promototal;
  lines.push('','Código promocional reservado: '+clean(promo.code,100));
  if(discount>0)lines.push('Desconto reservado: '+money(discount));
  if(promo.benefit)lines.push('Benefício promocional reservado; sujeito à confirmação do pedido.');
 }
 const extras=catalogExtrasEmail(p.catalogExtrasV1,money);
 lines.push('');
 if(quote)lines.push(subtotal>0?'Subtotal dos artigos com preço definido: '+money(total):'Preço sob consulta.');
 else lines.push('Total estimado dos artigos: '+money(total));
 lines.push(...extras.lines);
 if(quote)lines.push('Total final a confirmar.');
 else if(p.catalogExtrasV1?.items.length){
  if(!Number.isSafeInteger(total+extras.total))throw Error('invalid_total');
  lines.push('Total estimado da encomenda · '+money(total+extras.total));
 }
 const capacity=p.catalogCapacityV1;
 const date=String(p.capacity_mode==='completion_v1'?(capacity?.estimatedDate??''):(request.event_date??p.requested_delivery_date??''));
 if(p.capacity_mode==='completion_v1'&&capacity?.quote===true)lines.push('Previsão de conclusão: Sob consulta');
 else if(/^\d{4}-\d{2}-\d{2}$/.test(date))lines.push((p.capacity_mode==='completion_v1'?'Previsão de conclusão: ':'Data indicada no pedido: ')+date.split('-').reverse().join('/'));
 else if(p.capacity_mode==='completion_v1')lines.push('Previsão de conclusão: A confirmar');
 if(clean(request.notes,1500))lines.push('','Observações do pedido: '+clean(request.notes,1500));
 lines.push('','A data de entrega ou levantamento será combinada posteriormente. O envio deste pedido não implica pagamento nem constitui aceitação da encomenda.','','ArtEssencia — Ateliê Artesanal');
 return {to,subject:'ArtEssencia | Pedido recebido '+ref,text:lines.join('\n'),requestId:id,idempotencyKey:'catalog-receipt/'+id,templateKind:'catalog_order_received'};
}
