'use strict';
// Estes valores pertencem apenas à simulação em memória.
const el=id=>document.getElementById(id);
const product={code:'WM-ENSAIO',name:'Wax melt de ensaio',productionType:'wax_melt'},box='Caixa de ensaio';
const recipe=[{item:'Cera',qty:7,unit:'g'},{item:'Fragrância',qty:.5,unit:'ml'},{item:'Invólucro individual',qty:1,unit:'un'}];
const library=['Coco','Framboesa e Baunilha','Caramelo, Framboesa e Baunilha','Coco e Cítricos','Peónia Exótica']
 .map((name,i)=>FragranceLedger.apply({id:'aroma-'+i,name,movements:[],catalogMinimumUnitsV1:0},
  {id:'ensaio-'+i,date:'2090-01-01',type:'refill',quantity:'20'}));
const db={orders:[],productionRuns:[],products:[product],productRecipes:{[product.code]:recipe},settings:{pricingHourlyRate:9},
 stock:[{name:'Cera',unit:'g',qty:350,unitCost:.01},{name:'Fragrância',unit:'ml',qty:100,unitCost:.15},
 {name:'Invólucro individual',unit:'un',qty:50,unitCost:.08},{name:box,unit:'un',qty:2,unitCost:.45}],
 packaging:[{name:box,cost:.45,capacity:10},{name:'Caixa pequena',cost:.32,capacity:6}]};
const money=v=>v.toLocaleString('pt-PT',{style:'currency',currency:'EUR'}),num=v=>v.toLocaleString('pt-PT',{maximumFractionDigits:2});
const memory=new Map(),KEY='ensaio',CLOUD_META='estado',REL_ORDER_PENDING='pendentes',REL_DIRTY='alterada';
const demoMemory={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const cloudUser={id:'ensaio'},cloudMeta=()=>parseLocal(CLOUD_META)||{baseRevision:1},upsertClientFromOrder=()=>'FICTICIO';
db.settings.manualFragranceLibraryV1=library;
db.clients=[];db.cash=[];
const extra={code:'EXTRA-01',name:'Artigo de ensaio',qty:1,price:3,cost:1};
db.products.push({...extra,manufactured:false});
function node(tag,text,cls=''){
 const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
db.stock.push({name:'Caixa pequena',unit:'un',qty:2,unitCost:.32});
// As duas vistas usam o editor da aplicação. Conta e fila simuladas apenas nesta página.
const cloudApplying=false,cloudHydrating=false,cloudPushRunning=false,cloudBusy=false,cloudConflict=false;
const manualOrderSessionV1=1,lockRevisionV1=1,savingManualOrderV19244=false,orderWritesV1=0;
const orderDialog={open:false},orderDraftV2=()=>[],orderEditorAvailableV2=()=>true;
const productionBlockedV1926=()=>false,isOrderProduced=()=>false;
const dashboardUniqueOrderV1=id=>db.orders.find(o=>o.id===id);
const refreshOperationalViewsV1413=()=>{},renderPicker=()=>{},renderCloudUI=()=>{};
// A segunda cópia é fictícia. A fila, a comparação e a escolha usam o código de Encomendas.
const REL_ORDER_SHADOW='versoes',REL_TABLES={orders:'outra-copia'};
const cloudStartupDone=true,hasRestorePendingV12645=()=>false,mergeRemoteRelationalRow={};
let sendFailureV1='';
const state={user_id:cloudUser.id,revision:1,data:relClone(db)};
const fetchCloudRowAuthoritative=()=>relClone(state);
const relFetchAll=()=>[relClone(memory.get(REL_TABLES.orders))];
function demoRow(order){
 return {user_id:cloudUser.id,id:order._rid,status:order.status,data:relClone(order),updated_at:new Date().toISOString()};
}
function scheduleRelationalSync(){
 const order=db.orders[0];
 memory.set(REL_TABLES.orders,demoRow(order));
 relShadowRememberOrder(order);relClearOrderPending(order);
}
// Transporte de uma única encomenda. Uma escrita exige que todos os filtros coincidam.
const cloudClient={online:true,from(table){
 if(table!==REL_TABLES.orders)throw Error('Apenas a encomenda de ensaio está disponível.');
 const filters=new Map();
 let patch;
 function run(){
  const row=memory.get(table);
  for(const [key,value] of filters)if((key==='data->>id'?row.data.id:row[key])!==value)return {data:[]};
  if(patch)memory.set(table,{...row,...relClone(patch)});
  return {data:relFetchAll()};
 }
 return {
  eq(key,value){filters.set(key,value);return this},
  or(){return this},limit:run,
  update(value){patch=value;return this},
  select(){return patch?run():this}
 };
}};
const productUsableV1803=p=>p.active!==false,productProductionTypeV130=p=>p.productionType;
const initial=[[2,1,1,1,0],[1,1,0,1,2]].map(row=>({box,capacity:10,
 doses:row.map((qty,i)=>({id:library[i].id,qty})).filter(d=>d.qty)}));
const baseCost=recipe.reduce((s,r)=>s+stockByName(r.item).unitCost*r.qty,0);
const tech=qty=>({mode:'joint',materialsCost:baseCost*qty,productionMinutes:qty,packagingMinutes:.4*qty,energyCost:.02*qty,otherCost:.04*qty});
const unitCost=techCostV2([],tech(1)).total;
const cart=[{...extra},WaxMeltBoxes.cartLine({...product,qty:10,price:1.2,cost:unitCost},
 {orderId:'ENSAIO-01',product,library,recipe,boxes:initial,totalDoses:10,state:db})];
let record=null,plan=null;
const simulate=node('button','Simular conflito');
simulate.type='button';simulate.id='simulate-conflict';simulate.hidden=true;
el('reload').after(simulate);
el('state').append(' A Cloud simulada existe apenas na memória desta página.');
function toast(message){
 el('notice').className='';el('notice').textContent=message;
}
function operationWarning(message){
 toast(message);el('notice').className='warning';
}
function draft(){
 const line=cart[1],boxes=line.waxMeltDraftV1?.boxes;
 if(!boxes?.length)throw Error('Escolhe «Distribuir por caixas» para voltar a associar as doses.');
 if(!el('price').validity.valid||!Number.isFinite(el('price').valueAsNumber))throw Error('Revê o preço por dose.');
 line.price=el('price').valueAsNumber;
 const amount=Math.round((line.qty*line.price+extra.price)*100)/100;
 const items=[cart[0],FragranceLedger.lineSelection(line,FragranceLedger.recipeFragrance(recipe,db.stock),library)];
 return waxOrderWithDosesV1({id:'ENSAIO-01',status:'Pedido',client:'Cliente fictício',delivery:'2090-02-01',
  paid:0,paymentHistory:[],notes:'Demonstração',items,subtotal:amount,total:amount},product.code,boxes,'create');
}
function costs(o){
 const estimated=o.thematicBoxes.reduce((s,b)=>s+aeBoxCostSnapshotV4([],tech(b.unidades[0].qty),b.box,0,0).total,0);
 const calc=calcOrder(o),price=o.items[1].price*o.items[1].qty;
 if(Math.abs(calc.cost-estimated-extra.cost)>1e-6||Math.abs(calc.total-o.total)>1e-6)
  throw Error('A encomenda e a simulação de custos divergem.');
 const needs=productionOrderNeedsV12632(o);
 const lines=Object.entries(needs).map(([key,v])=>key+' · '+num(v)+' '+stockByName(key).unit);
 const target=el('margin').valueAsNumber;
 el('breakdown').append(node('p',lines.join(' · ')),
  node('p','Custo estimado dos melts com caixas · '+money(estimated)+' / Margem simulada · '+num(aeActualMarginV1(estimated,price))+' %'));
 if(el('margin').validity.valid&&Number.isFinite(target))el('breakdown').append(node('p','Preço para a margem indicada · '+money(aeSuggestedPriceV1(estimated,target))));
 el('breakdown').append(node('p','Por dose, o ensaio considera 7 g de cera, 0,5 ml de fragrância, um invólucro, mão de obra, energia e outros custos. A embalagem é contabilizada uma vez por caixa.','note'));
}
function renderCart(){
 plan=null;toast('');
 const saved=!!record,cancelled=record?.status==='Cancelado';
 el('ref').textContent=saved?record.id:'Carrinho';
 el('stage').textContent=record?.status||'Por guardar';
 el('heading').textContent=saved?'Encomenda de ensaio':'Artigos do pedido';
 el('keep').hidden=saved;el('reload').hidden=!saved;
 el('reserve').hidden=record?.status!=='Pedido';el('cancel').hidden=!saved||cancelled;
 const pending=relIsOrderPending(record);
 simulate.hidden=cancelled||record?.boxes!==2||pending;
 el('reserve').disabled=el('cancel').disabled=pending;
 el('price').disabled=saved;el('render').hidden=saved;
 for(const id of ['boxes','items','actions','breakdown','summary'])el(id).replaceChildren();
 el('actions').hidden=true;
 const items=record?.items||cart;
 for(const item of items.slice().reverse()){
  const entry=node('div',''),name=node('strong',item.name);
  entry.append(name,node('p',item.qty+' × '+money(item.price)+' · '+money(item.qty*item.price)));
  if(!saved)WaxMeltOrderUI.mountCart(entry,item);
  el('items').append(entry);
 }
 if(saved)WaxMeltOrderUI.mountOrder(el('actions'),record,false);
 if(pending){
  const edit=el('actions').querySelector('[data-wax-edit]');
  if(edit)edit.disabled=true;
  toast('Conflito fictício. Escolhe «Comparar caixas» para decidir que distribuição manter.');
 }
 el('keep').disabled=el('render').disabled=true;
 try{
  const order=record||draft();
  costs(order);
  const held=productionCommittedNeedsV136(),ml=[...FragranceLedger.fragranceCommitments(db,db.orders).values()].reduce((a,b)=>a+b,0)/1000;
  el('summary').append(node('strong','Total · '+money(calcOrder(order).total)));
  if(saved)el('summary').append(node('p','Reservas de ensaio · '+(held[order.box]||0)+' caixa(s) · '+num(held.Cera||0)+' g de cera · '+num(ml)+' ml de fragrância'));
  order.thematicBoxes.forEach((b,i)=>{
   const article=node('article'),title=node('div',null,'line');
   title.append(node('h2','Caixa '+(i+1)),node('span',b.unidades[0].qty+' de '+b.capacity+' doses','pill'));
   article.append(title,node('small',b.box));
   for(const f of b.waxMeltDosesV1){
    const row=node('div',null,'row');row.append(node('span',f.name),node('b',f.qty+(f.qty===1?' dose':' doses')));article.append(row);
   }
   el('boxes').append(article);
  });
  plan=order;el('keep').disabled=el('render').disabled=cancelled;
 }catch(error){operationWarning(error.message)}
}
function showOrder(id){
 db.orders=JSON.parse(demoMemory.getItem(KEY)).orders;
 record=dashboardUniqueOrderV1(id);
 if(!record||db.orders.length!==1)throw Error('Encomenda de ensaio indisponível.');
 orderDialog.open=true;orderDialog.aeOrderEditor={order:record,valid:key=>key===id};
 renderCart();
}
function action(id,fn){
 el(id).onclick=async()=>{try{await fn()}catch(error){operationWarning(error.message)}};
}
function replaceRecord(next,message){
 persistOrderConfirmationV1(record,next,JSON.stringify(record));showOrder(next.id);scheduleRelationalSync();toast(message);
}
action('keep',()=>{
 if(record||!plan)return;
 const order=draft();
 order._rid='00000000-0000-4000-8000-000000000001';
 if(!persistManualOrderV1(order))throw Error('Falha ao guardar o pedido de ensaio.');
 scheduleRelationalSync();
 showOrder(order.id);toast('Pedido guardado no ensaio. Ainda não há reservas.');
});
action('reload',()=>{showOrder(record.id);if(!relIsOrderPending(record))toast('Pedido reaberto com a distribuição guardada.')});
action('simulate-conflict',()=>{
 if(simulate.hidden)return;
 const other=waxOrderWithDosesV1(record,product.code,waxOrderBoxesV1(record).reverse(),'edit');
 if(stableStringify(other.thematicBoxes)===stableStringify(record.thematicBoxes))
  throw Error('Para simular um conflito, usa duas caixas com distribuições diferentes.');
 memory.set(REL_TABLES.orders,demoRow(other));
 relMarkOrderPending(record,true);
 showOrder(record.id);
 el('actions').querySelector('[data-wax-compare]').focus();
});
action('reserve',()=>{
 if(record?.status!=='Pedido')return;
 const next=waxOrderWithDosesV1(record,product.code,waxOrderBoxesV1(record),'check');
 next.status='Confirmada';captureOrderTechnicalSnapshotV1757(next);
 replaceRecord(next,'Reservas calculadas em memória. O stock físico mantém-se.');
});
action('render',()=>{
 const snapshot=plan;
 return WaxMeltOrderUI.card(snapshot,()=>{if(!snapshot||plan!==snapshot||record)throw Error('Revê o pedido antes de gerar o cartão.')});
});
action('cancel',()=>{
 if(!record||record.status==='Cancelado')return;
 replaceRecord({...record,status:'Cancelado',voidedAt:new Date().toISOString()},'Pedido anulado. As reservas do ensaio foram libertadas.');
});
el('price').oninput=()=>{if(!record&&el('price').validity.valid)cart[1].price=el('price').valueAsNumber;renderCart()};
el('margin').oninput=renderCart;
el('restart').onclick=()=>location.reload();
renderCart();
