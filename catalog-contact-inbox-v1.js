/* ArtEssencia — Receção do catálogo: encomendas em Vendas, contactos em Orçamentos.
   Não cria encomendas operacionais automaticamente. */
(()=>{
 'use strict';
 const root=document.getElementById('catalogDirectInboxV1');
 const state=document.getElementById('catalogDirectInboxStateV1');
 const count=document.getElementById('catalogDirectInboxCountV1');
 const button=document.getElementById('catalogDirectInboxRefreshV1');
 if(!root||!state||!button)return;
 let pending=false,records=[];
 let noticeOwner='',noticeSeen=new Set();
 function element(tag,text,css){
  const node=document.createElement(tag);if(text!==undefined)node.textContent=String(text);
  if(css)node.style.cssText=css;return node;
 }
 const orders=document.getElementById('orders');
 const quotes=document.getElementById('quotes');
 let orderRoot,orderState,orderCount,orderButton,orderTabs;
 let orderFilter='new';const orderFilters=[['new','Pendentes'],['reviewing','Em análise'],['converted','Confirmadas'],['dismissed','Recusadas / arquivadas']];
 const activeStatus=s=>['new','reviewing'].includes(s);
 if(orders){
  const section=element('section',undefined,'padding:16px;margin-bottom:14px');
  section.id='catalogOrderInboxSectionV1';section.className='card';
  const heading=element('div',undefined,'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap');
  const title=element('div');
  const h=element('h2','Encomendas recebidas do Catálogo Digital');h.className='section-title';h.style.margin='0';
  title.append(h,element('small','Pedidos de compra pendentes de confirmação. Ainda não integram a produção nem os movimentos financeiros.'));
  const controls=element('div',undefined,'display:flex;gap:8px;align-items:center');
  orderCount=element('span','—');orderCount.className='badge';
  orderButton=element('button','Atualizar encomendas');orderButton.type='button';orderButton.className='btn';
  controls.append(orderCount,orderButton);heading.append(title,controls);
  orderState=element('p','Seleciona Atualizar encomendas para consultar a Cloud.');orderState.setAttribute('role','status');orderState.setAttribute('aria-live','polite');orderState.className='muted';
  orderRoot=element('div');orderRoot.id='catalogOrderInboxV1';
  orderTabs=element('div',undefined,'display:flex;flex-wrap:wrap;gap:8px;margin:12px 0');orderTabs.setAttribute('aria-label','Estado das encomendas');
  section.append(heading,orderState,orderTabs,orderRoot);
  const toolbar=orders.querySelector('.orders-toolbar');
  if(toolbar)toolbar.after(section);else orders.prepend(section);
 }
 const isOrder=r=>r?.personalization?.intent==='order';
 function setState(text){state.textContent=text;if(orderState)orderState.textContent=text}
 function line(parent,title,value){
  const p=element('p',undefined,'margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.45');
  const label=element('strong',title+' ');p.append(label,document.createTextNode(String(value||'—')));parent.append(p);
 }
 function message(kind){
  return kind==='order'?'Encomenda do Catálogo':kind==='favorites'?'Informações sobre favoritos':kind==='general'?'Contacto geral':'Pedido de informação';
 }
 function render(){
  renderGroup(root,count,records.filter(r=>!isOrder(r)),false);
  if(orderRoot){const purchases=records.filter(isOrder);orderTabs.replaceChildren();
   for(const [key,label] of orderFilters){const b=element('button',label+' ('+purchases.filter(r=>r.status===key).length+')');b.type='button';b.className=key===orderFilter?'btn primary':'btn';b.setAttribute('aria-pressed',String(key===orderFilter));b.onclick=()=>{orderFilter=key;render()};orderTabs.append(b);}
   renderGroup(orderRoot,orderCount,purchases.filter(r=>r.status===orderFilter),true);orderCount.textContent=purchases.filter(r=>activeStatus(r.status)).length+' por tratar';}
 }
 function businessReplyLink(r,userAgent){
  const num=String(r.phone||'').replace(/[^0-9]/g,'');
  if(num.length<9||num.length>15)return null;
  const phone=num.length===9?'351'+num:num;
  const text='Olá '+(r.customer_name||'')+'! Recebemos o teu pedido ArtEssencia (ref. '+String(r.request_id||'').slice(0,8).toUpperCase()+'). Obrigado pelo contacto.';
  const params='phone='+phone+'&text='+encodeURIComponent(text);
  const android=/Android/i.test(userAgent||'');
  return {android,phone,text,href:android?'intent://send?'+params+'#Intent;scheme=whatsapp;package=com.whatsapp.w4b;end':'https://web.whatsapp.com/send?'+params};
 }
 function renderGroup(target,total,rows,orderGroup){
  target.replaceChildren();
  const active=rows.filter(r=>['new','reviewing'].includes(r.status));
  total.textContent=active.length+' por tratar';
  if(!rows.length){target.append(element('p',orderGroup?'Não existem encomendas neste estado.':'Não existem contactos diretos recebidos do catálogo.','color:#735f50;padding:10px 0'));return}
  for(const r of rows){
   const card=element('article',undefined,'padding:12px;border:1px solid #d8cbbd;border-radius:10px;margin:9px 0;background:#fffaf5');
   const summary=element('div',undefined,'display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px');
   const kind=String(r.personalization?.intent||'information');
   const header=element('strong',(r.customer_name||'Cliente')+' · '+message(kind));
   const date=element('small',r.created_at?new Date(r.created_at).toLocaleString('pt-PT'):'');
   summary.append(header,date);card.append(summary);
   line(card,'Estado:',r.status==='new'?(orderGroup?'Pendente de confirmação':'Novo'):r.status==='reviewing'?'Em análise':r.status==='dismissed'?(orderGroup?'Recusada / arquivada':'Arquivado'):r.status==='converted'?'Convertida em encomenda':r.status);
   line(card,'Referência:',String(r.request_id||'').slice(0,8).toUpperCase());
   line(card,'Produto(s):',Array.isArray(r.products)&&r.products.length?r.products.join(', '):'Pedido geral');
   if(orderGroup){line(card,'Data pretendida:',requestedDate(r)||'Não indicada (pedido anterior)');
    const submitted=r.personalization?.requested_order;
    if(submitted?.version===2&&Array.isArray(submitted.items)){submitted.items.forEach((item,i)=>{const entry=element('div',undefined,'border-top:1px solid #d8cbbd;margin-top:8px;padding-top:6px');line(entry,'Artigo '+(i+1)+':',r.products?.[i]||item.product_ref);renderRequested(entry,requestedOrder({personalization:{requested_order:item}}));card.append(entry);});}
    else renderRequested(card,requestedOrder(r));}
   line(card,'Mensagem:',r.notes||'');
   line(card,'Contacto:',r.phone||'');
   if(r.email)line(card,'Email:',r.email);
   const actions=element('div',undefined,'display:flex;gap:8px;flex-wrap:wrap;margin-top:10px');
   const reply=businessReplyLink(r,navigator.userAgent);
   if(reply){
    const link=element('a','Responder por WhatsApp Business');
    link.className='btn';link.href=reply.href;
    if(!reply.android){link.target='_blank';link.rel='noopener noreferrer';link.title='Confirma que o WhatsApp Web está ligado à conta Business.';}
    actions.append(link);
    const copy=element('button','Copiar resposta');copy.type='button';copy.className='btn';
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(reply.text);toast('Resposta copiada. Abre o contacto '+reply.phone+' no WhatsApp Business.');}catch{toast('Não foi possível copiar. Abre o contacto no WhatsApp Business.');}};
    actions.append(copy);
   }
   if(orderGroup&&['new','reviewing'].includes(r.status)){
    const review=element('button','Rever e confirmar encomenda');review.className='btn primary';review.type='button';
    review.onclick=()=>reviewOrder(r);actions.append(review);
   }
   if(orderGroup&&r.status==='converted'&&r.personalization?.linked_order_id){
    const view=element('button','Ver encomenda '+r.personalization.linked_order_id);view.className='btn';view.type='button';
    view.onclick=()=>{const id=r.personalization.linked_order_id;if(db.orders.some(o=>o.id===id))showOrder(id);else toast('Sincroniza a Cloud para abrir esta encomenda.');};
    actions.append(view);
   }
   for(const [status,label] of [['reviewing','Em análise'],['dismissed',orderGroup?'Recusar encomenda':'Arquivar']]){
    if(r.status==='converted'||(orderGroup&&!activeStatus(r.status)))continue;
    if(status===r.status)continue;
    const b=element('button',label);b.className='btn';b.type='button';
    b.onclick=()=>{if(orderGroup&&status==='dismissed'&&!window.confirm('Recusar esta encomenda? O pedido ficará no histórico.'))return;void changeStatus(r,status);};
    actions.append(b);
   }
   card.append(actions);target.append(card);
  }
 }
 function requestedDate(r){const value=String(r.personalization?.requested_delivery_date||r.event_date||'');return /^\d{4}-\d{2}-\d{2}$/.test(value)?value:'';}
 function renderRequested(parent,requested){if(requested.qty!==null)line(parent,'Quantidade:',requested.qty);line(parent,'Cores:',requested.colors||'Não indicadas');line(parent,'Fragrância:',requested.fragrance||'Não indicada');line(parent,'Preço unitário solicitado:',requested.price!==null?euro(requested.price):'A confirmar');}
 let confirming=false;
 function requestedOrder(r){
  const submitted=r.personalization?.requested_order;
  if(submitted&&typeof submitted==='object'&&submitted.version===1){
   return {structured:true,qty:Number.isInteger(submitted.quantity)&&submitted.quantity>0?submitted.quantity:null,
    colors:Array.isArray(submitted.colors)?submitted.colors.map(String).join(', '):'',fragrance:String(submitted.fragrance||''),
    price:submitted.price_mode==='fixed'&&typeof submitted.unit_price==='number'&&Number.isFinite(submitted.unit_price)&&submitted.unit_price>=0?submitted.unit_price:null};
  }
  // Old requests contain free text. Only recognise explicit labels, never infer an unknown choice.
  const notes=String(r.notes||'');
  const label=name=>{const re=new RegExp('(?:^|\\n)'+name+':[ \\t]*([^\\n]+)','i');return notes.match(re)?.[1]?.trim()||'';};
  const q=label('Quantidade');
  return {structured:false,qty:/^[1-9][0-9]{0,3}$/.test(q)?Number(q):null,colors:label('Cores pretendidas'),fragrance:label('Fragrância pretendida'),price:null};
 }
 // Pure internal calculator. Uses the existing tariff units and never fetches a route.
 function manualDeliveryEstimateV1(pricing,km,minutes,shares){
  const int=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('Confirma os parâmetros de custos das entregas.');return BigInt(v);};
  if(!pricing||!Number.isFinite(km)||km<=0||!Number.isFinite(minutes)||minutes<=0)throw Error('Indica distância e tempo de viagem de ida e volta.');
  const metres=int(Math.round(km*1000),1,1000000),seconds=int(Math.round(minutes*60),1,86400);
  const consumption=int(pricing.consumptionWhPerKm,0,5000),electricity=int(pricing.electricityCentsPerKwh,0,10000),charge=int(pricing.chargingPermille,1000,3000);
  const wear=int(pricing.wearCentsPerKm,0,10000),hourly=int(pricing.hourlyCents,0,100000),stop=int(pricing.serviceSeconds,0,86400);
  const share=int(shares,1,20),step=int(pricing.roundingStepCents,1,100),maxDistance=int(pricing.maxRoundTripMetres,1,1000000),maxFee=int(pricing.maxFeeCents,1,1000000);
  if(metres>maxDistance)throw Error('Percurso superior ao limite configurado.');
  const denominator=9000000000n*share;
  const numerator=metres*consumption*electricity*charge*9n+metres*wear*9000000n+seconds*hourly*2500000n+stop*hourly*2500000n*share;
  const estimatedCents=(numerator+denominator/2n)/denominator;
  const suggestedCents=((numerator+denominator*step-1n)/(denominator*step))*step;
  if(suggestedCents>maxFee)throw Error('Estimativa superior ao limite de portes configurado.');
  return {estimatedCost:Number(estimatedCents)/100,suggestedFee:Number(suggestedCents)/100};
 }
 function reviewOrder(r){
  if(confirming||!activeStatus(r.status)||document.getElementById('catalogOrderReviewV1'))return;
  const submitted=r.personalization?.requested_order;
  const rows=submitted?.version===2?submitted.items.map(item=>({
   ref:item.product_ref, requested:requestedOrder({personalization:{requested_order:item}})
  })):[{ref:String(r.personalization?.product_ref||'').trim(),requested:requestedOrder(r)}];
  const products=(db.products||[]).filter(p=>!productArchivedV1803(p));
  const findProduct=ref=>products.find(p=>String(p.code).toUpperCase()===String(ref||'').toUpperCase());
  if(rows.some(row=>row.ref&&!findProduct(row.ref))){setState('Um artigo original está indisponível. Revê a ficha antes de confirmar.');return;}
  const dialog=element('dialog');dialog.id='catalogOrderReviewV1';
  dialog.style.cssText='max-width:min(580px,94vw);max-height:88vh;overflow:auto;padding:20px;border:1px solid #d8cbbd;border-radius:12px;width:100%';
  const form=element('form');form.style.cssText='display:grid;gap:12px';
  form.append(element('h2','Confirmar encomenda do catálogo'));
  line(form,'Cliente:',r.customer_name);line(form,'Contacto:',r.phone);if(r.email)line(form,'Email:',r.email);line(form,'Pedido original:',r.notes);line(form,'Data pretendida pelo cliente:',requestedDate(r)||'Não indicada (pedido anterior)');
  form.append(element('p',rows[0].requested.structured?'Dados enviados pelo cliente. As opções solicitadas estão bloqueadas para evitar alterações involuntárias.':'Pedido antigo: os dados explícitos foram recuperados da mensagem. Confirma os elementos que não foram registados.','font-size:13px;color:#735f50'));
  const field=(title,input)=>{const label=element('label',undefined,'display:grid;gap:4px');label.append(element('strong',title),input);form.append(label);return input;};
  const controls=rows.map(({ref,requested},index)=>{
   const product=findProduct(ref);
   if(rows.length>1)form.append(element('h3','Artigo '+(index+1)+' · '+product.name));
   const select=field('Produto',element('select'));select.required=true;
   const blank=element('option','Seleciona o artigo');blank.value='';select.append(blank);
   for(const p of products){const option=element('option',p.code+' — '+p.name);option.value=p.code;select.append(option);}
   if(product){select.value=product.code;select.disabled=true;}
   const qty=field('Quantidade confirmada',element('input'));qty.type='number';qty.min='1';qty.max='10000';qty.step='1';qty.required=true;if(requested.qty!==null){qty.value=String(requested.qty);qty.readOnly=requested.structured;}
   const price=field('Preço unitário (€)',element('input'));price.type='number';price.min='0';price.max='100000';price.step='0.01';price.required=true;
   function setPrice(){price.value=requested.price!==null?String(requested.price):'';price.readOnly=requested.price!==null;}
   select.addEventListener('change',setPrice);setPrice();
   const colors=field('Cor(es) acordada(s)',element('input'));colors.maxLength=200;colors.value=requested.colors;colors.readOnly=requested.structured;
   const fragrance=field('Fragrância acordada',element('input'));fragrance.maxLength=200;fragrance.value=requested.fragrance;fragrance.readOnly=requested.structured;
   return {select,qty,price,colors,fragrance};
  });
  const delivery=field('Data de entrega acordada',element('input'));delivery.type='date';delivery.required=true;delivery.min=todayISO();if(requestedDate(r)>=delivery.min)delivery.value=requestedDate(r);
  const payment=field('Meio de pagamento acordado',element('select'));payment.required=true;
  for(const v of ['','Dinheiro','MB Way','Transferência','Outro']){const o=element('option',v||'Seleciona');o.value=v;payment.append(o);}
  const notes=field('Notas adicionais',element('textarea'));notes.maxLength=1000;
  form.append(element('h3','Levantamento ou entrega'));
  const method=field('Modalidade acordada',element('select'));method.required=true;
  for(const [v,t] of [['','Seleciona'],['pickup','Levantamento'],['local_delivery','Entrega ao cliente']]){const o=element('option',t);o.value=v;method.append(o);}
  const locality=field('Localidade da entrega',element('input'));locality.maxLength=150;locality.placeholder='Ex.: Fundão';
  const fee=field('Valor a cobrar pela entrega (€)',element('input'));fee.type='number';fee.min='0';fee.max='10000';fee.step='0.01';fee.placeholder='0 para oferta';
  const cost=field('Custo estimado da deslocação (€) — opcional',element('input'));cost.type='number';cost.min='0';cost.max='10000';cost.step='0.01';cost.placeholder='Não calculado';
  const distance=field('Distância total de ida e volta (km)',element('input'));distance.type='number';distance.min='0.001';distance.max='1000';distance.step='0.001';
  const travel=field('Tempo total de condução, ida e volta (min)',element('input'));travel.type='number';travel.min='1';travel.max='1440';travel.step='1';
  const shares=field('Encomendas na mesma deslocação',element('input'));shares.type='number';shares.min='1';shares.max='20';shares.step='1';shares.value='1';
  const calculate=element('button','Calcular custo e sugerir portes');calculate.type='button';calculate.className='btn';form.append(calculate);
  const estimateStatus=element('small','Introduz os valores do percurso. Por defeito, uma única entrega suporta a deslocação.');estimateStatus.setAttribute('role','status');form.append(estimateStatus);
  const tariff=element('button','Consultar tarifário da localidade');tariff.type='button';tariff.className='btn';form.append(tariff);
  const tariffStatus=element('small','O valor é definido internamente. A consulta não altera o tarifário.');tariffStatus.setAttribute('role','status');form.append(tariffStatus);
  const copyTotal=element('button','Copiar valor final para comunicar ao cliente');copyTotal.type='button';copyTotal.className='btn';
  const deliveryFields=[locality,fee,cost,distance,travel,shares];
  let tariffBusy=false;
  function syncMethod(){
   const local=method.value==='local_delivery';
   for(const el of deliveryFields){el.parentElement.hidden=!local;el.disabled=!local;}
   locality.required=local;fee.required=local;tariff.hidden=!local;tariffStatus.hidden=!local;
   calculate.hidden=!local;estimateStatus.hidden=!local;
   if(!local){locality.value='';fee.value='';cost.value='';distance.value='';travel.value='';shares.value='1';}
  }
  calculate.onclick=()=>{
   if(confirming||method.value!=='local_delivery')return;
   try{
    if(!distance.value||!travel.value||!shares.value||!distance.checkValidity()||!travel.checkValidity()||!shares.checkValidity())throw Error('Confirma distância, tempo e número de entregas.');
    const pricing=db.settings?.shopDelivery?.distancePricing;
    const estimate=manualDeliveryEstimateV1(pricing,Number(distance.value),Number(travel.value),Number(shares.value));
    cost.value=estimate.estimatedCost.toFixed(2);
    estimateStatus.textContent='Custo estimado: '+euro(estimate.estimatedCost)+' · Sugestão de portes: '+euro(estimate.suggestedFee)+'. Confirma o valor a cobrar.';
    // Preserve the owner's existing agreed amount; do not silently overwrite it.
    if(fee.value.trim()==='')fee.value=estimate.suggestedFee.toFixed(2);
    reviseTotal();
   }catch(e){estimateStatus.textContent=String(e.message||e)+' Podes preencher os valores manualmente.';}
  };
  for(const input of [distance,travel,shares])input.addEventListener('input',()=>{
   cost.value='';consent.checked=false;estimateStatus.textContent='Percurso alterado — recalcula o custo. Confirma os portes antes de comunicar.';refreshTotal();
  });
  function fulfillmentValue(){
   if(method.value==='pickup')return {method:'pickup',fee:0,locality:'',estimated_cost:0,accepted:consent.checked};
   if(method.value!=='local_delivery'||!locality.value.trim()||fee.value.trim()===''||!fee.checkValidity()||!cost.checkValidity())return null;
   return {method:'local_delivery',locality:locality.value.trim(),fee:Number(fee.value),estimated_cost:cost.value.trim()===''?null:Number(cost.value),accepted:consent.checked};
  }
  tariff.onclick=async()=>{
   if(tariffBusy||confirming||method.value!=='local_delivery')return;
   const name=locality.value.trim();if(!name){tariffStatus.textContent='Indica primeiro a localidade.';return;}
   tariffBusy=true;tariff.disabled=true;
   try{
    const {c,user}=await client();if(user.id!==r.user_id)throw Error('A conta mudou.');
    const {data,error}=await c.rpc('artessencia_list_delivery_zones_v1');if(error)throw error;
    if(!Array.isArray(data))throw Error('Tarifário indisponível.');
    if(method.value!=='local_delivery'||locality.value.trim()!==name)return;
    const norm=s=>String(s||'').trim().normalize('NFC').toLocaleLowerCase('pt-PT');
    const matches=data.filter(z=>z.active===true&&norm(z.locality)===norm(name)&&Number.isSafeInteger(Number(z.fee_cents))&&z.fee_cents!==null&&Number(z.fee_cents)>=0&&Number(z.fee_cents)<=1000000);
    if(matches.length!==1){tariffStatus.textContent='Sem tarifa ativa inequívoca. Define o valor manualmente.';return;}
    fee.value=(Number(matches[0].fee_cents)/100).toFixed(2);consent.checked=false;refreshTotal();
    tariffStatus.textContent='Tarifa existente sugerida. Confirma ou ajusta antes de comunicar.';
   }catch(e){tariffStatus.textContent='Não foi possível consultar a tarifa. Podes definir o valor manualmente.';}
   finally{tariffBusy=false;tariff.disabled=false;}
  };
  form.append(element('small','A encomenda ficará confirmada e por pagar. Os campos em falta devem ser acordados com o cliente antes da confirmação.'));
  const total=element('strong','Total: —');
  function productsAmount(){
   return controls.every(c=>c.qty.value&&c.price.value&&c.qty.checkValidity()&&c.price.checkValidity())?Math.round(controls.reduce((sum,c)=>sum+Number(c.qty.value)*Number(c.price.value),0)*100)/100:null;
  }
  function refreshTotal(){
   const subtotal=productsAmount(),f=fulfillmentValue();
   total.textContent=subtotal===null?'Total: —':!f?'Artigos: '+euro(subtotal)+' · Entrega por acordar':'Artigos: '+euro(subtotal)+' · Entrega: '+euro(f.fee)+' · Total: '+euro(subtotal+f.fee);
   copyTotal.disabled=subtotal===null||!f;
  }
  function reviseTotal(){consent.checked=false;refreshTotal();}
  const consent=element('input');consent.type='checkbox';consent.required=true;
  for(const c of controls){for(const input of Object.values(c))input.addEventListener('input',reviseTotal);c.select.addEventListener('change',reviseTotal);}
  method.addEventListener('change',()=>{syncMethod();reviseTotal();});
  for(const input of [locality,fee,cost,delivery,payment])input.addEventListener('input',reviseTotal);
  copyTotal.onclick=async()=>{
   const subtotal=productsAmount(),f=fulfillmentValue();if(subtotal===null||!f)return;
   const message='Olá! O valor dos artigos da tua encomenda ArtEssencia é '+euro(subtotal)+'. '+(f.method==='pickup'?'Levantamento sem portes.':'Entrega em '+f.locality+': '+euro(f.fee)+'.')+' Total: '+euro(subtotal+f.fee)+'. Aguardamos a tua confirmação. Obrigado!';
   try{await navigator.clipboard.writeText(message);toast('Mensagem copiada. Envia-a ao cliente e aguarda aceitação.');}catch{toast('Não foi possível copiar. Comunica o total apresentado.');}
  };
  form.append(total,copyTotal);syncMethod();refreshTotal();
  const label=element('label',undefined,'display:flex;align-items:center;gap:8px');label.append(consent,document.createTextNode('A cliente aceitou os artigos, personalização, modalidade de entrega, portes, valor final e pagamento.'));form.append(label);
  const result=element('p');result.setAttribute('role','status');form.append(result);
  const actions=element('div',undefined,'display:flex;gap:8px;flex-wrap:wrap');
  const cancel=element('button','Cancelar');cancel.type='button';cancel.className='btn';cancel.onclick=()=>dialog.close();
  const submit=element('button','Confirmar encomenda');submit.type='submit';submit.className='btn primary';
  const analyse=element('button','Em análise'),reject=element('button','Recusar encomenda');for(const b of [analyse,reject]){b.type='button';b.className='btn';}
  async function reviewStatus(next){if(confirming)return;if(next==='dismissed'&&!window.confirm('Recusar esta encomenda? O pedido ficará no histórico.'))return;confirming=true;for(const b of [cancel,submit,analyse,reject])b.disabled=true;try{if(await changeStatus(r,next))dialog.close();else result.textContent='Não foi possível guardar a decisão. Atualiza os pedidos e tenta novamente.';}finally{confirming=false;for(const b of [cancel,submit,analyse,reject])b.disabled=false;}}
  analyse.onclick=()=>reviewStatus('reviewing');reject.onclick=()=>reviewStatus('dismissed');analyse.hidden=r.status==='reviewing';actions.append(cancel,analyse,reject,submit);form.append(actions);
  dialog.addEventListener('cancel',e=>{if(confirming)e.preventDefault();});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(confirming||tariffBusy||!form.reportValidity())return;
   const fulfillment=fulfillmentValue();if(!fulfillment||!fulfillment.accepted)return;
   confirming=true;for(const b of [submit,cancel,analyse,reject])b.disabled=true;
   try{
    if(!navigator.onLine)throw Error('É necessária ligação à Cloud.');
    const {c,user}=await client();if(user.id!==r.user_id)throw Error('A conta mudou. Atualiza os pedidos.');
    const orderId=await nextManualOrderId();
    const items=controls.map(({select,qty,price,colors,fragrance})=>{
     const p=db.products.find(p=>p.code===select.value&&!productArchivedV1803(p));
     if(!p)throw Error('Artigo indisponível. Volta a verificar.');
     return ensureLineDetailedCostSnapshotV1769(ensureLineCostSnapshotV134({code:p.code,name:p.name,category:p.category||'',qty:Number(qty.value),price:Number(price.value),color:colors.value.trim(),fragrance:fragrance.value.trim()},'catalog_confirmation'),'catalog_confirmation');
    });
    const orderNotes=['Pedido do catálogo '+r.request_id,r.notes,notes.value].filter(Boolean).join('\n');
    const {data,error}=await c.rpc('artessencia_confirm_catalog_order_v1',{p_request:r.request_id,p_order:{id:orderId,items,delivery:delivery.value,payment:payment.value,notes:orderNotes,fulfillment}});
    if(error)throw error;
    if(data?.order?.sourceCatalogRequestId!==r.request_id||!data.order.id)throw Error('Resposta da Cloud por confirmar.');
    if(cloudUser?.id!==user.id)throw Error('A conta mudou. Atualiza os pedidos.');
    const local=db.orders.find(o=>o.id===data.order.id||o._rid===data.order._rid);
    if(local&&local.sourceCatalogRequestId!==r.request_id)throw Error('Conflito de referência; sincroniza a Cloud.');
    if(!local){
     captureOrderTechnicalSnapshotV1757(data.order,false);
     db.orders.push(data.order);
     ensureClientsFromOrders();
    }
    // A repetição após falha local também tem de tentar persistir a encomenda.
    if(!save())throw Error('Encomenda confirmada na Cloud; falta concluir a gravação local.');
    r.status='converted';r.personalization={...r.personalization,linked_order_id:data.order.id};
    dialog.close();render();go('orders');showOrder(data.order.id);
    setState((data.reused?'Encomenda já confirmada: ':'Encomenda confirmada: ')+data.order.id+' · sincroniza a Cloud para atualizar os restantes dispositivos.');
    void load();
   }catch(error){result.textContent='Confirmação por verificar: '+String(error?.message||error)+'. Podes repetir sem criar uma segunda encomenda.';}
   finally{confirming=false;for(const b of [submit,cancel,analyse,reject])b.disabled=false;}
  });
  dialog.append(form);document.body.append(dialog);dialog.showModal();
 }
 async function client(){
  if(typeof cloudClient==='undefined'||!cloudClient)throw Error('Cloud desligada');
  const {data,error}=await cloudClient.auth.getUser();
  if(error||!data?.user)throw Error('Inicia sessão na Cloud');
  return {c:cloudClient,user:data.user};
 }
 async function load(){
  if(pending)return;
  pending=true;button.disabled=true;if(orderButton)orderButton.disabled=true;setState('A carregar pedidos do catálogo…');
  try{
   const {c,user}=await client();
   if(records.some(r=>r.user_id!==user.id)){records=[];render();}
   const {data,error}=await c.from('artessencia_shop_event_requests')
    .select('request_id,user_id,customer_name,phone,email,products,personalization,notes,status,created_at,event_date')
    .eq('user_id',user.id)
    .eq('personalization->>request_kind','catalog_contact')
    .order('created_at',{ascending:false}).limit(100);
   if(error)throw error;
   records=Array.isArray(data)?data:[];render();
   if(noticeOwner!==user.id){noticeOwner=user.id;noticeSeen=new Set();}
   notifyNewOrder();
   state.textContent='Contactos de informação, favoritos e pedidos gerais; encomendas em Vendas.';
   if(orderState)orderState.textContent='Pedidos de compra recebidos do Catálogo Digital. Revê os dados e confirma apenas após acordo com o cliente.';
  }catch(e){records=[];render();setState('Não foi possível consultar pedidos: '+String(e?.message||e))}
  finally{pending=false;button.disabled=false;if(orderButton)orderButton.disabled=false}
 }
 async function changeStatus(row,status){
  if(!['reviewing','dismissed'].includes(status)||(isOrder(row)&&!activeStatus(row.status)))return false;
  try{
   const {c,user}=await client();
   if(user.id!==row.user_id)throw Error('A conta mudou. Atualiza os pedidos.');
   const {data,error}=await c.from('artessencia_shop_event_requests')
    .update({status,updated_at:new Date().toISOString()})
    .eq('user_id',user.id).eq('request_id',row.request_id)
    .eq('personalization->>request_kind','catalog_contact').eq('status',row.status).neq('status','converted')
    .select('request_id,status').single();
   if(error||!data)throw error||Error('Sem confirmação da Cloud');
   row.status=status;render();setState('Estado guardado na Cloud.');return true;
  }catch(e){setState('Não foi possível guardar: '+String(e?.message||e));return false;}
 }
 function notifyNewOrder(){
  if(!orders||document.visibilityState==='hidden'||confirming||document.querySelector('dialog[open], [aria-modal="true"]'))return;
  const row=records.filter(r=>isOrder(r)&&r.status==='new'&&!noticeSeen.has(r.request_id)).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')))[0];
  if(!row)return;
  const d=element('dialog');d.id='catalogNewOrderNoticeV1';d.style.cssText='max-width:min(460px,90vw);border:1px solid #d8cbbd;border-radius:12px;padding:20px';
  d.append(element('h2','Nova encomenda do Catálogo'));
  line(d,'Cliente:',row.customer_name);line(d,'Data pretendida:',requestedDate(row)||'Não indicada (pedido anterior)');line(d,'Artigos:',(row.products||[]).join(', '));
  const actions=element('div',undefined,'display:flex;flex-wrap:wrap;gap:8px;margin-top:12px');
  const later=element('button','Rever mais tarde'),review=element('button','Rever encomenda');for(const b of [later,review]){b.type='button';b.className='btn';}review.className='btn primary';
  later.onclick=()=>d.close();review.onclick=()=>{d.close();orderFilter='new';go('orders');render();reviewOrder(row);};
  actions.append(later,review);d.append(actions);d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);
  try{d.showModal();noticeSeen.add(row.request_id);}catch(e){d.remove();}
 }
 let lastRefresh=0;
 function refreshIfVisible(){
  const visible=screen=>screen&&!screen.classList.contains('hidden')&&screen.getClientRects().length;
  if(document.visibilityState==='hidden')return;
  if(!visible(quotes)&&!visible(orders)&&!(typeof cloudUser!=='undefined'&&cloudUser?.id))return;
  notifyNewOrder();
  if(pending||confirming||Date.now()-lastRefresh<90000)return;
  lastRefresh=Date.now();
  void load();
 }
 const refresh=()=>{lastRefresh=Date.now();void load()};
 button.addEventListener('click',refresh);
 if(orderButton)orderButton.addEventListener('click',refresh);
 // Atualizar ao entrar no módulo; a verificação periódica é apenas uma salvaguarda.
 if(quotes&&typeof MutationObserver!=='undefined'){
  const observer=new MutationObserver(refreshIfVisible);
  observer.observe(quotes,{attributes:true,attributeFilter:['class','hidden','style']});
  if(orders)observer.observe(orders,{attributes:true,attributeFilter:['class','hidden','style']});
 }
 document.addEventListener('visibilitychange',refreshIfVisible);
 setInterval(refreshIfVisible,30000);
 refreshIfVisible();
})();
