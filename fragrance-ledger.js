/* Pure manual ledger. Quantities are integer microlitres, displayed in ml. */
(function(root){
'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
function units(value){
 if(value===null||value===undefined||String(value).trim()===''||!/^\d+(?:[.,]\d{1,3})?$/.test(String(value)))throw Error('Indica uma quantidade válida, até três casas decimais.');
 const n=Number(String(value).replace(',','.'))*1000;
 if(!Number.isSafeInteger(Math.round(n))||n>1e12)throw Error('Quantidade inválida.');
 return Math.round(n);
}
function balance(row){return (row.movements||[]).reduce((n,m)=>n+m.delta,0)}
function tank(row){const available=balance(row)/1000,capacity=row.capacityUnits/1000;return {available,capacity:capacity||null,percent:capacity>0?Math.min(100,available/capacity*100):null}}
function apply(row,op){
 if(!op.id)throw Error('Operação sem identificador.');
 const old=(row.movements||[]).find(m=>m.id===op.id);
 if(old){if(old.request!==JSON.stringify(op))throw Error('Identificador repetido com dados diferentes.');return clone(row)}
 if(row.archived)throw Error('Reativa a fragrância antes de registar movimentos.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(op.date)||new Date(op.date+'T12:00:00Z').toISOString().slice(0,10)!==op.date)throw Error('Data inválida.');
 const n=units(op.quantity),before=balance(row),next=clone(row);
 let delta=0;
 if(op.type==='consumption'||op.type==='refill'){if(n<=0)throw Error('A quantidade deve ser superior a zero.');delta=op.type==='consumption'?-n:n}
 else if(op.type==='correction'){if(!String(op.note||'').trim())throw Error('Justifica a correção.');delta=n-before}
 else if(op.type==='capacity'){if(!String(op.note||'').trim())throw Error('Justifica a alteração de capacidade.');next.capacityUnits=n}
 else throw Error('Tipo de movimento inválido.');
 if(before+delta<0)throw Error('Quantidade superior à disponibilidade.');
 next.movements=[...(next.movements||[]),{id:op.id,type:op.type,date:op.date,note:op.note||'',delta,before,after:before+delta,capacityBefore:row.capacityUnits||null,capacityAfter:next.capacityUnits||null,request:JSON.stringify(op)}];
 return next;
}
function recipeFragrance(recipe,stock){
 const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
 const parts=(recipe||[]).filter(r=>/^fragrancias?(?: |$)/.test(norm(r.item)));
 if(!parts.length)return null;
 const matches=parts.map(r=>{
  const key=norm(r.item),candidates=(stock||[]).filter(x=>norm(x.name)===key||(/^fragrancias? artficium$/.test(key)&&/^fragrancias? artficium$/.test(norm(x.name))));
  const q=Number(r.qtyPerUnit??r.qty),u=norm(r.unit||((candidates.length===1)?candidates[0].unit:''));
  if(!Number.isFinite(q)||q<=0||!['ml','g'].includes(u))throw Error('Confirma a quantidade e unidade de fragrância na ficha técnica.');
  return {quantity:q,unit:u};
 });
 if(new Set(matches.map(x=>x.unit)).size!==1)throw Error('A ficha técnica contém unidades de fragrância incompatíveis.');
 return {quantity:Number(matches.reduce((n,x)=>n+x.quantity,0).toFixed(6)),unit:matches[0].unit};
}
function captureSelection(rows,groups,qty,recipe){
 if(!recipe)return [];
 if(!Number.isSafeInteger(qty)||qty<1||!Array.isArray(groups)||!groups.length)throw Error('Identifica a fragrância usada em todas as unidades.');
 const seen=new Set();let sum=0;
 const result=groups.map(g=>{
  const row=rows.find(x=>x.id===g.id&&!x.archived);
  if(!row||seen.has(g.id)||!Number.isSafeInteger(g.qty)||g.qty<1)throw Error('Seleciona fragrâncias distintas e quantidades válidas.');
  seen.add(g.id);sum+=g.qty;
  return {id:row.id,name:row.name,qty:g.qty,quantityPerUnit:recipe.quantity,unit:recipe.unit};
 });
 if(sum!==qty)throw Error('A soma das unidades por fragrância tem de coincidir com a quantidade vendida.');
 return result;
}
function sameFragranceSelection(expected,stored){
 if(!Array.isArray(expected)||!Array.isArray(stored)||expected.length!==stored.length)return false;
 const fields=['id','name','qty','quantityPerUnit','unit'];
 return expected.every((item,i)=>{
  const saved=stored[i];
  return saved!==null&&typeof saved==='object'&&!Array.isArray(saved)&&
   fields.every(key=>Object.prototype.hasOwnProperty.call(saved,key)&&item[key]===saved[key]);
 });
}
function planLinkedConsumption(rows,allocations,event,applyMovement){
 if(!event||!event.id||!event.date||!['production','unrecorded_sale'].includes(event.kind))throw Error('A origem do consumo não é válida.');
 if(event.alreadyAccounted===true)return JSON.parse(JSON.stringify(rows));
 const totals=new Map();
 for(const a of allocations){
  if(a.unit!=='ml')throw Error('A conversão de gramas em ml exige densidade confirmada; não foi efetuado nenhum desconto.');
  const raw=Number(a.quantityPerUnit)*Number(a.qty)*1000,amount=Math.round(raw);
  if(!a.id||!Number.isSafeInteger(a.qty)||a.qty<1||!Number.isSafeInteger(amount)||amount<=0||Math.abs(raw-amount)>1e-6)throw Error('Quantidade de fragrância inválida ou superior à precisão de 0,001 ml.');
  totals.set(a.id,(totals.get(a.id)||0)+amount);
 }
 let result=JSON.parse(JSON.stringify(rows));
 for(const [id,amount] of totals){
  const i=result.findIndex(x=>x.id===id);if(i<0)throw Error('Fragrância não encontrada.');
  if(!(result[i].movements||[]).some(m=>m.type!=='capacity'))throw Error('Saldo inicial da fragrância por confirmar.');
  result[i]=applyMovement(result[i],{id:'linked:'+event.kind+':'+event.id+':'+id,type:'consumption',quantity:(amount/1000).toFixed(3),date:event.date,note:'Consumo associado a '+event.kind+' '+event.id});
 }
 return result;
}

function lineSelection(line,recipe,rows){
 const result={...line};delete result.fragranceGroupsV1;
 if(!recipe){delete result.fragranceSelectionV1;return result}
 result.fragranceSelectionV1=captureSelection(rows,line.fragranceGroupsV1,line.qty,recipe);
 return result;
}
function mountSelection(host,line,recipe,rows,options={}){
 if(!recipe)return;
 const doc=host.ownerDocument,field=doc.createElement('fieldset');
 field.style.cssText='grid-column:1/-1;min-width:0;width:100%;margin:4px 0;padding:8px;border:1px solid var(--line,#ded2c1);border-radius:8px';
 const legend=doc.createElement('legend');legend.textContent='Fragrância utilizada';field.append(legend);
 const info=doc.createElement('small');info.textContent=recipe.quantity.toLocaleString('pt-PT')+' '+recipe.unit+' por unidade (ficha técnica)';field.append(info);
 const available=rows.filter(x=>!x.archived).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-PT'));
 if(!Array.isArray(line.fragranceGroupsV1)||!line.fragranceGroupsV1.length)line.fragranceGroupsV1=[{id:'',qty:line.qty}];
 const groups=line.fragranceGroupsV1;
 if(groups.length===1)groups[0].qty=line.qty;
 const changed=()=>{if(options.onChange)options.onChange();};
 const redraw=()=>{field.remove();mountSelection(host,line,recipe,rows,options)};
 for(const [index,g] of groups.entries()){
  const wrap=doc.createElement('div');wrap.style.cssText='display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px';
  const label=doc.createElement('label');label.textContent='Aroma '+(index+1);label.style.flex='1 1 160px';
  const sel=doc.createElement('select');sel.style.width='100%';
  const blank=doc.createElement('option');blank.value='';blank.textContent='Selecionar fragrância';sel.append(blank);
  for(const row of available){const option=doc.createElement('option');option.value=row.id;option.textContent=row.name;sel.append(option)}
  sel.value=g.id;sel.disabled=!!options.disabled;sel.onchange=()=>{g.id=sel.value;changed();updateSummary()};label.append(sel);wrap.append(label);
  const numberLabel=doc.createElement('label');numberLabel.textContent='Unidades';numberLabel.style.flex='0 1 85px';const number=doc.createElement('input');number.type='number';number.min='1';number.step='1';number.max=String(line.qty);number.value=String(g.qty);number.disabled=groups.length===1||!!options.disabled;number.style.width='100%';number.onchange=()=>{g.qty=Number(number.value);changed();updateSummary()};numberLabel.append(number);wrap.append(numberLabel);
  if(groups.length>1){const remove=doc.createElement('button');remove.type='button';remove.className='btn';remove.textContent='Retirar aroma';remove.disabled=!!options.disabled;remove.onclick=()=>{groups.splice(index,1);changed();redraw()};wrap.append(remove)}
  field.append(wrap);
 }
 const add=doc.createElement('button');add.type='button';add.className='btn';add.textContent='Outra fragrância';add.disabled=!!options.disabled||groups.length>=line.qty||groups.length>=available.length;add.onclick=()=>{const donor=groups.find(g=>g.qty>1);if(donor)donor.qty--;groups.push({id:'',qty:1});changed();redraw()};field.append(add);
 const summary=doc.createElement('p');summary.setAttribute('role','status');field.append(summary);
 function updateSummary(){try{const selection=captureSelection(rows,groups,line.qty,recipe);summary.textContent=selection.map(a=>a.name+': '+(a.quantityPerUnit*a.qty).toLocaleString('pt-PT',{maximumFractionDigits:6})+' '+a.unit).join(' · ')}catch(error){summary.textContent=error.message}}
 updateSummary();host.append(field);
}

// Read-only counterpart of the Cloud availability rule (integer microlitres).
// A null commitment means the snapshot cannot establish safe availability.
const MAX_AVAILABILITY_UNITS=1e12;
const DEFAULT_CATALOG_MINIMUM_UNITS=30000;
function fragranceCommitments(state,orders){
 if(!Array.isArray(orders)||!Array.isArray(state?.productionRuns??[]))return null;
 const completed=new Set();
 for(const run of state.productionRuns||[]){
  if(Array.isArray(run?.orders)){for(const id of run.orders)if(typeof id==='string')completed.add(id)}
  else if(run?.orders&&typeof run.orders==='object'){for(const id of Object.keys(run.orders))completed.add(id)}
 }
 const totals=new Map();
 for(const order of orders){
  if(!['Confirmada','Em produção','Produção'].includes(order?.status)||order.source==='direct_sale'||completed.has(order.id))continue;
  if(!Array.isArray(order.items))return null;
  for(const line of order.items){
   if(!line||typeof line!=='object')return null;
   if(['quote_discount','quote_adjustment','quote_extra'].includes(line.type)||line.fragranceLibraryPolicyV1==='already_accounted')continue;
   const allocations=line.fragranceSelectionV1;
   if(!Array.isArray(allocations)||!allocations.length){
    const recipe=state?.productRecipes?.[line.code]??[];
    if(!Array.isArray(recipe)||recipe.some(r=>/^fragrancias?(?: |$)/.test(String(r?.item??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase())))return null;
    continue;
   }
   if(!Number.isFinite(line.qty))return null;
   let allocated=0;const seen=new Set();
   for(const a of allocations){
    if(!a||typeof a.id!=='string'||!a.id||seen.has(a.id)||a.unit!=='ml'||!Number.isSafeInteger(a.qty)||a.qty<1||typeof a.quantityPerUnit!=='number'||!Number.isFinite(a.quantityPerUnit)||a.quantityPerUnit<=0)return null;
    const raw=a.qty*a.quantityPerUnit*1000,amount=Math.round(raw);
    if(!Number.isSafeInteger(amount)||amount<=0||Math.abs(raw-amount)>1e-6)return null;
    const total=(totals.get(a.id)||0)+amount;
    if(!Number.isSafeInteger(total))return null;
    totals.set(a.id,total);seen.add(a.id);allocated+=a.qty;
   }
   if(allocated!==line.qty)return null;
  }
 }
 return totals;
}
function fragranceAvailability(row,library,commitments){
 const moves=row?.movements;
 let physical=null;
 if(Array.isArray(moves)&&moves.some(m=>['refill','correction','consumption'].includes(m?.type))&&moves.every(m=>Number.isSafeInteger(m?.delta))){
  const n=balance(row);if(Number.isSafeInteger(n)&&n>=0&&n<=MAX_AVAILABILITY_UNITS)physical=n;
 }
 const unique=Array.isArray(library)&&typeof row?.id==='string'&&row.id&&library.filter(x=>x?.id===row.id).length===1;
 const committed=unique&&commitments instanceof Map?(commitments.get(row.id)||0):null;
 const free=physical===null||committed===null?null:Math.max(0,physical-committed);
 const minimum=Number.isSafeInteger(row?.catalogMinimumUnitsV1)&&row.catalogMinimumUnitsV1>=0&&row.catalogMinimumUnitsV1<=MAX_AVAILABILITY_UNITS?row.catalogMinimumUnitsV1:null;
 return {physical,committed,free,minimum,eligible:!!(unique&&!row.archived&&row.name&&free!==null&&free>0&&minimum!==null&&free>=minimum)};
}
function fragranceConsumptionWarning(before,after,library,commitments){
 const current=fragranceAvailability(before,library,commitments);
 const remaining=fragranceAvailability(after,library,commitments);
 if(current.committed===null||remaining.physical===null)return {unknown:true,shortfall:null};
 const shortfall=Math.max(0,current.committed-remaining.physical);
 return shortfall>0?{unknown:false,shortfall}:null;
}

const api={DEFAULT_CATALOG_MINIMUM_UNITS,fragranceCommitments,fragranceAvailability,fragranceConsumptionWarning,units,balance,tank,apply,recipeFragrance,captureSelection,sameFragranceSelection,planLinkedConsumption,lineSelection,mountSelection};if(typeof module!=='undefined')module.exports=api;
else {
 root.FragranceLedger=api;
 // Route new ready-stock requests to the atomic fragrance-aware transaction.
 // Previously persisted v1 requests retain their original contract.
 if(typeof productionPendingRpcV20261202==='function'){
  const previousRpc=productionPendingRpcV20261202;
  productionPendingRpcV20261202=function(pending){
   if(pending?.kind==='ready_stock'&&pending.rpcVersion===2)return 'artessencia_register_ready_stock_v2';
   if(!pending?.kind&&pending?.args?.p_run?.fragranceContractV1===true)return 'artessencia_complete_production_fragrance_v1';
   return previousRpc.apply(this,arguments);
  };
 }
 // Capture the contract on the persisted run, so retries keep their RPC.
 if(typeof completeProductionAtomicV1926==='function'){
  const previousComplete=completeProductionAtomicV1926;
  completeProductionAtomicV1926=async function(run,orders){
   try{
    const rows=db.settings?.manualFragranceLibraryV1||[],allocations=[];
    for(const order of orders)for(const [index,line] of (order.items||[]).entries()){
     if(productionLineIgnoredV148(line))continue;
     const product=productionProductForLineV130(line);
     if(!product||product.manufactured===false)continue;
     const frozen=orderSnapshotLineV1757(order,line,index);
     const recipe=recipeFragrance(frozen?.materialsCaptured?frozen.materials:db.productRecipes?.[product.code]||[],db.stock||[]);
     if(!recipe)continue;
     const groups=(line.fragranceSelectionV1||[]).map(x=>({id:x.id,qty:x.qty}));
     let selection;
     try{selection=captureSelection(rows,groups,Number(line.qty),recipe);}
     catch(error){throw Error('Encomenda '+order.id+' · '+(line.name||product.name)+': '+error.message);}
     if(!sameFragranceSelection(selection,line.fragranceSelectionV1))throw Error('Encomenda '+order.id+' · revê a seleção de fragrâncias face à ficha técnica registada.');
     allocations.push(...selection);
    }
    if(allocations.length)planLinkedConsumption(rows,allocations,{id:run.id,kind:'production',date:run.date},apply);
   }catch(error){toast(error.message||'Confirma as fragrâncias das encomendas.');return false;}
   return previousComplete.call(this,{...run,fragranceContractV1:true},orders);
  };
 }
 // Install after the existing application scripts have loaded. No Cloud writes
 // occur here: order creation records the choice, not a consumption movement.
 root.addEventListener('DOMContentLoaded',()=>{
  if(typeof renderCart!=='function'||typeof saveOrder!=='function')return;
  const originalRender=renderCart,originalSave=saveOrder;
  const library=()=>db.settings?.manualFragranceLibraryV1||[];
  const recipeFor=line=>recipeFragrance(db.productRecipes?.[line.code]||[],db.stock||[]);
  renderCart=function(...args){
   const value=originalRender.apply(this,args);
   const host=document.getElementById('cart');
   if(!host||!Array.isArray(cart))return value;
   for(const [i,row] of Array.from(host.querySelectorAll('.sale-cart-row-v1754')).entries()){
    const line=cart[i];if(!line)continue;
    try{
     if(!line.fragranceGroupsV1&&Array.isArray(line.fragranceSelectionV1))line.fragranceGroupsV1=line.fragranceSelectionV1.map(x=>({id:x.id,qty:x.qty}));
     root.WaxMeltOrderUI?.mountCart(row,line);
     if(!line.waxMeltDraftV1)mountSelection(row,line,recipeFor(line),library());
    }catch(error){const note=document.createElement('p');note.textContent=error.message;row.append(note)}
   }
   return value;
  };
  saveOrder=async function(...args){
   const lines=Array.isArray(cart)?cart:[];
   let selected;
   try{selected=lines.map(line=>lineSelection(line,recipeFor(line),library()));}
   catch(error){toast(error.message||'Confirma as fragrâncias do carrinho.');return;}
   // Retain draft selections across validation failures while excluding draft
   // fields from the actual order payload.
   const drafts=lines.map(line=>line.fragranceGroupsV1);
   lines.forEach((line,i)=>{
    delete line.fragranceGroupsV1;
    if(selected[i].fragranceSelectionV1)line.fragranceSelectionV1=selected[i].fragranceSelectionV1;
    else delete line.fragranceSelectionV1;
   });
   try{return await originalSave.apply(this,args);}
   finally{for(const [i,line] of lines.entries())if(Array.isArray(cart)&&cart.includes(line)&&drafts[i])line.fragranceGroupsV1=drafts[i];}
  };
 },{once:true});
}
})(typeof window!=='undefined'?window:globalThis);
