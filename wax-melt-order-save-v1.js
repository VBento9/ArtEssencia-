/* A edição altera apenas a encomenda. Não recria o cliente nem o recebimento. */
(function(root){
 'use strict';
 function begin(order,readOnly=false){
  const editor=orderDialog.aeOrderEditor,owner=cloudUser?.id,lock=lockRevisionV1;
  // O JSON relacional pode devolver as mesmas chaves noutra ordem.
  const content=value=>value===undefined?'':stableStringify(JSON.parse(JSON.stringify(value)));
  const before=content(order);
  let committed=false,storedBefore;
  function check(){
   if(committed||!owner||cloudUser?.id!==owner||lockRevisionV1!==lock||!orderEditorAvailableV2()||
      localAccountMismatchV1()||!editor||editor!==orderDialog.aeOrderEditor||!orderDialog.open||
      !order?.id||editor.order!==order||!editor.valid(order.id))
    throw Error('A sessão ou a ficha mudou. Reabre a encomenda.');
   if(cloudApplying||orderWritesV1||cloudHydrating||cloudPushRunning||cloudBusy||cloudConflict||cloudMeta().conflict||
      productionBlockedV1926())
    throw Error('Confirma primeiro a sincronização ou a operação pendente.');
   const shared=JSON.parse(localStorage.getItem(KEY)||'null');
   const stored=storedOrderV1(order,shared);
   if(dashboardUniqueOrderV1(order.id)!==order||content(order)!==before||content(stored)!==before)
    throw Error('A encomenda mudou. Reabre a ficha antes de continuar.');
   storedBefore=JSON.stringify(stored);
   if(order.voidedAt||order.promoReconciliationPending||['online_store','direct_sale'].includes(order.source))
    throw Error('Confirma a origem e o estado da encomenda.');
   if(readOnly){
    // Usar a distribuição guardada mesmo depois de consumir materiais ou alterar a receita.
    if(!order.waxMeltProductCodeV1||!['Pedido','Confirmada','Confirmado','Em produção','Produção','Pronta','Entregue'].includes(order.status))
     throw Error('Esta encomenda não permite imprimir o cartão.');
    root.WaxMeltCard.validate(order);
   }else{
    if(orderDraftV2().length)throw Error('Guarda ou cancela a edição da encomenda antes de distribuir as doses.');
    if(order.productionStartedAt||order.deliveredAt||order.readyAt||isOrderProduced(order.id)||
       order.statusHistory?.some(s=>['Em produção','Produção'].includes(s?.to))||
       !['Pedido','Confirmada'].includes(order.status)||order.catalogExtrasV1||
       order.items?.some(i=>i.fulfillment==='ready')||
       (!order.waxMeltProductCodeV1&&(order.status!=='Pedido'||order.box||order.boxes||order.thematicBoxes?.length)))
     throw Error('O estado da encomenda não permite editar a distribuição.');
    // O cálculo usa db. Nunca o aplicar a compromissos ou fichas mais recentes de outro separador.
    for(const key of ['orders','productionRuns','stock','products','productRecipes','packaging']){
     if(content(shared[key])!==content(db[key]))
      throw Error('As encomendas, as fichas ou o stock mudaram. Atualiza os dados antes de continuar.');
    }
    if(content(shared.settings?.manualFragranceLibraryV1)!==content(db.settings?.manualFragranceLibraryV1))
     throw Error('As fragrâncias mudaram. Atualiza os dados antes de continuar.');
   }
   return true;
  }
  function commit(next){
   if(readOnly)throw Error('A impressão não permite alterar a encomenda.');
   check();
   const revised=waxOrderWithDosesV1(order,next.waxMeltProductCodeV1,waxOrderBoxesV1(next),'edit');
   if(stableStringify(revised)!==stableStringify(next))
    throw Error('A distribuição mudou. Confere as doses e a encomenda antes de guardar.');
   if(stableStringify(revised)===stableStringify(order)){committed=true;return true}

   // A cópia da encomenda é a última escrita. Repor apenas os marcadores desta tentativa.
   const undo=[];
   function prepare(key,write){
    const prior=localStorage.getItem(key);
    write();
    undo.push([key,prior,localStorage.getItem(key)]);
   }
   try{
    const pending=localStorage.getItem(REL_ORDER_PENDING);
    if(pending!==null&&!Array.isArray(JSON.parse(pending)))throw Error('Confirma a fila de encomendas antes de guardar.');
    prepare(REL_ORDER_PENDING,()=>relMarkOrderPending(order,true));
    prepare(REL_DIRTY,()=>localStorage.setItem(REL_DIRTY,'1'));
    if(localAccountMismatchV1())throw Error('A conta mudou. Reabre a encomenda.');
    const meta={...cloudMeta(),pendingOwnerV1:owner,dirty:true,verified:false,productOnlyV19107:false,localChangedAt:new Date().toISOString()};
    prepare(CLOUD_META,()=>localStorage.setItem(CLOUD_META,JSON.stringify(meta)));
    check();
    persistOrderConfirmationV1(order,revised,storedBefore);
   }catch(error){
    let restored=true;
    for(const [key,prior,written] of undo.reverse()){
     try{
      if(localStorage.getItem(key)!==written)continue;
      if(prior===null)localStorage.removeItem(key);else localStorage.setItem(key,prior);
     }catch{restored=false}
    }
    if(!restored)throw Error('A alteração não ficou gravada. Confirma a fila de sincronização antes de repetir.');
    throw error;
   }
   committed=true;
   Object.assign(order,revised);
   try{scheduleRelationalSync();refreshOperationalViewsV1413('wax_melt_distribution')}
   catch{operationWarning('Distribuição guardada neste dispositivo. Verifica a sincronização antes de continuar.')}
   return true;
  }
  check();
  return Object.freeze({check,commit});
 }
 root.WaxMeltOrderSave=Object.freeze({begin});
})(window);
