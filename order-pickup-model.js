/* Independent pickup workflow. No stock, status, payment or delivery-date mutations. */
(function(root,factory){
 const api=factory();
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 else root.ArtEssenciaPickupV1=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const clean=(v,max=200)=>String(v??'').trim().slice(0,max);
 const copy=v=>JSON.parse(JSON.stringify(v));
 const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const validTime=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 function mode(o){
  if(!o||o.source==='direct_sale')return 'excluded';
  const m=clean(o.deliveryMethod).toLowerCase();
  if(m==='pickup')return 'pickup';
  if(m||o.address||Number(o.deliveryFee)>0)return 'excluded';
  return o.pickupArrangementV1?.confirmedPickup===true?'pickup':'unknown';
 }
 function requireReady(o){
  if(!o||o.status!=='Pronta'||mode(o)==='excluded')throw Error('Disponível apenas para encomendas prontas destinadas a levantamento.');
 }
 function initial(o){
  const a=o?.pickupArrangementV1;
  return {version:1,confirmedPickup:a?.confirmedPickup===true,proposal:copy(a?.proposal||{place:'',slots:[]}),agreement:a?.agreement?copy(a.agreement):null,history:copy(a?.history||[])};
 }
 function slot(raw){
  const date=clean(raw?.date),start=clean(raw?.start),end=clean(raw?.end);
  if(!date&&!start&&!end)return null;
  if(!validDate(date)||!validTime(start)||(end&&(!validTime(end)||end<=start)))throw Error('Indica uma data e hora válidas; o fim deve ser posterior ao início.');
  return {date,start,end};
 }
 function proposal(raw){
  const place=clean(raw?.place);
  if(!Array.isArray(raw?.slots??[])||(raw?.slots||[]).length>2)throw Error('Sugere no máximo dois horários.');
  const slots=(raw?.slots||[]).map(slot).filter(Boolean);
  if(new Set(slots.map(s=>JSON.stringify(s))).size!==slots.length)throw Error('Os horários sugeridos têm de ser distintos.');
  return {place,slots};
 }
 const fmt=s=>s.date.split('-').reverse().join('/')+' às '+s.start+(s.end?'–'+s.end:'');
 function message(o,p,agreement=null){
  const name=clean(o?.client)||'';
  const greeting=name?'Olá, '+name+'.':'Olá!';
  let body=greeting+' A tua encomenda '+clean(o?.id)+' da ArtEssencia já está pronta!';
  if(agreement){
   body+=' O levantamento fica combinado em '+agreement.place+', dia '+fmt(agreement)+'. Se precisares de alterar, avisa-me.';
  }else{
   const v=proposal(p);
   body+=v.place?' Podes levantá-la em '+v.place+'.':' Podemos combinar o local de levantamento.';
   body+=v.slots.length?' Sugiro '+v.slots.map(fmt).join(' ou ')+'. Algum destes horários te dá jeito? Se não, indica-me outro.':' Que dia e hora te dão mais jeito?';
  }
  return body+'\n\nObrigado,\nVasco | ArtEssencia.';
 }
 function status(a){
  if(a?.agreement)return 'Levantamento combinado';
  const h=a?.history||[];
  const last=h.filter(x=>['sent','reopen'].includes(x.type)).at(-1);
  return last?.type==='sent'?'A aguardar resposta':'Por combinar';
 }
 function update(o,action,input={},at){
  requireReady(o);
  if(!at||!Number.isFinite(Date.parse(at)))throw Error('Data de registo inválida.');
  const a=initial(o);
  const event=(type,details={})=>a.history.push({type,at,...copy(details)});
  if(action==='classify'){
   if(mode(o)==='unknown'&&input.confirmed===true){a.confirmedPickup=true;event('pickup_confirmed');return a}
   throw Error('Confirma explicitamente que se trata de um levantamento.');
  }
  if(mode(o)!=='pickup')throw Error('Confirma primeiro o método de levantamento.');
  if(action==='proposal'){
   const p=proposal(input);
   if(JSON.stringify(a.proposal)!==JSON.stringify(p)){event('proposal',{previous:a.proposal,current:p});a.proposal=p}
  }else if(action==='agree'){
   const place=clean(input.place),s=slot(input);
   if(!place||!s)throw Error('Indica o local, a data e a hora acordados.');
   const next={place,...s};
   if(JSON.stringify(a.agreement)!==JSON.stringify(next)){event('agreement',{previous:a.agreement,current:next});a.agreement=next}
  }else if(action==='reopen'){
   if(a.agreement||status(a)!=='Por combinar'){event('reopen',{previous:a.agreement});a.agreement=null}
  }else if(action==='manual_sent'){
   const channel=clean(input.channel),recipient=clean(input.recipient,320),body=clean(input.message,10000);
   if(input.confirmed!==true||!['WhatsApp','Outro'].includes(channel)||!recipient||!body)throw Error('Confirma o envio efetivo, destinatário e mensagem.');
   if(a.history.some(x=>x.type==='sent'&&x.recipient===recipient&&x.message===body))throw Error('Este aviso já foi registado como enviado.');
   event('sent',{channel,recipient,message:body,confirmation:'manual'});
  }else throw Error('Ação de levantamento desconhecida.');
  return a;
 }
 return {mode,initial,proposal,slot,message,status,update,fmt};
});
