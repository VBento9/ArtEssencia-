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
     if(!c)continue;
     add(byId,clean(c.id),c);
     add(phones,customerPhoneKey(c.phone),c);
     add(emails,key(c.email),c);
   }
   function resolve(o){
     if(!o||o.clientDeleted||o.source==='direct_sale')return null;
     const phone=customerPhoneKey(o.contact),mail=key(o.email);
     const reference=clean(typeof clientHistoryIdV1==='function'?clientHistoryIdV1(o):o.clientId);
     if(reference&&clean(o.clientId)&&reference!==clean(o.clientId))return null;
     if(!phone&&!mail&&!reference)return null;
     const c=reference?byId.get(reference):phones.get(phone)||emails.get(mail);
     if(!c||c.deleted||c.deletedAt||c.clientDeleted||!clean(c.id)||byId.get(clean(c.id))!==c||isQuarantinedProductClient(c))return null;
     if(phone&&phones.get(phone)!==c||mail&&emails.get(mail)!==c)return null;
     if(clean(o.client)&&key(o.client)!==key(c.name))return null;
     return c;
   }
   return {byId,phones,emails,resolve};
 }
 function snapshot(clientId,orderId,onlyDelivered){
   const dir=directory(),orders=db.orders||[];
   const match=orderId?orders.filter(o=>clean(o?.id)===clean(orderId)):[];
   const c=orderId?match.length===1&&dir.resolve(match[0]):dir.byId.get(clean(clientId));
   if(!c||c.deleted||c.deletedAt||c.clientDeleted||!clean(c.name)||isQuarantinedProductClient(c))throw Error('Confirma a ficha e os contactos do cliente. Não foi possível identificar um único titular.');
   const eligible=orders.filter(o=>dir.resolve(o)===c);
   const history=globalThis.aeClientHistoryV1;
   const report=receivablesPositionV19223(eligible,o=>{
     if(!history?.totalCents)return calcOrder(o);
     const total=history.totalCents(o);
     return {total:total===null?null:total/100};
   });
   if(report.invalid)throw Error('Existem referências, valores ou estados por validar em Caixa. Revê as encomendas antes de emitir o extrato.');
   // A referência tem de ser única mesmo fora das linhas em dívida ou deste cliente.
   const refs=new Map(),records=new Map();
   for(const order of orders){
     const ref=clean(order?.id),record=clean(order?._rid);
     if(ref)refs.set(ref,1+(refs.get(ref)||0));
     if(record)records.set(record,1+(records.get(record)||0));
   }
   const rows=[];
   for(const {o,total,paid,due,group} of report.rows){
     const ref=clean(o.id);
     if(!ref||refs.get(ref)!==1||records.get(clean(o._rid))>1||![total,paid,due].every(Number.isSafeInteger))throw Error('Revê as referências e os valores das encomendas.');
     // A repartição de pagamentos usa a data original. Texto e PDF usam a data da consulta.
     const shown=history?.orderDay?history.orderDay(o):o.delivery||o.created;
     if(!onlyDelivered||group==='delivered')rows.push({ref,day:date(o.delivery||o.created),shown:date(shown),status:o.status,total,paid,due,group});
   }
   const totals={total:0,paid:0,due:0,delivered:0,ready:0,future:0};
   for(const r of rows){
     totals.total+=r.total;totals.paid+=r.paid;totals.due+=r.due;totals[r.group]+=r.due;
   }
   const phone=clean(c.phone),email=clean(c.email);
   if(!Object.values(totals).every(Number.isSafeInteger))throw Error('Confirma os totais do extrato.');
   const conflict=orders.some(o=>{
     if(!o||o.clientDeleted||dir.resolve(o)===c)return false;
     const same=clean(o.clientId)===clean(c.id)||!o.clientId&&key(o.client)===key(c.name)&&!customerPhoneKey(o.contact)&&!key(o.email);
     if(!same)return false;
     const balance=receivablesPositionV19223([o],calcOrder);
     return balance.invalid>0||balance.total>0;
   });
   return {id:clean(c.id),name:clean(c.name),day:date(todayISO()),onlyDelivered,rows,totals,conflict,
     phone:validCustomerPhone(phone)&&dir.phones.get(customerPhoneKey(phone))===c?phone:'',
     email:validCustomerEmail(email)&&dir.emails.get(key(email))===c?email:'',
     mb:clean(db.settings?.businessPhone),iban:clean(db.settings?.iban)};
 }
 function lines(s,pay){
   const t=s.totals;
   return ['Olá, '+s.name+'!', 'ArtEssencia · Extrato de conta de '+s.day,
     s.onlyDelivered?'Apenas encomendas entregues':'Encomendas com saldo pendente','',
     ...s.rows.map(r=>r.ref+' · '+r.shown+' · '+r.status+'\nTotal '+money(r.total)+' · Pago '+money(r.paid)+' · Falta '+money(r.due)),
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
       row([r.ref,r.shown,r.status,money(r.total),money(r.paid),money(r.due)],y,false);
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
 function cents(value){
   const parts=/^(\d+)(?:[,.](\d{1,2}))?$/.exec(String(value).trim());
   if(!parts)return NaN;
   const n=Number(parts[1])*100+Number((parts[2]||'').padEnd(2,'0'));
   return Number.isSafeInteger(n)?n:NaN;
 }
 const amountText=n=>(n/100).toFixed(2).replace('.',',');
 const methods=['Dinheiro','MB Way','Transferência','Outro'];
 function recordPayment(state,parts,amount,method,baseline){
   if(!methods.includes(method)||!Number.isSafeInteger(amount)||amount<=0||
     parts.reduce((s,p)=>s+p.value,0)!==amount)throw Error('Confirma o meio e a soma das parcelas.');
   if(productionBlockedV1926()||cloudApplying||cloudHydrating||cloudBusy||cloudPushRunning||
     cloudConflict||cloudMeta().conflict||hasRestorePendingV12645())throw Error('Aguarda a sincronização ou resolve a operação pendente antes de registar.');
   if(localStorage.getItem(KEY)!==baseline)throw Error('Os dados locais mudaram. Reabre o extrato e confirma os saldos.');
   const persisted=baseline?JSON.parse(baseline)?.orders||[]:[];
   const seen=new Set(),orders=db.orders.slice(),cash=(db.cash||[]).slice();
   const batch=uid('REC'),stamp=new Date().toISOString();
   for(const {ref,value} of parts){
     const row=state.rows.find(r=>r.ref===ref);
     const matches=orders.filter(o=>clean(o.id)===ref);
     if(!row||matches.length!==1||seen.has(ref)||!Number.isSafeInteger(value)||value<1||value>row.due)
       throw Error('Verifica a repartição e os números das encomendas.');
     seen.add(ref);
     const o=matches[0];
     const storedOrder=persisted.find(previous=>clean(previous.id)===ref);
     if(storedOrder&&(Math.round(Number(storedOrder.paid)*100)!==row.paid||
       storedOrder.status!==row.status||storedOrder.voidedAt||Math.round(calcOrder(storedOrder).total*100)!==row.total))
       throw Error('A encomenda '+ref+' mudou noutro separador. Atualiza os dados antes de receber.');
     if(o.paymentHistory!=null&&!Array.isArray(o.paymentHistory))throw Error('Histórico de pagamentos inválido.');
     const id=batch+'-'+seen.size;
     const payment={id,batchId:batch,date:stamp,amount:value/100,method,type:'payment'};
     orders[orders.indexOf(o)]={...o,paid:(row.paid+value)/100,payment:method,paymentHistory:[...(o.paymentHistory||[]),payment]};
     cash.push({id:'CASH-'+id,batchId:batch,date:todayISO(),type:'Entrada',method,value:value/100,
       desc:'Pagamento '+o.id+' · '+state.name+' · '+batch,source:'order_payment',orderId:o.id,paymentId:id});
   }
   // Persist the complete set once. The existing sync queue tracks each modified order.
   const before=db;
   db={...db,orders,cash};
   let ok=false;
   try{ok=save('none')}catch{}
   if(!ok){
     let stored;
     try{stored=JSON.parse(localStorage.getItem(KEY))}catch{return {batch,uncertain:true}}
     if(stored?.cash?.some(c=>c.batchId===batch))return {batch,uncertain:true};
     db=before;
     throw Error('Não foi possível guardar. Confere o armazenamento e a Caixa antes de tentar novamente.');
   }
   return {batch,uncertain:false};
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
   function paymentForm(){
     const baseline=localStorage.getItem(KEY);
     options.hidden=true;preview.hidden=true;contacts.hidden=true;actions.replaceChildren();status.textContent='';
     const area=el(d,'section');area.id='aeBatchPayment';
     note.textContent='Seleciona as encomendas e indica o que recebeste. O pagamento não muda o estado de entrega.';
     el(area,'h3','Registar pagamento');
     const toolbar=el(area,'div');toolbar.style.cssText=actions.style.cssText;
     const list=el(area,'div'),summary=el(area,'p');
     const amount=el(area,'input');
     function numberInput(x,label){
       x.setAttribute('aria-label',label);x.inputMode='decimal';x.placeholder='0,00';x.autocomplete='off';
       x.style.cssText='max-width:100%;min-width:0;width:100%;min-height:44px;font-size:16px';
     }
     numberInput(amount,'Valor recebido');
     const amountLabel=el(area,'label','Valor recebido (€)');amountLabel.htmlFor=amount.id='aePaymentAmount';amount.before(amountLabel);
     const shortcuts=el(area,'div');shortcuts.style.cssText=actions.style.cssText+';margin:10px 0';
     el(area,'label','Meio de pagamento').htmlFor='aePaymentMethod';
     const method=el(area,'select');method.id='aePaymentMethod';method.style.cssText='width:100%;min-height:44px';
     method.add(new Option('Selecionar meio…',''));methods.forEach(m=>method.add(new Option(m,m)));
     el(area,'p','A repartição começa pelas entregues, depois pelas prontas e pelas restantes, por data dentro de cada grupo. Podes editar as parcelas. Metade arredonda para o cêntimo acima.');
     const result=el(area,'strong');result.setAttribute('aria-live','polite');
     const buttons=el(area,'div');buttons.style.cssText=actions.style.cssText+';margin-top:12px';
     function back(){
       area.remove();options.hidden=false;preview.hidden=false;contacts.hidden=false;render();d.scrollTop=0;
     }
     button(buttons,'Voltar ao extrato',back);
     const submit=button(buttons,'Confirmar pagamento',commit);submit.classList.add('primary');
     const rank={delivered:0,ready:1,future:2};
     const sortDay=r=>r.day==='—'?'99999999':r.day.split('/').reverse().join('');
     const fields=state.rows.slice().sort((a,b)=>rank[a.group]-rank[b.group]||
       sortDay(a).localeCompare(sortDay(b))||a.ref.localeCompare(b.ref)).map(row=>{
       const item=el(list,'div');item.style.cssText='border-bottom:1px solid #dbcdbd;padding:10px 0;display:grid;grid-template-columns:minmax(0,1fr) minmax(84px,30%);gap:8px;align-items:center';
       const label=el(item,'label'),select=el(label,'input');select.type='checkbox';select.style.cssText='width:20px;height:20px;vertical-align:middle';
       label.append(' '+row.ref+' · '+row.status+' · '+row.day);
       el(label,'div','Em falta '+money(row.due));
       const right=el(item,'div'),part=el(right,'input');numberInput(part,'Parcela '+row.ref);
       const after=el(right,'small');select.onchange=reset;part.oninput=review;
       return {row,select,part,after};
     });
     function total(){return fields.reduce((s,f)=>s+(f.select.checked?f.row.due:0),0)}
     function reset(){amount.value='';allocate()}
     function full(){amount.value=total()?amountText(total()):'';allocate()}
     for(const [name,mode] of [['Todas','all'],['Entregues','delivered'],['Limpar seleção','none']])
       button(toolbar,name,()=>{fields.forEach(f=>f.select.checked=mode==='all'||mode===f.row.group);reset()});
     button(shortcuts,'Total',full);
     button(shortcuts,'Metade',()=>{amount.value=amountText(Math.ceil(total()/2));allocate()});
     button(shortcuts,'Repartir automaticamente',allocate);
     function allocate(){
       let left=cents(amount.value)||0;
       for(const f of fields){
         f.part.disabled=!f.select.checked;
         const value=f.select.checked?Math.min(f.row.due,left):0;
         f.part.value=amountText(value);left-=value;
       }
       review();
     }
     function review(){
       const selected=total(),value=cents(amount.value),parts=[];
       let error='',sum=0;
       for(const f of fields){
         const n=f.select.checked?cents(f.part.value):0;
         const valid=Number.isSafeInteger(n)&&n<=f.row.due;
         if(!valid)error='Parcela inválida em '+f.row.ref+'.';
         f.after.textContent=valid?'Fica '+money(f.row.due-n):'Verifica a parcela';
         if(valid&&n){parts.push({ref:f.row.ref,value:n});sum+=n}
       }
       summary.textContent='Selecionado '+money(selected)+' · Parcelas (€)';
       if(!selected)error='Escolhe pelo menos uma encomenda.';
       else if(!value||value>selected)error='Indica um valor positivo até '+money(selected)+', com até duas casas decimais.';
       else if(!error&&sum!==value)error='A soma das parcelas é '+money(sum)+'. Ajusta até '+money(value)+'.';
       else if(!error&&!method.value)error='Seleciona o meio de pagamento.';
       result.textContent=error||'Recebido '+money(sum)+' · Fica por pagar na seleção '+money(selected-sum);
       submit.disabled=!!error;
       return error?null:{parts,value,method:method.value};
     }
     amount.oninput=allocate;method.onchange=review;
     let done=false;
     async function commit(){
       if(busy||done)return;
       const data=review();if(!data)return;
       const {parts,value,method:via}=data;
       const prompt=['Confirmas que recebeste '+money(value)+' de '+state.name+' por '+via+'?',
         ...parts.map(p=>p.ref+' · '+money(p.value)), 'Saldo restante nesta seleção '+money(total()-value)].join('\n');
       if(!confirm(prompt))return;
       busy=true;submit.disabled=true;
       try{
         const write=()=>{validate();return recordPayment(state,parts,value,via,baseline)};
         const receipt=navigator.locks?.request?await navigator.locks.request('ae-account-payment',write):write();
         done=true;
         area.remove();note.textContent=receipt.uncertain?'Gravação por verificar. Não repitas o pagamento. Consulta Caixa e Cloud Sync.':
           'Registado neste dispositivo. Confirma a sincronização na Cloud antes de mudar de dispositivo.';
         status.textContent=money(value)+' · '+via+' · '+receipt.batch+(receipt.uncertain?'':' · '+parts.length+' movimento(s) em Caixa. Saldo restante na seleção '+money(total()-value)+'.');
         d.scrollTop=0;
         renderAfterSaveV1800('all');
       }catch(e){
         if(!done){area.remove();blocked(e);d.scrollTop=0}
       }finally{busy=false}
     }
     reset();d.scrollTop=0;
   }
   function render(){
     prepared=null;actions.replaceChildren();status.textContent='';
     note.textContent=state.conflict?'Há encomendas sem identificação segura. Confirma os dados em Clientes antes de partilhar.':'Data de entrega ou, na sua ausência, de criação.';
     contacts.textContent='';
     if(state.conflict){preview.textContent='Revê a associação das encomendas antes de gerar o documento.';return}
     if(!state.rows.length){preview.textContent='Sem saldo pendente nesta seleção.';return}
     const message=lines(state,payment());
     preview.textContent=message;
     contacts.textContent='WhatsApp · '+(state.phone||'Sem contacto único válido')+'   |   Email · '+(state.email||'Sem contacto único válido');
     button(actions,'Registar pagamento',()=>{try{validate();paymentForm()}catch(e){blocked(e)}}).classList.add('primary');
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
