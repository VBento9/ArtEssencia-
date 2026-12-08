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
  return Object.freeze({eligible,prepare,whatsappBusinessLink});
});
