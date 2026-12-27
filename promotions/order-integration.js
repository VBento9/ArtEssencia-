/* Uses existing sale voucher controls. Server confirmation is authoritative. */
(()=>{'use strict';
const original=window.validateSalePromoV1813;
if(typeof original!=='function')return;
window.validateSalePromoV1813=async function(){
 const read=()=>String(document.getElementById('salePromoCodeV1813')?.value||'').trim().toUpperCase();
 const code=read();
 // New codes have 12 hexadecimal characters; existing store/launch codes keep their validator.
 if(!/^[A-Z0-9]{2,10}-[A-F0-9]{12}$/.test(code))return original();
 clearSalePromoV1813(false,'A validar o código…');
 const owner=cloudUser?.id,context=salePromoContextV1813();
 const seq=typeof salePromoValidationRequestV20261206==='undefined'?null:salePromoValidationRequestV20261206;
 const current=()=>{
  if(owner!==cloudUser?.id||seq!==null&&seq!==salePromoValidationRequestV20261206)return false;
  if(read()===code&&salePromoContextV1813()===context)return true;
  clearSalePromoV1813(false,'Dados alterados. Valida novamente o código.');
  return false;
 };
 try{
  const cl=initCloudClient(),u=cloudUser||await ensureCloudSession();if(!current())return null;if(!cl||!u||!navigator.onLine)throw Error('É necessária ligação Cloud.');
  const {data:r,error}=await cl.from('ae_promo_codes_v1').select('*').eq('code',code).maybeSingle();if(!current())return null;if(error){if(['PGRST205','42P01'].includes(String(error.code)))return original();throw error;}if(!r)return original();
  const {data:c,error:ce}=await cl.from('ae_promo_campaigns_v1').select('*').eq('id',r.campaign_id).single();if(!current())return null;if(ce)throw ce;
  const today=todayISO();if(c.data.state!=='active'||today<c.data.start||today>r.expires||!['generated','printed','delivered'].includes(r.state))throw Error('Código indisponível ou fora de validade.');
  const subtotal=saleSubtotalV1813();if(subtotal<c.data.minimumCents/100)throw Error('Compra mínima: '+euro(c.data.minimumCents/100));
  const eligible=cart.filter(l=>!c.data.eligibleProducts?.length||c.data.eligibleProducts.includes(l.code)).reduce((n,l)=>n+Math.round(l.price*100)*l.qty,0);if(eligible<=0)throw Error('Sem produtos elegíveis.');
  if(r.prize.kind==='shipping')throw Error('Esta nova encomenda não tem portes cobrados. Aplica o código numa encomenda com taxa de entrega.');
  const discount=AEPromoCore.discount(r.prize.kind,Number(r.prize.value||0),eligible)/100;
  salePromoV1813={code,label:r.prize.label,discount_total:discount,_campaign:true,_context:salePromoContextV1813()};renderSalePromoV1813();return salePromoV1813;
 }catch(e){if(!current())return null;clearSalePromoV1813(false,String(e.message||e));toast('Código: '+String(e.message||e));return null;}
};
const originalShow=window.showOrder;
if(typeof originalShow==='function')window.showOrder=function(id){
 originalShow(id);
 const order=(db.orders||[]).find(o=>String(o.id)===String(id));const host=document.getElementById('orderDetail');
 if(!order||order.source==='direct_sale'||!host)return;
 document.getElementById('aeOrderPromotionsV1')?.remove();
 const card=document.createElement('section');card.id='aeOrderPromotionsV1';card.className='card';card.dataset.orderPromotions='v1';
 const heading=document.createElement('h3');heading.textContent='Códigos promocionais e vouchers';card.append(heading);
 const help=document.createElement('p');help.className='muted';help.textContent='Aplica aqui os códigos e vales de compra criados em Campanhas, antes de receber o pagamento. Os vouchers antigos de lançamento têm validação própria na criação de encomendas.';card.append(help);
 const status=document.createElement('p');status.setAttribute('role','status');
 const input=document.createElement('input');input.placeholder='Código promocional / voucher';input.maxLength=24;input.setAttribute('aria-label','Código promocional ou voucher de campanha da encomenda');
 const controls=document.createElement('div');controls.className='btnrow';card.append(input,controls,status);
 let preview=null,working=false;
 async function action(fn){if(working)return;working=true;card.querySelectorAll('button,input').forEach(e=>e.disabled=true);try{await fn();}catch(e){const message=String(e?.message||e);status.textContent='Não foi possível concluir: '+(message==='ORDER_TOTAL_CONFLICT'?'O total da encomenda não coincide com o cálculo dos produtos e descontos. Confirma os valores e a sincronização antes de voltar a validar o código.':message==='CAMPAIGN_BUDGET_EXCEEDED'?'O orçamento disponível da campanha não permite este desconto. Consulta o limite financeiro em Campanhas.':message);}finally{working=false;card.querySelectorAll('button,input').forEach(e=>e.disabled=false);}}
 function addButton(label,fn){const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=label;b.onclick=()=>action(fn);controls.append(b);return b;}
 async function call(mode){const cl=initCloudClient(),user=cloudUser||await ensureCloudSession();if(!cl||!user||!navigator.onLine)throw Error('Liga a Cloud para confirmar esta operação.');const code=input.value.trim().toUpperCase();if(!code)throw Error('Indica o código.');
  const {data,error}=await cl.rpc('artessencia_promo_checkout_v1',{p_code:code,p_order:order._rid,p_action:mode});if(error||!data?.ok)throw error||Error('Código não confirmado.');return data;
 }
 if(order.campaignPromo){status.textContent='Código '+order.campaignPromo.code+' · desconto '+euro(order.discountTotal||0);}else if(!['Entregue','Cancelado'].includes(order.status)){
  addButton('Validar código',async()=>{if(relIsOrderPending(order,relOrderPendingSet()))await syncSingleOrderToCloud(order);preview=null;const p=await call('preview');preview={code:input.value.trim().toUpperCase(),fingerprint:relOrderFingerprint(order),total:p.application.total};status.textContent=p.application.prize.label+' · total final '+euro(p.application.total);});
  addButton('Aplicar à encomenda',async()=>{
   if(!preview||preview.code!==input.value.trim().toUpperCase()||preview.fingerprint!==relOrderFingerprint(order))throw Error('Valida novamente o código e o total.');
   order.promoReconciliationPending={code:preview.code,orderId:order._rid};relMarkOrderPending(order);localStorage.setItem(KEY,JSON.stringify(db));
   const before=relOrderFingerprint(order);let result;
   try{result=await call('reserve');}catch(e){order.promoReconciliationPending={code:preview.code,orderId:order._rid};relMarkOrderPending(order);localStorage.setItem(KEY,JSON.stringify(db));setCloudMeta({dirty:true,conflict:true,verified:false});throw Error('Resultado por confirmar. Sincroniza esta encomenda antes de repetir.');}
   if(before!==relOrderFingerprint(order)){order.promoReconciliationPending={code:preview.code,orderId:order._rid};relMarkOrderPending(order);localStorage.setItem(KEY,JSON.stringify(db));setCloudMeta({dirty:true,conflict:true,verified:false});throw Error('Encomenda editada durante a confirmação. Reconcilia com a Cloud.');}
   delete order.promoReconciliationPending;Object.assign(order,result.order);relMarkOrderPending(order);localStorage.setItem(KEY,JSON.stringify(db));await syncOrderBusinessStateV1757(order,'aplicação de promoção');showOrder(order.id);
  });
 }
 if(order.promoCustomBenefit){const note=document.createElement('p');note.textContent=order.promoCustomBenefit.label+' · '+(order.promoCustomBenefit.instructions||'')+' · '+(order.promoCustomBenefit.status==='prepared'?'Preparada':'Por preparar');card.append(note);if(order.promoCustomBenefit.status!=='prepared')addButton('Confirmar oferta preparada',async()=>{const {data,error}=await initCloudClient().rpc('artessencia_promo_prepare_custom_v1',{p_order:order._rid});if(error)throw error;Object.assign(order,data);relMarkOrderPending(order);await syncOrderBusinessStateV1757(order,'oferta preparada');showOrder(order.id);});}
 const delivery=document.createElement('input');delivery.placeholder='Códigos das raspadinhas entregues, separados por vírgulas';delivery.setAttribute('aria-label','Raspadinhas entregues nesta encomenda');card.append(delivery);
 addButton('Associar raspadinhas entregues',async()=>{const list=[...new Set(delivery.value.split(/[,;\s]+/).map(c=>c.trim().toUpperCase()).filter(Boolean))];if(!list.length)throw Error('Indica os códigos entregues.');const cl=initCloudClient();const {data,error}=await cl.from('ae_promo_codes_v1').select('code,campaign_id').in('code',list);if(error)throw error;if(data.length!==list.length)throw Error('Um ou mais códigos não foram encontrados.');if(new Set(data.map(c=>c.campaign_id)).size!==1)throw Error('Associa de cada vez os códigos de uma única campanha.');const response=await cl.rpc('artessencia_promo_manage_v1',{p_action:'transition',p_payload:{campaignId:data[0].campaign_id,codes:list,state:'delivered',originOrderId:order.id,customerId:order.clientId||null}});if(response.error)throw response.error;status.textContent=list.length+' raspadinha(s) associada(s) à encomenda de origem.';delivery.value='';});
 addButton('Ver raspadinhas associadas',async()=>{const {data,error}=await initCloudClient().from('ae_promo_codes_v1').select('code,state').eq('origin_order_id',order.id);if(error)throw error;status.textContent=data.length?data.map(c=>c.code+' · '+({generated:'Gerado',printed:'Impresso',delivered:'Entregue',reserved:'Reservado',used:'Utilizado',expired:'Expirado',void:'Anulado'}[c.state]||c.state)).join(' | '):'Ainda não há raspadinhas associadas.';});
 const layout=host.querySelector(':scope > .ae-order-detail-layout');
 const payment=layout&&[...layout.children].find(n=>['Entrega e pagamento','Pagamentos','Saldo após entrega','Conclusão'].includes(n.dataset.section));
 if(payment)payment.before(card);else if(layout)layout.append(card);else host.append(card);
};

})();
