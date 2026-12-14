/* Produtos acabados: apenas sessões explícitas de stock, nunca inferidas de encomendas antigas. */
(function(){
 'use strict';
 function inventory(runs,orders){
  const result=new Map();
  for(const r of runs||[])if(r.kind==='ready_stock')for(const p of r.products||[]){
   if(!p.code||!Number.isSafeInteger(p.qty)||p.qty<=0)continue;
   const prev=result.get(p.code)||{made:0,sold:0,available:0};
   if(['loss','damage','correct_down'].includes(r.mode))prev.adjusted=(prev.adjusted||0)-p.qty;
   else if(r.mode==='correct_up')prev.adjusted=(prev.adjusted||0)+p.qty;
   else prev.made+=p.qty;
   result.set(p.code,prev);
  }
  for(const o of orders||[])if(o.source==='direct_sale'&&(!o.voidedAt||o.readyRestocked!==true))for(const l of o.items||[]){
   if(!l.readyStockTracked||!result.has(l.code)||!Number.isSafeInteger(l.qty)||l.qty<=0)continue;
   const balances=result.get(l.code);
   if(o.voidedAt)balances.damagedReturns=(balances.damagedReturns||0)+l.qty;
   else balances.sold+=l.qty;
  }
  for(const x of result.values())x.available=x.made+(x.adjusted||0)-x.sold-(x.damagedReturns||0);
  return result;
 }
 // FIFO is a valuation view only. Unknown legacy costs are never inferred from today's recipe.
 function knownCost(v){return typeof v==='number'&&Number.isFinite(v)&&v>=0;}
 function productionCostSnapshot(mode,qty,materials,unitCosts,breakdown){
  if(mode!=='consume'||!Number.isSafeInteger(qty)||qty<1||!breakdown)return null;
  const entries=Object.entries(materials||{});
  if(!entries.length||entries.some(([name,n])=>!Number.isFinite(n)||n<=0||!knownCost(unitCosts?.[name])))return null;
  const extra=[breakdown.waste,breakdown.labor,breakdown.editionLabor,breakdown.energy,breakdown.fixed,breakdown.other];
  if(extra.some(v=>!knownCost(v)))return null;
  const materialUnit=entries.reduce((s,[name,n])=>s+n*unitCosts[name],0)/qty;
  const total=materialUnit+extra.reduce((s,n)=>s+n,0);
  if(!knownCost(total))return null;
  return {version:1,method:'production_snapshot',materials:materialUnit,waste:extra[0],labor:extra[1]+extra[2],energy:extra[3],fixed:extra[4],other:extra[5],unitCost:total,estimated:true};
 }
 function fifoValuation(runs,orders,code){
  const events=[],lots=[];let uncertain=false,sequence=0;
  function event(stamp,kind,qty,unitCost,id,snapshot=null){
   const t=Date.parse(stamp||'');
   if(!Number.isFinite(t)||!String(stamp).includes('T')){uncertain=true;return;}
   events.push({t,kind,qty,unitCost,id,snapshot,sequence:sequence++});
  }
  for(const r of runs||[])if(r.kind==='ready_stock')for(const p of r.products||[]){
   if(p.code!==code||!Number.isSafeInteger(p.qty)||p.qty<=0)continue;
   if(['loss','damage','correct_down'].includes(r.mode))event(r.createdAt,'out',p.qty,null,r.id);
   else{const snap=r.readyCostSnapshotV20261202;const value=r.mode==='consume'&&snap?.version===1&&knownCost(snap.unitCost)?snap.unitCost:null;event(r.createdAt,'in',p.qty,value,r.id,value===null?null:snap);}
  }
  for(const o of orders||[])if(o.source==='direct_sale')for(const l of o.items||[]){
   if(l.code!==code||!l.readyStockTracked||!Number.isSafeInteger(l.qty)||l.qty<=0)continue;
   event(o.deliveredAt,'out',l.qty,null,o.id);
   // Restocked returns without explicit lot attribution are kept as unvalued units.
   if(o.voidedAt&&o.readyRestocked===true)event(o.voidedAt,'in',l.qty,null,o.id);
  }
  events.sort((a,b)=>a.t-b.t||a.sequence-b.sequence);
  for(let i=1;i<events.length;i++)if(events[i].t===events[i-1].t&&events[i].kind!==events[i-1].kind)uncertain=true;
  for(const e of events){
   if(e.kind==='in'){lots.push({id:e.id,qty:e.qty,unitCost:e.unitCost,snapshot:e.snapshot});continue;}
   let left=e.qty;
   for(const lot of lots){const take=Math.min(lot.qty,left);lot.qty-=take;left-=take;if(!left)break;}
   if(left)uncertain=true;
  }
  const remaining=lots.filter(l=>l.qty>0),balance=inventory(runs,orders).get(code)?.available||0;
  const units=remaining.reduce((s,l)=>s+l.qty,0);
  if(units!==balance)uncertain=true;
  const unknown=remaining.reduce((s,l)=>s+(knownCost(l.unitCost)?0:l.qty),0);
  return {lots:remaining,units:balance,unknownUnits:uncertain?Math.max(0,balance):unknown,unitCost:!uncertain&&!unknown&&units>0?remaining.reduce((s,l)=>s+l.qty*l.unitCost,0)/units:null,uncertain};
 }
 function allocateSaleCost(valuation,qty){
  if(!Number.isSafeInteger(qty)||qty<1||!valuation||valuation.units<qty)throw Error('Peças prontas insuficientes.');
  if(valuation.uncertain)return {cost:null,readyCostStatusV20261202:'unknown',readyCostLotsV20261202:[]};
  let left=qty,total=0,materials=0,labor=0,fixed=0,other=0,unknown=false,knownQty=0;
  const allocations=[];
  for(const lot of valuation.lots){
   const take=Math.min(left,lot.qty);if(!take)continue;
   const s=lot.snapshot,values=[s?.materials,s?.waste,s?.labor,s?.energy,s?.fixed,s?.other];
   const valid=knownCost(lot.unitCost)&&values.every(knownCost)&&Math.abs(values.reduce((a,b)=>a+b,0)-lot.unitCost)<1e-7;
   allocations.push({runId:lot.id,qty:take,unitCost:valid?lot.unitCost:null});
   if(!valid)unknown=true;
   else{knownQty+=take;total+=take*lot.unitCost;materials+=take*s.materials;labor+=take*s.labor;fixed+=take*s.fixed;other+=take*(s.waste+s.energy+s.other);}
   left-=take;if(!left)break;
  }
  if(left||unknown)return {cost:null,readyCostStatusV20261202:'unknown',readyCostLotsV20261202:allocations,...(!left&&knownQty?{partialFifo:{qty:knownQty,materials,labor,fixed,other}}:{})};
  return {cost:total/qty,readyCostStatusV20261202:'fifo_estimated',readyCostLotsV20261202:allocations,costBreakdownSnapshotV1769:{version:1,materials:materials/qty,labor:labor/qty,fixed:fixed/qty,other:other/qty,total:total/qty,source:'ready_stock_fifo',estimated:true}};
 }
 function plan(product,qty,mode,recipes,stock,committed={}){
  if(!product?.code||!Number.isSafeInteger(qty)||qty<1||qty>100000||!['consume','already','loss','damage','correct_down','correct_up'].includes(mode))throw Error('Selecione um produto, quantidade e modo válidos.');
  if(mode!=='consume')return {};
  if(product.manufactured===false)throw Error('Este produto não está definido como fabricado.');
  const recipe=recipes[product.code];
  if(!Array.isArray(recipe)||!recipe.length)throw Error('Falta a ficha técnica de materiais.');
  const needs=Object.create(null);
  for(const r of recipe){
   const n=Number(r.qty);
   if(!r.item||!Number.isFinite(n)||n<=0)throw Error('Ficha técnica inválida.');
   needs[r.item]=(needs[r.item]||0)+n*qty;
  }
  for(const [name,need] of Object.entries(needs)){
   const rows=stock.filter(s=>s.name===name),have=rows.length===1?Number(rows[0].qty):NaN;
   if(!Number.isFinite(have)||have-(Number(committed[name])||0)+1e-8<need)throw Error('Stock insuficiente ou comprometido: '+name);
  }
  return needs;
 }
 if(typeof module!=='undefined'&&module.exports){module.exports={inventory,plan,productionCostSnapshot,fifoValuation,allocateSaleCost};return}
 window.readyStockInventory=()=>inventory(db.productionRuns,db.orders);
 window.readyStockValuationV20261202=code=>fifoValuation(db.productionRuns,db.orders,code);
 window.readyStockSaleCostV20261202=(code,qty)=>allocateSaleCost(window.readyStockValuationV20261202(code),qty);
 let dialog,busy=false,fragranceDraft=null;
 const el=id=>document.getElementById(id);
 const auth=()=>unlocked===true&&(!el('authGateV1880')||el('authGateV1880').classList.contains('hidden'));
 const selected=()=> (db.products||[]).find(p=>p.code===el('readyProduct').value&&productUsableV1803(p));
 const qty=()=>Number(el('readyQty').value);
 const mode=()=>el('readyMode').value;
 function mount(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.id='readyStockDialog';
  dialog.innerHTML='<header><div><small>PRODUÇÃO PARA STOCK</small><h2>Produtos acabados</h2></div><button type="button" class="btn" id="readyClose">Fechar</button></header><div class="ready-body"><nav><button type="button" id="readyRegisterTab" class="btn">Registar movimento</button> <button type="button" id="readyInventoryTab" class="btn">Inventário e histórico</button></nav><section id="readyForm"><p>Regista a produção ou um ajuste à contagem física.</p><label>Pesquisar produto<input id="readySearch" placeholder="Nome ou código"></label><label>Produto<select id="readyProduct"></select></label><label>Data do movimento<input type="date" id="readyDate" required></label><label>Unidades<input id="readyQty" type="number" min="1" step="1" value="1"></label><label>Movimento<select id="readyMode"><option value="consume">Descontar pela ficha técnica</option><option value="already">Materiais já contabilizados</option><option value="damage">Peças danificadas</option><option value="loss">Perda</option><option value="correct_down">Correção de contagem (retirar)</option><option value="correct_up">Correção de contagem (adicionar)</option></select></label><label id="readyReasonLabel" hidden>Motivo do ajuste<input id="readyReason" maxlength="250"></label><div id="readyPreview" role="status"></div><label class="ready-confirm"><input id="readyConfirm" type="checkbox"> Confirmo a quantidade física e o estado dos materiais.</label><button id="readySubmit" type="button" class="btn primary">Confirmar registo</button></section><section id="readyInventory"><h3>Produtos acabados</h3><label>Pesquisar no inventário<input id="readyFilter" placeholder="Nome, referência ou categoria"></label><label>Disponibilidade<select id="readyAvailability"><option value="">Todas</option><option value="yes">Disponíveis</option><option value="no">Esgotados</option></select></label><div id="readyList"></div></section></div>';
  document.body.append(dialog);el('readyRegisterTab').onclick=()=>showArea(false);el('readyInventoryTab').onclick=()=>showArea(true);el('readyClose').onclick=()=>{if(!busy)dialog.close()};
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  el('readyFilter').oninput=renderList;el('readyAvailability').onchange=renderList;el('readySearch').oninput=renderOptions;for(const id of ['readyProduct','readyQty','readyMode','readyDate','readyReason'])el(id).onchange=()=>{el('readyConfirm').checked=false;preview()};
  el('readyReason').oninput=()=>{el('readyConfirm').checked=false;preview()};el('readyConfirm').onchange=preview;el('readySubmit').onclick=submit;
 }
 function showArea(inventoryOnly){
  el('readyForm').hidden=inventoryOnly;el('readyInventory').hidden=!inventoryOnly;
  el('readyRegisterTab').setAttribute('aria-pressed',String(!inventoryOnly));
  el('readyInventoryTab').setAttribute('aria-pressed',String(inventoryOnly));
  if(inventoryOnly)renderList();
 }
 function renderOptions(){
  const s=el('readyProduct'),previous=s.value,q=el('readySearch').value.toLowerCase().trim();
  s.replaceChildren(new Option('Selecionar produto',''));
  for(const p of (db.products||[]).filter(p=>productUsableV1803(p)&&[p.name,p.code].join(' ').toLowerCase().includes(q)).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt')))s.append(new Option(p.name,p.code));
  if([...s.options].some(o=>o.value===previous))s.value=previous;
  el('readyConfirm').checked=false;preview();
 }
 function validateMovement(){
  const adjustment=!['already','consume'].includes(mode());
  el('readyReasonLabel').hidden=!adjustment;
  const day=el('readyDate').value;
  if(!day||day>todayISO())throw Error('Seleciona a data do movimento, até hoje.');
  if(adjustment&&!el('readyReason').value.trim())throw Error('Indica o motivo do ajuste.');
  if(adjustment&&mode()!=='correct_up'&&(window.readyStockInventory().get(selected()?.code)?.available||0)<qty())throw Error('Não existem unidades suficientes para retirar.');
 }
 function fragranceForMovement(p,n,m){
  if(!['consume','already'].includes(m)||!p)return null;
  const ledger=window.FragranceLedger,recipe=ledger.recipeFragrance(db.productRecipes?.[p.code]||[],db.stock||[]);
  if(!recipe)return null;
  if(!fragranceDraft||fragranceDraft.code!==p.code)fragranceDraft={code:p.code,qty:n};
  fragranceDraft.qty=n;
  return {ledger,recipe,rows:db.settings?.manualFragranceLibraryV1||[]};
 }
 function preview(){
  const host=el('readyPreview');host.replaceChildren();let ok=false;
  try{validateMovement();const p=selected(),needs=plan(p,qty(),mode(),db.productRecipes||{},db.stock||[],productionOtherCommitmentsV20261021('',[]));const text=document.createElement('p');text.textContent=mode()!=='consume'?'Este movimento regista apenas unidades acabadas.':Object.entries(needs).map(([name,n])=>name+' · '+productionFmtQtyV12632(n)+' '+(stockByName(name)?.unit||'')).join(' | ');host.append(text);const fragrance=fragranceForMovement(p,qty(),mode());if(fragrance){fragrance.ledger.mountSelection(host,fragranceDraft,fragrance.recipe,fragrance.rows,{disabled:busy,onChange:()=>{el('readyConfirm').checked=false;el('readySubmit').disabled=true}});try{fragrance.ledger.lineSelection(fragranceDraft,fragrance.recipe,fragrance.rows);ok=true}catch(e){ok=false}}else ok=true}catch(e){host.textContent=e.message}
  el('readySubmit').disabled=busy||!ok||!el('readyConfirm').checked;
 }
 function renderList(){
  const host=el('readyList');host.replaceChildren();
  for(const [code,x] of window.readyStockInventory()){
   const p=(db.products||[]).find(p=>p.code===code);
   const label=[p?.name,code,p?.category].filter(Boolean).join(' · ');
   if(!label.toLowerCase().includes(el('readyFilter').value.trim().toLowerCase()))continue;
   if(el('readyAvailability').value==='yes'&&x.available<=0||el('readyAvailability').value==='no'&&x.available>0)continue;
   const details=document.createElement('details'),summary=document.createElement('summary');
   const runs=(db.productionRuns||[]).filter(r=>r.kind==='ready_stock'&&r.products.some(i=>i.code===code));
   const events=runs.map(r=>({date:r.date,text:({consume:'Produção',already:'Produção (materiais contabilizados)',damage:'Danos',loss:'Perda',correct_down:'Correção (retirar)',correct_up:'Correção (adicionar)'})[r.mode]+' · '+r.products[0].qty+' un.'+(r.reason?' · '+r.reason:'')}));
   for(const o of db.orders||[]){
    if(o.source!=='direct_sale')continue;
    const item=o.items?.find(i=>i.code===code&&i.readyStockTracked);
    if(!item)continue;
    events.push({date:o.created,text:'Venda '+o.id+' · '+item.qty+' un.'});
    if(o.voidedAt)events.push({date:o.voidedAt.slice(0,10),text:o.readyRestocked?'Devolução com reposição · '+item.qty+' un.':'Devolução sem reposição · '+item.qty+' un.'});
   }
   const last=runs.filter(r=>['consume','already'].includes(r.mode)).map(r=>r.date).sort().pop();
   const img=visualProductImageV192(p);
   if(img){const photo=new Image();photo.src=img;photo.alt='';photo.loading='lazy';summary.append(photo)}
   const name=document.createElement('strong');name.textContent=label;
   summary.append(name,document.createTextNode(' · '+x.available+' disponíveis'));
   const stats=document.createElement('small');stats.textContent='Produzidas '+x.made+' · Vendidas '+x.sold+' · Devolvidas sem reposição '+(x.damagedReturns||0)+' · Ajustes '+(x.adjusted||0)+' · Última produção '+(last||'—');
   summary.append(stats);details.append(summary);
   const valuation=window.readyStockValuationV20261202(code),costLine=document.createElement('p');costLine.textContent=valuation.unitCost===null?'Custo histórico: N/D'+(valuation.unknownUnits?' · '+valuation.unknownUnits+' un. sem valorização verificável':''):'Custo médio do stock produzido (estimado à data do fabrico): '+euro(valuation.unitCost)+' / un.';details.append(costLine);
   for(const event of events.sort((a,b)=>String(b.date).localeCompare(String(a.date)))){const line=document.createElement('p');line.textContent=event.date+' · '+event.text;details.append(line)}
   host.append(details);
  }
  if(!host.childElementCount)host.textContent='Sem produtos acabados para esta pesquisa.';
 }
 async function submit(){
  if(busy||!auth()||!el('readyConfirm').checked)return;
  if(productionBlockedV1926())return toast('Existe uma produção por confirmar.');
  if(!navigator.onLine)return toast('Liga a internet para registar produção com segurança.');
  if(cloudBusy||cloudPushRunning||cloudHydrating||!cloudStartupDone)return toast('Aguarda a sincronização Cloud.');
  relDetectChangedOrders();
  if(cloudMeta().dirty||cloudMeta().conflict||localStorage.getItem(REL_DIRTY)==='1'||relOrderPendingSet().size){scheduleCloudPushV1860(100);return toast('Sincroniza as alterações antes de registar as peças.')}
  busy=true;productionBusyV1926=true;preview();
  try{
   validateMovement();const p=selected(),n=qty(),m=mode(),needs=plan(p,n,m,db.productRecipes||{},db.stock||[],productionOtherCommitmentsV20261021('',[]));
   const fragrance=fragranceForMovement(p,n,m),fragranceSelectionV1=fragrance?fragrance.ledger.lineSelection(fragranceDraft,fragrance.recipe,fragrance.rows).fragranceSelectionV1:[];
   if(m==='consume'&&fragranceSelectionV1.length)fragrance.ledger.planLinkedConsumption(fragrance.rows,fragranceSelectionV1,{id:'preview',kind:'production',date:el('readyDate').value},fragrance.ledger.apply);
   const user=await ensureCloudSession();if(!user||!auth())throw Error('Sessão necessária.');
   const [state,products]=await Promise.all([fetchCloudRowAuthoritative(user),relFetchAll(REL_TABLES.products)]);
   if(!state||stableStringify(operationalCloudSnapshotV139())!==stableStringify(operationalCloudRowSnapshotV1858(state)))throw Error('Os dados mudaram na Cloud. Recebe os dados antes de continuar.');
   const row=products.find(x=>x.id===p._rid);if(!row||productionComparableV1926(row.data,'product')!==productionComparableV1926(p,'product'))throw Error('Produto ainda não sincronizado ou alterado.');
   if(!auth())throw Error('Desbloqueia a aplicação.');
   const costs=Object.fromEntries(Object.keys(needs).map(name=>[name,materialUnitCost(name)]));
   const rawCosts=Object.fromEntries(Object.keys(needs).map(name=>[name,stockByName(name)?.unitCost]));
   const lotCost=productionCostSnapshot(m,n,needs,rawCosts,productCostBreakdownV110(p));
   const run={id:uid('PROD'),kind:'ready_stock',mode:m,date:el('readyDate').value,reason:['consume','already'].includes(m)?'':el('readyReason').value.trim(),products:[{code:p.code,name:p.name,qty:n}],total:n,materials:needs,materialUnitCosts:costs,materialCostTotal:Object.entries(needs).reduce((s,[name,q])=>s+q*costs[name],0),orders:[],orderMaterials:{},orderProducts:{},readyCostSnapshotV20261202:lotCost,...(fragranceSelectionV1.length?{fragranceSelectionV1,fragranceLibraryPolicyV1:m==='already'?'already_accounted':'consume_on_production'}:{})};
   localStorage.setItem(PRODUCTION_PENDING_V1926,JSON.stringify({kind:'ready_stock',rpcVersion:2,userId:user.id,args:{p_revision:state.revision,p_run:run,p_product:row,p_device:getDeviceId()}}));
   dialog.close();fragranceDraft=null;
  }catch(e){toast(e.message||'Não foi possível preparar o registo.');return}
  finally{busy=false;productionBusyV1926=false;preview()}
  await resumeProductionV1926();
 }
 window.openReadyStock=(inventoryOnly=false)=>{if(!auth())return;mount();fragranceDraft=null;el('readyDate').value=todayISO();el('readyDate').max=todayISO();renderOptions();showArea(inventoryOnly);if(!dialog.open)dialog.showModal();if(inventoryOnly)el('readyFilter').focus()};
 window.closeReadyStockOnLock=()=>{if(dialog?.open)dialog.close()};
})();
