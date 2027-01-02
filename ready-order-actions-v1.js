/* A Cloud confirma cada operação antes de mudar a ficha ou a Caixa local. */
(()=>{
 'use strict';
 let busy=false;
 const clean=()=>unlocked&&cloudUser?.id&&cloudClient&&navigator.onLine!==false&&!localAccountMismatchV1()&&
  !cloudHydrating&&!cloudBusy&&!cloudApplying&&!cloudForegroundRunningV19231&&
  !cloudValidationFailureV19131&&!orderWritesV1&&!productSyncBusyV19104&&!productionBlockedV1926()&&
  !operationalLocalPendingV1949()&&!relOrderPendingSet().size&&cloudMeta().verified===true&&!aeStockReadPendingV1();
 // A confirmação exige que o histórico recebido e o livro local estejam de acordo.
 const reserved=p=>typeof p?.id==='string'&&p.id.startsWith('PAY-')&&p.id.endsWith('-RES');
 function receiptsMatch(order,found,cash){
  const remote=order.paymentHistory??[],local=found.paymentHistory??[];
  if(!Array.isArray(remote)||!Array.isArray(local))return false;
  const expected=remote.filter(reserved),actual=local.filter(reserved);
  if(!expected.length&&!actual.length)return true;
  const api=window.aeDailyCashV1;
  if(!api||!Array.isArray(cash)||expected.length!==actual.length)return false;
  const receiptDay=p=>p.localDate!=null
   ? (typeof p.localDate==='string'&&p.localDate.length===10?api.dayOf(p.localDate):'')
   : (typeof p.date==='string'&&/(?:Z|[+-]\d{2}:?\d{2})$/.test(p.date)?api.dayOf(p.date):'');
  const byId=new Map(actual.map(p=>[p.id,p]));
  const movements=new Map(),ids=new Map();
  for(const entry of cash){
   const id=typeof entry?.id==='string'?entry.id.trim():'';
   if(id)ids.set(id,(ids.get(id)||0)+1);
   const paymentId=typeof entry?.paymentId==='string'?entry.paymentId.trim():'';
   if(!byId.has(paymentId))continue;
   if(entry.paymentId!==paymentId||movements.has(paymentId))return false;
   movements.set(paymentId,entry);
  }
  for(const p of expected){
   const q=byId.get(p.id);
   if(!q||!['payment','correction'].includes(p.type)||p.type!==q.type||
     !Number.isFinite(p.amount)||!Number.isFinite(q.amount)||p.amount!==q.amount||!p.amount||
     (p.type==='payment'&&p.amount<0))return false;
   byId.delete(p.id);
   const m=movements.get(p.id);
   if(m?.id!=='CASH-'+p.id||ids.get(m.id)!==1)return false;
   const value=api.money(Math.abs(p.amount)),method=api.methodOf(p),day=receiptDay(p);
   if(!value||!method||!day||m.orderId!==order.id||api.money(m.value)!==value||api.money(Number(m.value))!==value||
     m.type!==(p.amount<0?'Saída':'Entrada')||m.source!==(p.type==='correction'?'order_payment_correction':'order_payment')||
     api.dayOf(m.date)!==day||receiptDay(q)!==day||api.methodOf(m)!==method||api.methodOf(q)!==method)return false;
  }
  return !byId.size;
 }
 window.refreshReadyOrdersV1=async result=>{
  const owner=cloudUser?.id,c=cloudClient,order=result?.order;
  if(!order?._rid||!owner||!clean())return false;
  if(!Array.isArray(order.paymentHistory??[]))return false;
  let confirmed=!(order.paymentHistory||[]).some(reserved);
  const verifyReservationCash=confirmed?null:cash=>{
   confirmed=receiptsMatch(order,order,cash);
   return confirmed;
  };
  if(!await cloudPullNow(false,{verifyStock:true,verifyReservationCash})||!confirmed||
     !unlocked||cloudUser?.id!==owner||c!==cloudClient)return false;
  const found=db.orders.find(x=>x._rid===order._rid);
  if(!found||found.id!==order.id||found.status!==order.status||Number(found.paid)!==Number(order.paid))return false;
  if(!receiptsMatch(order,found,db.cash))return false;
  if(order.readyIssueV1&&!db.productionRuns.some(r=>r.readyIssueV1===order.readyIssueV1))return false;
  renderOrders();
  return true;
 };
 window.readyOrderActionV1=async(o,action,amount=0,method=o.payment)=>{
  if(busy)return false;
  if(!clean()||!o._rid||!o.items.some(i=>i.fulfillment==='ready')){
   toast('Aguarda a sincronização e confirma a disponibilidade antes de continuar.');return false;
  }
  if(action==='cancel'&&!confirm('Cancelar '+o.id+' e libertar as peças reservadas?'+
    (o.paid>0?' O recebimento mantém-se na Caixa. Regista a devolução apenas quando devolveres o valor.':'')+
    (isOrderProduced(o.id)?' Os materiais consumidos na produção não serão repostos.':'')))return false;
  const owner=cloudUser.id,c=cloudClient;
  busy=true;
  const key='ae.ready.action.v1.'+owner+'.'+o._rid;
  const args={p_order_id:o._rid,p_action:action,p_amount:Math.round(amount*100)/100,
   p_method:method,p_expected_paid:Number(o.paid||0),p_expected_status:o.status};
  try{
   const {data:session,error:sessionError}=await c.auth.getUser();
   if(sessionError||session.user?.id!==owner||cloudUser?.id!==owner||c!==cloudClient||!clean())throw Error('SESSION');
   // A igualdade de estado e saldo protege também contra uma segunda aba.
   const before=JSON.parse(localStorage.getItem(key)||'null');
   if(before&&before.p_expected_paid===args.p_expected_paid&&before.p_expected_status===args.p_expected_status){
    if(before.p_action!==action||before.p_amount!==args.p_amount||before.p_method!==method){
     toast('Há uma operação por verificar. Atualiza a disponibilidade e revê o saldo antes de continuar.');return false;
    }
    args.p_token=before.p_token;
   }else args.p_token=crypto.randomUUID();
   localStorage.setItem(key,JSON.stringify(args));
   const {data,error}=await c.rpc('artessencia_ready_action_v1',args);
   if(cloudUser?.id!==owner||c!==cloudClient||!unlocked)return false;
   if(error){
    if(error.code==='P0001')localStorage.removeItem(key);
    throw error;
   }
   if(data?.order?._rid!==o._rid||!data.order.readyActionsV1?.[args.p_token])throw Error('RECEIPT');
   localStorage.removeItem(key);
   if(!await window.refreshReadyOrdersV1(data)){
    toast('Operação guardada na Cloud. Atualiza a disponibilidade antes de continuar.');return false;
   }
   if(orderDialog.open&&orderDialog.aeOrderEditor?.order?.id===o.id){
    const value=document.getElementById('detailNewPaid');
    if(value&&action==='pay')value.value='';
    showOrder(o.id);
   }
   toast(({cancel:'Reserva libertada.',collect:'Levantamento registado.',pack:'Peças prontas para levantamento.',
           pay:'Recebimento registado uma vez.',correct:'Correção registada na Caixa.'})[action]);
   return true;
  }catch(e){
   if(unlocked&&owner===cloudUser?.id)toast(({READY_PRODUCTION_REQUIRED:'Conclui primeiro os artigos por fabricar.',
    READY_PAYMENT_INVALID:'Revê o saldo e o meio de pagamento.',READY_ORDER_CHANGED:'A encomenda mudou. Atualiza a disponibilidade.',
    READY_STOCK_UNAVAILABLE:'O stock mudou. Confirma a disponibilidade.'})[e.message]||
    'Não foi possível verificar a operação. Atualiza a disponibilidade e consulta a encomenda antes de repetir.');
   return false;
  }finally{busy=false}
 };
})();
