/* Planeamento em memória. Os compromissos e o consumo continuam no FragranceLedger. */
(function(root,factory){
 'use strict';
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./fragrance-ledger.js'));
 else root.WaxMeltBoxes=factory(root.FragranceLedger);
})(typeof window==='object'?window:globalThis,function(ledger){
 'use strict';
 const text=x=>typeof x==='string'&&x.trim()!==''&&x.trim()===x;
 const key=x=>x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
 const positive=x=>Number.isSafeInteger(x)&&x>0;
 const signature=rows=>JSON.stringify(rows.map(r=>[r?.item,r?.qtyPerUnit??r?.qty,r?.unit]));

 function checkPackaging(state,boxes){
  const name=boxes?.[0]?.box;
  if(!Array.isArray(boxes)||!text(name)||!Array.isArray(state?.packaging))
   throw Error('Confirma a referência e a capacidade na ficha da embalagem.');
  const packs=state.packaging.filter(p=>typeof p?.name==='string'&&key(p.name)===key(name)),pack=packs[0];
  if(packs.length!==1||pack.name!==name||!positive(pack.capacity)||
     !boxes.every(b=>b?.box===name&&b.capacity===pack.capacity))
   throw Error('Confirma a referência e a capacidade na ficha da embalagem.');
  return pack;
 }

 function plan({orderId,product,library,recipe,boxes,totalDoses,state}={}){
  if(!ledger||!Array.isArray(library)||library.some(row=>!row)||!Array.isArray(state?.stock)||!Array.isArray(state.orders)||
     !Array.isArray(state.productionRuns)||!state.productRecipes||typeof state.productRecipes!=='object'||Array.isArray(state.productRecipes))
   throw Error('Confirma a biblioteca, o stock e as encomendas em curso.');
  if(!text(orderId)||state.orders.some(o=>o?.id===orderId))throw Error('Indica uma referência de encomenda nova.');
  if(!text(product?.name)||!text(product.code)||product.fragranceLibraryPolicyV1||product.manufactured===false)
   throw Error('Confirma o produto a fabricar.');
  if(!positive(totalDoses))throw Error('Indica um total inteiro e positivo de doses.');
  if(!Array.isArray(boxes)||boxes.length<1||boxes.length>2||!text(boxes[0]?.box))
   throw Error('Indica uma ou duas caixas identificadas.');
  const box=boxes[0].box;
  // Um plano isolado pode não ter fichas. Se existem, a referência e o
  // limite têm de coincidir antes de calcular a seleção das fragrâncias.
  if(Object.hasOwn(state,'packaging'))checkPackaging(state,boxes);
  if(!Array.isArray(recipe)||!recipe.length)throw Error('Falta a ficha técnica.');
  if(Object.hasOwn(state.productRecipes,product.code)){
   const current=state.productRecipes[product.code];
   if(!Array.isArray(current)||current.some(r=>!Number.isFinite(r?.qty)||r.qty<=0||r.qtyPerUnit!=null&&r.qty!==r.qtyPerUnit)||signature(current)!==signature(recipe))
    throw Error('A ficha técnica mudou. Volta a calcular a distribuição.');
  }
  const stockFor=name=>state.stock.filter(r=>typeof r?.name==='string'&&key(r.name)===key(name));
  if(stockFor(box).length>1)throw Error('Há várias embalagens com a mesma referência.');
  const physicalBox=stockFor(box)[0];
  if(physicalBox&&(physicalBox.name!==box||physicalBox.unit!=='un'))
   throw Error('Confirma a referência exata da embalagem e a unidade no Stock.');
  for(const part of recipe){
   const quantity=part?.qtyPerUnit??part?.qty;
   if(!text(part?.item)||!Number.isFinite(quantity)||quantity<=0)throw Error('Confirma a ficha técnica e as quantidades.');
   if(key(part.item)===key(box))throw Error('A caixa já está incluída na ficha técnica.');
   const matches=stockFor(part.item);
   if(matches.length>1)throw Error('Há várias matérias-primas com a mesma referência.');
   if(matches.length&&matches[0].name!==part.item)throw Error('Confirma a referência exata da matéria-prima no Stock.');
   if(matches[0]?.unit&&part.unit&&key(matches[0].unit)!==key(part.unit))
    throw Error('A unidade da ficha técnica diverge da unidade em stock.');
   if(/^fragrancias?(?: |$)/.test(key(part.item))&&Number(quantity.toFixed(6))!==quantity)
    throw Error('Confirma a precisão da quantidade de fragrância.');
  }
  const fragrance=ledger.recipeFragrance(recipe,state.stock);
  if(!fragrance)throw Error('A ficha técnica não identifica a fragrância por dose.');
  if(fragrance.unit!=='ml')throw Error('A conversão de gramas em ml exige densidade confirmada.');
  const committed=ledger.fragranceCommitments(state,state.orders.filter(o=>!o?.voidedAt));
  if(!committed)throw Error('Não foi possível confirmar as reservas de fragrâncias.');

  const groups=new Map(),thematicBoxes=[];
  let sum=0;
  for(const b of boxes){
   if(b?.box!==box)throw Error('Usa uma única referência de embalagem por encomenda.');
   if(!positive(b.capacity)||b.capacity!==boxes[0].capacity||!Array.isArray(b.doses)||!b.doses.length)
    throw Error('Confirma a capacidade e o conteúdo de cada caixa.');
   if(b.doses.length>5)throw Error('O cartão admite até cinco fragrâncias distintas por caixa.');
   const seen=new Set(),doses=[];
   let filled=0;
   for(const dose of b.doses){
    if(!text(dose?.id)||!positive(dose.qty))throw Error('Indica a fragrância e um número inteiro e positivo de doses.');
    if(seen.has(dose.id))throw Error('Agrupa as doses da mesma fragrância dentro de cada caixa.');
    seen.add(dose.id);
    filled+=dose.qty;
    if(filled>b.capacity)throw Error('A distribuição excede a capacidade da caixa.');
    const matches=library.filter(row=>row?.id===dose.id),row=matches[0];
    if(matches.length!==1||!text(row.name)||row.archived)throw Error('Fragrância desconhecida, repetida ou arquivada.');
    if(library.some(other=>other!==row&&!other?.archived&&typeof other?.name==='string'&&key(other.name)===key(row.name)))
     throw Error('Há várias fragrâncias com o mesmo nome. Confirma a referência.');
    doses.push({id:row.id,name:row.name,qty:dose.qty});
    groups.set(row.id,(groups.get(row.id)||0)+dose.qty);
   }
   sum+=filled;
   if(sum>totalDoses)throw Error('As caixas excedem o total de doses solicitado.');
   const message=['Caixa '+(thematicBoxes.length+1),...doses.map(d=>d.qty+' × '+d.name)].join(' · ');
   thematicBoxes.push({box,qty:1,capacity:b.capacity,waxMeltDosesV1:doses,
    unidades:[{name:product.name,qty:filled}],personalization:{message}});
  }
  if(sum!==totalDoses)throw Error('Distribui o total de doses solicitado pelas caixas.');

  // A mesma fragrância pode estar nas duas caixas. Só a linha agregada consome stock.
  const selection=ledger.captureSelection(library,Array.from(groups,([id,qty])=>({id,qty})),totalDoses,fragrance);
  // Não transportar marcadores de venda de stock pronto ou linhas de orçamento.
  const items=[{name:product.name,code:product.code,qty:totalDoses,fragranceSelectionV1:selection}];
  const order={id:orderId,items,thematicBoxes,box,boxes:thematicBoxes.length};
  // Usa o mesmo cálculo de microlitros e a mesma precisão da encomenda confirmada.
  const required=ledger.fragranceCommitments(state,[{...order,status:'Confirmada'}]);
  if(!required||required.size!==groups.size)throw Error('Confirma a precisão em ml e a referência de produção.');
  for(const [id,amount] of required){
   const row=library.find(r=>r.id===id);
   const availability=ledger.fragranceAvailability(row,library,committed);
   if(!availability.eligible||availability.free<amount)throw Error('Fragrância indisponível ou sem saldo livre suficiente: '+row.name+'.');
  }
  return order;
 }
 // A linha de venda já vem do carrinho, com preço e custo por dose. O plano não define preços.
 function cartLine(line,input){
  if(line?.code!==input.product?.code||line?.name!==input.product?.name||line.qty!==input.totalDoses||
     !Number.isFinite(line.price)||line.price<0||line.fulfillment==='ready'||line.fragranceLibraryPolicyV1)
   throw Error('Confirma o artigo, o preço por dose e a quantidade do carrinho.');
  const result=plan(input);
  const pack=checkPackaging(input.state,result.thematicBoxes);
  if(!Number.isFinite(pack.cost)||pack.cost<0)
   throw Error('Confirma o custo e a capacidade da embalagem.');
  const groups=result.items[0].fragranceSelectionV1.map(({id,qty})=>({id,qty}));
  return {...line,fragranceGroupsV1:groups,fragranceSelectionV1:result.items[0].fragranceSelectionV1,
   waxMeltDraftV1:{boxCost:pack.cost,boxes:result.thematicBoxes.map(b=>({
    box:b.box,capacity:b.capacity,doses:b.waxMeltDosesV1.map(({id,qty})=>({id,qty}))
   }))}};
 }
 return {plan,cartLine,checkPackaging};
});
