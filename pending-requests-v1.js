/* Pedidos informais. Só uma conversão confirmada pode abrir um documento comercial. */
(()=>{
 'use strict';
 const orders=document.querySelector('#orders .orders-toolbar');
 if(!orders||document.documentElement.classList.contains('business-account'))return;
 const states={pending:'Por confirmar',waiting:'A aguardar resposta',ready:'Confirmado para conversão',converted:'Convertido',archived:'Arquivado'};
 const actions={created:'Registo',edited:'Edição',status:'Mudança de estado',archived:'Arquivo',restored:'Reabertura',converted:'Conversão'};
 const destinations={order:'Encomenda',quote:'Orçamento',reservation:'Reserva'};
 const fields=['client','contact','email','items','personalization','desiredDate','notes','nextAction','followUp','status'];
 const table='artessencia_pending_requests_v1';
 // Para pesquisar não é necessário descarregar as versões anteriores de cada ficha.
 const projection='id,revision,updated_at,'+[...fields,'target'].map(k=>k+':data->'+k).join(',');
 const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[c]);
 const norm=s=>String(s??'').toLocaleLowerCase('pt-PT').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
 const date=v=>v?String(v).split('-').reverse().join('/'):'Sem data';
 const stamp=v=>Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'}):'';
 const label=x=>x.client||x.contact||x.email||'Cliente por indicar';
 const products=x=>(x.items||[]).map(i=>[i.qty?i.qty+' ×':'',i.name||i.code||'Artigo por indicar'].filter(Boolean).join(' ')).join(' · ');
 const btn=(action,text,cls='',attrs='')=>`<button type="button" class="pr-btn ${cls}" data-pr="${action}" ${attrs}>${esc(text)}</button>`;
 const options=(obj,key)=>Object.entries(obj).map(([v,t])=>`<option value="${esc(v)}" ${v===key?'selected':''}>${esc(t)}</option>`).join('');
 const badge=s=>`<span class="pr-state" data-state="${esc(s)}">${esc(states[s]||'A verificar')}</span>`;
 const block=(k,v)=>v?`<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`:'';
 let active;
 function shortcut(id,host){
  if(!host||document.getElementById(id))return;
  const b=document.createElement('button');b.type='button';b.id=id;b.className='btn ghost';
  b.textContent='Pedidos por confirmar';b.setAttribute('aria-haspopup','dialog');
  b.onclick=()=>{if(!document.getElementById('orders').classList.contains('active'))go('orders');open()};
  host.append(b);
 }
 function mount(){
  shortcut('aeOpenPendingRequests',orders.querySelector('.ae-orders-links')||orders);
  shortcut('aeTodayRequests',document.querySelector('#dashboard .dashboard-today-card'));
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount);else mount();
 window.aeCloseRequestsV1=()=>active?.close();

 function open(){
  if(active?.open||!orderEditorAvailableV2()||localAccountMismatchV1())return;
  const client=cloudClient,owner=cloudUser?.id;
  if(!client||!owner)return toast('Inicia sessão para consultar os pedidos.');
  const dialog=document.createElement('dialog');active=dialog;
  dialog.id='aePendingRequests';dialog.setAttribute('aria-labelledby','prTitle');
  dialog.innerHTML=`<div class="pr-head"><div><small>Encomendas</small><h2 id="prTitle" tabindex="-1">Pedidos por confirmar</h2></div>${btn('close','Fechar')}</div>
    <div id="prMessage" role="status" aria-live="polite" hidden></div><div id="prBody"></div>`;
  document.body.append(dialog);dialog.showModal();
  const $=s=>dialog.querySelector(s),body=$('#prBody');
  let busy=false,dirty=false,mode='list',rows=[],current,review,loaded=false;
  const filter={query:'',state:'active',due:'all',sort:'date'};
  const valid=()=>dialog.open&&active===dialog&&orderEditorAvailableV2()&&owner===cloudUser?.id&&client===cloudClient&&!localAccountMismatchV1();
  const guard=()=>{if(!valid()){dialog.close();throw Error('SESSION')}if(!navigator.onLine)throw Error('OFFLINE')};
  function message(text='',warning=false){
   const el=$('#prMessage');el.hidden=!text;el.textContent=text;el.classList.toggle('pr-warning',warning);
   if(warning)dialog.scrollTop=0;
  }
  function page(view,title,html){
   mode=view;dirty=false;message();$('#prTitle').textContent=title;body.innerHTML=html;
   dialog.scrollTop=0;$('#prTitle').focus({preventScroll:true});
  }
  const problem={
   REQUEST_INVALID:'Revê os dados do pedido e tenta novamente.',
   REQUEST_CONFLICT:'Este pedido mudou noutro dispositivo. Consulta a versão guardada antes de continuar.',
   REQUEST_NOT_READY:'Confirma o estado do pedido antes de converter.',
   REQUEST_CONVERTED:'Este pedido já foi convertido. Consulta a versão guardada.',
   REQUEST_DOCUMENT_INVALID:'Revê os dados do cliente, os artigos, os preços e o prazo.',
   REQUEST_PRODUCT_CHANGED:'Uma ficha de produto mudou. Sincroniza o Backoffice e revê os artigos.',
   REQUEST_CLIENT_AMBIGUOUS:'Confirma o nome e os contactos na ficha de cliente antes de continuar.',
   REQUEST_REFERENCE_CONFLICT:'A referência já está ocupada. Sincroniza os dados antes de voltar a confirmar.',
   REQUEST_TARGET_MISSING:'O documento associado está indisponível. A conversão mantém-se no histórico.',
   AUTH_REQUIRED:'Volta a iniciar sessão para confirmar a conta.',
   OFFLINE:'Sem ligação. Mantém a janela aberta e tenta novamente quando estiveres online.',
   DIRTY:'Aguarda a sincronização do Backoffice e confirma a disponibilidade antes de avançar.'
  };
  async function run(task,progress='A consultar os pedidos…',write=false){
   if(busy)return;
   busy=true;body.inert=true;dialog.setAttribute('aria-busy','true');message(progress);
   try{guard();await task()}
   catch(e){
    if(!valid())return;
    if(write&&mode==='review')body.querySelectorAll('input[type=checkbox]').forEach(x=>x.checked=false);
    message(problem[e?.message]||(write?'Gravação por verificar. Consulta a versão guardada antes de repetir. Os dados continuam nesta janela.':'Não foi possível consultar os pedidos. Verifica a ligação e volta a tentar.'),true);
   }finally{
    busy=false;body.inert=false;dialog.removeAttribute('aria-busy');
    if(!valid())dialog.close();
   }
  }
  async function rpc(name,args){
   guard();
   const {data,error}=await client.rpc(name,{p_account:owner,p_id:current.id,p_revision:current.revision,...args});
   guard();if(error)throw error;
   return data;
  }
  function checked(row,id){
   if(!row||row.id!==id||!Number.isInteger(row.revision)||!Object.hasOwn(states,row.data?.status)||!Array.isArray(row.data.history))throw Error('INVALID');
   return row;
  }
  async function read(id){
   const {data,error}=await client.from(table).select('id,revision,data,updated_at').eq('user_id',owner).eq('id',id).maybeSingle();
   guard();if(error)throw error;
   return data?checked(data,id):null;
  }
  function list(){
   page('list','Pedidos por confirmar',`
    <div class="pr-row"><p>Guarda o primeiro contacto, mesmo que ainda faltem dados.</p>
    <div class="pr-actions">${btn('reload','Atualizar')}${btn('new','+ Novo pedido','pr-main')}</div></div>
    <div class="pr-filter-bar"><div class="pr-search">
      <label>Pesquisar<input type="search" id="prQuery" placeholder="Nome ou artigo" aria-label="Pesquisar cliente, contacto ou artigo" value="${esc(filter.query)}"></label>
      ${btn('filters','Filtros','','aria-expanded="false" aria-controls="prFilters"')}</div>
      <div id="prFilters" class="pr-filters" hidden><label>Estado<select id="prState">${options({active:'Em aberto',...states,all:'Todos'},filter.state)}</select></label>
      <label>Seguimento<select id="prDue">${options({all:'Todas as datas',now:'Até hoje',late:'Em atraso',future:'Datas futuras',none:'Sem data'},filter.due)}</select></label>
      <label>Ordenar por<select id="prSort">${options({date:'Próxima ação',action:'Ação de A a Z',recent:'Última alteração'},filter.sort)}</select></label>
    </div></div><div id="prCount" role="status"></div><div id="prRows"></div>`);
   loaded=false;rows=[];refresh();
  }
  function refresh(){
   return run(async()=>{
    const seen=new Map();
    for(let offset=0;;offset+=100){
     const {data,error}=await client.from(table).select(projection).eq('user_id',owner).order('id').range(offset,offset+99);
     guard();if(error||!Array.isArray(data))throw error||Error('READ');
     for(const row of data)seen.set(row.id,row);
     if(data.length<100)break;
    }
    rows=[...seen.values()];loaded=true;renderRows();message();
   });
  }
  function renderRows(){
   if(!loaded)return;
   const n=Number(filter.state!=='active')+Number(filter.due!=='all')+Number(filter.sort!=='date');
   $('[data-pr=filters]').textContent=n?'Filtros · '+n:'Filtros';
   const today=productionLisbonTodayV1(),q=norm(filter.query);
   const filtered=rows.filter(x=>{
    if(filter.state==='active'?['converted','archived'].includes(x.status):filter.state!=='all'&&x.status!==filter.state)return false;
    const day=x.followUp;
    if(!({all:true,now:day&&day<=today,late:day&&day<today,future:day>today,none:!day})[filter.due])return false;
    const data=[x.client,x.contact,x.email,x.notes,x.personalization,x.nextAction,x.target?.id,products(x),...(x.items||[]).map(i=>i.code)].join(' ');
    return !q||norm(data).includes(q)||(/^\+?[\d ()-]+$/.test(q)&&String(x.contact||'').replace(/\D/g,'').includes(q.replace(/\D/g,'')));
   });
   const byDay=(a,b)=>(a.followUp||'9999-12-31').localeCompare(b.followUp||'9999-12-31');
   const byAction=(a,b)=>a.nextAction&&b.nextAction?a.nextAction.localeCompare(b.nextAction,'pt-PT'):Number(!a.nextAction)-Number(!b.nextAction);
   filtered.sort((a,b)=>(filter.sort==='date'?byDay(a,b)||byAction(a,b):filter.sort==='action'?byAction(a,b)||byDay(a,b):0)||b.updated_at.localeCompare(a.updated_at));
   $('#prCount').textContent=filtered.length===1?'1 pedido':filtered.length+' pedidos';
   $('#prRows').innerHTML=filtered.map(x=>{
    const done=x.status==='converted'||x.status==='archived',late=!done&&x.followUp&&x.followUp<today;
    return `<button type="button" class="pr-record" data-pr="show" data-id="${esc(x.id)}">
     <span><strong>${esc(label(x))}</strong><span>${esc(products(x)||x.personalization||x.notes||'Artigos por indicar')}</span></span>
     ${badge(x.status)}
     <span><b class="${late?'pr-late':''}">${done?esc(x.target?.id||'Arquivado'):late?'Em atraso · '+esc(date(x.followUp)):x.followUp===today?'Hoje':esc(date(x.followUp))}</b>
     <span>${esc(done?stamp(x.updated_at):x.nextAction||'Ação por definir')}</span></span><i aria-hidden="true">›</i>
    </button>`;
   }).join('')||`<div class="pr-empty">${rows.length?'Nenhum pedido corresponde aos filtros.':'Ainda não há pedidos registados.'} ${rows.length?btn('reset','Limpar filtros'):''}</div>`;
  }

  function lookup(id,verify=false){
   return run(async()=>{
    const row=await read(id);
    if(!row)return message(verify?'Ainda não há uma gravação confirmada. Podes tentar guardar com a mesma referência.':'Pedido indisponível. Atualiza a lista.',true);
    if(verify&&mode==='edit'){
     if(current.revision===row.revision)return message('O pedido ainda tem a versão anterior. Mantivemos as tuas alterações.',true);
     if(!confirm('A Cloud tem uma versão mais recente. Queres descartar o que está neste formulário e abrir essa versão?'))return message('O formulário continua aberto. Confere a versão guardada antes de voltar a editar.',true);
    }
    details(row);
   });
  }
  function description(d,previous=false){
   return `<dl class="pr-data">
    ${previous?block('Cliente',d.client):''}${block('Contacto',[d.contact,d.email].filter(Boolean).join(' · ')||'Por indicar')}
    ${block('Data pretendida',date(d.desiredDate))}
    ${block('Artigos',products(d)||'Por indicar')}${block('Personalização',d.personalization)}
    ${block('Observações',d.notes)}${block('Próxima ação',d.nextAction||'Por definir')}
    ${block('Seguimento interno',date(d.followUp))}${block('Documento',d.target?.id)}</dl>`;
  }
  function details(row){
   current=row;review=null;
   const d=row.data,ready=d.status==='ready',archived=d.status==='archived',converted=d.status==='converted';
   const history=d.history.slice().reverse().map(h=>`<details><summary>${esc(actions[h.action]||'Atualização')} · ${esc(states[h.status])} <time>${esc(stamp(h.date))}</time></summary>${description(h.snapshot||{},true)}</details>`).join('');
   page('detail',label(d),`<div class="pr-row">${badge(d.status)}
    <div class="pr-actions">${btn('back','Ver lista')}${converted?'':archived?btn('restore','Reabrir pedido'):btn('edit','Editar pedido','pr-main')}</div></div>
    ${description(d)}
    ${converted?`<div class="pr-note">${esc(destinations[d.target?.kind])} · ${esc(d.target?.id)}
       ${btn('destination',d.target?.kind==='quote'?'Ver orçamento':'Ver encomenda')}</div>`:
     archived?'<p>Reabre o pedido se quiseres retomá-lo.</p>':
     ready?`<section class="pr-next"><h3>Como queres avançar?</h3>
       <p>Revê os dados antes de escolher um único destino. A reserva de peças prontas cria uma encomenda.</p>
       <div class="pr-actions">${btn('quote','Preparar orçamento')}${btn('order','Converter em encomenda','pr-main')}${btn('reservation','Reservar peças prontas')}</div></section>`:
     '<p class="pr-note">Quando o cliente confirmar os dados, edita o estado para «Confirmado para conversão».</p>'}
    <div class="pr-history"><h3>Histórico</h3>${history}</div>
    <div class="pr-actions">${!converted&&!archived?btn('archive','Arquivar pedido'):''}${btn('verify','Consultar versão guardada')}</div>`);
  }
  function line(x={}){
   const value=x.code?x.name+' · '+x.code:x.name;
   return `<div class="pr-line"><label>Produto<input type="text" data-code="${esc(x.code)}" data-name="${esc(x.name)}" list="prProducts" autocomplete="off" placeholder="Escolher ou descrever" value="${esc(value)}" maxlength="400"></label>
     <label>Qtd.<input type="text" maxlength="6" pattern="[1-9][0-9]{0,5}" title="Usa um número inteiro positivo ou deixa em branco." inputmode="numeric" placeholder="—" value="${esc(x.qty)}"></label>
     ${btn('remove','×','pr-remove','aria-label="Retirar artigo"')}</div>`;
  }
  function edit(row){
   current=row;
   const d=row.data;
   const input=(key,title,type='text',extra='')=>`<label>${title}<input type="${type}" name="${key}" value="${esc(d[key])}" ${extra}></label>`;
   const area=(key,title)=>`<label>${title}<textarea name="${key}" rows="2" maxlength="4000">${esc(d[key])}</textarea></label>`;
   const choices=db.products.filter(p=>p?.name&&p.code&&productUsableV1803(p)).sort((a,b)=>a.name.localeCompare(b.name,'pt-PT'));
   page('edit',row.revision?'Editar pedido':'Novo pedido',`<p>Preenche o que já sabes. Podes completar o pedido mais tarde.</p>
    <form id="prEdit" autocomplete="off">
    <div class="pr-pair">
    ${input('client','Cliente','text','list="prClients" maxlength="200"')}
    ${input('contact','Telefone','tel','maxlength="80"')}
    ${input('email','Email','text','inputmode="email" maxlength="254"')}
    ${input('desiredDate','Data pretendida','date')}</div>
    <datalist id="prClients">${db.clients.filter(c=>c.name&&!c.archived&&!c.deletedAt&&!isQuarantinedProductClient(c)).map(c=>`<option value="${esc(c.name)}"></option>`).join('')}</datalist>
    <datalist id="prProducts">${choices.map(p=>`<option value="${esc(p.name+' · '+p.code)}"></option>`).join('')}</datalist>
    <section class="pr-items"><h3>Artigos</h3><div id="prLines">${(d.items?.length?d.items:[{}]).map(line).join('')}</div>
    ${btn('add','+ Adicionar artigo')}<p>Para converter, escolhe a referência da lista e indica a quantidade.</p></section>
    <div class="pr-pair">${area('personalization','Personalização')}${area('notes','Observações')}</div>
    <section class="pr-next"><h3>Seguimento</h3><div class="pr-pair">
     <label>Estado<select name="status">${options({pending:states.pending,waiting:states.waiting,ready:states.ready},d.status)}</select></label>
     ${input('followUp','Data de seguimento','date')}</div>
     ${input('nextAction','Próxima ação','text','maxlength="500" placeholder="Ex. Confirmar a fragrância"')}
     <p>O seguimento é interno. Não são enviadas mensagens.</p></section>
    <div class="pr-actions pr-foot">${btn('cancel','Cancelar')}<button class="pr-btn pr-main" type="submit">Guardar pedido</button></div>
    <div id="prVerify" hidden>${btn('verify','Consultar versão guardada')}</div></form>`);
   const form=$('#prEdit');
   form.oninput=()=>{dirty=true};
   form.onsubmit=e=>{
    e.preventDefault();
    const data=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
    data.items=[...form.querySelectorAll('.pr-line')].map(el=>{
     const [a,b]=el.querySelectorAll('input'),value=a.value.trim();
     if(a.dataset.code&&value===a.defaultValue)return {name:a.dataset.name,code:a.dataset.code,qty:b.value.trim()};
     const matches=choices.filter(p=>value===p.name+' · '+p.code||value===p.name||value===p.code);
     const p=matches.length===1?matches[0]:null;
     return {name:p?.name||value,code:p?.code||'',qty:b.value.trim()};
    }).filter(i=>i.name||i.qty);
    if(!fields.some(k=>k!=='status'&&(k==='items'?data.items.length:data[k])))return message('Indica pelo menos um dado para reconhecer o pedido.',true);
    $('#prVerify').hidden=false;saveRow(data);
   };
  }
  function saveRow(data){
   return run(async()=>{
    const row=checked(await rpc('artessencia_save_request_v1',{p_data:data}),current.id);
    if(row.revision!==current.revision+1)throw Error('INVALID');
    details(row);message('Pedido guardado e sincronizado.');
   },'A guardar o pedido…',true);
  }
  function changeState(status){
   if(status==='archived'&&!confirm('Arquivar este pedido? O histórico fica disponível e podes reabri-lo.'))return;
   const {history,target,...data}=current.data;saveRow({...data,status});
  }

  function plan(kind){return window.aePendingConversionV1.plan(current.data,kind==='quote'?'quote':'order')}
  function reviewPage(kind){
   const p=plan(kind),quote=kind==='quote',reserve=kind==='reservation';
   review={kind,signature:p.signature};
   const title=quote?'Preparar orçamento':reserve?'Reservar peças prontas':'Converter em encomenda';
   const info=quote?'Será criado um rascunho editável, válido até '+date(p.validUntil)+', com sinal previsto de 50%. Continua a partir desse orçamento para criar a encomenda.':
    reserve?'A seguir, escolhe as peças e as fragrâncias em «Reservar peças». A reserva só é criada depois de a confirmares nessa janela.':
    'A encomenda entra em «Pedido», sem recebimento nem reserva de peças. Continua a partir de Encomendas.';
   page('review',title,`<div class="pr-row"><div><h3>${esc(label(current.data))}</h3>
     <p>${esc([p.contact,p.email].filter(Boolean).join(' · '))}</p></div>${btn('edit','Editar pedido')}</div>
     <p>Data pretendida · <strong>${esc(date(p.delivery))}</strong></p>
     ${p.errors.length?`<div class="pr-note pr-warning"><strong>Antes de avançar</strong>${p.errors.map(t=>`<p>${esc(t)}</p>`).join('')}</div>`:
     `<section class="pr-items">${p.items.map(i=>`<div class="pr-price"><span>${esc(i.name)}<small>${esc(i.code)} · ${i.qty} × ${esc(euro(i.price))}</small></span><b>${esc(euro(i.qty*i.price))}</b></div>`).join('')}
       <div class="pr-price"><strong>Total</strong><strong>${esc(euro(p.total))}</strong></div></section>
       ${p.notes?`<div class="pr-notes">${esc(p.notes)}</div>`:''}
       <section class="pr-next"><h3>Disponibilidade e prazo</h3>
       <p>${esc(reserve?'A disponibilidade das peças será consultada na janela de reserva.':p.availability)}</p>
       ${reserve?'':p.warnings.map(x=>`<p class="pr-caution">${esc(x)}</p>`).join('')}</section>
       <p>${esc(info)}</p>
       <form id="prConfirm">
       <label class="pr-check"><input type="checkbox" required>Confirmei os preços e as quantidades.</label>
       <label class="pr-check"><input type="checkbox" required>${reserve?'Confirmei a data e quero consultar as peças prontas.':'Verifiquei a disponibilidade e o prazo com o cliente.'}</label>
       <div class="pr-actions pr-foot">${btn('cancel','Cancelar')}<button type="submit" class="pr-btn pr-main">${quote?'Criar orçamento em rascunho':reserve?'Abrir Reservar peças':'Confirmar conversão'}</button></div></form>`}
       <div class="pr-actions">${p.errors.length?btn('cancel','Voltar'):''}${btn('verify','Consultar versão guardada')}</div>`);
   const form=$('#prConfirm');
   if(form)form.onsubmit=e=>{e.preventDefault();if(!busy&&form.reportValidity())convert()};
  }
  function ensureSync(){
   guard();
   if(!cloudStartupDone||cloudBusy||cloudApplying||cloudHydrating||cloudForegroundRunningV19231||
     cloudValidationFailureV19131||orderWritesV1||productSyncBusyV19104||productionBlockedV1926()||
     operationalLocalPendingV1949()||relOrderPendingSet().size||cloudMeta().verified!==true||
     stockReadActiveV1()||aeStockReadPendingV1())throw Error('DIRTY');
  }
  function convert(){
   const {kind,signature}=review;
   return run(async()=>{
    ensureSync();
    const latest=await read(current.id);
    if(!latest||latest.revision!==current.revision||latest.data.status!=='ready')throw Error('REQUEST_CONFLICT');
    if(plan(kind).signature!==signature){
     reviewPage(kind);return message('Os dados mudaram. Revê os valores antes de continuar.',true);
    }
    if(kind==='reservation'){
     ensureSync();dialog.close();window.ReadyOrdersV1.openForRequest(latest);return;
    }
    const id=kind==='order'?await nextManualOrderId():nextQuoteIdV148();
    ensureSync();
    if(plan(kind).signature!==signature){
     reviewPage(kind);return message('Os dados mudaram. Confirma novamente os valores.',true);
    }
    const doc=window.aePendingConversionV1.document(latest.data,kind,id);
    const result=await rpc('artessencia_convert_request_v1',{p_kind:kind,p_document:doc});
    const row=checked(result.request,current.id),t=row.data.target;
    if(row.data.status!=='converted'||t?.kind!==kind||!t.rid||t.rid!==result.document?._rid||t.id!==result.document.id||
       result.document.sourcePendingRequestId!==row.id)throw Error('INVALID');
    details(row);message('Conversão confirmada na Cloud. A atualizar este dispositivo…');
    // O pedido já está convertido. Uma falha de leitura nunca autoriza uma segunda criação.
    let ok=false;
    try{ok=await cloudPullNow(false)}catch{}
    if(!valid())return;
    message((result.reused?'Documento já associado · ':'Conversão concluída · ')+t.id+
     (ok?'':' · Sincroniza o Backoffice para consultar o documento neste dispositivo.'),!ok);
   },'A verificar o pedido e os artigos…',true);
  }
  function destination(){
   return run(async()=>{
    const t=current.data.target,quote=t.kind==='quote';
    const find=()=>(quote?db.quotes:db.orders).filter(x=>x.id===t.id);
    if(!find().length)await cloudPullNow(false);
    guard();
    const matches=find();
    if(matches.length!==1||matches[0]._rid!==t.rid)throw Error('REQUEST_TARGET_MISSING');
    dialog.close();
    if(!quote){go('orders');showOrder(t.id);return}
    go('quotes');
    const bar=document.querySelector('#quotes .qh-toolbar-1965');
    if(!bar)return showQuoteHistory(t.id);
    const search=bar.querySelector('input'),status=bar.querySelector('select');
    status.value='';status.dispatchEvent(new Event('change'));
    search.value=t.id;search.dispatchEvent(new Event('input',{bubbles:true}));search.focus();bar.scrollIntoView({block:'center'});
   });
  }
  const leave=()=>!dirty||confirm('Descartar as alterações que ainda não guardaste?');
  dialog.addEventListener('cancel',e=>{if(busy||!leave())e.preventDefault()});
  function warn(e){if(dirty&&dialog.open){e.preventDefault();e.returnValue=''}}
  window.addEventListener('beforeunload',warn);
  dialog.addEventListener('close',()=>{
   window.removeEventListener('beforeunload',warn);
   document.removeEventListener('visibilitychange',resume);
   window.removeEventListener('online',resume);
   if(active===dialog)active=null;
   dialog.remove();
  });
  function resume(){
   if(!valid())return dialog.close();
   if(!document.hidden&&!busy&&mode==='list')refresh();
  }
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('online',resume);
  function filtered(){
   filter.query=$('#prQuery').value;filter.state=$('#prState').value;filter.due=$('#prDue').value;filter.sort=$('#prSort').value;
   renderRows();
  }
  body.addEventListener('input',e=>{if(mode==='list'&&e.target.id==='prQuery')filtered()});
  body.addEventListener('change',e=>{if(mode==='list')filtered()});
  dialog.addEventListener('click',e=>{
   const button=e.target.closest('[data-pr]');
   if(!button||busy)return;
   if(!valid())return dialog.close();
   const action=button.dataset.pr;
   switch(action){
    case 'close':if(leave())dialog.close();break;
    case 'back':list();break;
    case 'reset':Object.assign(filter,{state:'all',due:'all',query:''});list();break;
    case 'reload':refresh();break;
    case 'filters':$('#prFilters').hidden=!$('#prFilters').hidden;button.setAttribute('aria-expanded',String(!$('#prFilters').hidden));break;
    case 'show':lookup(button.dataset.id);break;
    case 'verify':lookup(current.id,true);break;
    case 'new':edit({id:crypto.randomUUID(),revision:0,data:{status:'pending',items:[]}});break;
    case 'edit':edit(current);break;
    case 'archive':changeState('archived');break;
    case 'restore':changeState('pending');break;
    case 'cancel':if(leave())current.revision?details(current):list();break;
    case 'add':
     if($('#prLines').children.length>=100)return message('Podes indicar até 100 artigos.',true);
     $('#prLines').insertAdjacentHTML('beforeend',line());$('#prLines').lastElementChild.querySelector('input').focus();dirty=true;break;
    case 'remove':button.closest('.pr-line').remove();dirty=true;break;
    case 'order':case 'quote':case 'reservation':reviewPage(action);break;
    case 'destination':destination();break;
   }
  });
  list();
 }
})();
