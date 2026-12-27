/* ArtEssencia — Receção do catálogo: encomendas em Encomendas, contactos em Orçamentos.
   Não cria encomendas operacionais automaticamente. */
(()=>{
 'use strict';
 const root=document.getElementById('catalogDirectInboxV1');
 const state=document.getElementById('catalogDirectInboxStateV1');
 const count=document.getElementById('catalogDirectInboxCountV1');
 const button=document.getElementById('catalogDirectInboxRefreshV1');
 if(!root||!state||!button)return;
 let pending=null,records=[],capacityRecords=[],capacityOwner='',capacityReady=false;
 let notification=null;
 const requestFields='request_id,user_id,customer_name,phone,email,products,personalization,notes,status,created_at,event_date';
 let noticeOwner='',noticeSeen=new Set();
 let receiptStates=new Map(),receiptHistory=new Map(),receiptStatusReady=false;
 const communicationRetryPending=new Set();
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
 function receiptLabel(row,ready,state,kind='receipt'){
  if(!row.email)return 'Sem email registado';
  if(!ready)return 'Estado indisponível — atualiza os pedidos';
  if(!state)return kind==='confirmation'&&['new','reviewing'].includes(row.status)?'Aguarda confirmação da encomenda':'Sem registo de envio automático';
  const labels={pending:'A aguardar envio',processing:'Envio em processamento',retry:'Nova tentativa prevista',sent:'Enviado ao fornecedor de email',review:'Requer revisão manual'};
  return (labels[state.status]||'Estado por confirmar')+(Number.isInteger(state.attempts)&&state.attempts>0?' · '+state.attempts+' tentativa(s)':'');
 }
 async function refreshReceiptStates(c,rows){
  receiptStates=new Map();receiptHistory=new Map();receiptStatusReady=false;
  const ids=rows.filter(isOrder).map(r=>r.request_id).filter(Boolean);
  if(!ids.length){receiptStatusReady=true;return;}
  try{
   const {data,error}=await c.rpc('artessencia_catalog_communication_history_v3',{p_requests:ids.slice(0,100)});
   if(error||!Array.isArray(data))return;
   const requested=new Set(ids);
   for(const r of data){
    if(!requested.has(r.request_id)||!['receipt','confirmation'].includes(r.kind)||!Number.isInteger(r.send_no)||r.send_no<1||r.send_no>3)continue;
    const key=r.request_id+':'+r.kind;
    const history=receiptHistory.get(key)||[];
    if(!history.some(h=>h.send_no===r.send_no))history.push(r);
    history.sort((a,b)=>a.send_no-b.send_no);
    receiptHistory.set(key,history);receiptStates.set(key,history[history.length-1]);
   }
   receiptStatusReady=true;
  }catch{/* Receipt metadata must not block the order inbox. */}
 }
 function canRequestCommunicationRetry(row,ready,state){
  return !!(row.email&&ready&&state&&['retry','review'].includes(state.status)&&Number.isInteger(state.attempts)&&state.attempts>0&&state.attempts<6);
 }
 async function requestCommunicationRetry(row,kind){
  const key=row.request_id+':'+kind;
  if(communicationRetryPending.has(key)||!['receipt','confirmation'].includes(kind)||!canRequestCommunicationRetry(row,receiptStatusReady,receiptStates.get(key)))return;
  if(!window.confirm('Solicitar nova tentativa de envio do '+(kind==='receipt'?'resumo do pedido':'email de confirmação')+'? O servidor verificará se ainda é possível fazê-lo em segurança.'))return;
  communicationRetryPending.add(key);render();
  try{
   const {c,user}=await client();
   if(user.id!==row.user_id)throw Error('owner_changed');
   const {data,error}=await c.rpc('artessencia_retry_catalog_communication_v1',{p_request:row.request_id,p_kind:kind});
   if(error)throw error;
   if(data===true)toast('Nova tentativa solicitada. O email ainda não foi enviado.');
   else toast('Não foi possível solicitar nova tentativa em segurança. Consulta o estado ou contacta o cliente manualmente.');
  }catch{toast('Não foi possível confirmar a solicitação. Atualiza os pedidos antes de repetir.');}
  finally{communicationRetryPending.delete(key);await load();render();}
 }
 function canRequestCommunicationResend(row,ready,state,now=Date.now()){
  return !!(row.email&&row.status!=='dismissed'&&ready&&state?.status==='sent'&&Number.isInteger(state.send_no)&&state.send_no>=1&&state.send_no<3&&Number.isFinite(Date.parse(state.updated_at))&&Date.parse(state.updated_at)<=now-120000);
 }
 async function requestCommunicationResend(row,kind){
  const key=row.request_id+':'+kind,state=receiptStates.get(key);
  if(communicationRetryPending.has(key)||!['receipt','confirmation'].includes(kind)||!canRequestCommunicationResend(row,receiptStatusReady,state))return;
  if(!window.confirm('Reenviar o '+(kind==='receipt'?'resumo original do pedido':'email de confirmação')+' para '+row.email+'? Será criado um novo envio, preservando o histórico.'))return;
  communicationRetryPending.add(key);render();
  try{
   const {c,user}=await client();
   if(user.id!==row.user_id)throw Error('owner_changed');
   const {data,error}=await c.rpc('artessencia_resend_catalog_communication_v1',{p_request:row.request_id,p_kind:kind,p_expected_send_no:state.send_no});
   if(error)throw error;
   if(data===true)toast('Reenvio solicitado. O email ainda não foi enviado.');
   else toast('Reenvio não autorizado: verifica o estado, os dados da encomenda ou o limite de reenvios.');
  }catch{toast('Não foi possível confirmar o pedido de reenvio. Atualiza antes de repetir.');}
  finally{communicationRetryPending.delete(key);await load();render();}
 }
 function renderCommunicationStatus(card,row,kind){
  const key=row.request_id+':'+kind,state=receiptStates.get(key);
  line(card,kind==='receipt'?'Resumo por email:':'Confirmação por email:',receiptLabel(row,receiptStatusReady,state,kind));
  const history=receiptHistory.get(key)||[];
  if(history.length>1){
   const details=element('details'),summary=element('summary','Histórico de envios ('+history.length+')');details.append(summary);
   for(const h of history){
    const stamp=Number.isFinite(Date.parse(h.updated_at))?new Date(h.updated_at).toLocaleString('pt-PT'):'Data indisponível';
    line(details,h.send_no===1?'Original:':'Reenvio '+(h.send_no-1)+':',receiptLabel(row,true,h,kind)+' · '+stamp);
   }
   card.append(details);
  }
  if(canRequestCommunicationResend(row,receiptStatusReady,state)){
   const b=element('button',kind==='receipt'?'Reenviar resumo':'Reenviar confirmação');
   b.type='button';b.className='btn';b.disabled=communicationRetryPending.has(key);
   b.onclick=()=>void requestCommunicationResend(row,kind);card.append(b);
  }
  if(canRequestCommunicationRetry(row,receiptStatusReady,state)){
   const b=element('button',kind==='receipt'?'Nova tentativa — resumo':'Nova tentativa — confirmação');
   b.type='button';b.className='btn';b.disabled=communicationRetryPending.has(key);
   b.onclick=()=>void requestCommunicationRetry(row,kind);card.append(b);
  }
 }
 function message(kind){
  return kind==='order'?'Encomenda do Catálogo':kind==='favorites'?'Informações sobre favoritos':kind==='general'?'Contacto geral':'Pedido de informação';
 }
 function render(){
  if(typeof renderShopCapacityAgenda==='function')renderShopCapacityAgenda();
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
   if(orderGroup){renderDeliveryDates(card,r);
    const submitted=r.personalization?.requested_order;
    if(submitted?.version===2&&Array.isArray(submitted.items)){submitted.items.forEach((item,i)=>{const entry=element('div',undefined,'border-top:1px solid #d8cbbd;margin-top:8px;padding-top:6px');line(entry,'Artigo '+(i+1)+':',r.products?.[i]||item.product_ref);renderRequested(entry,requestedOrder({personalization:{requested_order:item}}));card.append(entry);});}
    else renderRequested(card,requestedOrder(r));
    renderPromotion(card,r);
    renderExtras(card,r,true);
   }
   line(card,'Mensagem:',r.notes||'');
   line(card,'Contacto:',r.phone||'');
   if(r.email)line(card,'Email:',r.email);
    if(orderGroup){renderCommunicationStatus(card,r,'receipt');renderCommunicationStatus(card,r,'confirmation');}
   const actions=element('div');actions.className='ae-catalog-action-group';actions.setAttribute('role','group');actions.setAttribute('aria-label','Ações do pedido');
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
    review.classList.add('ae-catalog-action-main');review.onclick=()=>reviewOrder(r);actions.prepend(review);
   }
   if(orderGroup&&r.status==='converted'&&r.personalization?.linked_order_id){
    const view=element('button','Ver encomenda '+r.personalization.linked_order_id);view.className='btn';view.type='button';
    view.classList.add('ae-catalog-action-main');view.onclick=()=>{const id=r.personalization.linked_order_id;if(db.orders.some(o=>o.id===id))showOrder(id);else toast('Sincroniza a Cloud para abrir esta encomenda.');};
    actions.prepend(view);
   }
   for(const [status,label] of [['reviewing','Em análise'],['dismissed',orderGroup?'Recusar encomenda':'Arquivar']]){
    if(r.status==='converted'||(orderGroup&&!activeStatus(r.status)))continue;
    if(status===r.status)continue;
    const b=element('button',label);b.className=orderGroup&&status==='dismissed'?'btn ae-catalog-action-danger':'btn';b.type='button';
    b.onclick=()=>{if(orderGroup&&status==='dismissed'&&!window.confirm('Recusar esta encomenda? O pedido ficará no histórico.'))return;void changeStatus(r,status);};
    actions.append(b);
   }
   card.append(actions);target.append(card);
  }
 }
 function requestedDate(r){
  return validDay(r.personalization?.requested_delivery_date)||validDay(r.event_date);
 }
 function validDay(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return '';
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value?value:'';
 }
 function displayDay(value){return value.split('-').reverse().join('/')}
 function renderDeliveryDates(parent,r){
  const requested=requestedDate(r),capacity=r.personalization?.catalogCapacityV1;
  const estimate=capacity?.quote?'':validDay(capacity?.estimatedDate);
  line(parent,'Data pretendida de entrega:',displayDay(requested)||'Não registada');
  line(parent,'Conclusão estimada:',capacity?.quote?'Sob consulta':displayDay(estimate)||'A confirmar');
  if(requested&&estimate&&requested<estimate&&activeStatus(r.status)){
   parent.append(element('small','A data pretendida é anterior à conclusão estimada. Confirma o prazo com o cliente.','display:block;color:#833e18;margin:5px 0'));
  }
 }
 function promotionOf(r){
  const p=r.personalization?.catalogPromotion;
  if(!p||typeof p.code!=='string'||!p.code.trim()||![p.subtotal,p.discount,p.total].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)||(p.benefit?!(p.discount===0&&typeof p.benefit.label==='string'&&p.benefit.label.trim()&&(p.benefit.kind==='custom'||(p.benefit.kind==='product'&&Number.isInteger(p.benefit.units)&&p.benefit.units>0))):p.discount<=0)||Math.abs(p.subtotal-p.discount-p.total)>0.005||!['reserved','transferred','released'].includes(p.state))return null;
  return p;
 }
 function confirmedPromotionMatches(order,p,extraCents=0){
  if(!order||order.campaignPromo?.code!==p.code||![order.discountTotal,order.total].every(v=>typeof v==='number'&&Number.isFinite(v))||Math.abs(order.discountTotal-p.discount)>0.005||Math.round(order.total*100)!==Math.round(p.total*100)+extraCents)return false;
  const gifts=Array.isArray(order.items)?order.items.filter(item=>item?.promoGiftCode===p.code):[];
  if(!p.benefit)return gifts.length===0&&!order.promoCustomBenefit;
  if(p.benefit.kind==='product'){
   const gift=gifts[0];
   return gifts.length===1&&!order.promoCustomBenefit&&gift.name===p.benefit.label&&gift.qty===p.benefit.units&&gift.price===0&&String(gift.variant||'')===String(p.benefit.variant||'');
  }
  if(p.benefit.kind==='custom')return gifts.length===0&&order.promoCustomBenefit?.label===p.benefit.label&&typeof order.promoCustomBenefit.status==='string'&&order.promoCustomBenefit.status.length>0;
  return false;
 }
 function renderPromotion(parent,r){
  const p=promotionOf(r);
  if(!p){if(r.personalization?.catalogPromotion)parent.append(element('p','Dados promocionais por verificar na Cloud.','color:#a12727'));return;}
  const panel=element('section',undefined,'border:1px solid #d8cbbd;border-radius:8px;padding:10px;margin:8px 0;background:#f6eee5');
  panel.append(element('strong','Benefício promocional'));
  line(panel,'Código:',p.code);line(panel,'Subtotal:',euro(p.subtotal));line(panel,'Desconto:',euro(p.discount));line(panel,'Total dos artigos:',euro(p.total));
  if(p.benefit)line(panel,'Oferta:',(p.benefit.kind==='product'?p.benefit.units+' × ':'')+p.benefit.label+(p.benefit.variant?' · '+p.benefit.variant:''));
  line(panel,'Reserva:',p.state==='reserved'?'Reservado neste pedido':p.state==='transferred'?'Transferido para a encomenda':'Reserva libertada — histórico');
  if(p.state==='transferred')panel.append(element('small','Consulta a encomenda confirmada para o estado atual do código.'));
  parent.append(panel);
 }
 function renderRequested(parent,requested){if(requested.ready)line(parent,'Origem:','Peça pronta');if(requested.qty!==null)line(parent,'Quantidade:',requested.qty);line(parent,'Cores:',requested.colors||'Não indicadas');line(parent,'Fragrância:',requested.fragrance||'Não indicada');line(parent,'Preço unitário solicitado:',requested.price!==null?euro(requested.price):'A confirmar');}
 // O pedido guarda as opções e os preços acordados, mesmo se o catálogo mudar.
 function validExtras(x){
  if(!Number.isInteger(x?.revision)||x.revision<1||typeof x.standard?.name!=='string'||!x.standard.name.trim()||!Array.isArray(x.items)||x.items.length>30)return false;
  const seen=new Set();
  const choice=x.bag_choice;
  if(choice!==undefined&&(!['joint','individual','review'].includes(choice?.mode)||
     (choice.mode!=='review'&&(typeof choice.style!=='string'||!choice.style.trim()||choice.style.length>50))))return false;
  let price=0,cost=0,bags=0;
  for(const item of x.items){
   if(typeof item?.id!=='string'||!item.id||seen.has(item.id)||typeof item.name!=='string'||!item.name.trim()||
      (item.replaces_box!==undefined&&typeof item.replaces_box!=='boolean')||
      (item.stock_ref!==undefined&&(typeof item.stock_ref!=='string'||item.stock_ref.length>200))||
      !Number.isInteger(item.qty)||item.qty<1||item.qty>99||
      ![item.price_cents,item.cost_cents].every(v=>Number.isInteger(v)&&v>=0&&v<=999999))return false;
   if(item.bag_size!==undefined){
    if(typeof item.bag_size!=='string'||!item.bag_size.trim()||item.bag_size.length>20||!item.stock_ref?.trim())return false;
    bags+=item.qty;
   }
   seen.add(item.id);price+=item.qty*item.price_cents;cost+=item.qty*item.cost_cents;
  }
  if(choice?.mode==='joint'?bags!==1:choice?.mode==='individual'?bags<2||bags>99:bags!==0)return false;
  return x.total_cents===price&&x.cost_cents===cost;
 }
 function extrasMatch(expected,order){
  const actual=order.catalogExtrasV1;
  if(!validExtras(actual)||actual.revision!==expected.revision||actual.standard.name!==expected.standard.name||actual.items.length!==expected.items.length)return false;
  if(actual.bag_choice?.mode!==expected.bag_choice?.mode||actual.bag_choice?.style!==expected.bag_choice?.style)return false;
  if(!actual.items.every(item=>{
   const chosen=expected.items.find(x=>x.id===item.id);
   return chosen&&(chosen.replaces_box===true)===(item.replaces_box===true)&&
    ['qty','price_cents','cost_cents','name','stock_ref','bag_size'].every(k=>chosen[k]===item[k]);
  }))return false;
  if(!Number.isFinite(order.total)||!Array.isArray(order.items))return false;
  const articles=order.items.reduce((s,i)=>s+Math.round(i.qty*i.price*100),0);
  return Math.round(order.total*100)===Math.max(0,articles-Math.round((order.discountTotal||0)*100))+expected.total_cents;
 }
 function renderExtras(parent,r,showTotal=false){
  const extras=r.personalization?.catalogExtrasV1;
  if(extras==null)return;
  if(!validExtras(extras)){parent.append(element('p','Embalagens e extras por verificar. Atualiza os pedidos antes de confirmar.','color:#a12727'));return;}
  const panel=element('section',undefined,'border:1px solid #d8cbbd;border-radius:8px;padding:10px;margin:8px 0;background:#f8f6f1;min-width:0');
  panel.append(element('strong','Embalagens e extras'));
  const choice=extras.bag_choice;
  if(choice?.mode==='review')panel.append(element('p','Pedido de avaliação de saco conjunto. Nenhum saco cobrado ou reservado. Combina a embalagem com o cliente antes de confirmar.','color:#79421d;font-weight:600'));
  else if(choice)line(panel,choice.mode==='joint'?'Saco conjunto':'Sacos individuais',choice.style);
  if(!extras.items.length)line(panel,extras.standard.name,'Incluída no preço');
  for(const item of extras.items)line(panel,item.qty+' × '+item.name+(item.bag_size?' · tamanho '+item.bag_size:''),euro(item.price_cents/100)+' por unidade · '+euro(item.qty*item.price_cents/100));
  if(extras.items.length)line(panel,'Total dos extras',euro(extras.total_cents/100));
  if(!showTotal){
   // A cópia local pode estar desatualizada. Só a Cloud decide se a reserva é possível.
   const refs=new Map();
   for(const item of extras.items){
    if(item.stock_ref)refs.set(item.stock_ref,(refs.get(item.stock_ref)||0)+item.qty);
    else line(panel,item.name,'Sem ligação ao stock · sem desconto automático');
    if(item.replaces_box)line(panel,item.name,'Substitui a embalagem da encomenda. Mantém os materiais da ficha técnica.');
   }
   let reservations;
   if(refs.size&&typeof catalogReservedBagsV1==='function'){
    try{reservations=catalogReservedBagsV1();}catch{/* Reservas locais por confirmar. */}
   }
   for(const [ref,needed] of refs){
    const matches=(db.stock||[]).filter(s=>s.name===ref);
    const amount=matches.length===1&&['un','unidade','unidades','uni'].includes(String(matches[0].unit||'').trim().toLowerCase())?matches[0].qty:null;
    const reserved=reservations&&Object.prototype.hasOwnProperty.call(reservations,ref)?reservations[ref]:0;
    let hint='confirma a referência em Stock';
    if(Number.isFinite(amount)){
     hint=amount+' em stock';
     if(reservations&&Number.isSafeInteger(reserved)&&reserved>=0){
      const free=Math.max(0,amount-reserved);
      hint+=' · '+free+(free===1?' livre':' livres')+' · '+reserved+(reserved===1?' reservada':' reservadas');
      if(free<needed)hint+=' · quantidade insuficiente neste dispositivo';
     }else hint+=' · reservas por confirmar';
    }
    line(panel,'Stock de '+ref,needed+(needed===1?' un. necessária':' un. necessárias')+' · '+hint);
   }
   if(refs.size)panel.append(element('small','Ao confirmar, a Cloud verifica o stock e reserva as unidades. O desconto ocorre ao concluir a produção. Se anulares a produção, o stock é reposto.'));
  }
  if(showTotal&&extras.items.length){
   const promo=promotionOf(r),items=r.personalization.requested_order?.items;
   const canSum=Array.isArray(items)&&items.length&&items.every(i=>i.price_mode==='fixed'&&Number.isFinite(i.unit_price)&&Number.isInteger(i.quantity));
   const articleCents=promo?Math.round(promo.total*100):canSum&&!r.personalization.catalogPromotion?items.reduce((s,i)=>s+Math.round(i.unit_price*100)*i.quantity,0):null;
   line(panel,'Total da encomenda',articleCents===null?'A confirmar':euro((articleCents+extras.total_cents)/100));
  }
  parent.append(panel);
 }
 let confirming=false;
 function requestedOrder(r){
  const submitted=r.personalization?.requested_order;
  if(submitted&&typeof submitted==='object'&&submitted.version===1){
   return {structured:true,ready:submitted.fulfillment==='ready',qty:Number.isInteger(submitted.quantity)&&submitted.quantity>0?submitted.quantity:null,
    colors:Array.isArray(submitted.colors)?submitted.colors.map(String).join(', '):'',fragrance:String(submitted.fragrance||''),fragranceId:String(submitted.fragrance_id||''),
    price:submitted.price_mode==='fixed'&&typeof submitted.unit_price==='number'&&Number.isFinite(submitted.unit_price)&&submitted.unit_price>=0?submitted.unit_price:null};
  }
  // Old requests contain free text. Only recognise explicit labels, never infer an unknown choice.
  const notes=String(r.notes||'');
  const label=name=>{const re=new RegExp('(?:^|\\n)'+name+':[ \\t]*([^\\n]+)','i');return notes.match(re)?.[1]?.trim()||'';};
  const q=label('Quantidade');
  return {structured:false,qty:/^[1-9][0-9]{0,3}$/.test(q)?Number(q):null,colors:label('Cores pretendidas'),fragrance:label('Fragrância pretendida'),price:null};
 }
 function reviewOrder(r){
  if(confirming||!activeStatus(r.status)||document.getElementById('catalogOrderReviewV1'))return;
  const extras=r.personalization?.catalogExtrasV1;
  if(extras!=null&&!validExtras(extras)){setState('Embalagens e extras por verificar. Atualiza os pedidos antes de confirmar.');return;}
  const promotion=promotionOf(r);
  if(r.personalization?.catalogPromotion&&(!promotion||promotion.state!=='reserved')){setState('Reserva promocional por verificar. Atualiza os pedidos antes de confirmar.');return;}
  const submitted=r.personalization?.requested_order;
  const rows=submitted?.version===2?submitted.items.map(item=>({
   ref:item.product_ref, requested:requestedOrder({personalization:{requested_order:item}})
  })):[{ref:String(r.personalization?.product_ref||'').trim(),requested:requestedOrder(r)}];
  const products=(db.products||[]).filter(p=>!productArchivedV1803(p));
  const findProduct=ref=>products.find(p=>String(p.code).toUpperCase()===String(ref||'').toUpperCase());
  if(rows.some(row=>row.ref&&!findProduct(row.ref))){setState('Um artigo original está indisponível. Revê a ficha antes de confirmar.');return;}
  const dialog=element('dialog');dialog.id='catalogOrderReviewV1';dialog.setAttribute('aria-labelledby','catalogOrderReviewTitleV1');
  dialog.style.cssText='box-sizing:border-box;max-width:min(580px,94vw);max-height:88vh;overflow:auto;padding:20px;border:1px solid #d8cbbd;border-radius:12px;width:100%';
  dialog.style.maxHeight='88dvh';
  const form=element('form');form.style.cssText='display:grid;gap:12px';
  const title=element('h2','Confirmar encomenda do catálogo');title.id='catalogOrderReviewTitleV1';form.append(title);
  line(form,'Cliente:',r.customer_name);line(form,'Contacto:',r.phone);if(r.email)line(form,'Email:',r.email);line(form,'Pedido original:',r.notes);renderDeliveryDates(form,r);
  form.append(element('p',rows[0].requested.structured?'Dados enviados pelo cliente. As opções solicitadas estão bloqueadas para evitar alterações involuntárias.':'Pedido antigo: os dados explícitos foram recuperados da mensagem. Confirma os elementos que não foram registados.','font-size:13px;color:#735f50'));
  const field=(title,input)=>{const label=element('label',undefined,'display:grid;gap:4px');label.append(element('strong',title),input);form.append(label);return input;};
  const controls=rows.map(({ref,requested},index)=>{
   const product=findProduct(ref);
   if(rows.length>1)form.append(element('h3','Artigo '+(index+1)+' · '+product.name));
   if(submitted?.version===2&&submitted.items.some(i=>i.fulfillment==='ready')){
    form.append(element('strong',requested.ready?'Peça pronta · reservar ao confirmar':'Por encomenda · para fabricar'));
   }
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
   const aroma=field('Referência da Biblioteca de Fragrâncias',element('select'));
   const library=db.settings?.manualFragranceLibraryV1||[];
   const active=library.filter(row=>!row.archived);
   const empty=element('option','Seleciona a referência');empty.value='';aroma.append(empty);
   for(const row of active){const option=element('option',row.name+' · '+row.id);option.value=row.id;aroma.append(option);}
   function updateAroma(){
    const recipe=(db.productRecipes?.[select.value]||[]);
    const required=recipe.some(part=>/^fragrâncias?(?: |$)/iu.test(String(part.item||'').trim())||/^fragrancias?(?: |$)/i.test(String(part.item||'').trim()));
    aroma.parentElement.hidden=requested.ready||!required;aroma.disabled=!required;aroma.required=required;
    const matches=active.filter(row=>row.name.trim().localeCompare(fragrance.value.trim(),'pt-PT',{sensitivity:'base'})===0);
    if(requested.fragranceId){
     const ref=active.find(row=>row.id===requested.fragranceId);
     aroma.value=ref?ref.id:'';
     if(required&&ref)aroma.disabled=true;
     if(required&&!ref){aroma.setCustomValidity('A referência original está indisponível. Revê o pedido com o cliente.');}
    }else{
     // Historical names are not a verified association; require explicit selection.
     aroma.value='';
    }
   }
   updateAroma();select.addEventListener('change',updateAroma);
   return {select,qty,price,colors,fragrance,aroma,requested};
  });
  const delivery=field('Data de entrega acordada',element('input'));delivery.type='date';delivery.required=true;delivery.min=todayISO();if(requestedDate(r)>=delivery.min)delivery.value=requestedDate(r);
  const payment=field('Meio de pagamento acordado',element('select'));payment.required=true;
  for(const v of ['','Dinheiro','MB Way','Transferência','Outro']){const o=element('option',v||'Seleciona');o.value=v;payment.append(o);}
  const notes=field('Notas adicionais',element('textarea'));notes.maxLength=1000;
  form.append(element('small','A encomenda ficará confirmada e por pagar. Os campos em falta devem ser acordados com o cliente antes da confirmação.'));
  renderPromotion(form,r);
  renderExtras(form,r);
  const total=element('strong','Total: —');
  function refreshTotal(){
   if(!controls.every(c=>c.qty.value&&c.price.value)){total.textContent='Total: —';return;}
   const subtotal=controls.reduce((sum,c)=>sum+Math.round(Number(c.qty.value)*Number(c.price.value)*100)/100,0);
   const articleTotal=promotion?promotion.total:subtotal;
   total.textContent=extras?.items.length
    ?'Total da encomenda com extras · '+euro((Math.round(articleTotal*100)+extras.total_cents)/100)
    :promotion?'Total dos artigos após desconto: '+euro(promotion.total):'Total: '+euro(subtotal);
   if(promotion&&Math.abs(subtotal-promotion.subtotal)>0.005)total.textContent='Subtotal divergente da reserva — revê o pedido.';

  }
  for(const c of controls){c.qty.addEventListener('input',refreshTotal);c.price.addEventListener('input',refreshTotal);c.select.addEventListener('change',refreshTotal);}
  form.append(total);refreshTotal();
  const consent=element('input');consent.type='checkbox';consent.required=true;
  const label=element('label',undefined,'display:flex;align-items:center;gap:8px');
  const bagAgreement=extras?.bag_choice?.mode==='review'?' Acordámos a embalagem sem acrescentar um saco pago a esta encomenda.':'';
  label.append(consent,document.createTextNode('Confirmei com o cliente os artigos, personalização, preço, pagamento e entrega.'+bagAgreement));form.append(label);
  const result=element('p');result.setAttribute('role','status');form.append(result);
  const actions=element('div');actions.className='ae-catalog-action-group';actions.setAttribute('role','group');actions.setAttribute('aria-label','Decisão sobre a encomenda');
  const cancel=element('button','Cancelar');cancel.type='button';cancel.className='btn';cancel.onclick=()=>dialog.close();
  const submit=element('button','Confirmar encomenda');submit.type='submit';submit.className='btn primary ae-catalog-action-main';
  const analyse=element('button','Em análise'),reject=element('button','Recusar encomenda');for(const b of [analyse,reject]){b.type='button';b.className='btn';}
  async function reviewStatus(next){if(confirming)return;if(next==='dismissed'&&!window.confirm('Recusar esta encomenda? O pedido ficará no histórico.'))return;confirming=true;for(const b of [cancel,submit,analyse,reject])b.disabled=true;try{if(await changeStatus(r,next))dialog.close();else result.textContent='Não foi possível guardar a decisão. Atualiza os pedidos e tenta novamente.';}finally{confirming=false;for(const b of [cancel,submit,analyse,reject])b.disabled=false;}}
  analyse.onclick=()=>reviewStatus('reviewing');reject.onclick=()=>reviewStatus('dismissed');analyse.hidden=r.status==='reviewing';reject.classList.add('ae-catalog-action-danger');actions.append(submit,cancel,analyse,reject);form.append(actions);
  dialog.addEventListener('cancel',e=>{if(confirming)e.preventDefault();});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(confirming||!form.reportValidity())return;
   confirming=true;for(const b of [submit,cancel,analyse,reject])b.disabled=true;
   try{
    if(!navigator.onLine)throw Error('É necessária ligação à Cloud.');
    const {c,user}=await client();if(user.id!==r.user_id)throw Error('A conta mudou. Atualiza os pedidos.');
    const orderId=await nextManualOrderId();
    const hasReady=controls.some(c=>c.requested.ready);
    const items=controls.map(({select,qty,price,colors,fragrance,aroma,requested})=>{
     const p=db.products.find(p=>p.code===select.value&&!productArchivedV1803(p));
     if(!p)throw Error('Artigo indisponível. Volta a verificar.');
     if(requested.ready){
      if(!requested.fragranceId||!requested.fragrance)throw Error('Falta identificar a fragrância da peça pronta.');
      return {code:p.code,name:p.name,category:p.category||'',qty:requested.qty,price:requested.price,
       color:'',fragrance:requested.fragrance,fulfillment:'ready',readyStockTracked:true,
       fragranceLibraryPolicyV1:'already_accounted',
       fragranceSelectionV1:[{id:requested.fragranceId,name:requested.fragrance,qty:requested.qty}]};
     }
     const recipe=window.FragranceLedger.recipeFragrance(db.productRecipes?.[p.code]||[],db.stock||[]);
     if(recipe&&aroma.disabled&&!aroma.value)throw Error('Referência da fragrância original indisponível.');
     const allocation=recipe?{fragranceSelectionV1:window.FragranceLedger.captureSelection(db.settings?.manualFragranceLibraryV1||[],[{id:aroma.value,qty:Number(qty.value)}],Number(qty.value),recipe)}:{};
     return ensureLineDetailedCostSnapshotV1769(ensureLineCostSnapshotV134({...allocation,...(hasReady?{fulfillment:'make'}:{}),code:p.code,name:p.name,category:p.category||'',qty:Number(qty.value),price:Number(price.value),color:colors.value.trim(),fragrance:fragrance.value.trim()},'catalog_confirmation'),'catalog_confirmation');
    });
    if(promotion&&Math.abs(items.reduce((sum,i)=>sum+Math.round(i.qty*i.price*100)/100,0)-promotion.subtotal)>0.005)throw Error('Subtotal divergente da reserva promocional.');
    const orderNotes=['Pedido do catálogo '+r.request_id,r.notes,notes.value].filter(Boolean).join('\n');
    const args={p_request:r.request_id,p_order:{id:orderId,items,delivery:delivery.value,payment:payment.value,notes:orderNotes}};
    const {data,error}=extras?await c.rpc('artessencia_confirm_catalog_extras_v1',args):await c.rpc('artessencia_confirm_catalog_order_v1',args);
    if(error)throw error;
    if(data?.order?.sourceCatalogRequestId!==r.request_id||!data.order.id)throw Error('Resposta da Cloud por confirmar.');
    if(extras?!extrasMatch(extras,data.order):data.order.catalogExtrasV1!=null)throw Error('Embalagens ou total da encomenda por verificar. Atualiza os pedidos.');
    if(promotion&&!confirmedPromotionMatches(data.order,promotion,extras?.total_cents||0))throw Error('Benefício confirmado pela Cloud por verificar.');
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
    r.status='converted';const projection=capacityRecords.find(x=>x.request_id===r.request_id);if(projection)projection.status='converted';r.personalization={...r.personalization,linked_order_id:data.order.id,...(promotion?{catalogPromotion:{...promotion,state:'transferred'}}:{})};
    dialog.close();render();go('orders');showOrder(data.order.id);
    setState((data.reused?'Encomenda já confirmada: ':'Encomenda confirmada: ')+data.order.id+' · sincroniza a Cloud para atualizar os restantes dispositivos.');
    void load();
   }catch(error){
    const message=String(error?.message||error);
    if(/READY_STOCK_UNAVAILABLE|READY_SELECTION_CHANGED/.test(message))
     result.textContent='A peça pronta ou a quantidade escolhida já não está disponível. O pedido continua pendente. Confirma o stock e fala com o cliente.';
    else if(/\bEXTRAS_STOCK_INSUFFICIENT\b/.test(message))
     result.textContent='Stock insuficiente para reservar as embalagens e extras. A encomenda continua pendente. Revê o stock disponível antes de confirmar.';
    else if(/\bEXTRAS_STOCK_REFERENCE\b/.test(message))
     result.textContent='A ligação de uma embalagem ou extra ao stock é inválida. A encomenda continua pendente. Verifica se o artigo existe em Stock, tem um nome único e é contado em unidades.';
    else result.textContent='Confirmação por verificar: '+message+'. Podes repetir sem criar uma segunda encomenda.';
   }
   finally{confirming=false;for(const b of [submit,cancel,analyse,reject])b.disabled=false;}
  });
  dialog.append(form);document.body.append(dialog);dialog.showModal();
 }
 async function client(){
  if(typeof cloudClient==='undefined'||!cloudClient)throw Error('Cloud desligada');
  const c=cloudClient;
  const {data,error}=await cloudClient.auth.getUser();
  if(error||!data?.user?.id||c!==cloudClient||data.user.id!==cloudUser?.id)throw Error('Inicia sessão na Cloud');
  return {c,user:data.user};
 }
 function load(){
  if(!pending)pending=readInbox().finally(()=>{pending=null});
  return pending;
 }
 async function readInbox(){
  button.disabled=true;if(orderButton)orderButton.disabled=true;setState('A carregar pedidos do catálogo…');
  try{
   const {c,user}=await client();
   if(capacityOwner!==user.id){capacityRecords=[];capacityReady=false;capacityOwner=user.id;}
   if(records.some(r=>r.user_id!==user.id)){records=[];receiptStates=new Map();receiptHistory=new Map();receiptStatusReady=false;render();}
   const {data,error}=await c.from('artessencia_shop_event_requests')
    .select(requestFields)
    .eq('user_id',user.id)
    .eq('personalization->>request_kind','catalog_contact')
    .order('created_at',{ascending:false}).limit(100);
   if(error)throw error;
   if(c!==cloudClient||cloudUser?.id!==user.id)return;
   const incoming=Array.isArray(data)?data.filter(r=>r.user_id===user.id):[];
   await refreshReceiptStates(c,incoming);
   const projected=[];let offset=0;
   for(;;){
    const {data:page,error:projectionError}=await c.from('artessencia_shop_event_requests')
     .select('request_id,user_id,personalization,status')
     .eq('user_id',user.id).eq('personalization->>request_kind','catalog_contact')
     .eq('personalization->>intent','order').in('status',['new','reviewing','converted'])
     .order('request_id',{ascending:true}).range(offset,offset+499);
    if(projectionError)throw projectionError;
    projected.push(...(page||[]));if(!page||page.length<500)break;offset+=500;
   }
   if(c!==cloudClient||cloudUser?.id!==user.id)return;
   records=incoming;capacityRecords=projected;capacityReady=true;render();
   if(noticeOwner!==user.id){noticeOwner=user.id;noticeSeen=new Set();}
   notifyNewOrder();
   state.textContent='Os pedidos de compra estão em Encomendas. Aqui encontras os contactos de informação, favoritos e pedidos gerais.';
   if(orderState)orderState.textContent='Pedidos de compra recebidos do Catálogo Digital. Revê os dados e confirma apenas após acordo com o cliente.';
  }catch(e){capacityReady=false;records=[];receiptStates=new Map();receiptHistory=new Map();receiptStatusReady=false;render();setState('Não foi possível consultar pedidos: '+String(e?.message||e))}
  finally{
   button.disabled=false;if(orderButton)orderButton.disabled=false;
   document.dispatchEvent(new Event('catalogInboxUpdated'));
  }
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
   row.status=status;const projection=capacityRecords.find(x=>x.request_id===row.request_id);if(projection)projection.status=status;render();setState('Estado guardado na Cloud.');return true;
  }catch(e){setState('Não foi possível guardar: '+String(e?.message||e));return false;}
 }
 function notifyNewOrder(){
  if(notification||(typeof unlocked!=='undefined'&&!unlocked))return;
  if(!orders||document.visibilityState==='hidden'||confirming||document.querySelector('dialog[open], [aria-modal="true"]'))return;
  const row=records.filter(r=>isOrder(r)&&r.status==='new'&&!noticeSeen.has(r.request_id)).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')))[0];
  if(!row)return;
  const d=element('dialog');d.id='catalogNewOrderNoticeV1';d.style.cssText='max-width:min(460px,90vw);border:1px solid #d8cbbd;border-radius:12px;padding:20px';
  d.append(element('h2','Nova encomenda do Catálogo'));
  line(d,'Cliente:',row.customer_name);renderDeliveryDates(d,row);line(d,'Artigos:',(row.products||[]).join(', '));
  const actions=element('div',undefined,'display:flex;flex-wrap:wrap;gap:8px;margin-top:12px');
  const later=element('button','Rever mais tarde'),review=element('button','Rever encomenda');for(const b of [later,review]){b.type='button';b.className='btn';}review.className='btn primary';
  later.onclick=()=>d.close();review.onclick=()=>{d.close();orderFilter='new';go('orders');render();reviewOrder(row);};
  actions.append(later,review);d.append(actions);d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);
  try{d.showModal();noticeSeen.add(row.request_id);}catch(e){d.remove();}
 }
 let lastRefresh=0;
 // As ligações antigas usam pushEventRequest tanto para compras como para orçamentos.
 // Só a linha verificada da conta atual determina o destino, nunca o texto do aviso.
 async function openNotification(id,opened){
  if(!unlocked||!cloudUser?.id||businessAccountMode||notification?.id===id)return;
  const task={id,owner:cloudUser.id,client:cloudClient,revision:lockRevisionV1};
  notification=task;
  const current=()=>notification===task&&unlocked&&lockRevisionV1===task.revision&&
   cloudUser?.id===task.owner&&cloudClient===task.client&&!globalThis.localAccountMismatchV1?.();
  try{
   // Reutilizar uma leitura em curso. Um pedido antigo pode estar fora dos últimos 100.
   let row;
   if(pending||!capacityReady||capacityOwner!==task.owner||Date.now()-lastRefresh>=90000){
    lastRefresh=Date.now();
    await load();
    if(!current())return;
    row=records.find(r=>r.request_id===id&&r.user_id===task.owner);
   }
   if(!row){
    const {c,user}=await client();
    if(!current()||user.id!==task.owner||c!==task.client)return;
    const {data,error}=await c.from('artessencia_shop_event_requests').select(requestFields)
     .eq('user_id',user.id).eq('request_id',id).maybeSingle();
    if(!current())return;
    if(error||!data||data.user_id!==user.id||data.request_id!==id)throw Error('request_unavailable');
    row=data;
   }
   const catalog=row.personalization?.request_kind==='catalog_contact';
   const purchase=isOrder(row),tab=orderFilters.find(([key])=>key===row.status);
   if(purchase&&(!catalog||!orderRoot||!tab))throw Error('order_unavailable');
   if(catalog)records=[row,...records.filter(r=>r.user_id===task.owner&&r.request_id!==id)];
   try{navigator.vibrate?.([120,60,120])}catch{}
   const destination=purchase?'Encomendas':'Orçamentos';
   // go() fecha diálogos. Não interromper uma edição ou confirmação em curso.
   const page=document.querySelector('.screen.active')?.id;
   const drafting=page==='quotes'&&(quoteCart.length||editingQuoteIdV1279||
    ['quoteClient','quoteContact','quoteEmail','quoteNotes'].some(key=>document.getElementById(key)?.value.trim()));
   if(confirming||drafting||(!opened&&!['orders','dashboard','quotes'].includes(page))||
      document.querySelector('dialog[open]:not(#catalogNewOrderNoticeV1)')||
      document.activeElement?.matches('input:not([type=button]),textarea,select,[contenteditable=true]')){
    if(catalog)render();
    toast('Pedido recebido. Consulta '+destination+' quando terminares a edição.');
    return;
   }
   if(!catalog){
    await openQuoteRequestPushV1(id,current);
    return;
   }
   if(purchase){
    orderFilter=row.status;
    noticeSeen.add(id);
   }
   render();
   go(purchase?'orders':'quotes');
   (purchase?orderRoot:root).firstElementChild?.scrollIntoView({block:'center',behavior:'smooth'});
   toast(purchase?'Encomenda do Catálogo · '+tab[1]:'Contacto do Catálogo Digital');
  }catch{
   if(current())toast('Não foi possível localizar o pedido desta notificação. Verifica a ligação e a conta.');
  }finally{if(notification===task)notification=null}
 }
 function refreshIfVisible(){
  if(notification)return;
  const visible=screen=>screen&&!screen.classList.contains('hidden')&&screen.getClientRects().length;
  if(document.visibilityState==='hidden')return;
  if(!visible(quotes)&&!visible(orders)&&!(typeof cloudUser!=='undefined'&&cloudUser?.id))return;
  notifyNewOrder();
  if(pending||confirming||Date.now()-lastRefresh<90000)return;
  lastRefresh=Date.now();
  void load();
 }
 const refresh=()=>{lastRefresh=Date.now();void load()};
 function orderRequest(id){
   if(!id||typeof cloudUser==='undefined'||!cloudUser?.id||cloudUser.id!==capacityOwner)return null;
   const match=r=>r.request_id===id&&r.user_id===cloudUser.id&&isOrder(r);
   const row=records.find(match)||(capacityReady&&capacityRecords.find(match));
   return row||null;
 }
 window.ArtEssenciaCatalogCapacityInbox=Object.freeze({
  requests:()=>typeof cloudUser!=='undefined'&&cloudUser?.id===capacityOwner?capacityRecords:[],
  ready:()=>capacityReady&&typeof cloudUser!=='undefined'&&cloudUser?.id===capacityOwner,
  requestedDeliveryDate:id=>{
   const row=orderRequest(id);
   return row?displayDay(requestedDate(row)):null;
  },
  estimatedCompletionDate:id=>{
   const capacity=orderRequest(id)?.personalization?.catalogCapacityV1;
   return capacity&&!capacity.quote?displayDay(validDay(capacity.estimatedDate)):'';
  },
  refresh,openNotification,
  open:async id=>{try{
   const {c,user}=await client();
   const {data,error}=await c.from('artessencia_shop_event_requests').select(requestFields).eq('user_id',user.id).eq('request_id',id).eq('personalization->>request_kind','catalog_contact').single();
   if(error||!data||!isOrder(data)||!activeStatus(data.status))throw Error('Pedido já não está pendente. Atualiza as reservas.');
   const old=records.findIndex(r=>r.request_id===id);if(old>=0)records[old]=data;else records.push(data);
   go('orders');render();reviewOrder(data);
  }catch(e){toast(String(e?.message||e));refresh();}}
 });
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
