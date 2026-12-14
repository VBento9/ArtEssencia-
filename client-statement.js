/* Single-customer statements. Never pass full order records to output renderers. */
(() => {
 'use strict';
 const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
 const key=v=>clean(v).toLowerCase();
 const money=n=>euro(n/100);
 const date=v=>/^\d{4}-\d\d-\d\d/.test(v||'')?v.slice(0,10).split('-').reverse().join('/'):'—';
 const groups={delivered:'Entregues',ready:'Prontas',future:'Confirmadas ou em produção'};

 function directory(){
   const byId=new Map(),phones=new Map(),emails=new Map();
   function add(map,k,c){if(k)map.set(k,map.has(k)?null:c)}
   for(const c of db.clients||[]){
     add(byId,clean(c.id),c);
     add(phones,customerPhoneKey(c.phone),c);
     add(emails,key(c.email),c);
   }
   function resolve(o){
     if(!o||o.clientDeleted||o.source==='direct_sale')return null;
     const phone=customerPhoneKey(o.contact),mail=key(o.email);
     if(!phone&&!mail&&!clean(o.clientId))return null;
     const c=clean(o.clientId)?byId.get(clean(o.clientId)):phones.get(phone)||emails.get(mail);
     if(!c||!clean(c.id)||byId.get(clean(c.id))!==c||isQuarantinedProductClient(c))return null;
     if(phone&&phones.get(phone)!==c||mail&&emails.get(mail)!==c)return null;
     if(clean(o.client)&&key(o.client)!==key(c.name))return null;
     return c;
   }
   return {byId,phones,emails,resolve};
 }
 function snapshot(clientId,orderId,onlyDelivered){
   const dir=directory(),orders=db.orders||[];
   const match=orderId?orders.filter(o=>clean(o.id)===orderId):[];
   const c=orderId?match.length===1&&dir.resolve(match[0]):dir.byId.get(clientId);
   if(!c||!clean(c.name)||isQuarantinedProductClient(c))throw Error('Confirma a ficha e os contactos do cliente. Não foi possível identificar um único titular.');
   const eligible=orders.filter(o=>dir.resolve(o)===c);
   const report=receivablesPositionV19223(eligible,calcOrder);
   if(report.invalid)throw Error('Existem valores ou estados por validar em Caixa. Revê as encomendas antes de emitir o extrato.');
   const ids=new Set();
   const rows=[];
   for(const {o,total,paid,due,group} of report.rows){
     const ref=clean(o.id);
     if(!ref||ids.has(ref)||![total,paid,due].every(Number.isSafeInteger))throw Error('Revê as referências e os valores das encomendas.');
     ids.add(ref);
     if(!onlyDelivered||group==='delivered')rows.push({ref,day:date(o.delivery||o.created),status:o.status,total,paid,due,group});
   }
   const totals={total:0,paid:0,due:0,delivered:0,ready:0,future:0};
   for(const r of rows){
     totals.total+=r.total;totals.paid+=r.paid;totals.due+=r.due;totals[r.group]+=r.due;
   }
   const phone=clean(c.phone),email=clean(c.email);
   const conflict=orders.some(o=>!o.voidedAt&&o.status!=='Cancelado'&&o.status!=='Pedido'&&
     (clean(o.clientId)===clean(c.id)||!o.clientId&&key(o.client)===key(c.name)&&!customerPhoneKey(o.contact)&&!key(o.email))&&dir.resolve(o)!==c&&calcOrder(o).total>Number(o.paid||0));
   return {id:clean(c.id),name:clean(c.name),day:date(todayISO()),onlyDelivered,rows,totals,conflict,
     phone:validCustomerPhone(phone)&&dir.phones.get(customerPhoneKey(phone))===c?phone:'',
     email:validCustomerEmail(email)&&dir.emails.get(key(email))===c?email:'',
     mb:clean(db.settings?.businessPhone),iban:clean(db.settings?.iban)};
 }
 function lines(s,pay){
   const t=s.totals;
   return ['Olá, '+s.name+'!', 'ArtEssencia · Extrato de conta de '+s.day,
     s.onlyDelivered?'Apenas encomendas entregues':'Encomendas com saldo pendente','',
     ...s.rows.map(r=>r.ref+' · '+r.day+' · '+r.status+'\nTotal '+money(r.total)+' · Pago '+money(r.paid)+' · Falta '+money(r.due)),
     '', 'Total das encomendas '+money(t.total)+' · Pago '+money(t.paid),
     ...Object.keys(groups).filter(g=>t[g]).map(g=>groups[g]+' · '+money(t[g])),
     'Saldo pendente '+money(t.due),'',...pay,'Se já efetuou o pagamento, agradecemos que nos avise. Obrigado!'].join('\n');
 }
 async function pdf(s,pay){
   const pages=[],n=16,count=Math.ceil(s.rows.length/n);
   for(let p=0;p<count;p++){
     const canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1754;
     const ctx=canvas.getContext('2d');
     await drawArtEssenciaHeader(ctx,'Extrato de conta',s.day+'    ·    '+(p+1)+' / '+count);
     function text(v,x,y,width,bold=false,right=false,size=24){
       ctx.fillStyle=bold?'#532b1a':'#352c25';ctx.font=(bold?'bold ':'')+size+'px Arial';
       ctx.textAlign=right?'right':'left';ctx.fillText(v,x,y,width);
     }
     text(s.name,70,234,1100,true,false,34);
     text(s.onlyDelivered?'Apenas encomendas entregues':'Encomendas com saldo pendente',70,275,1100);
     function row(vals,y,bold){
       vals.forEach((v,i)=>text(v,[80,319,489,846,1000,1160][i],y,[229,158,195,150,144,150][i],bold,i>=3,22));
     }
     row(['Encomenda','Data','Estado','Total','Pago','Pendente'],340,true);
     s.rows.slice(p*n,p*n+n).forEach((r,i)=>{
       const y=393+i*51;ctx.fillStyle=i%2?'#fffdf9':'#f3ede7';ctx.fillRect(70,y-33,1100,48);
       row([r.ref,r.day,r.status,money(r.total),money(r.paid),money(r.due)],y,false);
     });
     if(p===count-1){
       const t=s.totals;
       row(['Total','','',money(t.total),money(t.paid),money(t.due)],1220,true);
       let y=1276;
       for(const g of Object.keys(groups))if(t[g]){text(groups[g],80,y,700);text(money(t[g]),1160,y,370,false,true);y+=39}
       text('Saldo pendente',80,1430,590,true,false,31);text(money(t.due),1160,1430,470,true,true,31);
       pay.forEach((v,i)=>text(v,80,1500+i*40,1080));
     }else text('Continua na página seguinte',80,1230,1000);
     text('Data de entrega prevista ou registada. Na ausência desta data, indica-se a criação.',80,1635,1080,false,false,20);
     text('Documento informativo · Não substitui fatura ou recibo.',80,1674,1080,false,false,20);
     pages.push(await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('Falha ao criar PDF.')),'image/jpeg',.94)));
     canvas.width=0;
   }
   return jpegBlobsToPDF(pages,1240,1754);
 }
 function open(clientId,orderId){
   const read=only=>snapshot(clientId,orderId,only);
   let state=read(false),busy=false,sent=false,prepared=null;
   const d=document.createElement('dialog');d.id='aeStatement';d.setAttribute('aria-label','Extrato de conta');
   d.style.cssText='width:min(640px,95vw);max-height:90dvh;overflow:auto;padding:18px;border:0;border-radius:16px;color:#39291f;background:#fffdf9;overflow-wrap:anywhere';
   function el(parent,tag,value){
     const x=document.createElement(tag);if(value!=null)x.textContent=value;parent.append(x);return x;
   }
   function button(parent,title,fn){
     const b=el(parent,'button',title);b.className='btn';b.type='button';b.onclick=fn;return b;
   }
   const close=button(d,'Fechar',()=>d.close());close.style.float='right';
   el(d,'h2','Extrato de conta');el(d,'strong',state.name+' · '+state.day);
   el(d,'p','Inclui apenas saldos confirmados deste cliente. O filtro da Caixa não limita o extrato.');
   const options=el(d,'div');
   function check(label){
     const l=el(options,'label');l.style.cssText='display:flex;align-items:center;gap:8px;min-height:40px';
     const x=el(l,'input');x.type='checkbox';x.style.cssText='width:20px;height:20px;flex:none';
     l.append(label);x.onchange=()=>{try{validate();state=read(only.checked);render()}catch(e){blocked(e)}};
     return x;
   }
   const only=check('Só entregues'),mb=state.mb&&check('Incluir MB WAY · '+state.mb),iban=state.iban&&check('Incluir IBAN · '+state.iban);
   const note=el(d,'p'),preview=el(d,'div'),contacts=el(d,'p'),actions=el(d,'div'),status=el(d,'p');
   status.setAttribute('role','status');
   preview.style.cssText='white-space:pre-wrap;line-height:1.55;border:1px solid #d5c7be;border-radius:10px;padding:12px;background:white';
   actions.style.cssText='display:flex;flex-wrap:wrap;gap:8px';
   function payment(){return [mb?.checked?'MB WAY · '+state.mb:'',iban?.checked?'IBAN · '+state.iban:''].filter(Boolean)}
   function validate(){
     if(!d.open||JSON.stringify(read(state.onlyDelivered))!==JSON.stringify(state))throw Error('Os dados mudaram. Fecha e volta a abrir o extrato.');
   }
   function blocked(e){status.textContent=e.message;actions.replaceChildren();preview.textContent='';contacts.textContent='';options.hidden=true}
   function action(title,fn){
     return button(actions,title,async()=>{
       if(busy)return;
       try{validate()}catch(e){blocked(e);return}
       busy=true;status.textContent='';
       const controls=[...d.querySelectorAll('button,input')];controls.forEach(b=>b.disabled=true);
       try{await fn()}catch(e){if(e.name!=='AbortError')status.textContent=e.message||'Operação não concluída.'}
       finally{busy=false;controls.forEach(b=>b.disabled=false)}
     });
   }
   function render(){
     prepared=null;actions.replaceChildren();status.textContent='';
     note.textContent=state.conflict?'Há encomendas sem identificação segura. Confirma os dados em Clientes antes de partilhar.':'Data de entrega ou, na sua ausência, de criação.';
     contacts.textContent='';
     if(!state.rows.length){preview.textContent='Sem saldo pendente nesta seleção.';return}
     const message=lines(state,payment());
     preview.textContent=message;
     if(state.conflict){preview.textContent='Revê a associação das encomendas antes de gerar o documento.';return}
     contacts.textContent='WhatsApp · '+(state.phone||'Sem contacto único válido')+'   |   Email · '+(state.email||'Sem contacto único válido');
     const build=async()=>{
       const blob=await pdf(state,payment());validate();
       prepared=new File([blob],'ArtEssencia_Extrato_'+todayISO()+'.pdf',{type:'application/pdf'});
     };
     action('Guardar PDF',async()=>{
       if(!prepared)await build();
       const a=el(d,'a');a.href=URL.createObjectURL(prepared);a.download=prepared.name;a.click();a.remove();
       setTimeout(()=>URL.revokeObjectURL(a.href),60000);
     }).classList.add('primary');
     if(navigator.canShare&&navigator.share){
       const share=action('Preparar partilha PDF',async()=>{
         if(!prepared){await build();share.textContent='Partilhar PDF';status.textContent='PDF preparado. Toca em Partilhar PDF e escolhe a aplicação e o destinatário.';return}
         if(!navigator.canShare({files:[prepared]}))throw Error('Guarda o PDF e anexa-o manualmente.');
         await navigator.share({files:[prepared],title:'Extrato de conta'});
       });
     }
     if(navigator.clipboard?.writeText)action('Copiar texto',async()=>{await navigator.clipboard.writeText(message);status.textContent='Texto copiado.'});
     if(state.phone)action('Abrir WhatsApp',()=>{
       if(encodeURIComponent(message).length>6000)throw Error('Extrato longo. Partilha o PDF ou copia o texto.');
       openWhatsAppBusinessV1801(customerWhatsAppPhone(state.phone),message);
     });
     if(state.email&&!sent){
       const emailButton=action('Enviar email em texto',async()=>{
         if(sent||!confirm('Enviar o extrato em texto, sem anexo, para '+state.name+' ('+state.email+')?'))return;
         validate();sent=true;
         try{
           await sendEmailReplyPayloadV179({to:state.email,subject:'ArtEssencia · Extrato de conta · '+state.day,message,client_id:state.id,template_kind:'livre'});
           status.textContent='Email aceite pelo serviço de envio.';
         }catch{status.textContent='Envio não confirmado. Verifica o histórico de Email antes de repetir.'}
         emailButton.remove();
       });
     }
   }
   d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
   d.addEventListener('close',()=>d.remove(),{once:true});
   render();document.body.append(d);d.showModal();
 }
 document.addEventListener('click',event=>{
   const b=event.target.closest?.('#clientsCards [data-statement-client],#receivablesRowsV19223 [data-statement-order]');
   if(!b||document.getElementById('aeStatement'))return;
   try{open(b.dataset.statementClient,b.dataset.statementOrder)}catch(e){toast(e.message)}
 });
})();
