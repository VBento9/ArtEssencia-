/* Interface do aviso de levantamento. Não envia ao abrir ou alterar campos. */
(function(root){
 'use strict';
 function mount(container,ctx){
  const api=root.ArtEssenciaOrderPickupNotice;
  const order=ctx.getOrder();
  if(!api||(!api.eligible(order)&&!(order?.status==='Entregue'&&order.pickupNoticeV1)))return;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
  const section=el('section');section.dataset.pickupNotice='v1';
  const trigger=el('button','Avisar cliente','btn pickup-trigger');trigger.type='button';
  const header=el('div',null,'pickup-heading');
  const state=el('strong'),appointment=el('div',null,'pickup-appointment');
  header.append(el('div','Aviso de levantamento','section-title'),state,appointment);
  const tracking=el('div',null,'pickup-tracking');
  section.append(header);
  const displayDate=value=>String(value||'').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
  const labels={por_combinar:'Por combinar',aguardar_resposta:'A aguardar resposta',agendado:'Agendado',concluido:'Concluído'};
  const trackingStatus=el('div');trackingStatus.setAttribute('role','status');
  function renderTracking(){
   tracking.replaceChildren();
   const current=ctx.getOrder(),t=api.tracking(current);
   state.textContent=labels[t.state];state.dataset.state=t.state;
   appointment.textContent=t.place&&t.date&&t.time?[displayDate(t.date),t.time,t.place].join(' · '):'';
   if(api.eligible(current)){
    const notice=el('div',null,'pickup-channel'),controls=el('div',null,'pickup-booking');
    tracking.append(notice,controls);
    function control(label,type,value){
     const wrap=el('label',null,'field');wrap.append(el('span',label));
     const n=el('input');n.type=type;n.value=value||'';if(type==='text')n.maxLength=200;wrap.append(n);controls.append(wrap);return n;
    }
    const p=control('Local confirmado','text',t.place);
    const d=control('Data confirmada','date',t.date);
    const h=control('Hora confirmada','time',t.time);
    const chLabel=el('label',null,'field');chLabel.append(el('span','Canal do aviso'));
    const channel=el('select');for(const name of ['WhatsApp Business','Email','Outro']){const opt=el('option',name);opt.value=name;channel.append(opt)}
    chLabel.append(channel);notice.append(chLabel);
    function action(text,event,options,confirmText){
     const btn=el('button',text,'btn');btn.type='button';
     btn.addEventListener('click',()=>{
      if(!root.confirm(confirmText))return;
      try{
       const latest=ctx.getOrder();
       if(!latest||latest.id!==order.id)throw Error('Encomenda indisponível.');
       const next=api.record(latest,event,options(),new Date().toISOString());
       const ok=ctx.saveTracking(next);
       renderTracking();
       trackingStatus.textContent=ok?'Registado localmente; verifica a sincronização Cloud.':'Gravação não confirmada; verifica a recuperação local e a Cloud.';
      }catch(e){trackingStatus.textContent=e.message||'Não foi possível registar.'}
     });
     return btn;
    }
    const sent=action('Registar aviso enviado','notice_confirmed',()=>({channel:channel.value}),'Confirmas que já avisaste o cliente por este canal?');
    sent.disabled=t.state==='agendado';
    notice.append(sent);
    controls.append(action('Confirmar agendamento','appointment_confirmed',()=>({place:p.value,date:d.value,time:h.value}),'Confirmas que o cliente acordou este local, data e hora?'));
    const reset=action('Voltar a combinar','reset',()=>({}),'Desmarcar o levantamento e voltar a combinar?');
    reset.disabled=t.state==='por_combinar';
    reset.classList.add('pickup-reset');tracking.append(reset);
   }
   if(t.history.length){
    const details=el('details');details.append(el('summary','Histórico ('+t.history.length+')'));
    const list=el('ul');
    for(const entry of t.history.slice().reverse()){
     const name={notice_confirmed:'Aviso confirmado',appointment_confirmed:'Agendamento confirmado',reset:'Voltar a combinar'}[entry.event]||'Registo';
     const at=new Date(entry.at);
     const item=el('li'),stamp=Number.isFinite(at.getTime())?at.toLocaleString('pt-PT',{timeZone:'Europe/Lisbon'}):'Data indisponível';
     item.append(el('strong',name),el('span',stamp,'pickup-stamp'));
     const day=displayDate(entry.date);
     const when=[day&&'Levantamento a '+day,entry.time&&'às '+entry.time].filter(Boolean).join(' ');
     const info=[entry.channel,when,entry.place].filter(Boolean);
     if(info.length)item.append(el('span',info.join(' · ')));
     list.append(item);
    }
    details.append(list);tracking.append(details);
   }
   tracking.append(trackingStatus);
  }
  renderTracking();
  if(!api.eligible(order)){section.append(tracking);container.append(section);return}
  const panel=el('div',null,'pickup-draft');panel.hidden=true;
  header.append(trigger);section.append(panel,tracking);
  const fields=el('div',null,'pickup-proposal');panel.append(el('strong','Proposta para o cliente'),fields);
  function input(label,placeholder,max){
   const wrap=el('label',null,'field');
   wrap.append(el('span',label));
   const control=el('input');control.type='text';control.placeholder=placeholder;control.maxLength=max;wrap.append(control);fields.append(wrap);return control;
  }
  const place=input('Local de levantamento','Por combinar',200);
  const slot1=input('Primeiro horário','Opcional',100);
  const slot2=input('Segundo horário','Opcional',100);
  const generate=el('button','Atualizar mensagem','btn');generate.type='button';panel.append(generate);
  const subjectLabel=el('label',null,'field');subjectLabel.append(el('span','Assunto (email)'));
  const subject=el('input');subject.type='text';subject.maxLength=250;subjectLabel.append(subject);panel.append(subjectLabel);
  const msgLabel=el('label',null,'field');msgLabel.append(el('span','Mensagem editável'));
  const msg=el('textarea');msg.rows=8;msg.maxLength=2000;msgLabel.append(msg);panel.append(msgLabel);
  const recipient=el('div',null,'pickup-recipient');panel.append(recipient);
  const note=el('div','No WhatsApp, confirma a conta Business e envia a mensagem manualmente.','pickup-hint');panel.append(note);
  const status=el('div');status.setAttribute('role','status');status.setAttribute('aria-live','polite');panel.append(status);
  const actions=el('div',null,'pickup-actions');panel.append(actions);
  function button(label,fn){const b=el('button',label,'btn');b.type='button';b.addEventListener('click',fn);actions.append(b);return b}
  let busy=false,emailAttempted=false,draftEdited=false,shown=null;
  function refreshRecipient(){
   shown=ctx.getRecipients();
   recipient.replaceChildren();
   for(const [name,value] of [['WhatsApp',shown.phone||'Sem contacto'],['Email',shown.email||'Sem email']]){
    const line=el('div');line.append(el('strong',name),el('span',value));recipient.append(line);
   }
   wa.disabled=!shown.phone;email.disabled=busy||emailAttempted||!shown.email;
  }
  function check(channel){
   const current=ctx.getOrder();
   if(!api.eligible(current)||current.id!==order.id)throw Error('A encomenda deixou de estar disponível para levantamento.');
   const now=ctx.getRecipients();
   if(!shown||now.phone!==shown.phone||now.email!==shown.email||now.clientId!==shown.clientId){refreshRecipient();throw Error('O contacto mudou. Revê os destinatários antes de continuar.')}
   const body=msg.value.trim();
   if(!body||body.length>2000)throw Error('Revê a mensagem antes de continuar.');
   if(channel==='email'&&(!subject.value.trim()||subject.value.length>250))throw Error('Revê o assunto.');
   return {now,body};
  }
  const copy=button('Copiar mensagem',async()=>{try{const {body}=check('copy');await navigator.clipboard.writeText(body);status.textContent='Mensagem copiada. Nenhum envio efetuado.'}catch(e){status.textContent=e.message||'Não foi possível copiar.'}});
  const wa=button('Abrir WhatsApp Business',()=>{try{const {now,body}=check('whatsapp');const android=/Android/i.test(navigator.userAgent||'');const url=api.whatsappBusinessLink(now.phone,body,android);if(android)root.location.href=url;else root.open(url,'_blank','noopener,noreferrer');status.textContent='Abertura solicitada. Envia manualmente na conta Business.'}catch(e){status.textContent=e.message}});
  const email=button('Enviar email',async()=>{
   if(busy||emailAttempted)return;
   try{
    const {now,body}=check('email');
    if(!ctx.validEmail(now.email))throw Error('Email inválido.');
    if(!root.confirm('Enviar este email para '+now.email+'?'))return;
    busy=true;emailAttempted=true;email.disabled=true;status.textContent='A enviar…';
    await ctx.sendEmail({to:now.email,subject:subject.value.trim(),message:body,client_id:now.clientId||null,order_id:order.id});
    status.textContent='Email aceite pelo serviço de envio. Consulta o módulo Email para acompanhar respostas.';
   }catch(e){status.textContent=emailAttempted?'Envio não confirmado. Consulta o histórico de Email antes de repetir.':(e.message||'Não foi possível enviar.')}
   finally{busy=false;email.disabled=emailAttempted||!shown?.email}
  });
  function regenerate(){
   try{
    if(draftEdited&&!root.confirm('Substituir a mensagem editada pelo novo modelo?'))return;
    const draft=api.prepare(ctx.getOrder(),{place:place.value,slots:[slot1.value,slot2.value]});
    msg.value=draft.message;subject.value=draft.subject;draftEdited=false;status.textContent='';
   }catch(e){status.textContent=e.message}
  }
  msg.addEventListener('input',()=>{draftEdited=true});subject.addEventListener('input',()=>{draftEdited=true});
  generate.addEventListener('click',regenerate);
  trigger.addEventListener('click',()=>{
   panel.hidden=!panel.hidden;trigger.setAttribute('aria-expanded',String(!panel.hidden));
   if(!panel.hidden){refreshRecipient();if(!msg.value)regenerate();place.focus()}
  });
  trigger.setAttribute('aria-expanded','false');
  container.append(section);
 }
 function renderAgenda(container,orders,today,openOrder,options={}){
  if(!container||!root.ArtEssenciaOrderPickupNotice)return;
  const api=root.ArtEssenciaOrderPickupNotice;
  const list=Array.isArray(orders)?orders:[];
  const groups=api.agenda(list,today);
  const originals=new Map(list.map(o=>[String(o?.id??''),o]));
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
  const definitions=[['overdue','Levantamentos atrasados'],['today','Levantamentos de hoje'],['upcoming','Próximos levantamentos'],['awaiting','A aguardar resposta'],['unplanned','Por combinar']];
  const visible=definitions.filter(([key])=>groups[key].length);
  container.classList.toggle('ae-pickup-empty',!visible.length);
  if(!visible.length){
   container.replaceChildren(el('p','Sem levantamentos pendentes.','muted'));
   return;
  }
  container.replaceChildren(el('h3','Agenda de levantamentos'),el('p','Os levantamentos não ocupam capacidade de produção.','muted'));
  for(const [key,label] of visible){
   const rows=groups[key],details=el('details');details.open=key==='overdue'||key==='today'||(!options.compact&&key==='upcoming');
   details.append(el('summary',label+' · '+rows.length));
   for(const row of rows){
    const button=el('button',[row.id,row.client,row.date&&row.date.split('-').reverse().join('/'),row.time,
     row.place||(row.date?'Local por combinar':''),row.refIssue].filter(Boolean).join(' · '),'btn');
    button.type='button';button.style.display='block';button.style.margin='6px 0';button.style.whiteSpace='normal';
    const original=originals.get(row.id);
    if(row.refIssue)button.disabled=true;
    else button.addEventListener('click',()=>{
     const matches=list.filter(o=>String(o?.id??'')===row.id);
     if(matches.length!==1||matches[0]!==original||!api.eligible(original)||original.deliveredAt||original.promoReconciliationPending?.newOrder){
      button.disabled=true;button.textContent=row.id+' · Confirma a referência e o estado na lista de encomendas.';return;
     }
     openOrder(original.id,original);
    });
    details.append(button);
   }
   container.append(details);
  }
 }
 root.ArtEssenciaOrderPickupNoticeUI=Object.freeze({mount,renderAgenda});
})(window);
