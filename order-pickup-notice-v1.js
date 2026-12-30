/* Preparação de avisos de levantamento — sem I/O nem alteração de encomendas. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ArtEssenciaOrderPickupNotice=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function field(value,max,label){
    const text=String(value??'').trim();
    if(text.length>max||/[\r\n\u0000-\u001f\u007f]/.test(text))throw new Error(label+' inválido');
    return text;
  }
  function eligible(order){
    return !!order&&order.status==='Pronta'&&!order.voidedAt&&order.source!=='direct_sale'&&order.deliveryMethod!=='local_delivery';
  }
  function pending(order){
    return eligible(order)&&!order.deliveredAt&&!order.promoReconciliationPending?.newOrder;
  }
  // Registos antigos podem ter dia e hora combinados sem indicar o local.
  function appointment(order){
    const t=order?.pickupNoticeV1;
    if(!pending(order)||t?.state!=='agendado'||typeof t.date!=='string'||typeof t.time!=='string'||
       !/^\d{4}-\d{2}-\d{2}$/.test(t.date)||t.date.startsWith('0000-')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.time))return null;
    const day=new Date(t.date+'T00:00:00Z');
    if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==t.date)return null;
    return {date:t.date,time:t.time,place:typeof t.place==='string'?t.place.trim():''};
  }
  function prepare(order,options={}){
    if(!eligible(order))throw new Error('Aviso de levantamento indisponível para esta encomenda');
    const id=field(order.id,100,'Referência');
    if(!id)throw new Error('Referência em falta');
    const name=field(order.client,160,'Cliente');
    const place=field(options.place,200,'Local');
    if(options.slots!=null&&!Array.isArray(options.slots))throw new Error('Horários inválidos');
    const raw=options.slots||[];
    if(raw.length>2)throw new Error('Indica no máximo dois horários');
    const slots=raw.map(x=>field(x,100,'Horário')).filter(Boolean);
    if(new Set(slots).size!==slots.length)throw new Error('Horários repetidos');
    const lines=[name?'Olá, '+name+'!':'Olá!', '', 'A sua encomenda '+id+' da ArtEssencia está pronta para levantamento.'];
    if(place)lines.push('Local proposto: '+place+'.');
    if(slots.length)lines.push('Horário'+(slots.length>1?'s propostos: ':' proposto: ')+slots.join(' ou ')+'.');
    if(!place&&!slots.length)lines.push('Pode indicar-nos onde e quando lhe dá mais jeito levantar a encomenda?');
    else if(!place)lines.push('Qual seria o local mais conveniente? Algum destes horários lhe dá jeito?');
    else if(!slots.length)lines.push('Quando lhe dá mais jeito levantar a encomenda neste local?');
    else lines.push('Pode confirmar se algum destes horários e o local lhe dão jeito? Se preferir outra opção, diga-nos.');
    lines.push('','Obrigada pela preferência!','ArtEssencia');
    return {orderId:id,subject:'ArtEssencia · Encomenda '+id+' pronta para levantamento',message:lines.join('\n'),place,slots};
  }
  function whatsappBusinessLink(phone,message,android){
    let digits=String(phone??'').trim();
    if(!/^[+\d\s().-]+$/.test(digits))throw new Error('Contacto inválido');
    digits=digits.replace(/\D/g,'');
    if(digits.startsWith('00'))digits=digits.slice(2);
    if(digits.length===9&&digits.startsWith('9'))digits='351'+digits;
    if(!/^[1-9]\d{9,14}$/.test(digits))throw new Error('Contacto inválido');
    const params='phone='+digits+'&text='+encodeURIComponent(String(message??''));
    return android?'intent://send?'+params+'#Intent;scheme=whatsapp;package=com.whatsapp.w4b;end':'https://web.whatsapp.com/send?'+params;
  }
  function tracking(order){
    const t=order?.pickupNoticeV1;
    const valid=['por_combinar','aguardar_resposta','agendado'];
    return {state:order?.status==='Entregue'?'concluido':(valid.includes(t?.state)?t.state:'por_combinar'),place:String(t?.place||''),date:String(t?.date||''),time:String(t?.time||''),history:Array.isArray(t?.history)?t.history.slice():[]};
  }
  function record(order,event,options={},at){
    if(!eligible(order))throw new Error('Encomenda indisponível para alteração do levantamento');
    const before=tracking(order);
    const timestamp=String(at||'');
    if(!Number.isFinite(Date.parse(timestamp)))throw new Error('Data de registo inválida');
    const next={state:before.state,place:before.place,date:before.date,time:before.time,history:before.history.slice()};
    let entry={event,at:timestamp};
    if(event==='notice_confirmed'){
      const channel=field(options.channel,40,'Canal');
      if(!['WhatsApp Business','Email','Outro'].includes(channel))throw new Error('Canal inválido');
      if(before.state==='agendado')throw new Error('O levantamento já está agendado; desmarca primeiro se necessário');
      next.state='aguardar_resposta';entry.channel=channel;
    }else if(event==='appointment_confirmed'){
      const place=field(options.place,200,'Local'),date=field(options.date,10,'Data'),time=field(options.time,5,'Hora');
      const d=new Date(date+'T00:00:00Z');
      if(!place||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw new Error('Indica local, data e hora confirmados');
      if(before.state==='agendado'&&before.place===place&&before.date===date&&before.time===time)return next;
      Object.assign(next,{state:'agendado',place,date,time});Object.assign(entry,{place,date,time});
    }else if(event==='reset'){
      if(before.state==='por_combinar')return next;
      Object.assign(next,{state:'por_combinar',place:'',date:'',time:''});
    }else throw new Error('Ação inválida');
    next.history.push(entry);
    return next;
  }
  function agenda(orders,today){
    const groups={overdue:[],today:[],upcoming:[],awaiting:[],unplanned:[]};
    const all=Array.isArray(orders)?orders:[],seen=new Set(),counts=new Map();
    for(const order of all){
      const id=String(order?.id??'');
      counts.set(id,(counts.get(id)||0)+1);
    }
    for(const order of all){
      const id=String(order?.id??'');
      if(!pending(order)||!id.trim()||seen.has(id))continue;
      seen.add(id);
      const t=appointment(order);
      const item={id,client:String(order.client||''),place:t?.place||'',date:t?.date||'',time:t?.time||''};
      if(counts.get(id)>1)item.refIssue='Referência repetida';
      if(t)groups[t.date<today?'overdue':t.date===today?'today':'upcoming'].push(item);
      else groups[order.pickupNoticeV1?.state==='aguardar_resposta'?'awaiting':'unplanned'].push(item);
    }
    for(const key of ['overdue','today','upcoming'])groups[key].sort((a,b)=>(a.date+'T'+a.time).localeCompare(b.date+'T'+b.time)||a.id.localeCompare(b.id));
    return groups;
  }
  return Object.freeze({eligible,appointment,prepare,whatsappBusinessLink,tracking,record,agenda});
});
