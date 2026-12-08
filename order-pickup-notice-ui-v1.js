/* Interface do aviso de levantamento. Não envia ao abrir ou alterar campos. */
(function(root){
 'use strict';
 function mount(container,ctx){
  const api=root.ArtEssenciaOrderPickupNotice;
  const order=ctx.getOrder();
  if(!api||!api.eligible(order))return;
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n};
  const section=el('section');section.dataset.pickupNotice='v1';
  const trigger=el('button','Avisar cliente / combinar levantamento','btn primary');trigger.type='button';
  const title=el('div','Aviso de levantamento','section-title');
  section.append(title,trigger);
  const panel=el('div',null,'soft-note');panel.hidden=true;panel.style.marginTop='8px';section.append(panel);
  const fields=el('div',null,'form-grid');panel.append(fields);
  function input(label,placeholder,max,span){
   const wrap=el('label',null,'field'+(span?' span2':''));
   wrap.append(el('span',label));
   const control=el('input');control.type='text';control.placeholder=placeholder;control.maxLength=max;wrap.append(control);fields.append(wrap);return control;
  }
  const place=input('Local de levantamento','Por combinar',200,true);
  const slot1=input('Primeiro horário','Opcional',100);
  const slot2=input('Segundo horário','Opcional',100);
  const generate=el('button','Atualizar mensagem','btn');generate.type='button';panel.append(generate);
  const subjectLabel=el('label',null,'field');subjectLabel.append(el('span','Assunto (email)'));
  const subject=el('input');subject.type='text';subject.maxLength=250;subjectLabel.append(subject);panel.append(subjectLabel);
  const msgLabel=el('label',null,'field');msgLabel.append(el('span','Mensagem editável'));
  const msg=el('textarea');msg.rows=8;msg.maxLength=2000;msgLabel.append(msg);panel.append(msgLabel);
  const recipient=el('div',null,'muted');panel.append(recipient);
  const note=el('div','Abrir o WhatsApp não confirma o envio. Confirma a conta Business antes de enviar.','muted');panel.append(note);
  const status=el('div');status.setAttribute('role','status');status.setAttribute('aria-live','polite');panel.append(status);
  const actions=el('div',null,'btnrow');panel.append(actions);
  function button(label,fn){const b=el('button',label,'btn');b.type='button';b.addEventListener('click',fn);actions.append(b);return b}
  let busy=false,emailAttempted=false,draftEdited=false,shown=null;
  function refreshRecipient(){
   shown=ctx.getRecipients();
   recipient.textContent='WhatsApp: '+(shown.phone||'Sem contacto')+' · Email: '+(shown.email||'Sem email');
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
 root.ArtEssenciaOrderPickupNoticeUI=Object.freeze({mount});
})(window);
