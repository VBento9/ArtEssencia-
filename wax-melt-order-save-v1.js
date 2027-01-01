/* A edição altera apenas a encomenda. Não recria o cliente nem o recebimento. */
(function(root){
 'use strict';
 // A escolha não confirma a sincronização geral. Aceitar apenas nova distribuição
 // do mesmo pedido, na sessão da revisão e sem qualquer outra edição local.
 const reviewGate=new WeakMap();
 function otherData(order){
  // Uma única referência em memória por ligação, sem duplicar ficheiros no dispositivo.
  // Se o conteúdo divergir de outro separador, manter a receção adiada.
  const raw=localStorage.getItem(KEY);
  if(!raw||JSON.stringify(db)!==raw)return null;
  const stored=JSON.parse(raw);
  const target=stored.orders.find(o=>o.id===order.id&&o._rid===order._rid);
  delete target.thematicBoxes;
  // A ordem das chaves do pedido pode mudar na passagem pela coluna JSONB.
  stored.orders[stored.orders.indexOf(target)]=stableStringify(target);
  return JSON.stringify(stored);
 }
 function receiveReviewed(row){
  try{
   const proof=reviewGate.get(cloudClient),m=cloudMeta();
   if(!proof?.confirmed)return false;
   if(proof.lock!==lockRevisionV1||proof.user!==cloudUser||cloudUser?.id!==proof.owner||
      localOwnerV1(m)!==proof.owner||m.localChangedAt!==proof.at||m.baseRevision!==proof.revision||
      m.remoteRevision!==proof.revision||!m.dirty){
    reviewGate.delete(cloudClient);return false;
   }
   if(row.user_id!==proof.owner||row.id!==proof.rid||
      row.data._rid!==proof.rid||row.data.id!==proof.id||row.status!==row.data.status||
      m.conflict||cloudConflict||cloudBusy||cloudHydrating||cloudPushRunning||
      cloudApplying||cloudPushPending||orderWritesV1||hasRestorePendingV12645()||hasPendingProductEditsV19102()||
      localStorage.getItem(REL_DIRTY)!=='1'||localStorage.getItem(REL_ORDER_PENDING)!=='[]')return false;
   const o=dashboardUniqueOrderV1(proof.id),stamp=mergeRemoteRelationalRow.receivedWax?.get(o);
   if(!Number.isFinite(stamp)||!(Date.parse(row.updated_at)>stamp)||o._rid!==proof.rid||
      relOrderShadowMap()['rid:'+proof.rid]!==relOrderFingerprint(o)||otherData(o)!==proof.other||
      row.total!=null&&Number(row.total)!==Number(o.total))return false;
   const code=o.waxMeltProductCodeV1;
   waxOrderWithDosesV1(o,code,waxOrderBoxesV1(o),'check');
   const next=waxOrderWithDosesV1(o,code,waxOrderBoxesV1(row.data),'edit');
   return stableStringify({...row.data,thematicBoxes:o.thematicBoxes})===stableStringify(o)&&
     stableStringify(relClone(next))===stableStringify(row.data);
  }catch{return false}
 }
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
    // A impressão volta a passar nesta guarda na abertura, no fim da
    // preparação e antes da descarga. Não confundir outras filas com esta.
    let pending;
    const unreadable=()=>Error('Confirma a fila de encomendas antes de imprimir o cartão.');
    try{pending=JSON.parse(localStorage.getItem(REL_ORDER_PENDING)??'[]')}catch{throw unreadable()}
    if(!Array.isArray(pending)||pending.some(k=>typeof k!=='string'||!/^(rid|id):.+/.test(k)))throw unreadable();
    if(relIsOrderPending(order,new Set(pending)))
     throw Error('Há alterações desta encomenda por sincronizar. Confirma a sincronização antes de imprimir o cartão.');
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
   let single=false;
   try{
    const m=cloudMeta();
    single=!!order._rid&&!!order.waxMeltProductCodeV1&&m.verified&&!m.dirty&&!m.conflict&&m.baseRevision>0&&m.remoteRevision===m.baseRevision&&
     localOwnerV1(m)===owner&&!cloudPushPending&&!hasRestorePendingV12645()&&!hasPendingProductEditsV19102()&&
     localStorage.getItem(REL_DIRTY)!=='1'&&[null,'[]'].includes(localStorage.getItem(REL_ORDER_PENDING));
   }catch{}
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
   if(typeof cloudClient!=='undefined')reviewGate.delete(cloudClient);
   if(single)try{
    const m=cloudMeta(),other=otherData(order);
    if(other)reviewGate.set(cloudClient,{owner,lock,user:cloudUser,id:order.id,rid:order._rid,
     at:m.localChangedAt,revision:m.baseRevision,other});
   }catch{}
   try{scheduleRelationalSync();refreshOperationalViewsV1413('wax_melt_distribution')}
   catch{operationWarning('Distribuição guardada neste dispositivo. Verifica a sincronização antes de continuar.')}
   return true;
  }
  check();
  return Object.freeze({check,commit});
 }
 // Só a composição da mesma linha pode ser escolhida. Não conciliar dados financeiros
 // nem usar aqui o restauro global do dispositivo.
 async function review(order,open=()=>true){
  const guard=begin(order),client=cloudClient,user=cloudUser,owner=user.id;
  const code=order.waxMeltProductCodeV1,rid=order._rid,id=order.id;
  const keys=['rid:'+rid,'id:'+id];
  const changed=()=>{throw Error('A encomenda mudou. Volta a comparar as caixas antes de escolher.')};
  const signature=() => keys.map(k=>relOrderShadowMap()[k]||'').join('|');
  const base=signature(),revision=cloudMeta().baseRevision;
  if(!code||!rid||!base.replace('|','')||order.campaignPromo||!client)
   throw Error('Confirma primeiro a referência e a sincronização da encomenda.');
  function check(){
   guard.check();
   if(!open()||!navigator.onLine||!cloudStartupDone||client!==cloudClient||
      localOwnerV1(cloudMeta())!==owner||hasRestorePendingV12645()||!relIsOrderPending(order)||
      cloudMeta().baseRevision!==revision||base!==signature()||root.hasOrderDraftV2?.())changed();
  }
  const input=data=>stableStringify([data.stock,data.productionRuns,data.packaging,data.productRecipes,
   data.settings?.manualFragranceLibraryV1]);
  const stock=input(db);
  async function read(){
   check();
   const state=await fetchCloudRowAuthoritative(user);
   check();
   if(!state?.data||state.user_id&&state.user_id!==owner||!Number.isSafeInteger(revision)||revision<1||
      state.revision!==revision||stock!==input(state.data)||stock!==input(db))
    throw Error('O stock ou as fichas mudaram. Confirma os dados antes de escolher a distribuição.');
   const row=await bindOrderRidFromCloud(order,user,true);
   check();
   if(!row||row.user_id!==owner||row.id!==rid||!Number.isFinite(Date.parse(row.updated_at))||
      row.data?.id!==id||row.data._rid!==rid||row.status!==row.data.status||row.status!==order.status)
    throw Error('A referência ou o estado da encomenda mudou. A edição local continua pendente.');
   return relClone(row);
  }
  function validate(row){
   // Recriar as duas alternativas com a mesma encomenda e as mesmas reservas.
   // Assim, nem uma mudança de preço nem uma nota nova podem passar por uma troca de doses.
   const local=root.WaxMeltCard.validate(order),remote=root.WaxMeltCard.validate(row.data);
   waxOrderWithDosesV1(order,code,waxOrderBoxesV1(order),'check');
   const next=waxOrderWithDosesV1(order,code,waxOrderBoxesV1(row.data),'edit');
   if(stableStringify(relClone(next))!==stableStringify(row.data))
    throw Error('Há diferenças fora da distribuição das caixas. Revê os restantes dados da encomenda.');
   return {local:local.groups,remote:remote.groups};
  }
  const reviewed=await read(),views=validate(reviewed);
  const same=stableStringify(reviewed.data)===stableStringify(relClone(order));
  let used=false;
  async function choose(choice){
   if(used||!['local','remote'].includes(choice))throw Error('Escolhe uma versão para continuar.');
   used=true;
   const current=await read();
   if(stableStringify(current)!==stableStringify(reviewed))changed();
   validate(current);
   let confirmed=current;
   if(choice==='local'&&!same){
    // Mudar as reservas exige conferir também as outras encomendas ativas.
    // A ordem da primeira dose de cada aroma pode mudar sem alterar as reservas.
    const allocation=o=>{
     const list=o.items.find(i=>i.code===code).fragranceSelectionV1;
     return stableStringify([o.box,o.boxes,list.map(s=>stableStringify(s)).sort()]);
    };
    if(allocation(order)!==allocation(current.data)){
     const rows=await relFetchAll(REL_TABLES.orders,'id,user_id,status,data');
     check();
     requireDistinctOrderRowsV1(rows);
     const held=list=>list.filter(o=>o.id!==id&&['Confirmada','Em produção','Produção'].includes(o.status))
      .map(o=>stableStringify(relClone(o))).sort();
     const orders=rows.map(r=>{
      if(!r.data?.id||r.data.status!==r.status||r.data._rid&&r.data._rid!==r.id)changed();
      return {...r.data,_rid:r.id};
     });
     if(stableStringify(held(orders))!==stableStringify(held(db.orders)))changed();
    }
    check();
    const row={id:rid,user_id:owner,data:relClone(order),updated_at:new Date().toISOString()};
    const result=await writeWaxOrderV1(row,current,reviewed);
    check();
    if(result.error)throw Error('A gravação ainda não foi confirmada. Volta a comparar as caixas.');
    // Uma resposta tardia não confirma uma terceira edição.
    confirmed=await read();
    if(stableStringify(confirmed.data)!==stableStringify(row.data))changed();
   }
   check();
   // Preservar todas as outras pendências. Uma falha de armazenamento nunca
   // pode transformar uma edição antiga numa autorização para a reenviar.
   const next=confirmed.data;
   const pending=JSON.parse(localStorage.getItem(REL_ORDER_PENDING)||'null');
   const shadow=JSON.parse(localStorage.getItem(REL_ORDER_SHADOW)||'null');
   if(!Array.isArray(pending)||pending.some(k=>typeof k!=='string')||
      !shadow||typeof shadow!=='object'||Array.isArray(shadow))changed();
   const fp=relOrderFingerprint(next);
   for(const k of keys)shadow[k]=fp;
   const undo=[];
   function write(key,fn){
    const prior=localStorage.getItem(key);
    fn();
    undo.push([key,prior,localStorage.getItem(key)]);
   }
   try{
    const previous=storedOrderV1(order,JSON.parse(localStorage.getItem(KEY)));
    write(KEY,()=>persistOrderConfirmationV1(order,next,JSON.stringify(previous)));
    write(REL_ORDER_SHADOW,()=>localStorage.setItem(REL_ORDER_SHADOW,JSON.stringify(shadow)));
    write(REL_ORDER_PENDING,()=>relSaveOrderPending(new Set(pending.filter(k=>!keys.includes(k))),true));
   }catch(error){
    for(const [key,prior,written] of undo.reverse()){
     if(localStorage.getItem(key)===written)localStorage.setItem(key,prior);
    }
    throw error;
   }
   db.orders[db.orders.indexOf(order)]=next;
   (mergeRemoteRelationalRow.receivedWax??=new WeakMap()).set(next,Date.parse(confirmed.updated_at));
   if(sendFailureV1===waxOrderConflictV1(order).message)sendFailureV1='';
   const proof=reviewGate.get(client);
   if(proof&&proof.id===id&&proof.rid===rid&&proof.user===user&&proof.revision===revision&&
      pending.every(k=>keys.includes(k)))
    proof.confirmed=true;
   // O estado geral, os outros clientes e a Caixa pertencem ao ciclo de sincronização habitual.
   return true;
  }
  return Object.freeze({...views,same,choose});
 }
 // A receção forçada não deve começar por aplicar o estado operacional
 // para só depois descobrir que uma distribuição está em conflito.
 function hasPending(){
  const pending=relOrderPendingSet();
  return pending.size>0&&db.orders.some(o=>o.waxMeltProductCodeV1&&relIsOrderPending(o,pending));
 }
 async function beforeReplace(){
  const user=cloudUser,client=cloudClient;
  try{
   if(!user?.id||!client||!navigator.onLine||localAccountMismatchV1(user)||productionBlockedV1926()||
      hasRestorePendingV12645()||cloudBusy||cloudPushRunning||cloudHydrating||orderWritesV1)
    throw Error('Confirma a sessão, a ligação e as operações pendentes antes de receber as encomendas.');
   const pending=relOrderPendingSet();
   for(const order of db.orders.filter(o=>o.waxMeltProductCodeV1&&relIsOrderPending(o,pending))){
    checkWaxLocalOrdersV1();
    const before=stableStringify(order);
    const remote=await bindOrderRidFromCloud(order,user,true);
    if(client!==cloudClient||localAccountMismatchV1(user)||!db.orders.includes(order)||before!==stableStringify(order)||
       remote&&(remote.user_id!==user.id||!remote.data||remote.status!==remote.data.status))throw waxOrderConflictV1(order);
    checkWaxLocalOrdersV1();
    checkWaxOrderBaseV1(order,remote?.data);
   }
   return true;
  }catch(error){
   if(user?.id===cloudUser?.id){
    if(error.code==='WAX_ORDER_CONFLICT')sendFailureV1=error.message;
    toast(error.message||'Confirma primeiro as encomendas com caixas pendentes.');
    renderCloudUI();
   }
   return false;
  }
 }
 function checkStoredBoxes(shared){
  const stored=shared?.orders?.filter(o=>o.waxMeltProductCodeV1);
  if(!stored?.length)return;
  const byId=new Map(db.orders.map(o=>[o.id,o]));
  for(const copy of stored){
   const current=byId.get(copy.id);
   if(current&&current._rid===copy._rid&&stableStringify(current.thematicBoxes)!==stableStringify(copy.thematicBoxes))
    throw Object.assign(Error('As caixas da encomenda '+copy.id+' mudaram noutro separador. Atualiza a ficha antes de guardar.'),{productTabConflict:true});
  }
 }
 root.WaxMeltOrderSave=Object.freeze({begin,review,hasPending,beforeReplace,checkStoredBoxes,receiveReviewed});
})(window);
