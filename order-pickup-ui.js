/* Pickup controls are independent of delivery, payments and production. */
(function(){
 'use strict';
 const L=window.ArtEssenciaPickupV1;if(!L)return;
 const get=id=>(db.orders||[]).find(o=>String(o.id)===String(id));
 const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
 const btn=(text,action,primary=false)=>{const b=el('button',text,'btn'+(primary?' primary':''));b.type='button';b.addEventListener('click',action);return b};
 const ready=o=>o?.status==='Pronta'&&L.mode(o)!=='excluded';
 const describe=a=>L.status(a)+(a?.agreement?' · '+a.agreement.place+' · '+L.fmt(a.agreement):'');
 function persist(id,action,details){
  const o=get(id),previous=o?.pickupArrangementV1;
  const next=L.update(o,action,details,new Date().toISOString());
  if(JSON.stringify(previous)===JSON.stringify(next))return next;
  o.pickupArrangementV1=next;
  if(!save('none')){
   if(previous===undefined)delete o.pickupArrangementV1;else o.pickupArrangementV1=previous;
   throw Error('Não foi possível guardar. Confirma o estado da aplicação antes de repetir.');
  }
  renderOrders();paint();
  return next;
 }
 function open(id){
  const o=get(id);if(!ready(o))return toast('Apenas encomendas prontas para levantamento.');
  if(L.mode(o)==='unknown'){
   if(!window.confirm('Confirma que esta encomenda é para levantamento pelo cliente, e não para entrega ao domicílio.'))return;
   try{persist(id,'classify',{confirmed:true})}catch(e){return toast(e.message)}
  }
  if(document.getElementById('aePickupDialogV1'))return;
  const d=el('dialog','','ae-pickup-dialog');d.id='aePickupDialogV1';
  const content=el('div','','ae-pickup-content'),title=el('h2','Avisar cliente / combinar levantamento');title.id='aePickupTitleV1';d.setAttribute('aria-labelledby',title.id);
  const a=L.initial(get(id)),caption=el('p',id+' · '+L.status(a),'soft-note');
  const error=el('p','','ae-pickup-error');error.setAttribute('role','status');
  const field=(label,type,value='',max)=>{const wrap=el('label',label,'field');const input=el('input');input.type=type;input.value=value;if(max)input.maxLength=max;wrap.append(input);return {wrap,input}};
  const place=field('Local de levantamento (opcional)','text',a.proposal.place,200);
  const slots=[0,1].map(i=>{
   const s=a.proposal.slots[i]||{},group=el('fieldset','','ae-pickup-slot');group.append(el('legend','Horário sugerido '+(i+1)+' (opcional)'));
   const date=field('Data','date',s.date),start=field('Hora inicial','time',s.start),end=field('Hora final','time',s.end);
   group.append(date.wrap,start.wrap,end.wrap);return {group,date,start,end};
  });
  const readSlot=s=>({date:s.date.input.value,start:s.start.input.value,end:s.end.input.value});
  const readProposal=()=>L.proposal({place:place.input.value,slots:slots.map(readSlot)});
  const agreement=el('fieldset','','ae-pickup-slot');agreement.append(el('legend','Levantamento acordado'));
  const agreedPlace=field('Local acordado','text',a.agreement?.place||'',200);
  const ad=field('Data','date',a.agreement?.date),as=field('Hora inicial','time',a.agreement?.start),ae=field('Hora final (opcional)','time',a.agreement?.end);
  agreement.append(agreedPlace.wrap,ad.wrap,as.wrap,ae.wrap);
  const readAgreement=()=>({place:agreedPlace.input.value,date:ad.input.value,start:as.input.value,end:ae.input.value});
  const msgLabel=el('label','Mensagem editável','field'),msg=el('textarea');msg.rows=7;msg.maxLength=10000;
  msg.value=L.message(get(id),a.proposal,a.agreement);msgLabel.append(msg);
  const phone=customerWhatsAppPhone(o.contact||''),email=String(o.email||'').trim();
  const recipients=el('p','Destinatário: '+(o.client||'Cliente')+' · WhatsApp: '+(phone||'sem contacto')+' · Email: '+(email||'sem email'),'soft-note');
  const run=fn=>{try{error.textContent='';fn()}catch(e){error.textContent=e.message||String(e)}};
  let manual=null;
  const clearManual=()=>{manual=null;confirmSent.disabled=true};
  const validateMessage=()=>{if(!ready(get(id))||L.mode(get(id))!=='pickup')throw Error('A encomenda deixou de estar pronta para levantamento.');const body=msg.value.trim();if(!body)throw Error('Escreve a mensagem.');return body};
  const refresh=next=>{caption.textContent=id+' · '+L.status(next);history.replaceChildren(...historyNodes(next))};
  const saveProposal=btn('Guardar proposta',()=>run(()=>{const p=readProposal();refresh(persist(id,'proposal',p));error.textContent='Proposta guardada. Nenhuma mensagem enviada.'}));
  const generate=btn('Gerar mensagem de proposta',()=>run(()=>{if(msg.value.trim()&&!window.confirm('Substituir a mensagem atual pelo modelo da proposta?'))return;msg.value=L.message(get(id),readProposal());clearManual()}));
  const saveAgreement=btn('Guardar acordo',()=>run(()=>{const next=persist(id,'agree',readAgreement());refresh(next);error.textContent='Acordo guardado. Nenhuma mensagem enviada.'}));
  const generateAgreement=btn('Gerar mensagem do acordo',()=>run(()=>{const current=L.initial(get(id)).agreement;if(!current)throw Error('Guarda primeiro o acordo.');if(!window.confirm('Substituir a mensagem atual pelo modelo do acordo?'))return;msg.value=L.message(get(id),null,current);clearManual()}));
  const reopen=btn('Voltar a combinar',()=>run(()=>{if(!window.confirm('Registar que o levantamento precisa de ser combinado novamente?'))return;refresh(persist(id,'reopen',{}));error.textContent='Marcação reaberta. O histórico foi preservado.'}));
  const isDuplicate=(channel,recipient,body)=>L.initial(get(id)).history.some(x=>x.type==='sent'&&x.recipient===recipient&&x.message===body);
  const wa=btn('Abrir no WhatsApp',()=>run(()=>{const body=validateMessage();if(!phone)throw Error('Cliente sem telefone.');if(isDuplicate('WhatsApp',phone,body))throw Error('Este aviso já foi registado como enviado.');openWhatsAppBusinessV1801(phone,body);manual={channel:'WhatsApp',recipient:phone,message:body};confirmSent.disabled=false;error.textContent='WhatsApp aberto. Envia manualmente e confirma apenas após o envio.'}));
  wa.disabled=!phone;
  const cp=btn('Copiar mensagem',async()=>{try{const body=validateMessage();await navigator.clipboard.writeText(body);clearManual();error.textContent='Mensagem copiada. Não foi registado qualquer envio.'}catch(e){error.textContent=e.message||'Não foi possível copiar.'}});
  const confirmSent=btn('Confirmar envio manual',()=>run(()=>{if(!manual||manual.message!==msg.value.trim())throw Error('Abre o WhatsApp com a mensagem atual.');if(!window.confirm('Confirmas que enviaste efetivamente esta mensagem ao cliente?'))return;refresh(persist(id,'manual_sent',{...manual,confirmed:true}));clearManual();error.textContent='Envio manual registado.'}));
  confirmSent.disabled=true;msg.addEventListener('input',clearManual);
  const emailNote=el('p','Email: '+(email?'envio indisponível nesta fase de ensaio (proteção contra duplicados por validar).':'cliente sem email.'),'muted');
  const history=el('div','','ae-pickup-history');
  function historyNodes(next){return next.history.slice().reverse().map(x=>{
   const labels={pickup_confirmed:'Levantamento confirmado como método',proposal:'Proposta guardada',agreement:'Acordo guardado',reopen:'Marcação reaberta',sent:'Envio confirmado'};
   return el('p',new Date(x.at).toLocaleString('pt-PT')+' · '+(labels[x.type]||x.type)+(x.current?.date?' · '+x.current.place+' · '+L.fmt(x.current):'')+(x.previous?.date?' · anterior: '+x.previous.place+' · '+L.fmt(x.previous):'')+(x.channel?' · '+x.channel+' · '+x.recipient:''));
  })}
  history.append(...historyNodes(a));
  const details=el('details');details.append(el('summary','Histórico do levantamento'),history);
  const actions=(...children)=>{const row=el('div','','btnrow');row.append(...children);return row};
  content.append(title,caption,place.wrap,...slots.map(s=>s.group),actions(saveProposal,generate),agreement,actions(saveAgreement,generateAgreement,reopen),recipients,msgLabel,actions(wa,cp,confirmSent),emailNote,error,details,actions(btn('Fechar',()=>d.close(),true)));
  d.append(content);document.body.append(d);
  d.addEventListener('close',()=>d.remove(),{once:true});d.showModal();
 }
 function summary(host,o){
  const old=host.querySelector(':scope > .ae-pickup-summary');
  if(!ready(o)||L.mode(o)!=='pickup'){old?.remove();return}
  const text='Levantamento: '+describe(L.initial(o));
  if(old){if(old.textContent!==text)old.textContent=text;return}
  host.append(el('div',text,'ae-pickup-summary'));
 }
 function paint(){
  const root=document.getElementById('orderDetail'),o=get(root?.dataset.orderId);
  const layout=root?.querySelector(':scope > .ae-order-detail-layout')||root;
  const existing=root?.querySelector('.ae-pickup-entry');
  if(layout&&ready(o)){
   const text=L.mode(o)==='unknown'?'Método de entrega por confirmar':describe(L.initial(o));
   if(existing&&existing.dataset.orderId===String(o.id)){const n=existing.querySelector('small');if(n.textContent!==text)n.textContent=text}
   else{
    existing?.remove();const entry=el('section','','ae-pickup-entry');entry.dataset.orderId=String(o.id);
    entry.append(btn('Avisar cliente / combinar levantamento',()=>open(o.id),true),el('small',text));
    const anchor=layout.querySelector('.ae-order-detail-customer')||layout.querySelector(':scope > .grid2');
    if(anchor)anchor.after(entry);else layout.prepend(entry);
   }
  }else existing?.remove();
  document.querySelectorAll('#ordersCards article.order-card').forEach(card=>{const id=card.querySelector('[data-order-open]')?.dataset.orderOpen,host=card.querySelector('.order-card-main');if(host)summary(host,get(id))});
  document.querySelectorAll('#ordersBody tr').forEach(row=>{const id=row.querySelector('[data-order-open]')?.dataset.orderOpen;if(row.cells?.[2])summary(row.cells[2],get(id))});
 }
 function init(){
  let scheduled=false;const observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;paint()})});
  for(const id of ['orderDetail','ordersCards','ordersBody']){const n=document.getElementById(id);if(n)observer.observe(n,{childList:true,subtree:true})}
  paint();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
