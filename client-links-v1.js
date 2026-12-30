/* Leitura do histórico sem criar clientes, atribuir IDs ou alterar encomendas. */
(function(root){
 'use strict';
 const text=x=>typeof x==='string'||Number.isSafeInteger(x)?String(x).trim():'';
 const list=x=>Array.isArray(x)?x.filter(v=>v&&typeof v==='object'&&!Array.isArray(v)):[];
 const empty=x=>x==null||typeof x==='string'&&!x.trim();
 const nameKey=x=>text(x).normalize('NFC').toLocaleLowerCase('pt-PT').replace(/\s+/g,' ');
 function phoneKey(input){
  const value=text(input);
  if(!value||!/^\+?[\d\s().-]+$/.test(value))return '';
  const digits=normalizePhone(value);
  // A aplicação aceita também o indicativo português sem «+» nos registos antigos.
  const raw=/^351[239]\d{8}$/.test(digits)&&!value.startsWith('+')?'+'+digits:value;
  if(!validCustomerPhone(raw))return '';
  // Um número estrangeiro com nove algarismos não é um contacto nacional.
  if(raw.startsWith('+')&&digits.length===9)return 'INT:'+digits;
  return customerPhoneKey(raw);
 }
 function mailKey(input){
  const value=text(input).toLowerCase();
  return validCustomerEmail(value)?value:'';
 }
 function add(index,key,row){
  if(!key)return;
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(row);
 }
 function aeClientLinksV1(clients,orders,initialId){
  const rows=list(clients).filter(c=>!c.clientDeleted&&!c.deleted&&!c.deletedAt)
   .map(client=>({client,orders:[],issues:[]}));
  const unlinked=[],byId=new Map(),phones=new Map(),emails=new Map(),names=new Map();
  for(const row of rows){
   const c=row.client;
   add(byId,text(c.id),row);
   add(phones,phoneKey(c.phone),row);
   add(emails,mailKey(c.email),row);
   add(names,nameKey(c.name),row);
   if(!text(c.id))row.issues.push('Referência de cliente em falta');
  }
  for(const [index,issue] of [[byId,'Referência de cliente repetida'],[phones,'Telefone partilhado'],
   [emails,'Email partilhado'],[names,'Mesmo nome noutra ficha']]){
   for(const group of index.values())if(group.length>1)for(const row of group)row.issues.push(issue);
  }
  const lines=list(orders),refs=new Map();
  // Verificar unicidade no conjunto original, incluindo as referências retiradas da consulta.
  for(const order of lines)add(refs,text(order.id),order);
  for(const order of lines){
   if(order.clientDeleted)continue;
   // Não usar IDs inferidos por nome pelo inicializador da aplicação.
   const clientId=initialId?initialId(order):order.clientId;
   const identified=!empty(clientId),hasPhone=!empty(order.contact),hasMail=!empty(order.email);
   if(order.source==='direct_sale'&&!identified&&!hasPhone&&!hasMail)continue;
   const hold=reason=>unlinked.push({order,reason});
   const ref=text(order.id);
   if(!ref){hold('Encomenda sem referência');continue}
   if(refs.get(ref).length!==1){hold('Referência de encomenda repetida');continue}
   const phone=phoneKey(order.contact),mail=mailKey(order.email);
   const fromPhone=phones.get(phone)||[],fromMail=emails.get(mail)||[];
   let group;
   if(identified){
    group=byId.get(text(clientId))||[];
    if(group.length!==1){hold(group.length?'Referência de cliente repetida':'Ficha de cliente não encontrada');continue}
   }else if(hasPhone){
    if(!phone){hold('Telefone por confirmar');continue}
    if(fromPhone.length!==1){hold(fromPhone.length?'Telefone partilhado por vários clientes':'Telefone sem ficha correspondente');continue}
    // O inicializador pode copiar para esta ficha um email que já pertence a outra.
    if(fromMail.length>1){hold('Email partilhado por vários clientes');continue}
    group=fromPhone;
   }else if(hasMail){
    if(!mail){hold('Email por confirmar');continue}
    if(fromMail.length!==1){hold(fromMail.length?'Email partilhado por vários clientes':'Email sem ficha correspondente');continue}
    group=fromMail;
   }else{
    hold('Sem referência de cliente nem contacto');continue;
   }
   const row=group[0],id=text(row.client.id);
   if(!id||byId.get(id)?.length!==1){hold(id?'Referência de cliente repetida':'Ficha sem referência de cliente');continue}
   // Uma ligação expressa aceita um contacto antigo, mas nunca um contacto exclusivo de outra ficha.
   if((fromPhone.length&&!fromPhone.includes(row))||(fromMail.length&&!fromMail.includes(row))){
    hold('Os contactos apontam para fichas diferentes');continue;
   }
   // O histórico conserva cancelamentos. Os indicadores aplicam os seus próprios filtros de estado.
   row.orders.push(order);
  }
  return {rows,unlinked};
 }
 if(typeof module==='object'&&module.exports)module.exports={aeClientLinksV1};
 if(root)root.aeClientLinksV1=aeClientLinksV1;
})(typeof window==='undefined'?null:window);
