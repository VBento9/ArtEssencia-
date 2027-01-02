/* A encomenda, a reserva e o primeiro recebimento são confirmados numa única
   operação na Cloud. Para recuperação local guarda-se apenas o identificador. */
(()=>{
 'use strict';
 const host=document.querySelector('#orders .orders-new-wrap-v1728')||document.querySelector('#orders .orders-toolbar-title');
 if(!host||document.getElementById('readyOrderOpenV1'))return;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
 const button=el('button','Reservar peças','btn');button.type='button';button.id='readyOrderOpenV1';
 button.setAttribute('aria-haspopup','dialog');host.append(button);
 const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
 const labels={READY_STOCK_UNAVAILABLE:'O stock livre mudou. Atualiza o stock e revê as quantidades.',
  READY_ORDER_CHANGED:'A referência da encomenda já existe. Revê os dados antes de voltar a reservar.',
  READY_CLIENT_CHANGED:'O cliente mudou. Sincroniza antes de voltar a escolher o cliente.',
  READY_PRODUCT_CHANGED:'Os dados ou o preço do produto mudaram. Sincroniza antes de continuar.',
  READY_PAYMENT_INVALID:'Revê o montante recebido e o meio de pagamento.',
  READY_PRODUCTION_UNAVAILABLE:'Não é possível fabricar estas unidades. Revê a fragrância e as quantidades.',
  READY_INVALID:'Revê as peças, a data e os dados da encomenda.'};
 const unavailable='Confirma a ligação e aguarda a sincronização das alterações antes de reservar.';
 const requestErrors={
  REQUEST_CONFLICT:'O pedido foi alterado noutro dispositivo. Fecha a reserva e volta a abrir o pedido.',
  REQUEST_CONVERTED:'O pedido já foi convertido. Consulta o histórico em Pedidos por confirmar.',
  REQUEST_NOT_READY:'Confirma o pedido antes de reservar as peças.',
  REQUEST_INVALID:'Volta a abrir o pedido e confirma os dados.',
  REQUEST_DOCUMENT_INVALID:'Revê o cliente, a data e os artigos no pedido antes de reservar.',
  REQUEST_CLIENT_AMBIGUOUS:'Confirma a ficha de cliente e o contacto antes de reservar.',
  REQUEST_REFERENCE_CONFLICT:'Confirma a referência em Encomendas antes de voltar a reservar.',
  REQUEST_TARGET_MISSING:'A reserva associada não foi encontrada. Verifica o histórico do pedido.'
 };
 const byName=(a,b)=>a.name.localeCompare(b.name,'pt-PT');
 const money=amount=>euro(amount/100);
 const cents=value=>Math.round(Number(value)*100);
 const key=owner=>'ae.ready.order.v1.'+owner;
 const available=()=>unlocked&&cloudUser?.id&&cloudClient&&navigator.onLine!==false&&!localAccountMismatchV1()&&
  cloudStartupDone&&!cloudHydrating&&!cloudBusy&&!cloudApplying&&!cloudForegroundRunningV19231&&
  !cloudValidationFailureV19131&&!orderWritesV1&&!productSyncBusyV19104&&!productionBlockedV1926()&&
  !operationalLocalPendingV1949()&&!relOrderPendingSet().size&&!db.orders.some(o=>o.promoReconciliationPending)&&
  cloudMeta().verified===true&&!aeStockReadPendingV1()&&!stockReadActiveV1();
 let active=null;
 function openForRequest(row){
  if(active)return toast('Fecha a reserva atual antes de abrir o pedido.');
  if(!available())return toast(unavailable);
  if(!uuid(row?.id)||!Number.isInteger(row.revision)||row.revision<1||row.user_id&&row.user_id!==cloudUser.id||
    row.data?.status!=='ready'||!window.aePendingConversionV1)
   return toast('Atualiza o pedido e confirma os dados antes de reservar.');
  const review=window.aePendingConversionV1.plan(row.data,'order');
  if(review.errors.length)return toast(review.errors[0]);
  if(review.notes.length>1000)return toast('Resume a personalização e as observações do pedido até 1000 caracteres para reservar.');
  if(review.items.length>50||review.items.some(i=>i.qty>9999))
   return toast('A reserva admite até 50 linhas de 9999 unidades. Revê o pedido.');
  open({id:row.id,revision:row.revision,data:row.data,review});
 }
 // Permite dividir a quantidade por fragrância ou entre peças prontas e artigos por fabricar.
 function sameQuantities(expected,items){
  const balance=new Map();
  for(const x of expected)balance.set(x.code,(balance.get(x.code)||0)+x.qty);
  for(const x of items)balance.set(x.code,(balance.get(x.code)||0)-x.qty);
  return [...balance.values()].every(n=>n===0);
 }
 function open(request){
  if(active)return;
  if(!available())return toast(unlocked&&cloudUser?.id&&aeStockReadPendingV1()?
   'Em Produtos acabados, usa «Atualizar disponibilidade» antes de reservar.':unavailable);
  const c=cloudClient,owner=cloudUser.id,storageKey=key(owner);
  let rows=[],busy=false,dirty=false,loaded=false,pending=false,eligible=false,stockRevision=0,stale=false;
  const dialog=el('dialog');active=dialog;dialog.id='readyOrderV1';
  dialog.setAttribute('aria-labelledby','roTitleV1');
  dialog.innerHTML=`
   <header><div><small>Encomendas</small><h2 id="roTitleV1">Reservar peças</h2></div>
    <button class="btn" type="button" id="roClose" autofocus>Fechar</button></header>
   <form>
    <fieldset id="roFields" disabled>
     <div class="ro-pair">
      <label>Cliente<select id="roClient" required></select></label>
      <label>Data de levantamento<input id="roDate" type="date" required></label>
     </div>
     <div class="ro-tools"><h3>Artigos</h3><button type="button" id="roRefresh" class="btn">Atualizar stock</button></div>
     <p id="roEligibility" role="status" tabindex="-1"></p>
     <details id="roComparison" hidden>
      <summary>Comparar inventário e reserva</summary>
      <p>O saldo local desconta as reservas. A Cloud considera também lotes, lojas e outros compromissos. Histórico em Stock › Produtos acabados.</p>
      <ul></ul>
     </details>
     <div id="roLines"></div>
     <div class="ro-pair ro-add">
      <button type="button" class="btn" id="roMore">+ Peça pronta</button>
      <button type="button" class="btn" id="roMake">+ Artigo por fabricar</button>
     </div>
     <h3>Pagamento</h3>
     <div class="ro-pair">
      <label>Recebimento<select id="roPaid">
       <option value="none">Pendente</option><option value="part">Parcial</option><option value="full">Integral</option>
      </select></label>
      <label>Meio de pagamento<select id="roMethod" required>
       <option value="">Escolher meio</option><option>Dinheiro</option><option>MB Way</option><option>Transferência</option><option>Outro</option>
      </select></label>
      <label hidden>Recebido (€)<input id="roPaidValue" inputmode="decimal" type="number" step="0.01" min="0.01" required disabled></label>
     </div>
     <label>Notas (opcional)<textarea rows="2" maxlength="1000" id="roNotes"></textarea></label>
    </fieldset>
    <footer>
     <div id="roSummary" aria-live="polite"></div>
     <p id="roMessage" role="status" aria-live="polite"></p>
     <button id="roSubmit" class="btn primary" type="submit" disabled>Confirmar reserva</button>
     <button id="roCheck" class="btn" type="button" hidden>Verificar gravação</button>
    </footer>
   </form>`;
  const $=id=>dialog.querySelector('#'+id),form=dialog.querySelector('form');
  const current=()=>active===dialog&&cloudClient===c&&cloudUser?.id===owner&&unlocked;
  const lines=()=>[...$('roLines').children];
  const msg=s=>{$('roMessage').textContent=s};
  const guard=()=>{if(!current()||!available())throw Error(unavailable)};
  const controls=()=>{
   $('roFields').disabled=busy||pending||!loaded||stale;
   $('roSubmit').hidden=pending||!loaded;
   $('roSubmit').disabled=busy||pending||!loaded||!eligible||stale||!!request&&!customers.length;
   $('roCheck').hidden=loaded&&!pending;
   $('roCheck').disabled=busy;
   $('roCheck').textContent=pending?'Verificar gravação':'Voltar a consultar';
   $('roClose').disabled=busy;
  };
  function close(){
   if(busy||dirty&&!pending&&!confirm('Fechar e perder as alterações desta reserva?'))return;
   dialog.close();
  }
  dialog.oncancel=e=>{e.preventDefault();close()};
  function clearAvailability(){
   eligible=false;$('roComparison').hidden=true;$('roEligibility').textContent='';
   $('roSummary').textContent='';
   for(const line of lines()){
    const {balance,price}=lineFields(line);
    balance.textContent='';price.textContent='';price.className='';
   }
  }
  function invalidateStock(message){
   loaded=false;clearAvailability();controls();
   if(!pending)msg(message);
  }
  function stockChanged(){
   if(!current()||!aeStockReadPendingV1())return;
   stockRevision++;
   invalidateStock('Stock por confirmar. Volta a consultar quando terminar a sincronização.');
  }
  window.addEventListener('ae-stock-read-change',stockChanged);
  dialog.onclose=()=>{
   window.removeEventListener('ae-stock-read-change',stockChanged);
   dialog.remove();if(active===dialog)active=null;
  };
  $('roClose').onclick=close;
  const match=x=>!request||normText(x.name)===normText(request.review.client)&&
   customerPhoneKey(x.phone)===customerPhoneKey(request.review.contact);
  const checkedCustomer=()=>db.clients.filter(x=>uuid(x._rid)&&x.name?.trim()&&!isQuarantinedProductClient(x)&&!x.archived&&!x.deletedAt&&match(x));
  // A sincronização pode atualizar a ficha no próprio objeto. Conservar os dados apresentados.
  let customers;
  function showCustomers(){
   customers=checkedCustomer().map(({_rid,id,name,phone,email})=>({_rid,id,name,phone,email})).sort(byName);
   const select=$('roClient');
   select.replaceChildren(new Option('Selecionar cliente',''));
   for(const x of customers)select.add(new Option(x.name+' · '+(x.phone||x.email||x.id)+
    (request&&customers.length>1?' · '+(x.id||x._rid):''),x._rid));
  }
  function confirmCustomer(customer){
   const matches=checkedCustomer().filter(x=>x._rid===customer._rid);
   if(matches.length===1&&['id','name','phone','email'].every(k=>matches[0][k]===customer[k]))return true;
   showCustomers();
   msg(matches.length>1?'Há fichas com a mesma identificação. Revê os clientes antes de reservar.':
    'A ficha do cliente mudou. Volta a selecionar o cliente e confirma os dados.');
   return false;
  }
  showCustomers();
  $('roDate').min=todayISO();
  if(request){
   const r=request.review;
   $('roTitleV1').textContent='Reservar peças do pedido';
   $('roDate').value=r.delivery;
   $('roDate').readOnly=true;
   $('roNotes').value=r.notes;
   if(customers.length===1&&(!r.email||normText(customers[0].email)===normText(r.email)))$('roClient').value=customers[0]._rid;
   $('roFields').prepend(el('p',!customers.length?'Confirma o nome e o telefone do pedido em Clientes e sincroniza a ficha antes de reservar.':
    'Confirma as fragrâncias e o stock livre. Para mudar o cliente, a data ou as quantidades totais, edita o pedido.'));
  }
  const ledger=window.FragranceLedger;
  const library=()=>db.settings?.manualFragranceLibraryV1||[];
  // O seletor guarda o código, por isso duas fichas com o mesmo código são ambíguas.
  function productIndex(){
   const index=new Map();
   for(const p of db.products)if(p?.code)index.set(p.code,index.has(p.code)?null:p);
   return index;
  }
  const usable=p=>!!p&&productUsableV1803(p)&&!!p.name;
  const duplicate='Existem fichas com o mesmo código. Revê os produtos.';
  // Comparação informativa. Só a consulta de opções determina as unidades elegíveis.
  function showAvailability(){
   const byCode=productIndex(),options=new Map();
   for(const r of rows){
    if(!options.has(r.code))options.set(r.code,[]);
    options.get(r.code).push(r);
   }
   eligible=rows.some(r=>r.free>0&&usable(byCode.get(r.code)));
   $('roEligibility').textContent=eligible?'Escolhe uma peça para consultar o saldo por fragrância.':
    rows.some(r=>r.free>0&&byCode.get(r.code)===null)?duplicate:
    rows.some(r=>r.free>0)?'Há opções na Cloud, mas as fichas correspondentes estão indisponíveis neste dispositivo. Revê os produtos.':
    'Sem peças elegíveis para reserva neste momento. Verifica os lotes e a distribuição em Produtos acabados.';
   const comparison=$('roComparison'),list=comparison.querySelector('ul');
   list.replaceChildren();
   let inventory;
   try{inventory=window.readyStockInventory?.()}catch{return}
   if(!inventory)return;
   let notes;
   try{notes=window.readyStockNotesV1?.()}catch{} // Informação local complementar.
   for(const code of new Set([...inventory.keys(),...options.keys()])){
    const x=inventory.get(code);
    if(!x?.available&&!x?.reserved&&!options.has(code))continue;
    const line=el('li'),p=byCode.get(code),choices=options.get(code);
    const local=el('div',null,'ro-local');
    local.append(el('strong',[p?.name,code].filter(Boolean).join(' · ')));
    if(x){
     const stock=el('div','Físico '+(x.physical??x.available)+' · Reservado '+(x.reserved||0)+' · ');
     stock.append(el('b','Livre '+x.available),' no inventário local');
     local.append(stock);
    }else local.append(el('div','Sem registo no inventário local.'));
    if(notes?.has(code))local.append(el('div',notes.get(code),'ro-note'));
    const detail=el('div',null,'ro-options');
    if(p===null||!usable(p)||!choices){
     detail.append(el('span',p===null?duplicate:!usable(p)?'Ficha indisponível neste dispositivo.':
      'Sem opção confirmada para reserva. Confere a ficha e os lotes.','ro-unavailable'));
    }else{
     detail.append(el('span','Elegível na Cloud','ro-caption'));
     for(const r of choices){
      const option=el('span',(r.name||'Sem fragrância')+' · ',r.free?'ro-option':'ro-option ro-empty');
      option.append(el('b',r.free));
      detail.append(option);
     }
    }
    line.append(local,detail);
    list.append(line);
   }
   comparison.hidden=!list.childElementCount;
  }
  function optionsFor(p,ready,held){
   if(ready)return rows.filter(x=>x.code===p.code&&x.free>0).sort(byName);
   const recipe=db.productRecipes?.[p.code];
   if(!Array.isArray(recipe)||!recipe.length)throw Error('Falta a ficha técnica para fabricar este artigo.');
   const dose=ledger.recipeFragrance(recipe,db.stock);
   if(!dose)return [{id:'',name:''}];
   if(dose.unit!=='ml')throw Error('Revê a unidade da fragrância na ficha técnica.');
   return library().filter(x=>ledger.fragranceAvailability(x,library(),held).eligible).sort(byName);
  }
  function lineFields(line){
   const get=k=>line.querySelector('[data-ro="'+k+'"]');
   return {ready:line.dataset.mode==='ready',select:get('code'),aroma:get('aroma'),quantity:get('qty'),balance:get('balance'),price:get('price')};
  }
  function fillProducts(line,index){
   const {ready,select}=lineFields(line),previous=select.value,label=select.selectedOptions[0]?.text;
   const codes=ready?new Set(rows.filter(r=>r.free>0).map(r=>r.code)):null;
   const products=[...index.values()].filter(p=>usable(p)&&(!ready||codes.has(p.code))).sort(byName);
   select.replaceChildren(new Option('Selecionar produto',''));
   for(const p of products)select.add(new Option(p.name+' · '+p.code,p.code));
   if(previous&&!products.some(p=>p.code===previous)){
    const old=new Option(label,previous);old.disabled=true;select.add(old);
   }
   select.value=previous;
  }
  function fillAromas(line,keep=false,index=productIndex()){
   const {ready,select,aroma}=lineFields(line),p=index.get(select.value);
   const previous=aroma.selectedOptions[0]?.row;
   aroma.replaceChildren(new Option('Escolher fragrância',''));
   aroma.disabled=true;
   if(!usable(p))return;
   if(!keep)line.dataset.quote=JSON.stringify([p.name,p.price]);
   let options=[];
   try{options=optionsFor(p,ready,ready?null:ledger.fragranceCommitments(db,db.orders))}
   catch(error){aroma.options[0].textContent=error.message;return}
   if(!options.length){aroma.options[0].textContent='Sem opções disponíveis';return}
   for(const row of options){
    const option=new Option(row.name||'Sem fragrância',String(aroma.length));
    option.row=row;aroma.add(option);
    if(keep&&previous?.id===row.id&&previous.name===row.name)option.selected=true;
   }
   // Uma nova consulta nunca troca a escolha anterior por outro aroma.
   if(options.length===1&&!keep)aroma.selectedIndex=1;
   aroma.disabled=false;
  }
  function add(mode,suggestion){
   if(lines().length>=50){msg('São permitidas até 50 linhas por encomenda.');return}
   const ready=mode==='ready',card=el('section',null,'ro-line');
   card.dataset.mode=mode;
   card.innerHTML=`<div class="ro-tools"><strong></strong><button class="btn" type="button">Retirar</button></div>
    <label>Produto<select data-ro="code" required><option value="">Selecionar produto</option></select></label>
    <div class="ro-pair ro-qty"><label>Fragrância<select data-ro="aroma" required></select></label>
    <label>Quantidade<input data-ro="qty" value="1" min="1" max="9999" type="number" step="1" required inputmode="numeric"></label></div>
    <div data-ro="balance" role="status"></div><div data-ro="price"></div>`;
   card.querySelector('strong').textContent=ready?'Peça pronta':'Por fabricar';
   const {select}=lineFields(card);
   fillProducts(card,productIndex());
   select.onchange=()=>fillAromas(card);
   card.querySelector('button').onclick=()=>{card.remove();dirty=true;preview();$('roMore').focus()};
   if(suggestion){
    select.value=suggestion.code;
    if(!select.value){
     const option=new Option(suggestion.name+' · sem peças livres',suggestion.code);
     option.disabled=true;select.add(option);select.value=suggestion.code;
    }
    lineFields(card).quantity.value=String(suggestion.qty);
   }
   $('roLines').append(card);fillAromas(card);
   if(!suggestion){preview();if(lines().length>1)select.focus()}
  }
  function calculate(){
   const items=[],needed=new Map(),makes=new Map(),errors=[];
   const held=ledger.fragranceCommitments(db,db.orders),index=productIndex();
   const list=lines(),count=list.filter(n=>n.dataset.mode==='ready').length;
   let total=0;
   for(const card of list){
    const {ready,select,aroma,quantity,balance,price}=lineFields(card);
    card.querySelector('button').hidden=ready&&count===1;
    const qty=quantity.valueAsNumber,option=aroma.selectedOptions[0]?.row;
    const p=index.get(select.value);
    balance.textContent='';price.textContent='';price.className='';
    try{
     if(!usable(p))throw Error(p===null?duplicate:'Seleciona o produto.');
     if(card.dataset.quote!==JSON.stringify([p.name,p.price]))throw Error('O produto mudou. Volta a selecioná-lo para rever o preço.');
     if(!option)throw Error(aroma.disabled?aroma.options[0].text:'Seleciona a fragrância.');
     if(!Number.isSafeInteger(qty)||qty<1||qty>9999)throw Error('Indica uma quantidade inteira de 1 a 9999.');
     if(!Number.isSafeInteger(cents(p.price))||cents(p.price)<1||Math.abs(cents(p.price)/100-Number(p.price))>1e-8)
      throw Error('Confirma o preço de venda na ficha do produto.');
     const x=optionsFor(p,ready,held).find(r=>r.id===option.id&&r.name===option.name);
     if(!x)throw Error('Esta opção já não está disponível.');
     const item={code:p.code,name:p.name,price:Number(p.price),qty,fulfillment:card.dataset.mode,fragrance:x.name,fragranceSelectionV1:[]};
     if(ready){
      const key=JSON.stringify([p.code,x.id]),n=(needed.get(key)||0)+qty;needed.set(key,n);
      balance.append('Nesta opção · Físico '+x.physical+' · Reservado '+x.reserved+' · ',
       el('b','Livre '+x.free),' para reserva na Cloud');
      if(n>x.free)throw Error('O pedido de '+n+' excede o stock livre de '+x.free+'.');
      item.fragranceLibraryPolicyV1='already_accounted';item.readyStockTracked=true;
      if(x.id)item.fragranceSelectionV1=[{id:x.id,name:x.name,qty}];
     }else if(x.id){
      const recipe=ledger.recipeFragrance(db.productRecipes[p.code],db.stock);
      item.fragranceSelectionV1=ledger.captureSelection(library(),[{id:x.id,qty}],qty,recipe);
      const n=(makes.get(x.id)||0)+qty*recipe.quantity*1000;makes.set(x.id,n);
      if(Math.abs(Math.round(n)-n)>1e-6||Math.round(n)>ledger.fragranceAvailability(x,library(),held).free)
       throw Error('A fragrância disponível não chega para fabricar estas unidades.');
     }
     total+=cents(p.price)*qty;items.push(item);
     price.textContent=qty+' × '+money(cents(p.price))+' · '+money(cents(p.price)*qty);
    }catch(error){
     errors.push(error.message);
     if(select.value&&(aroma.disabled||option)){price.textContent=error.message;price.className='ro-error'}
    }
   }
   const paid=$('roPaid').value==='full'?total:$('roPaid').value==='part'?cents($('roPaidValue').valueAsNumber):0;
   if(!count)errors.push('Inclui pelo menos uma peça pronta.');
   if($('roPaid').value==='part'&&(!Number.isSafeInteger(paid)||paid<=0||paid>=total))
    errors.push('Indica um montante parcial inferior ao total.');
   return {items,total,paid,errors};
  }
  function preview(){
   const partial=$('roPaid').value==='part',input=$('roPaidValue');
   input.disabled=!partial;input.parentElement.hidden=!partial;
   const {total,paid,errors}=calculate();
   input.max=Math.max(0,(total-1)/100).toFixed(2);
   const summary=$('roSummary');
   if(errors.length)summary.textContent='Revê os artigos e o pagamento.';
   else{
    const amount=(label,n)=>{
     const part=el('span',label+' ');
     part.append(el('b',money(n)));
     return part;
    };
    summary.replaceChildren(amount('Total',total),' ',amount('Recebido',paid),' ',amount('Falta',total-paid));
   }
   msg('');
  }
  $('roMore').onclick=()=>{dirty=true;add('ready')};
  $('roMake').onclick=()=>{dirty=true;add('make')};
  // Ao desativar um campo em edição, o navegador ainda pode emitir change.
  form.onchange=()=>{if(loaded&&!busy&&!pending){dirty=true;preview()}};
  form.oninput=e=>{if(loaded&&!busy&&!pending){dirty=true;if(e.target.tagName==='INPUT')preview()}};
  form.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault()};
  async function finish(result,token,expected){
   if(!current())return;
   if(!result?.order?.id||result.order.readyTokenV1!==token||expected&&result.order.id!==expected)throw Error('INVALID_RECEIPT');
   const id=result.order.id;
   let updated=false;
   try{updated=await window.refreshReadyOrdersV1(result)}catch{}
   if(!current())return;
   if(!updated){msg('Reserva '+id+' guardada na Cloud. Verifica a gravação para atualizar este dispositivo.');return}
   if(localStorage.getItem(storageKey)===token)localStorage.removeItem(storageKey);
   dirty=false;dialog.close();toast('Reserva '+id+' confirmada.');
  }
  async function verifySession(){
   guard();
   const {data,error}=await c.auth.getUser();
   if(error||data?.user?.id!==owner)throw Error(unavailable);
   guard();
  }
  async function load(){
   if(busy)return;
   const revision=stockRevision,refreshing=lines().length>0;
   busy=true;controls();msg('A confirmar disponibilidade…');
   clearAvailability();
   try{
    await verifySession();
    const token=localStorage.getItem(storageKey);
    if(token){
     pending=true;
     if(!uuid(token))throw Error('INVALID_RECEIPT');
     const {data,error}=await c.rpc('artessencia_ready_order_result_v1',{p_token:token});
     if(!current())return;
     if(error)throw error;
     if(data){await finish(data,token);return}
     if(localStorage.getItem(storageKey)!==token)throw Error('INVALID_RECEIPT');
     localStorage.removeItem(storageKey);pending=false;
    }
    guard();
    const {data,error}=await c.rpc('artessencia_ready_options_v1',{});
    if(!current())return;
    if(revision!==stockRevision){
     invalidateStock('O stock mudou durante a consulta. Volta a consultar para confirmar as quantidades.');
     return;
    }
    if(error||!Array.isArray(data)||data.some(r=>!r?.code||typeof r.id!=='string'||typeof r.name!=='string'||
     ![r.physical,r.reserved,r.free].every(n=>Number.isSafeInteger(n)&&n>=0)||r.reserved+r.free>r.physical))
     throw Error('INVALID_OPTIONS');
    guard();rows=data;loaded=true;
    if(!lines().length&&request){
     for(const item of request.review.items)add('ready',item);
    }else if(!lines().length)add('ready');
    else{
     const index=productIndex();
     for(const card of lines()){
      fillProducts(card,index);
      fillAromas(card,true,index);
     }
    }
    preview();showAvailability();
    if(!customers.length)msg(request?'Não há uma ficha sincronizada com o mesmo nome e telefone.':'Cria e sincroniza primeiro um cliente em Clientes.');
    else if(token)msg('Nenhuma reserva foi gravada. Revê os dados antes de confirmar.');
   }catch(error){
    loaded=false;
    msg(pending?'Gravação por verificar. Não cries outra encomenda.':error.message===unavailable?unavailable:'Não foi possível confirmar o stock. Tenta novamente.');
   }finally{
    busy=false;controls();
    if(refreshing&&current()&&dialog.open&&!pending){
     if(loaded)$('roEligibility').focus();
     else $('roCheck').focus();
    }
   }
  }
  $('roRefresh').onclick=$('roCheck').onclick=load;
  form.onsubmit=async e=>{
   e.preventDefault();
   if(busy||pending||stale||!loaded||!eligible||!form.reportValidity())return;
   const {items,paid,total,errors}=calculate();
   if(errors.length){msg(errors[0]);return}
   const selected=$('roClient').value,customer=customers.find(x=>x._rid===selected);
   if(!customer){msg('Seleciona um cliente sincronizado.');return}
   if(!confirmCustomer(customer)){controls();return}
   const day=$('roDate').value;
   function confirmDay(){
    const today=todayISO();
    if(day>=today&&!deliveryClosureIsClosed(day))return true;
    $('roDate').min=today;
    if(request)stale=true;
    msg(request?'O dia de levantamento já não está disponível. Fecha a reserva e revê a data no pedido.':
     'Escolhe um dia de levantamento disponível.');
    controls();return false;
   }
   if(!confirmDay())return;
   const payment=$('roMethod').value,receipt=$('roPaid').value;
   const notes=$('roNotes').value.trim();
   if(request){
    if(day!==request.review.delivery||!sameQuantities(request.review.items,items)){
     msg('A data, os artigos e as quantidades têm de corresponder ao pedido.');return;
    }
    const summary=items.map(x=>[x.qty+' × '+x.name,x.fragrance,x.fulfillment==='ready'?'pronta':'por fabricar',money(cents(x.price))+'/un.'].filter(Boolean).join(' · '));
    if(!confirm(['Converter o pedido de '+customer.name+' e reservar as peças?',
     'Levantamento em '+day.split('-').reverse().join('/'),...summary,
     'Total '+money(total),paid?'Entrada na Caixa de '+money(paid)+' por '+payment+'.':'Sem recebimento.',
     'Confirmas os preços, as quantidades, a disponibilidade e o prazo?'].join('\n')))return;
   }else if(paid&&!confirm('Reservar para '+customer.name+' · '+money(total)+'?\nRegistar uma única entrada na Caixa de '+money(paid)+' por '+payment+'.'))return;
   // Verificar antes de pedir o número e novamente antes da operação que reserva e recebe.
   function stillConfirmed(){
    if(!loaded)return false;
    if(localStorage.getItem(storageKey)){pending=true;msg('Existe uma gravação por verificar.');return false}
    if(!confirmDay()||!confirmCustomer(customer))return false;
    const formChanged=$('roClient').value!==selected||$('roDate').value!==day||
     $('roMethod').value!==payment||$('roNotes').value.trim()!==notes;
    if(request&&(formChanged||request.review.signature!==window.aePendingConversionV1.plan(request.data,'order').signature)){
     stale=true;msg('Os dados mudaram. Fecha a reserva e volta a rever o pedido.');return false;
    }
    const revised=calculate();
    if(formChanged||$('roPaid').value!==receipt||revised.errors.length||
     revised.paid!==paid||revised.total!==total||JSON.stringify(revised.items)!==JSON.stringify(items)){
     preview();msg('Os dados mudaram. Revê a reserva antes de confirmar.');return false;
    }
    return true;
   }
   busy=true;controls();msg('A confirmar a reserva…');
   try{
    await verifySession();
    if(!stillConfirmed())return;
    const orderId=await nextManualOrderId();
    guard();
    if(!stillConfirmed())return;
    const p_order={id:orderId,client_id:selected,client:customer.name,delivery:day,payment,paid:paid/100,notes,
     items:items.map(x=>x.fulfillment==='ready'?x:ensureLineDetailedCostSnapshotV1769(ensureLineCostSnapshotV134(x,'ready_order'),'ready_order'))};
    if(items.some(x=>x.fulfillment==='make')&&typeof captureOrderTechnicalSnapshotV1757==='function')captureOrderTechnicalSnapshotV1757(p_order,false);
    const token=crypto.randomUUID();
    localStorage.setItem(storageKey,token);pending=true;
    if(localStorage.getItem(storageKey)!==token)throw Error('INVALID_RECEIPT');
    const {data,error}=request?
     await c.rpc('artessencia_reserve_request_v1',{p_account:owner,p_id:request.id,p_revision:request.revision,p_token:token,p_order}):
     await c.rpc('artessencia_reserve_ready_v1',{p_token:token,p_order});
    if(!current())return;
    if(error){
     if(request&&Object.hasOwn(requestErrors,error.message)&&localStorage.getItem(storageKey)===token){
      localStorage.removeItem(storageKey);pending=false;stale=true;msg(requestErrors[error.message]);return;
     }
     const known=Object.keys(labels).find(code=>error.message===code);
     if(known&&localStorage.getItem(storageKey)===token){
      localStorage.removeItem(storageKey);pending=false;
      if(known==='READY_STOCK_UNAVAILABLE')invalidateStock(labels[known]+' Volta a consultar.');
      else msg(labels[known]);
      return;
     }
     throw error;
    }
    if(localStorage.getItem(storageKey)!==token)throw Error('INVALID_RECEIPT');
    await finish(data,token,orderId);
   }catch{
    msg(pending?'Gravação por verificar. Confirma o resultado antes de repetir.':'A reserva não foi enviada. '+unavailable);
   }finally{busy=false;controls()}
  };
  document.body.append(dialog);dialog.showModal();window.aeFitEditorV1?.(dialog);load();
 }
 window.ReadyOrdersV1=Object.freeze({open:()=>open(),openForRequest,close:()=>active?.close()});
 button.onclick=window.ReadyOrdersV1.open;
})();
