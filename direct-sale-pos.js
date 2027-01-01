/* Venda direta: peças já prontas. Consumo opcional apenas na transação Cloud. */
(function(){
 'use strict';
 const methods=['Dinheiro','MB Way','Multibanco','Transferência','Outro'];
 // Keep the original FIFO contract intact. Only missing units use today's sheet.
 function sheetEstimate(product,recipe,stock,qty,breakdown,partial){
  if(!product?.code||!Array.isArray(recipe)||!recipe.length||!Number.isSafeInteger(qty)||qty<1)return null;
  let materials=0;
  for(const row of recipe){
   const matches=stock.filter(s=>s.name===row.item),price=Number(matches[0]?.unitCost),amount=Number(row.qty);
   if(!row.item||matches.length!==1||!Number.isFinite(price)||price<=0||!Number.isFinite(amount)||amount<=0)return null;
   materials+=price*amount;
  }
  const b=breakdown(product);
  if(!['materials','labor','editionLabor','energy','waste','fixed','other','total'].every(k=>Number.isFinite(b[k])&&b[k]>=0)||
     Math.abs(materials-b.materials)>1e-7||b.total<=0)return null;
  const known=partial||{qty:0,materials:0,labor:0,fixed:0,other:0};
  const units=qty-known.qty;
  if(!Number.isSafeInteger(units)||units<=0||units>qty)return null;
  const parts={materials:b.materials,labor:b.labor+b.editionLabor,fixed:b.fixed,other:b.other+b.energy+b.waste};
  if(Math.abs(Object.values(parts).reduce((a,v)=>a+v,0)-b.total)>1e-7)return null;
  for(const key of Object.keys(parts))parts[key]=parts[key]*units+known[key];
  const total=Object.values(parts).reduce((a,v)=>a+v,0);
  if(!Number.isFinite(total)||total<=0)return null;
  return {version:1,source:'technical_sheet',estimated:true,code:product.code,qty,sheetQty:units,
   capturedAt:new Date().toISOString(),...parts,total};
 }
 function materialNeeds(items,recipes,stock,committed){
  const needs=Object.create(null);
  for(const line of items){
   if(!line.consumeMaterialsV1)continue;
   const recipe=recipes[line.code];
   if(line.readyStockTracked||!Array.isArray(recipe)||!recipe.length)throw Error('Confirma a ficha de '+line.name);
   for(const r of recipe){
    const qty=Number(r.qty)*line.qty;
    if(!r.item||!Number.isFinite(qty)||qty<=0)throw Error('Quantidade inválida na ficha de '+line.name);
    needs[r.item]=(needs[r.item]||0)+qty;
   }
  }
  for(const [name,qty] of Object.entries(needs)){
   const rows=stock.filter(x=>x.name===name),available=Number(rows[0]?.qty)-Number(committed[name]||0);
   if(rows.length!==1||!Number.isFinite(available)||available+1e-8<qty)throw Error('Stock insuficiente ou comprometido: '+name);
  }
  return needs;
 }
 function buildOrder(lines,method,identity,day,now,paymentId){
  if(!methods.includes(method)||!Array.isArray(lines)||!lines.length)throw Error('Selecione produtos e pagamento.');
  let totalCents=0;
  const items=lines.map(line=>{
   if(!line.code||!Number.isSafeInteger(line.qty)||line.qty<1||!Number.isSafeInteger(Math.round(line.price*100))||!Number.isFinite(line.price)||line.price<0||!(Number.isFinite(line.cost)&&line.cost>=0||line.cost===null&&line.readyCostStatusV20261202==='unknown'))throw Error('Quantidade, preço ou custo inválido.');
   const cents=Math.round(line.price*100);
   totalCents+=cents*line.qty;
   if(!Number.isSafeInteger(totalCents))throw Error('Total inválido.');
   return {...line,price:cents/100};
  });
  if(totalCents<=0)throw Error('O valor da venda deve ser superior a zero.');
  const total=totalCents/100;
  return {id:identity.id,_rid:identity.rid,source:'direct_sale',created:day,client:'',clientId:null,contact:'',email:'',delivery:'',status:'Entregue',deliveredAt:now,payment:method,paid:total,total,subtotal:total,discountTotal:0,box:'',boxes:0,boxCostSnapshot:0,notes:'Venda presencial · consumidor final',stockPolicy:'materials_already_accounted',items,paymentHistory:[{id:paymentId,date:now,localDate:day,amount:total,method,type:'payment',source:'direct_sale'}]};
 }
 function refundOrder(o,now,paymentId,day=now.slice(0,10)){
  if(!o||o.source!=='direct_sale'||o.status!=='Entregue'||o.voidedAt||!(o.paid>0||(o.campaignPromo&&o.total===0&&o.paid===0)))throw Error('Venda já anulada ou inválida.');
  const paid=o.paid;
  if(Math.round(paid*100)!==Math.round(o.total*100))throw Error('Pagamento não coincide com o total da venda.');
  return {...o,status:'Cancelado',voidedAt:now,voidedFrom:'Entregue',voidedPaid:paid,paid:0,paymentHistory:[...o.paymentHistory,{id:paymentId,date:now,localDate:day,amount:-paid,method:o.payment,type:'correction',source:'direct_sale',note:'Devolução integral confirmada'}]};
 }
 function cashForPayment(order,payment,day){
  const correction=payment.type==='correction';
  return {id:'CASH-'+payment.id,date:day,type:payment.amount<0?'Saída':'Entrada',desc:(correction?'Devolução venda direta ':'Venda direta ')+order.id,method:payment.method,value:Math.abs(payment.amount),source:correction?'order_payment_correction':'order_payment',orderId:order.id,paymentId:payment.id};
 }
 function stageSale(orders,cash,order,previous,day){
  const current=orders.find(o=>o.id===order.id);
  if(previous?current!==previous:!!current)throw Error('A venda foi alterada. Reabra o histórico.');
  const p=order.paymentHistory[order.paymentHistory.length-1],move=cashForPayment(order,p,p.localDate||day);
  if(cash.some(c=>c.paymentId===p.id||c.id===move.id))throw Error('Pagamento já registado.');
  return {orders:previous?orders.map(o=>o===previous?order:o):[...orders,order],cash:[...cash,move]};
 }
 // A ficha pode ter mudado. Só inferir consumo quando todas as entradas da referência o comprovam.
 function fragranceAccounted(runs,code){
  const entries=(runs||[]).filter(r=>r.kind==='ready_stock'&&
   !['loss','damage','correct_down'].includes(r.mode)&&r.products?.some(p=>p.code===code&&p.qty>0));
  return entries.length>0&&entries.every(r=>r.products.length===1&&
   ((r.mode==='consume'&&r.fragranceLibraryPolicyV1==='consume_on_production')||
    (r.mode==='already'&&r.fragranceLibraryPolicyV1==='already_accounted'))&&
   Array.isArray(r.fragranceSelectionV1)&&r.fragranceSelectionV1.length>0&&
   r.fragranceSelectionV1.every(f=>f?.id&&Number.isSafeInteger(f.qty)&&f.qty>0)&&
   r.fragranceSelectionV1.reduce((n,f)=>n+f.qty,0)===r.products[0].qty);
 }
 // Só os campos editáveis regressam à ficha após uma recusa definitiva.
 // Um rascunho nunca contém identificadores de pagamentos, lotes ou descontos validados.
 function refusedSaleDraft(order){
  const groups=line=>(line.fragranceSelectionV1||line.fragranceGroupsV1||[]).map(({id,qty})=>({id,qty}));
  const editable=i=>({
   code:i.code,name:i.name,category:i.category||'',qty:i.qty,price:i.price,
   ...(i.consumeMaterialsV1?{consumeMaterialsV1:true}:{}),
   ...(i.fragranceLibraryPolicyV1?{fragranceLibraryPolicyV1:i.fragranceLibraryPolicyV1}:{}),
   fragranceGroupsV1:groups(i)
  });
  return {items:order.items.filter(i=>!i.promoGiftCode).map(editable),
   locations:(order.readyLocationV1||[]).map(x=>[x.code,x.id]),method:order.payment,
   originalLocations:(order.readyLocationV1||[]).map(({code,id,name})=>({code,id,name})),
   code:order.promoCode||'',contact:order.contact||'',
   gift:order.fragranceGiftV1?editable(order.fragranceGiftV1):null};
 }
 if(typeof module!=='undefined'&&module.exports){module.exports={sheetEstimate,materialNeeds,buildOrder,refundOrder,cashForPayment,stageSale,fragranceAccounted,refusedSaleDraft};return}
 let lines=[],busy=false,dialog,externalWrite=false,promoQuote=null;
 const origins=new Map();
 let locationRows=[];
 window.addEventListener('storage',e=>{if(e.key===KEY||e.key===null)externalWrite=true});
 const h=v=>escapeHtml(String(v??''));
 const get=id=>document.getElementById(id);
 const authorized=()=>unlocked===true&&(!get('authGateV1880')||get('authGateV1880').classList.contains('hidden'));
 const account=()=>typeof cloudUser!=='undefined'?cloudUser?.id||null:null;
 // Nunca entregar a seleção, o contacto ou uma cotação à sessão seguinte.
 // Os carrinhos por confirmar só ficam em memória neste separador.
 const parked=new Map();
 let editor=null,quoteRequest=0;
 const currentEditor=token=>!!token&&token===editor&&token.owner===account()&&authorized();
 function editAsOwner(){
  if(!currentEditor(editor)||!editor.owner){
   if(editor&&editor.owner!==account())window.closeDirectSalePOSOnLock();
   toast('Volta a abrir a venda na conta que a iniciou.');return false;
  }
  return true;
 }
 const recoveryKey=user=>'ae.pos.review.v1.'+user;
 let review=null;
 const stockPending=()=>!!review?.refreshRequired||!!window.aeStockReadPendingV1?.();
 window.addEventListener('ae-stock-read-change',()=>{
  if(!dialog?.open||busy||!currentEditor(editor))return;
  quoteRequest++;promoQuote=null;
  get('posStockConfirmed').checked=get('posCustomPrepared').checked=false;
  renderProducts();renderLines();
 });
 function clearReview(){
  if(!review)return;
  try{sessionStorage.removeItem(recoveryKey(review.owner))}catch{}
  review=null;
  get('posRefreshReview').hidden=true;get('posSaveError').hidden=true;
 }
 function keepReview(){
  if(!review||review.owner!==account()||!authorized()||busy)return;
  if(!lines.length&&!review.refreshRequired){clearReview();return}
  Object.assign(review,{items:lines,method:get('posMethod').value,locations:[...origins],
   code:get('posPromoCode').value,contact:get('posPromoContact').value});
  if(promoQuote?.giftLine)review.gift=promoQuote.giftLine;
  try{sessionStorage.setItem(recoveryKey(review.owner),JSON.stringify(review))}
  catch{
   const alert=get('posSaveError');alert.hidden=false;
   alert.textContent='A edição está apenas em memória. Mantém esta janela aberta até concluir.';
  }
 }
 function forgetVisibleReview(){
  if(!dialog||!editor)return;
  if(editor.owner&&!editor.submitted&&(lines.length||review||get('posPromoContact').value||get('posPromoCode').value)){
   parked.set(editor.owner,{lines,review,origins:[...origins],method:get('posMethod').value,
    contact:get('posPromoContact').value,code:get('posPromoCode').value});
  }
  editor=null;quoteRequest++;
  dialog.querySelector('[data-pos-list]').replaceChildren();
  for(const id of ['posPromoStatus','posImpact','posTotal','posSaveError','posCategory','posProducts'])get(id).replaceChildren();
  review=null;lines=[];promoQuote=null;origins.clear();locationRows=[];
  get('posLines').replaceChildren();get('posLocations').replaceChildren();
  for(const id of ['posPromoCode','posPromoContact','posSearch'])get(id).value='';
  get('posMethod').value=methods[0];get('posSaveError').hidden=get('posRefreshReview').hidden=true;
  get('posStockConfirmed').checked=get('posCustomPrepared').checked=false;
 }
 window.closeDirectSalePOSOnLock=function(){
  if(dialog?.open)dialog.close();
  forgetVisibleReview();
 };
 function bindEditor(){
  mount();
  const owner=account();
  if(editor?.owner===owner)return;
  forgetVisibleReview();
  editor={owner,submitted:false};
  const draft=parked.get(owner);
  if(!draft)return;
  parked.delete(owner);
  lines=draft.lines;review=draft.review;
  for(const [code,id] of draft.origins)origins.set(code,id);
  get('posMethod').value=draft.method;
  get('posPromoContact').value=draft.contact;get('posPromoCode').value=draft.code;
  get('posRefreshReview').hidden=!review;
  get('posSaveError').hidden=false;
  get('posSaveError').textContent=stockPending()?'Atualiza a disponibilidade para confirmar o stock.':
   'Seleção recuperada. Revê os artigos e o local.'+(draft.code?' Valida o código novamente.':'');
 }
 function offerReview(draft){
  if(!authorized()||!draft||draft.owner!==account()||!draft.items?.length||lines.length)return false;
  bindEditor();if(lines.length)return false;
  review=draft;lines=draft.items;origins.clear();
  for(const [code,id] of draft.locations)origins.set(code,id);
  promoQuote=null;
  get('posMethod').value=draft.method;
  get('posPromoCode').value=draft.code;get('posPromoContact').value=draft.contact;
  get('posStockConfirmed').checked=get('posCustomPrepared').checked=false;
  get('posSearch').value='';
  if(!dialog.open){dialog.showModal();window.aeFitEditorV1?.(dialog)}
  viewEntry();
  const notice=get('posSaveError');
  notice.textContent='Venda não registada. '+draft.reason+' Seleção recuperada. Revê os artigos e o local.'+(draft.code?' Valida o código novamente.':'');
  notice.hidden=false;
  const refresh=get('posRefreshReview');refresh.hidden=false;
  if(review.refreshRequired)notice.textContent='Seleção recuperada. Atualiza a disponibilidade para confirmar o stock.';
  refresh.focus({preventScroll:true});notice.scrollIntoView?.({block:'start',behavior:'instant'});
  keepReview();
  return true;
 }
 function showRefundFailure(reason){
  const host=dialog.querySelector('[data-pos-list]');
  host.querySelector('#posRefundError')?.remove();
  const message=document.createElement('div');
  message.id='posRefundError';message.setAttribute('role','alert');
  message.textContent='Devolução não registada. '+reason+' Revê a venda antes de repetir.';
  host.prepend(message);message.scrollIntoView?.({block:'center'});
 }
 // O pedido pendente só pode ser removido após entregar o rascunho à
 // mesma conta ou guardá-lo no separador se a aplicação estiver bloqueada.
 window.recoverRefusedSaleV1=(pending,reason)=>{
  const order=pending.args.p_order;
  if(order.status==='Cancelado'){
   if(authorized()&&account()===pending.userId){
    window.openDirectSalePOS(order.id);
    showRefundFailure(reason);
   }
   return true;
  }
  const draft={owner:pending.userId,reason,...refusedSaleDraft(order)};
  if(!draft.items.length)return false;
  if(offerReview(draft))return true;
  if(review||lines.length)return false;
  try{sessionStorage.setItem(recoveryKey(draft.owner),JSON.stringify(draft));return true}catch{return false}
 };
 async function refreshReview(){
  if(busy||!currentEditor(editor)||(!review&&!stockPending())||productionBlockedV1926())return;
  if(review&&review.owner!==account())return;
  const action=get('posRefreshReview'),notice=get('posSaveError');
  // A leitura do stock e a receção das vendas são etapas distintas.
  // Durante uma falha parcial nem a contagem livre nem o saldo são fiáveis.
  const current=review,token=editor;quoteRequest++;
  if(current){current.refreshRequired=true;keepReview()}
  busy=true;action.disabled=true;action.textContent='A atualizar…';renderProducts();renderLines();
  let ok=false;
  try{ok=await cloudPullNow(false,{verifyStock:true})}
  catch{ok=false}
  finally{
   busy=false;action.disabled=false;action.textContent='Atualizar disponibilidade';
   if(currentEditor(token)&&current===review){
    if(review)review.refreshRequired=!ok;
    promoQuote=null;get('posStockConfirmed').checked=get('posCustomPrepared').checked=false;
    notice.hidden=false;
    notice.textContent=ok?'Disponibilidade atualizada. Revê a origem e a quantidade antes de confirmar.':
     'Não foi possível atualizar. A seleção continua aqui. Tenta novamente antes de confirmar.';
    renderProducts();renderLines();
    notice.scrollIntoView?.({block:'start'});
   }else if(currentEditor(editor))renderLines();
  }
 }
 function mount(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.id='directSalePOS';dialog.className='ae-edit-dialog';
  dialog.innerHTML='<header><div><small>PONTO DE VENDA</small><h2>Venda direta</h2></div><button class="btn" data-pos-close type="button">Fechar</button></header><div class="pos-body"><nav><button class="btn" data-pos-new>Nova venda</button><button class="btn" data-pos-history>Histórico de vendas diretas</button></nav><section data-pos-entry><div class="pos-layout"><div class="pos-catalog"><p class="muted">Consumidor final · sem ficha de cliente.</p><label>Pesquisar produto<input id="posSearch" placeholder="Nome ou código" autocomplete="off"></label><label>Categoria<select id="posCategory"><option value="">Todas as categorias</option></select></label><div id="posProducts" class="pos-products"></div></div><div class="pos-checkout"><h3>Artigos selecionados</h3><div id="posLines"></div><label>Método de pagamento<select id="posMethod">'+methods.map(m=>'<option>'+h(m)+'</option>').join('')+'</select></label><label>Código promocional<input id="posPromoCode" maxlength="24" autocomplete="off" placeholder="NAT26-…"></label><label>Telemóvel (se a campanha limitar por cliente)<input id="posPromoContact" type="tel" autocomplete="off"></label><button type="button" class="btn" id="posPromoValidate">Validar código</button><p id="posPromoStatus" role="status"></p><label id="posCustomPreparedLabel" hidden><input id="posCustomPrepared" type="checkbox"> Confirmei a preparação e entrega da oferta personalizada.</label><div class="pos-total"><strong>Total</strong><strong id="posTotal">0 €</strong></div><label class="pos-confirm"><input type="checkbox" id="posStockConfirmed"> As peças estão prontas. Os materiais sem desconto selecionado já foram contabilizados.</label><button type="button" class="btn primary" id="posFinish">Confirmar pagamento e finalizar</button></div></div></section><section data-pos-list hidden></section></div>';
  document.body.append(dialog);
  const locations=document.createElement('section');locations.id='posLocations';
  get('posLines').after(locations);
  const failure=document.createElement('div');failure.id='posSaveError';failure.setAttribute('role','alert');failure.hidden=true;
  const refresh=document.createElement('button');refresh.id='posRefreshReview';refresh.type='button';refresh.className='btn';
  refresh.hidden=true;refresh.textContent='Atualizar disponibilidade';refresh.onclick=refreshReview;
  get('posLines').before(failure,refresh);
  const edited=()=>{if(!stockPending())failure.hidden=true;keepReview()};
  dialog.addEventListener('change',edited);dialog.addEventListener('input',edited);
  const impact=document.createElement('div');impact.id='posImpact';impact.setAttribute('role','status');
  get('posFinish').before(impact);get('posMethod').onchange=showImpact;
  const canLeave=()=>!busy&&(!lines.length||confirm('Há uma venda por concluir. Fechar e manter a seleção apenas nesta sessão?'));
  dialog.querySelector('[data-pos-close]').onclick=()=>{if(canLeave())dialog.close()};
  dialog.addEventListener('cancel',e=>{if(!canLeave())e.preventDefault()});
  dialog.querySelector('[data-pos-new]').onclick=()=>viewEntry();
  dialog.querySelector('[data-pos-history]').onclick=()=>viewHistory();
  get('posSearch').oninput=renderProducts;get('posCategory').onchange=renderProducts;
  get('posFinish').onclick=finish;
  get('posPromoValidate').onclick=()=>{
   if(busy||stockPending()||!editAsOwner())return;
   const token=editor,request=++quoteRequest;
   validatePromo(token,request).catch(e=>{
    if(!currentEditor(token)||request!==quoteRequest)return;
    renderLines();const text=promoError(e);get('posPromoStatus').textContent=text;toast(text);
   });
  };
  for(const id of ['posPromoCode','posPromoContact'])get(id).oninput=()=>{quoteRequest++;promoQuote=null;renderLines()};
  renderProducts();renderLines();
 }
 function viewEntry(){dialog.querySelector('[data-pos-entry]').hidden=false;dialog.querySelector('[data-pos-list]').hidden=true;renderProducts();renderLines();get('posSearch').focus()}
 function renderProducts(){
  const q=String(get('posSearch').value||'').toLowerCase().trim();
  const select=get('posCategory'),category=select.value,inventory=window.readyStockInventory?.();
  const categories=[...new Set((db.products||[]).filter(productUsableV1803).map(p=>p.category).filter(Boolean))].sort();
  select.replaceChildren(new Option('Todas as categorias',''),...categories.map(c=>new Option(c,c)));
  select.value=categories.includes(category)?category:'';
  const products=(db.products||[]).filter(p=>productUsableV1803(p)&&Number(p.price)>0&&(!select.value||p.category===select.value)&&[p.name,p.code].join(' ').toLowerCase().includes(q)).slice(0,30);
  get('posProducts').replaceChildren();
  if(stockPending()&&!review){
   get('posProducts').textContent='Disponibilidade por confirmar. Atualiza o stock para selecionar artigos.';
   return;
  }
  for(const p of products){
   const b=document.createElement('button');b.type='button';b.className='btn';const ready=inventory?.get(p.code);const image=visualProductImageV192(p);
   if(image){
    const photo=new Image();
    photo.alt='';photo.loading='lazy';photo.decoding='async';
    photo.onerror=()=>photo.remove();
    photo.src=image;b.append(photo);
   }
   b.classList.add('pos-product');
   const title=document.createElement('strong'),sub=document.createElement('small'),price=document.createElement('b');title.textContent=p.name;sub.textContent=stockPending()?'Disponibilidade por confirmar':(ready?ready.available+(ready.available===1?' pronta':' prontas'):p.category||'Sem registo de peças prontas');price.textContent=euro(Number(p.price));
   const meta=document.createElement('span');
   meta.className='pos-product-meta';meta.append(sub,price);
   b.append(title,meta);
   b.onclick=()=>{const existing=lines.find(l=>l.code===p.code);if(ready&&ready.available<=(existing?.qty||0))return toast('Sem peças prontas suficientes. Registe a produção.');if(existing)existing.qty++;else lines.push({code:p.code,name:p.name,category:p.category||'',qty:1,price:Number(p.price)});renderLines()};get('posProducts').append(b);
  }
  if(!products.length)get('posProducts').textContent='Nenhum produto encontrado.';
 }
 function locationsForCart(){
  const selection=promoQuote?.giftLine?[...lines,promoQuote.giftLine]:lines;
  const previous=review?.originalLocations?.filter(x=>selection.some(l=>l.code===x.code))||[];
  if(previous.length&&(!db.settings?.readyShopsV1?.length||previous.some(x=>!window.readyStockInventory?.().has(x.code))))
   throw Error('A origem anterior já não pode ser verificada. Confirma a distribuição em Produtos acabados antes de vender.');
  if(!db.settings?.readyShopsV1?.length)return [];
  if(!window.readySaleLocationsV1)throw Error('Atualiza a aplicação para identificar a origem das peças.');
  return window.readySaleLocationsV1(selection);
 }
 function locationChoice(row){return row.options.find(o=>o.id===origins.get(row.code))}
 function renderLocations(){
  const host=get('posLocations');host.replaceChildren();
  if(stockPending()){
   locationRows=[];host.hidden=false;
   const note=document.createElement('p');note.setAttribute('role','status');
   note.textContent=busy?'A confirmar as quantidades…':'Stock por confirmar. Usa «Atualizar disponibilidade» antes de finalizar.';
   host.append(note);return;
  }
  try{locationRows=locationsForCart()}
  catch(e){locationRows=[{error:e.message,options:[],name:'Local de saída'}]}
  host.hidden=!locationRows.length;
  for(const key of origins.keys())if(!locationRows.some(row=>row.code===key)&&!review?.originalLocations?.some(r=>r.code===key))origins.delete(key);
  for(const [index,row] of locationRows.entries()){
   const label=document.createElement('label'),select=document.createElement('select'),help=document.createElement('small');
   label.textContent='Local de saída · '+row.name+(row.qty?' · '+row.qty+'\u00a0un.':'');
   select.id='posLocation'+index;label.htmlFor=select.id;help.id=select.id+'Hint';
   select.setAttribute('aria-describedby',help.id);
   select.add(new Option('Escolher local de saída',''));
   for(const option of row.options){
    const item=new Option(option.name+' · '+option.available+' un.',option.id);
    item.disabled=option.available<row.qty;select.add(item);
   }
   if(!origins.has(row.code)&&!row.error&&row.options.length===1)origins.set(row.code,row.options[0].id);
   if(!locationChoice(row))origins.set(row.code,'');
   select.value=origins.get(row.code);select.disabled=busy||!!row.error;
   const previous=review?.originalLocations?.find(x=>x.code===row.code);
   const update=()=>{
    const choice=locationChoice(row);
    const problem=row.error||(choice&&choice.available<row.qty?'Só há '+choice.available+' un. neste local. Escolhe outra origem.':'');
    select.setAttribute('aria-invalid',String(!!problem));help.dataset.error=String(!!problem);
    const missing=previous&&!row.options.some(o=>o.id===previous.id);
    const prompt=missing?previous.name+' já não tem unidades disponíveis. Escolhe outro local.':'Indica de onde saem as peças para confirmar a venda.';
    help.textContent=problem||(!choice?prompt:
     choice.name+' · '+choice.available+' → '+(choice.available-row.qty)+' un.'+(choice.consignment?' à consignação':''));
   };
   select.onchange=()=>{origins.set(row.code,select.value);update();showImpact()};
   update();host.append(label,select,help);
  }
 }
 function confirmedLocations(){
  const current=locationsForCart();
  if(JSON.stringify(current)!==JSON.stringify(locationRows))throw Error('A distribuição mudou. Revê o local de saída de cada artigo.');
  return current.map(row=>{
   const choice=locationChoice(row);
   if(row.error||!choice||choice.available<row.qty)throw Error(row.error||'Revê o local de saída de '+row.name+'.');
   return {code:row.code,id:choice.id,name:choice.name,qty:row.qty};
  });
 }
 function showImpact(){
  const impact=get('posImpact'),stock=window.readyStockInventory?.();
  impact.hidden=!lines.length;
  const parts=lines.map(l=>{
   const effect=stock?.has(l.code)?(l.fragranceLibraryPolicyV1==='consume_on_sale'?'saída de stock acabado':'saída de stock acabado, sem novo desconto de materiais'):l.consumeMaterialsV1?'desconta os materiais da ficha':'sem desconto da ficha';
   return l.name+' · '+l.qty+' un. · '+effect+(l.fragranceLibraryPolicyV1==='consume_on_sale'?' · desconta fragrância na Biblioteca':'');
  });
  if(promoQuote?.giftLine)parts.push('Oferta · '+promoQuote.giftLine.name+' · '+promoQuote.giftLine.qty+' un.'+(promoQuote.giftLine.fragranceLibraryPolicyV1==='consume_on_sale'?' · desconta fragrância na Biblioteca':''));
  let valid=true;
  for(const row of locationRows){
   const choice=locationChoice(row);
   if(row.error||!choice||choice.available<row.qty){
    valid=false;parts.push(row.name+' · '+(row.error||'Escolhe um local com quantidade suficiente.'));
   }else parts.push(row.name+' · '+choice.name+' · '+choice.available+' → '+(choice.available-row.qty)+' un.');
  }
  const finish=get('posFinish');
  finish.disabled=busy||stockPending()||!lines.length||!valid;
  finish.textContent=stockPending()?'Aguarda a confirmação do stock':'Confirmar pagamento e finalizar';
  if(stockPending()){impact.textContent='Venda por confirmar. Aguarda a atualização do stock.';return}
  parts.push(promoQuote?.application.total===0?'Sem valor a receber.':'Entrada na Caixa · '+get('posTotal').textContent+' · '+get('posMethod').value);
  impact.textContent=parts.join('\n');
 }
 function renderFragrance(row,line){
   try{const ledger=window.FragranceLedger;const recipe=ledger.recipeFragrance(db.productRecipes?.[line.code]||[],db.stock||[]);ledger.mountSelection(row,line,recipe,db.settings?.manualFragranceLibraryV1||[],{disabled:busy,onChange:()=>queueMicrotask(keepReview)});
    if(recipe){
     const tracked=window.readyStockInventory?.().has(line.code);
     if(tracked&&fragranceAccounted(db.productionRuns,line.code)){
      line.fragranceLibraryPolicyV1='already_accounted';
      const notice=document.createElement('small');notice.style.gridColumn='1/-1';
      notice.textContent='Fragrância já contabilizada na produção. Sem novo desconto na Biblioteca.';
      row.append(notice);return;
     }
     const label=document.createElement('label');label.style.gridColumn='1/-1';label.textContent='Consumo na Biblioteca de Fragrâncias';
     const policy=document.createElement('select');policy.disabled=busy;
     policy.append(new Option('Confirmar estado do consumo',''),new Option('Já contabilizado','already_accounted'));
     policy.append(new Option('Descontar nesta venda','consume_on_sale'));
     policy.value=Array.from(policy.options).some(o=>o.value===line.fragranceLibraryPolicyV1)?line.fragranceLibraryPolicyV1:'';
     policy.onchange=()=>{line.fragranceLibraryPolicyV1=policy.value;showImpact()};label.append(policy);row.append(label);
     if(tracked){const note=document.createElement('small');note.textContent='Confirma o movimento no histórico do lote. Para peças antigas, verifica se a fragrância já foi descontada.';row.append(note);}
    }}catch(error){const note=document.createElement('p');note.textContent=error.message;row.append(note)}
 }
 function renderLines(){
  get('posRefreshReview').hidden=!review&&!stockPending();
  const host=get('posLines');host.replaceChildren();
  for(const line of lines){
   const row=document.createElement('div');row.className='pos-line';row.innerHTML='<strong>'+h(line.name)+'</strong><span>'+euro(Math.round(line.price*100)*line.qty/100)+'</span>';
   const less=document.createElement('button'),more=document.createElement('button'),qty=document.createElement('span');
   less.type=more.type='button';less.className=more.className='btn';less.textContent='−';more.textContent='+';qty.textContent=line.qty+' un.';
   less.setAttribute('aria-label','Retirar uma unidade de '+line.name);more.setAttribute('aria-label','Adicionar uma unidade de '+line.name);
   less.onclick=()=>{line.qty--;if(line.qty===0)lines=lines.filter(l=>l!==line);renderLines()};more.onclick=()=>{const ready=window.readyStockInventory?.().get(line.code);if(ready&&line.qty>=ready.available)return toast('Sem peças prontas suficientes.');line.qty++;renderLines()};
   less.disabled=more.disabled=busy;
   row.append(less,qty,more);host.append(row);
   if(!window.readyStockInventory?.().has(line.code)){
    const label=document.createElement('label'),check=document.createElement('input');
    label.style.gridColumn='1/-1';label.className='pos-confirm';
    check.type='checkbox';check.checked=!!line.consumeMaterialsV1;check.disabled=busy;
    check.onchange=()=>{
     if(check.checked)line.consumeMaterialsV1=true;else delete line.consumeMaterialsV1;
     get('posStockConfirmed').checked=false;showImpact();
    };
    label.append(check,' Descontar agora os materiais da ficha de '+line.name+' no Stock');
    row.append(label);
   }
   renderFragrance(row,line);
  }
  if(!lines.length)host.textContent='Adiciona artigos.';
  const selection=JSON.stringify(lines.map(l=>[l.code,l.qty]));
  const confirmation=get('posStockConfirmed');
  if(confirmation.dataset.selection!==selection){confirmation.checked=false;confirmation.dataset.selection=selection}
  const tracked=lines.length&&lines.every(l=>window.readyStockInventory?.().has(l.code));get('posStockConfirmed').closest('label').hidden=!!tracked;
  const gross=lines.reduce((n,l)=>n+Math.round(l.price*100)*l.qty,0)/100;
  if(promoQuote&&promoQuote.context!==promoContext())promoQuote=null;
  if(promoQuote?.giftLine){
   const gift=promoQuote.giftLine;
   const box=document.createElement('section'),title=document.createElement('strong');
   title.textContent='Oferta · '+gift.name+' × '+gift.qty;box.append(title);host.append(box);renderFragrance(box,gift);
  }
  get('posTotal').textContent=euro(promoQuote?promoQuote.application.total:gross);
  get('posPromoStatus').textContent=promoQuote?promoQuote.application.prize.label+' · total '+euro(promoQuote.application.total):get('posPromoCode').value.trim()?'Valida o código antes de confirmar o pagamento.':'';
  get('posCustomPreparedLabel').hidden=promoQuote?.application.prize.kind!=='custom';get('posCustomPrepared').disabled=busy;get('posPromoValidate').disabled=busy||stockPending()||!lines.length;for(const id of ['posPromoCode','posPromoContact','posMethod'])get(id).disabled=busy;
  for(const control of dialog.querySelectorAll('#posProducts button,#posSearch,#posCategory,[data-pos-history],[data-pos-new],#posRefreshReview'))control.disabled=busy;
  renderLocations();
  showImpact();keepReview();
 }
 function promoError(e){const messages={NO_SHIPPING_FEE:'Esta venda não tem portes cobrados.',CUSTOMER_REQUIRED:'Esta campanha exige um telemóvel para verificar o limite por cliente.',CUSTOMER_LIMIT:'Este cliente já atingiu o limite da campanha.',CODE_UNAVAILABLE:'O código está reservado, utilizado ou anulado.',CODE_NOT_FOUND:'Código não encontrado.',CAMPAIGN_NOT_VALID:'A campanha está inativa ou fora da validade.',ORDER_NOT_ELIGIBLE:'A compra não cumpre o valor mínimo ou os produtos elegíveis.',INSUFFICIENT_READY_GIFT_STOCK:'A oferta não tem peças prontas suficientes.',CAMPAIGN_BUDGET_EXCEEDED:'O orçamento disponível da campanha não chega para este benefício.',PRODUCT_CHANGED:'Um produto ou preço foi alterado. Atualiza os dados.',MANUAL_BENEFIT_NOT_YET_SUPPORTED:'Este benefício ainda não está disponível na venda direta.'};return messages[e?.message]||'Não foi possível validar o código. Confirma a ligação Cloud e os dados da campanha.';}
 function promoContext(){return JSON.stringify({code:get('posPromoCode').value.trim().toUpperCase(),contact:get('posPromoContact').value.trim(),lines:lines.map(l=>({code:l.code,qty:l.qty,price:l.price}))});}
 async function validatePromo(token,request){
  const context=promoContext();
  const valid=()=>request===quoteRequest&&currentEditor(token)&&!busy&&context===promoContext();
  const code=get('posPromoCode').value.trim().toUpperCase();promoQuote=null;get('posCustomPrepared').checked=false;renderLines();
  if(!code){renderLines();return null;}
  if(!navigator.onLine)throw Error('Liga a internet para validar o código.');
  const user=await ensureCloudSession();
  if(!valid())return;
  if(user?.id!==token.owner)throw Error('Sessão Cloud necessária.');
  const gross=lines.reduce((n,l)=>n+Math.round(l.price*100)*l.qty,0)/100;
  const {data,error}=await cloudClient.rpc('artessencia_promo_pos_quote_v1',{p_code:code,p_draft:{source:'direct_sale',items:lines,subtotal:gross,total:gross,discountTotal:0,paid:0,contact:get('posPromoContact').value.trim()}});
  if(!valid())return;
  if(error||!data?.ok||data.application?.code!==code)throw error||Error('O código não foi validado.');
  const gift=data.application.items?.find(item=>item.promoGiftCode===data.application.code);
  const previous=review?.gift;
  const same=previous&&review.code.trim().toUpperCase()===code&&previous.code===gift?.code&&previous.qty===gift.qty;
  promoQuote={...data,context,giftLine:gift?{...(same?previous:{}),code:gift.code,qty:gift.qty,name:gift.name}:null};renderLines();return promoQuote;
 }
 async function commitSale(order){
  const token=editor;
  if(!editAsOwner())return false;
  if(stockPending())throw Error('Atualiza a disponibilidade antes de registar o movimento.');
  quoteRequest++;
  get('posSaveError').hidden=true;
  if(externalWrite)throw Error('Dados alterados noutra janela. Atualize a aplicação.');
  if(!navigator.onLine)throw Error('Liga a internet para confirmar a disponibilidade e concluir a venda.');
  if(productionBlockedV1926()||cloudBusy||cloudPushRunning||cloudHydrating||!cloudStartupDone)throw Error('Aguarde a sincronização antes de finalizar.');
  relDetectChangedOrders();
  if(cloudMeta().dirty||cloudMeta().conflict||localStorage.getItem(REL_DIRTY)==='1'||relOrderPendingSet().size){scheduleCloudPushV1860(100);throw Error('Existem alterações por sincronizar.')}
  productionBusyV1926=true;
  try{
   const u=await ensureCloudSession();
   if(!currentEditor(token)||u?.id!==token.owner)throw Error('A conta mudou. Volta à conta que iniciou a venda.');
   const state=await fetchCloudRowAuthoritative(u);
   if(!currentEditor(token)||state?.user_id&&state.user_id!==token.owner)throw Error('A conta mudou. Volta à conta que iniciou a venda.');
   if(!state||stableStringify(operationalCloudSnapshotV139())!==stableStringify(operationalCloudRowSnapshotV1858(state)))throw Error('Os dados mudaram na Cloud. Receba os dados antes de continuar.');
   if(!authorized()||stockPending()||externalWrite||productionPendingV1926()||review&&review.owner!==u.id)throw Error('Dados, sessão ou operação pendente alterados.');
   const pending={kind:'ready_sale',rpcVersion:order.fragranceContractV1 && order.status==='Entregue'?3:2,userId:u.id,args:{p_revision:state.revision,p_order:order,p_device:getDeviceId()}};
   if(order.readyLocationV1||order.promoPOSRequest?.readyLocationV1)pending.rpcVersion=4;
   localStorage.setItem(PRODUCTION_PENDING_V1926,JSON.stringify(pending));
   token.submitted=order.status==='Entregue';
   // A cópia pendente já é durável. Se o separador recarregar durante o
   // pedido, não apresentar de novo uma seleção entretanto confirmada.
   if(review&&order.status==='Entregue')try{sessionStorage.removeItem(recoveryKey(review.owner))}catch{}
   dialog.close();
  }finally{productionBusyV1926=false}
  const accepted=await resumeProductionV1926(order._rid);
  if(!currentEditor(token))return false;
  token.submitted=false;
  if(!accepted&&!productionPendingV1926()&&authorized()&&!dialog.open){
   dialog.showModal();window.aeFitEditorV1?.(dialog);
   if(order.status==='Entregue'&&account()){
    review=review||{owner:account(),reason:'A última tentativa foi recusada.',...refusedSaleDraft(order)};
    promoQuote=null;get('posCustomPrepared').checked=false;
    get('posRefreshReview').hidden=false;
   }
   if(order.status==='Cancelado'){
    showRefundFailure(get('toast')?.textContent||'Verifica os dados.');
    return false;
   }
   const failure=get('posSaveError');failure.hidden=false;
   failure.textContent=get('toast')?.textContent||'A operação não ficou registada. Verifica os dados antes de repetir.';
   failure.scrollIntoView?.({block:'center'});
  }
  return accepted;
 }
 function attachEstimate(record,p,qty,partial){
  const estimate=sheetEstimate(p,db.productRecipes?.[p.code],db.stock||[],qty,productCostBreakdownV110,partial);
  if(estimate)record.saleEstimateV1=estimate;
 }
 async function finish(){
  if(busy||stockPending()||!editAsOwner())return;
  const token=editor;
  if(lines.some(l=>!window.readyStockInventory?.().has(l.code))&&!get('posStockConfirmed').checked)return toast('Confirma se os materiais já foram contabilizados ou seleciona o desconto na venda.');
  if(productionBlockedV1926())return toast('Conclui primeiro a operação pendente.');
  if(get('posPromoCode').value.trim()&&(!promoQuote||promoQuote.context!==promoContext()))return toast('Valida o código e confirma o total antes de finalizar.');
  if(promoQuote?.application.prize.kind==='custom'&&!get('posCustomPrepared').checked)return toast('Confirma a preparação da oferta personalizada.');
  let locations;
  try{locations=confirmedLocations()}catch(error){renderLines();get('posLocations').scrollIntoView?.({block:'center'});return toast(error.message)}
  busy=true;renderLines();
  try{
   const prepared=lines.map(l=>{
    const p=(db.products||[]).find(p=>p.code===l.code&&productUsableV1803(p));
    if(!p||Number(p.price)!==l.price)throw Error('Produto ou preço alterado. Volte a selecionar o artigo.');
    const ledger=window.FragranceLedger,recipe=ledger.recipeFragrance(db.productRecipes?.[l.code]||[],db.stock||[]);
    const selected=ledger.lineSelection(l,recipe,db.settings?.manualFragranceLibraryV1||[]);
    const ready=window.readyStockInventory?.().get(l.code);
    if(recipe){
     const policy=l.fragranceLibraryPolicyV1;
     if(!['already_accounted','consume_on_sale'].includes(policy))throw Error('Confirma se a fragrância já foi contabilizada: '+l.name);
     selected.fragranceLibraryPolicyV1=policy;
    }else delete selected.fragranceLibraryPolicyV1;
    if(ready){
     if(ready.available<l.qty)throw Error('Peças prontas insuficientes: '+l.name);
     const valuation=window.readyStockSaleCostV20261202?.(l.code,l.qty);
     if(!valuation)throw Error('Atualiza a aplicação para calcular o custo histórico.');
     if(l.consumeMaterialsV1)throw Error('O stock de peças prontas mudou. Volta a selecionar '+l.name);
     const {partialFifo,...record}=valuation;
     if(record.cost===null)attachEstimate(record,p,l.qty,partialFifo);
     return {...selected,...record,type:'product',readyStockTracked:true};
    }
    // Pieces outside the recorded ready inventory have no verifiable manufacturing cost.
    const record={...selected,cost:null,readyCostStatusV20261202:'unknown',type:'product',readyStockTracked:false};
    attachEstimate(record,p,l.qty);
    return record;
   });
   const rid=relUuid({}),day=todayISO(),now=new Date().toISOString(),identity={rid,id:'VD-'+day.replace(/-/g,'')+'-'+rid.replace(/-/g,'').slice(0,16).toUpperCase()};
   const missing=prepared.filter(l=>l.cost===null&&!l.saleEstimateV1);
   const consume=prepared.some(l=>l.consumeMaterialsV1);
   const needs=consume?materialNeeds(prepared,db.productRecipes,db.stock,productionOtherCommitmentsV20261021('',[])):null;
   if(missing.length&&!confirm('Artigos sem custo histórico verificável e sem ficha com custos completos: '+missing.map(l=>l.name).join(', ')+'. A margem ficará indisponível. Confirma o registo da venda?'))return;
   const due=prepared.filter(l=>l.fragranceLibraryPolicyV1==='consume_on_sale').flatMap(l=>l.fragranceSelectionV1||[]);
   if(due.length)window.FragranceLedger.planLinkedConsumption(db.settings?.manualFragranceLibraryV1||[],due,{kind:'unrecorded_sale',id:identity.id,date:day},window.FragranceLedger.apply);
   const order=buildOrder(prepared,get('posMethod').value,identity,day,now,'PAY-'+rid+'-SALE');
   order.fragranceContractV1=true;order.saleCostVersion=1;
   if(locations.length)order.readyLocationV1=locations;
   if(needs){
    order.stockPolicy='selected_materials_on_sale';
    order.saleMaterialNeedsV1=needs;
   }
   if(promoQuote?.giftLine){
    const gift=promoQuote.giftLine,ledger=window.FragranceLedger;
    const recipe=ledger.recipeFragrance(db.productRecipes?.[gift.code]||[],db.stock||[]);
    if(recipe){
     if(!['consume_on_sale','already_accounted'].includes(gift.fragranceLibraryPolicyV1))throw Error('Confirma o consumo de fragrância da oferta.');
     order.fragranceGiftV1=ledger.lineSelection(gift,recipe,db.settings?.manualFragranceLibraryV1||[]);
    }
   }
   if(promoQuote){order.promoCode=promoQuote.application.code;order.promoExpectedTotal=promoQuote.application.total;order.contact=get('posPromoContact').value.trim();order.promoCustomPrepared=get('posCustomPrepared').checked;}
   if((db.orders||[]).some(o=>o.id===order.id))throw Error('Identificador já utilizado.');
   const accepted=await commitSale(order);
   if(!currentEditor(token)||!accepted&&!productionPendingV1926())return;
   clearReview();origins.clear();lines=[];promoQuote=null;get('posPromoCode').value='';get('posPromoContact').value='';get('posStockConfirmed').checked=false;get('posSearch').value='';renderProducts();if(!productionPendingV1926())toast('Venda direta confirmada na Cloud.');
  }catch(e){if(currentEditor(token))toast(e.message||'Não foi possível guardar a venda.')}
  finally{
   busy=false;
   if(editor?.owner!==account())window.closeDirectSalePOSOnLock();
   if(currentEditor(editor))renderLines();
  }
 }
 function saleItemList(items,byCode){
  const list=document.createElement('ul');
  list.className='pos-record-items';
  for(const item of items){
   const li=document.createElement('li');
   li.textContent=item.qty+' × '+item.name;
   list.append(li);
   // Só associar a saída quando o código identifica uma única linha.
   if(byCode&&item.code)byCode.set(item.code,byCode.has(item.code)?null:li);
  }
  return list;
 }
 function viewHistory(id){
  dialog.querySelector('[data-pos-entry]').hidden=true;
  const token=editor;
  const host=dialog.querySelector('[data-pos-list]');host.hidden=false;host.replaceChildren();
  const all=(db.orders||[]).filter(o=>o.source==='direct_sale').slice().reverse();
  const orders=id?all.filter(o=>o.id===id):all.slice(0,100);
  if(!orders.length)host.textContent='Sem vendas diretas.';
  for(const o of orders){
   const row=document.createElement('article');row.className='pos-record';
   row.dataset.status=o.status;
   const date=String(o.created||'').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
   const summary=document.createElement('strong'),reference=document.createElement('small');
   summary.textContent=euro(calcOrder(o).total)+' · '+(o.status==='Cancelado'?'Anulada':'Paga');
   reference.textContent=[date,o.id,o.payment].filter(Boolean).join(' · ');
   row.append(summary,reference);
   const byCode=new Map(),list=saleItemList(o.items,byCode);
   row.append(list);
   const sources=o.readyLocationV1||o.promoPOSRequest?.readyLocationV1;
   if(Array.isArray(sources))for(const source of sources){
    const note=document.createElement('small'),line=byCode.get(source.code);
    note.textContent='Saída · '+source.name+' · '+source.qty+' un.'+
     (line?'':' de '+(o.items.find(i=>i.code===source.code)?.name||source.code))+
     (o.status==='Cancelado'?(o.readyRestocked?' · reposição na origem':' · sem reposição'):'');
    (line||row).append(note);
   }
   if(o.items.some(i=>i.saleEstimateV1)){
    const c=calcOrder(o),note=document.createElement('small');
    note.textContent=c.missingCost?'Custo incompleto · margem indisponível':'Estimativa pela ficha técnica · custo '+euro(c.cost)+' · lucro '+euro(c.profit)+' · margem '+(c.total?(c.margin*100).toLocaleString('pt-PT',{maximumFractionDigits:2})+' %':'N/D');
    row.append(note);
   }
   if(o.status!=='Cancelado'){
    const btn=document.createElement('button');btn.type='button';btn.className='btn danger';btn.textContent='Anular e registar devolução';
    const tracked=o.items.some(i=>i.readyStockTracked);
    const valid=()=>{
     if(busy||!currentEditor(token))return false;
     if(stockPending()){toast('Confirma o stock em Produtos acabados antes de devolver.');return false}
     if(productionBlockedV1926()){toast('Conclui primeiro a operação pendente.');return false}
     if(!(db.orders||[]).includes(o)||o.status!=='Entregue'){viewHistory(id);return false}
     return true;
    };
    const register=async restock=>{
     if(!valid())return;
     busy=true;
     try{
      const next=refundOrder(o,new Date().toISOString(),'PAY-'+o._rid+'-REFUND',todayISO());
      if(Array.isArray(sources))next.readyLocationV1=sources;
      if(tracked)next.readyRestocked=restock;
      if(!await commitSale(next))return;
      viewHistory(id);toast('Venda anulada e devolução registada.');
     }catch(e){if(currentEditor(token))toast(e.message)}finally{busy=false;if(editor!==token&&currentEditor(editor))renderLines()}
    };
    btn.onclick=()=>{
     if(!valid())return;
     if(!tracked){
      const items=o.items.map(i=>i.qty+' × '+i.name).join(' · ');
      if(confirm('Anular '+o.id+' · '+items+'\nSaída da Caixa · '+euro(o.paid)+'\nConfirma que devolveu integralmente o pagamento ao cliente?'))register(false);
      return;
     }
     host.querySelector('.pos-refund .pos-cancel')?.click();
     const box=document.createElement('section');box.className='pos-refund';
     box.innerHTML='<h3>Registar devolução integral</h3><p></p><label>Destino das peças<select><option value="">Escolher destino</option><option value="yes">Repor no stock disponível</option><option value="no">Não repor as peças</option></select></label><p role="status"></p><label class="pos-confirm"><input type="checkbox"> Confirmei a devolução integral ao cliente.</label><div><button type="button" class="btn pos-cancel">Cancelar</button><button type="button" class="btn danger" disabled>Registar devolução</button></div>';
     const select=box.querySelector('select'),check=box.querySelector('input'),[cancel,accept]=box.querySelectorAll('button');
     const effect=box.querySelector('[role=status]');
     const refundSummary=box.querySelector('p');
     refundSummary.className='pos-refund-summary';
     refundSummary.textContent='Saída da Caixa de '+euro(o.paid)+' · '+o.payment;
     refundSummary.after(saleItemList(o.items));
     const where=Array.isArray(sources)?sources.map(x=>x.qty+' un. de '+x.code+' → '+(db.settings?.readyShopsV1?.find(s=>s.id===x.id)?.name||x.name)).join('\n'):'Confirma a distribuição por loja depois de repor.';
     select.onchange=check.onchange=()=>{
      effect.textContent=select.value==='yes'?'Reposição no stock acabado\n'+where:select.value==='no'?'O stock acabado mantém-se.':'';
      accept.disabled=!select.value||!check.checked;
     };
     cancel.onclick=()=>{if(!busy){box.remove();btn.hidden=false;btn.focus()}};
     accept.onclick=()=>{if(!accept.disabled)register(select.value==='yes')};
     btn.hidden=true;row.append(box);select.focus();box.scrollIntoView?.({block:'center'});
    };
    row.append(btn);
   }
   host.append(row);
  }
 }
 window.openDirectSalePOS=function(id){
  if(!authorized())return;
  bindEditor();
  if(!id&&!lines.length&&account()&&!productionPendingV1926()){
   let saved;try{saved=JSON.parse(sessionStorage.getItem(recoveryKey(account())))}catch{}
   if(offerReview(saved))return;
  }
  if(!dialog.open){dialog.showModal();window.aeFitEditorV1?.(dialog)}
  if(id)viewHistory(id);else viewEntry();
 };
})();
