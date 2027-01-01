/* O carrinho e a ficha guardada usam o mesmo editor. Os valores só passam para a encomenda ao aplicar. */
(function(root){
 'use strict';
 const positive=n=>Number.isSafeInteger(n)&&n>0;
 const money=n=>n.toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
 function references(product,library){
  const policy=(product.personalizationV1773||product.personalization)?.fragrance;
  const ids=policy?.referenceIdsV1;
  if(ids!=null&&!Array.isArray(ids)||policy?.enabled&&!ids?.length&&policy.options?.length)
   throw Error('Confirma as referências das fragrâncias na ficha do produto.');
  return library.filter(f=>f&&!f.archived&&f.id&&f.name&&(!ids?.length||ids.includes(f.id)));
 }
 function distribution(list,values,count,capacity,total,name){
  if(![1,2].includes(count)||!name||!positive(capacity))throw Error('Escolhe uma embalagem com capacidade definida.');
  if(!positive(total))throw Error('Indica um total inteiro de doses superior a zero.');
  if(total>capacity*count)throw Error('A capacidade é insuficiente. Revê a embalagem ou o número de caixas.');
  let sum=0;
  const boxes=Array.from({length:count},(_,i)=>{
   const doses=[];let filled=0;
   for(const f of list){
    const qty=values[i].get(f.id)??0;
    if(!Number.isSafeInteger(qty)||qty<0)throw Error('Indica apenas doses inteiras, sem valores negativos.');
    if(qty){doses.push({id:f.id,qty});filled+=qty}
   }
   if(filled>capacity)throw Error('A caixa '+(i+1)+' excede a capacidade em '+(filled-capacity)+'.');
   if(doses.length>5)throw Error('O cartão admite até cinco fragrâncias por caixa.');
   sum+=filled;
   return {box:name,capacity,doses};
  });
  const n=Math.abs(total-sum);
  if(n)throw Error((sum<total?n===1?'Falta distribuir ':'Faltam distribuir ':'Retira ')+n+(n===1?' dose.':' doses.'));
  const empty=boxes.findIndex(b=>!b.doses.length);
  if(empty>=0)throw Error('A caixa '+(empty+1)+' ficou vazia. Distribui as doses ou escolhe uma caixa.');
  return boxes;
 }
 if(typeof module==='object'&&module.exports)module.exports={distribution,references};
 if(!root.document)return;
 const node=(tag,text,cls)=>{
  const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;
 };
 function button(text,attr,fn,cls=''){
  const b=node('button',text,cls);b.type='button';b.setAttribute('data-'+attr,'');
  b.addEventListener('click',()=>{try{fn()}catch(e){if(typeof toast==='function')toast(e.message);else throw e}});
  return b;
 }
 function select(id,options,current){
  const el=node('select');el.id=id;
  for(const [v,t] of options){const op=node('option',t);op.value=v;el.append(op)}
  el.value=String(current);return el;
 }
 function field(title,input){
  const label=node('label',title);label.htmlFor=input.id;label.append(input);return label;
 }
 let active=null;
 function close(){
  if(!active)return;
  const {dlg,source,url}=active;active=null;
  if(url)URL.revokeObjectURL(url);
  if(dlg.open)dlg.close();dlg.remove();
  if(source?.isConnected)source.focus({preventScroll:true});
 }
 function shell(title,detail){
  close();
  const dlg=node('dialog',null,'wm-dialog'),source=document.activeElement;
  const session={dlg,source};active=session;
  const top=node('div',null,'wm-top'),intro=node('div'),heading=node('h2',title);
  heading.id='wm-heading';dlg.setAttribute('aria-labelledby',heading.id);
  intro.append(node('p',detail),heading);
  const dismiss=()=>{if(session.busy)return;if(!session.dirty||root.confirm('Descartar as alterações às caixas?'))close()};
  const x=button('Fechar','wm-close',dismiss);top.append(intro,x);
  dlg.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
  dlg.addEventListener('close',()=>{if(active===session)close()});
  const body=node('div',null,'wm-body'),bottom=node('div',null,'wm-bottom');
  const status=node('p','', 'wm-state');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  bottom.append(status);dlg.append(top,body,bottom);document.body.append(dlg);
  return Object.assign(session,{body,bottom,status});
 }
 async function card(order,check){
  check();
  const s=shell('Cartão A6','Encomenda '+order.id);
  s.status.textContent='A preparar a frente e o verso…';
  s.dlg.showModal();
  try{
   const {pdf,pages}=await root.WaxMeltCard.render(order);
   if(active!==s)return;check();
   const grid=node('div',null,'wm-pages');
   pages.forEach((canvas,i)=>{canvas.setAttribute('aria-label',i?'Verso do cartão':'Frente do cartão');grid.append(canvas)});
   // Expor a ligação só depois da última conferência. Uma ligação fixa
   // também permitiria guardar o PDF pelo menu de contexto sem verificar.
   const link=button('Guardar PDF A6','wm-download',()=>{
    if(active!==s)return;
    try{check()}catch(err){close();throw err}
    const file=node('a');
    file.download='Cartao_A6_'+order.id.replace(/[^\w-]/g,'_')+'.pdf';
    file.href=s.url??=URL.createObjectURL(pdf);
    file.hidden=true;s.bottom.append(file);
    try{file.click()}finally{file.remove()}
   },'wm-primary');
   s.body.append(grid);
   s.status.textContent='A6 · 105 × 148 mm. Imprime a 100%, frente e verso pela margem longa. Confere o alinhamento.';
   s.bottom.append(link);link.focus();
  }catch(e){if(active===s){s.status.textContent=e.message;s.status.classList.add('wm-error')}}
 }
 function open(config){
  const {line,product,library,packages,initial=[],order,check,apply}=config;
  check();
  const list=references(product,library);
  if(!list.length)throw Error('Confirma as fragrâncias ativas na biblioteca e na ficha do produto.');
  const ids=new Set(list.map(f=>f.id));
  if(ids.size!==list.length||initial.some(b=>b.doses.some(d=>!ids.has(d.id))))
   throw Error('Há uma referência repetida ou indisponível. Confirma a biblioteca antes de editar.');
  const packs=packages.filter(p=>p?.name&&positive(p.capacity)&&Number.isFinite(p.cost)&&p.cost>=0);
  const used=initial[0]?.box;
  if(!packs.length||used&&!packs.some(p=>p.name===used))throw Error('Confirma a embalagem, a capacidade e o custo na ficha.');
  const frozen=order&&(order.status!=='Pedido'||!!order.technicalSnapshotV1757);
  const current=packs.find(p=>p.name===used);
  const changedCapacity=initial.some(b=>b.capacity!==current?.capacity);
  if(frozen&&changedCapacity)
   throw Error('A capacidade da embalagem mudou. Confirma a ficha antes de editar esta encomenda.');
  const s=shell(initial.length?'Editar caixas':'Distribuir doses',line.name+(order?' · '+order.id:' · Carrinho'));
  const pack=select('wm-pack',packs.map(p=>[p.name,p.name+' · '+p.capacity+' un.']),used||(packs.length===1?packs[0].name:''));
  if(!used&&packs.length>1){const op=node('option','Escolher embalagem');op.value='';pack.prepend(op);pack.value=''}
  const count=select('wm-count',[[1,'Uma caixa'],[2,'Duas caixas']],initial.length||1);
  const total=node('input');total.type='number';total.min='1';total.step='1';total.inputMode='numeric';
  total.id='wm-total';total.value=String(line.qty);total.disabled=!!order;
  count.disabled=pack.disabled=!!frozen;
  const values=[new Map(),new Map()];
  initial.forEach((b,i)=>b.doses.forEach(d=>values[i].set(d.id,d.qty)));
  if(!initial.length){
   const groups=line.fragranceGroupsV1||line.fragranceSelectionV1||[];
   for(const g of groups)if(g.id&&ids.has(g.id))values[0].set(g.id,g.qty);
  }
  const fields=node('div',null,'wm-fields');
  fields.append(field('Embalagem',pack),field('Caixas',count),field('Total de doses',total));
  const help=node('p',frozen?'Mantém a embalagem, o número de caixas e o total de doses.':
   'Escolhe uma caixa para até cinco fragrâncias. Usa o mesmo modelo nas duas caixas.', 'wm-help');
  help.append(' A capacidade está em unidades. Confirma que as doses embaladas cabem sem forçar a tampa.');
  s.body.append(fields,help);
  const prior=order&&!order.waxMeltProductCodeV1&&line.fragranceSelectionV1;
  if(prior?.length)s.body.append(node('p','Mantém a escolha do pedido · '+prior.map(g=>g.qty+' × '+g.name).join(' · '),'wm-prior'));
  const distributionGrid=node('div',null,'wm-grid'),metrics=node('div',null,'wm-metrics');
  const progress=node('strong'),charges=node('span');
  metrics.append(progress,charges);
  const summary=node('div',null,'wm-summary');s.body.append(distributionGrid);
  s.bottom.prepend(metrics);s.body.append(summary);
  const save=button(order?'Guardar alterações':'Aplicar ao carrinho','wm-save',()=>refresh(true),'wm-primary');
  const buttons=node('div',null,'wm-buttons');
  if(config.detach)buttons.append(button('Retirar caixas','wm-remove',()=>{
   if(!root.confirm('Retirar as caixas e conservar as doses e as fragrâncias no artigo?'))return;
   try{check();config.detach();close()}catch(e){warn(e)}
  }));
  buttons.append(save);s.bottom.append(buttons);
  const selected=()=>packs.find(p=>p.name===pack.value);
  const quantity=()=>total.validity.valid?total.valueAsNumber:NaN;
  const state=()=>JSON.stringify([pack.value,count.value,total.value,values.slice(0,+count.value).map(m=>list.map(f=>m.get(f.id)??0))]);
  const start=state();
  const headers=[],steps=[];
  const warn=e=>{s.status.classList.add('wm-error');s.status.textContent=e.message;save.disabled=true};
  function refresh(submit=false){
   if(active!==s)return;
   const n=+count.value,qty=quantity(),box=selected(),cap=box?.capacity||0;
   const sums=values.slice(0,n).map(m=>[...m.values()].reduce((v,x)=>v+x,0)),sum=sums.reduce((a,b)=>a+b,0);
   s.dirty=state()!==start;
   const fmt=v=>Number.isSafeInteger(v)&&v>=0?v:'—';
   progress.textContent=fmt(sum)+' / '+fmt(qty)+' doses';
   const cost=box&&(order?.box===box.name?order.boxCostSnapshot:box.cost);
   charges.textContent=(positive(qty)?'Artigo '+money(line.price*qty):'')+(box?' · Custo das caixas '+money(n*cost):'');
   headers.forEach((h,i)=>h.textContent='Caixa '+(i+1)+' · '+fmt(sums[i])+'/'+(cap||'—'));
   for(const {minus,plus,i,f} of steps){
    minus.disabled=!(values[i].get(f.id)>0);
    plus.disabled=!box||!positive(qty)||sum>=qty||sums[i]>=cap;
   }
   summary.replaceChildren();
   try{
    if(submit)check();
    const boxes=distribution(list,values,n,cap,qty,box?.name);
    const plan=config.prepare(boxes,qty);
    summary.textContent=list.map(f=>[f.name,values.slice(0,n).reduce((a,v)=>a+(v.get(f.id)||0),0)])
     .filter(([,q])=>q).map(([name,q])=>q+' × '+name).join(' · ');
    const review=changedCapacity&&pack.value===used;
    save.disabled=initial.length>0&&!s.dirty&&!review;
    s.status.classList.remove('wm-error');
    s.status.textContent=review?'A capacidade mudou para '+cap+' un. por caixa. Confere a distribuição antes de guardar.':
      save.disabled?'Distribuição atual.':'Distribuição completa.';
    if(submit&&!save.disabled){
     save.disabled=true;
     apply(plan);close();
    }
   }catch(e){warn(e)}
  }
  function draw(){
   distributionGrid.replaceChildren();headers.length=steps.length=0;
   const countNow=Number(count.value);
   distributionGrid.classList.toggle('wm-single',countNow===1);
   const head=node('div',null,'wm-line wm-head');head.append(node('span','Fragrância'));
   for(let i=0;i<countNow;i++){const h=node('b');headers.push(h);head.append(h)}
   distributionGrid.append(head);
   list.forEach(f=>{
    const row=node('div',null,'wm-line');row.append(node('span',f.name,'wm-label'));
    for(let i=0;i<countNow;i++){
     const field=node('div',null,'wm-step'),input=node('input');
     input.type='number';input.inputMode='numeric';input.step='1';input.min='0';
     input.value=String(values[i].get(f.id)??0);
     input.dataset.wmBox=String(i);input.dataset.wmId=f.id;
     const label=f.name+' · Caixa '+(i+1);
     input.setAttribute('aria-label','Doses de '+label);
     const onInput=()=>{
      const v=input.validity.badInput||!input.validity.valid?NaN:input.value===''?0:input.valueAsNumber;
      values[i].set(f.id,v);refresh();
     };
     input.addEventListener('input',onInput);
     input.addEventListener('blur',()=>{if(input.value===''&&!input.validity.badInput)input.value='0'});
     const adjust=d=>{input.value=String(Math.max(0,(values[i].get(f.id)||0)+d));onInput()};
     const minus=button('−','wm-minus',()=>adjust(-1)),plus=button('+','wm-plus',()=>adjust(1));
     minus.setAttribute('aria-label','Retirar uma dose de '+label);plus.setAttribute('aria-label','Acrescentar uma dose de '+label);
     steps.push({minus,plus,i,f});field.append(minus,input,plus);row.append(field);
    }
    distributionGrid.append(row);
   });
   refresh();
  }
  let lastPair;
  count.onchange=()=>{
   if(count.value==='1'){
    lastPair=values.map(m=>new Map(m));
    for(const [id,q] of values[1])values[0].set(id,(values[0].get(id)??0)+q);
    values[1].clear();
    lastPair.merged=new Map(values[0]);
   }else if(lastPair){
    const same=list.every(f=>(lastPair.merged.get(f.id)??0)===(values[0].get(f.id)??0));
    if(same){values[0]=lastPair[0];values[1]=lastPair[1]}
    lastPair=null;
   }
   draw();
  };
  total.oninput=pack.onchange=()=>refresh();
  draw();s.dlg.showModal();
 }
 function productFor(line){
  const found=db.products.filter(p=>p.code===line.code);
  const p=found[0];
  return found.length===1&&line.code&&p.name===line.name&&productUsableV1803(p)&&productManufacturedV130(p)&&
   productProductionTypeV130(p)==='wax_melt'&&!p.fragranceLibraryPolicyV1&&!line.fragranceLibraryPolicyV1&&
   line.fulfillment!=='ready'&&(!line.type||line.type==='product')?p:null;
 }
 function settings(line){
  const product=productFor(line);
  if(!product)throw Error('Confirma a ficha do wax melt antes de distribuir as doses.');
  if(line.directSaleOptionsV19158?.fragrance)
   throw Error('Retira a fragrância da personalização do artigo antes de distribuir as doses por caixa.');
  return {line,product,library:db.settings.manualFragranceLibraryV1||[],packages:db.packaging||[]};
 }
 function editCart(line){
  const config=settings(line),{product,library}=config;
  const session=manualOrderSessionV1,owner=cloudUser?.id,lock=lockRevisionV1;
  const stamp=()=>JSON.stringify([cart,productFor(line),db.productRecipes[line.code],db.packaging,db.settings.manualFragranceLibraryV1]);
  const start=stamp();
  const check=()=>{
   if(!orderEditorAvailableV2()||lockRevisionV1!==lock||manualOrderSessionV1!==session||cloudUser?.id!==owner||
      localAccountMismatchV1()||savingManualOrderV19244||!cart.includes(line)||start!==stamp()||!document.getElementById('sale')?.classList.contains('active'))
    throw Error('O carrinho ou a ficha mudou. Reabre a distribuição.');
   if(cart.some(i=>i!==line&&(i.waxMeltDraftV1||i.code===line.code))||cart.some(i=>i.fulfillment==='ready'))
    throw Error('Usa uma única linha para as doses de wax melts e separa as peças prontas.');
  };
  const redraw=()=>{renderCart();renderPicker();root.aeManualTabV1?.capture()};
  open({...config,initial:line.waxMeltDraftV1?.boxes,check,
   prepare(boxes,qty){
    const orderId='DISTRIBUICAO-'+manualOrderSessionV1;
    const next=root.WaxMeltBoxes.cartLine({...line,qty},{orderId,product,library,recipe:db.productRecipes[line.code],boxes,totalDoses:qty,state:db});
    const items=cart.map(i=>{
     if(i===line)return next;
     const recipe=root.FragranceLedger.recipeFragrance(db.productRecipes[i.code]||[],db.stock);
     if(!recipe||!i.fragranceGroupsV1)return i;
     try{return root.FragranceLedger.lineSelection(i,recipe,library)}
     catch{throw Error('Confirma primeiro as fragrâncias do artigo '+i.name+'.')}
    });
    waxOrderWithDosesV1({id:orderId,delivery:'rascunho',items,status:'Pedido'},line.code,boxes,'create');
    return next;
   },
   apply(next){check();Object.assign(line,next);redraw()},
   detach:line.waxMeltDraftV1?()=>{delete line.waxMeltDraftV1;redraw()}:null
  });
 }
 function mountCart(row,line){
  if(!line.waxMeltDraftV1&&!productFor(line))return;
  const panel=node('div',null,'wm-cart'),boxes=line.waxMeltDraftV1?.boxes;
  if(boxes){
   const input=row.querySelector('input[onchange^="setDirectOrderLineQty"]');
   if(input){input.readOnly=true;input.title='Altera o total em Editar caixas'}
   const totals=boxes.map(b=>b.doses.reduce((a,d)=>a+d.qty,0));
   panel.append(node('span',boxes[0].box+' · '+totals.join(' + ')+' doses'));
  }
  panel.append(button(boxes?'Editar caixas':'Distribuir por caixas','wax-cart',()=>editCart(line)));
  row.append(panel);
 }
 async function compare(order){
  const s=shell('Comparar caixas','Encomenda '+order.id);
  const current=()=>active===s&&s.dlg.open;
  const fail=error=>{
   if(!current())return;
   s.busy=false;s.dlg.querySelector('[data-wm-close]').disabled=false;
   s.body.replaceChildren(node('p','Antes de confirmar, volta a abrir a comparação na ficha da encomenda.'));
   s.bottom.replaceChildren(s.status);s.status.classList.add('wm-error');
   s.status.textContent=error.message||'Não foi possível confirmar a distribuição.';
  };
  s.status.textContent='A verificar a encomenda e as reservas…';
  s.dlg.showModal();
  try{
   const review=await root.WaxMeltOrderSave.review(order,current);
   if(!current())return;
   const grid=node('div',null,'wm-versions');
   const radios=[];
   let selected=review.same?'remote':'';
   const save=button(review.same?'Confirmar sincronização':'Confirmar escolha','wm-resolve',async()=>{
    if(!current()||!selected||s.busy)return;
    const choice=selected;
    s.busy=true;save.disabled=true;
    s.dlg.querySelector('[data-wm-close]').disabled=true;
    for(const input of radios)input.disabled=true;
    s.status.textContent='A confirmar a distribuição…';
    try{await review.choose(choice)}catch(error){fail(error);return}
    if(!current())return;
    close();
    try{
     refreshOperationalViewsV1413('wax_melt_review');
     showOrder(order.id);renderCloudUI();
     toast(review.same?'Distribuição confirmada.':choice==='local'?'Distribuição deste dispositivo guardada na Cloud.':'Distribuição da Cloud recebida neste dispositivo.');
    }catch{operationWarning('Distribuição confirmada. Reabre a ficha da encomenda.')}
   },'wm-primary');
   save.disabled=!selected;
   for(const [key,title] of [['local','Neste dispositivo'],['remote','Na Cloud']]){
    if(review.same&&key==='local')continue;
    const panel=node('label',null,'wm-version');
    panel.dataset.wmVersion=key;
    const header=node('span',null,'wm-version-title');
    if(!review.same){
     const input=node('input');input.type='radio';input.name='wm-choice';input.value=key;
     input.dataset.wmChoice=key;input.setAttribute('aria-label',title);
     input.onchange=()=>{
      if(!input.checked||s.busy)return;
      selected=key;save.disabled=false;
      s.status.textContent=key==='local'?'A distribuição deste dispositivo vai substituir a da Cloud.':
       'A distribuição da Cloud vai substituir a edição pendente neste dispositivo.';
     };
     radios.push(input);header.append(input);
    }
    header.append(node('strong',review.same?'Distribuição já guardada':title));
    const boxes=node('span',null,'wm-compare-boxes');
    panel.append(header,node('span',review[key][0].name,'wm-box-pack'),boxes);
    review[key].forEach((group,i)=>{
     const box=node('span');
     box.append(node('strong','Caixa '+(i+1)+' · '+group.total+(group.total===1?' dose':' doses'),'wm-box-title'));
     for(const scent of group.scents){
      const line=node('span',null,'wm-count-line');
      line.append(node('span',scent.name),node('b',String(scent.qty)));box.append(line);
     }
     boxes.append(box);
    });
    grid.append(panel);
   }
   s.body.append(node('p',review.same?'As duas versões coincidem. Podes retirar esta encomenda da fila sem repetir o envio.':
    'Escolhe a distribuição a manter. Se fechares sem confirmar, a edição fica pendente.'));
   if(review.same)grid.classList.add('wm-same');
   s.body.append(grid);
   s.status.textContent=review.same?'A Cloud já tem esta distribuição.':'Ainda não escolheste uma versão.';
   s.bottom.append(save);
  }catch(error){fail(error)}
 }
 function mountOrder(host,order,produced){
  if(!host||order.voidedAt||order.status==='Cancelado'||order.promoReconciliationPending||
     ['online_store','direct_sale'].includes(order.source))return;
  const code=order.waxMeltProductCodeV1;
  host.classList.add('wm-actions');
  if(code&&order._rid&&!produced&&!order.productionStartedAt&&['Pedido','Confirmada'].includes(order.status)&&
     root.relIsOrderPending?.(order))
   host.append(button('Comparar caixas','wax-compare',()=>compare(order)));
  if(!produced&&!order.statusHistory?.some(s=>['Em produção','Produção'].includes(s?.to))&&!order.productionStartedAt&&!order.readyAt&&!order.deliveredAt&&!order.catalogExtrasV1&&
    !order.items.some(i=>i.fulfillment==='ready')&&(code?['Pedido','Confirmada'].includes(order.status):
    order.status==='Pedido'&&!order.box&&!order.boxes&&!order.thematicBoxes?.length)){
   for(const line of order.items){
    if((code&&code!==line.code)||!productFor(line)||order.items.filter(i=>i.code===line.code).length!==1)continue;
    host.append(button(code?'Editar caixas':'Distribuir por caixas · '+line.name,'wax-edit',()=>{
     const guard=root.WaxMeltOrderSave.begin(order);
     open({...settings(line),order,check:guard.check,initial:code?waxOrderBoxesV1(order):[],
      prepare:boxes=>waxOrderWithDosesV1(order,line.code,boxes,'edit'),
      apply(next){
       guard.commit(next);showOrder(order.id);toast('Distribuição guardada na encomenda.');
      }
     });
    }));
   }
  }
  if(code)host.append(button('Cartão A6','wax-card',()=>{
   const guard=root.WaxMeltOrderSave.begin(order,true);
   card(order,guard.check).catch(e=>toast(e.message));
  }));
  host.hidden=!host.childElementCount;
 }
 root.WaxMeltOrderUI=Object.freeze({mountCart,mountOrder,open,card,close});
})(typeof window==='object'?window:globalThis);
