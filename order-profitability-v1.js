/* Leitura interna da ficha e dos Relatórios. Os totais comerciais, as conciliações e
   a aceitação de desvios de produção pertencem aos cálculos originais da aplicação. */
(function(){
'use strict';
const list=x=>Array.isArray(x)?x:[];
const number=x=>(typeof x==='number'||typeof x==='string'&&x.trim()!=='')&&Number.isFinite(Number(x));
const value=x=>number(x)&&Number(x)>=0;
const cents=x=>Math.round((Number(x)+Number.EPSILON)*100);
const money=x=>Number.isSafeInteger(x)&&x>=0;
const close=(a,b)=>Math.abs(a-b)<.005;
const sum=rows=>rows.reduce((n,r)=>n+r[1],0);
const valid=(o)=>!!o?.id&&!['Cancelado','Cancelada'].includes(o.status)&&!o.voidedAt&&!o.promoReconciliationPending?.newOrder;
const components=['materials','labor','fixed','other'];

// As simulações por quantidade guardam estes dois custos à parte, já incluídos
// no custo unitário. Não usar a percentagem de desperdício atual num lote antigo.
function savedDetails(order,verified){
 let waste=0,packaging=0,hasWaste=false,hasPackaging=false,manual=false,estimated=false;
 let complete=true;
 for(const [i,line] of order.items.entries()){
  if(['quote_discount','quote_adjustment','quote_extra'].includes(line.type))continue;
  const known=verified?.(line,order,i);
  if(known){
   manual||=!!known.manual;estimated||=!!known.estimated;
   continue;
  }
  const s=line.costBreakdownSnapshotV1769,q=line.quantityPricingSnapshot;
  if(s?.estimated)estimated=true;
  const byLot=q&&value(q.units)&&Number(q.units)>0&&components.every(k=>value(q[k+'Cost']));
  const split=s?components.every(k=>value(s[k])):byLot;
  if(!split||s?.total!=null&&(!value(s.total)||!close(Number(s.total),Number(line.cost)))){complete=false;continue}
  if(!byLot||!value(q.wasteCost)||!value(q.packagingCost)||!value(q.costTotal))continue;
  const units=Number(q.units);
  const knownLot=components.reduce((n,k)=>n+Number(q[k+'Cost']),0)+Number(q.wasteCost)+Number(q.packagingCost);
  if(!close(knownLot,Number(q.costTotal))||!close(Number(line.cost)*units,knownLot)||
     (s&&!components.every(k=>close(Number(s[k])*units,Number(q[k+'Cost'])))))continue;
  const scale=Number(line.qty)/units;
  waste+=Number(q.wasteCost)*scale;packaging+=Number(q.packagingCost)*scale;
  hasWaste=true;hasPackaging=true;
 }
 return {complete,manual,estimated,waste:hasWaste?cents(waste):null,packaging:hasPackaging?cents(packaging):null};
}
function extrasValid(extras){
 if(extras==null)return true;
 if(!Array.isArray(extras.items)||!money(extras.total_cents)||!money(extras.cost_cents))return false;
 let cost=0,price=0;
 for(const x of extras.items){
  if(!money(x?.price_cents)||!money(x?.cost_cents)||!Number.isSafeInteger(x.qty)||x.qty<=0)return false;
  cost+=x.qty*x.cost_cents;price+=x.qty*x.price_cents;
 }
 return cost===extras.cost_cents&&price===extras.total_cents;
}
function unavailable(reason){
 return {state:'missing',label:'Dados em falta',cost:null,profit:null,margin:null,notes:[reason],sales:[],costs:[],comparison:[]};
}
function calculate(order,api){
 if(!valid(order))return unavailable('A encomenda está anulada ou a aguardar confirmação.');
 if(!list(order.items).length||!order.items.some(l=>l&&!['quote_discount','quote_adjustment'].includes(l.type))||
    order.items.some(l=>!l||!value(l.qty)||Number(l.qty)<=0||!number(l.price)||
     (Number(l.price)<0&&!['quote_discount','quote_adjustment'].includes(l.type))))
  return unavailable('Revê os artigos, as quantidades e os preços guardados.');
 const online=order.source==='online_store';
 if([order.discountTotal,...(online?[order.subtotal,order.total,order.thematicExtra,order.fulfillmentFee??order.deliveryFee]:[])].some(x=>x!=null&&!value(x)))
  return unavailable('Revê os preços e descontos guardados na encomenda.');
 if(!extrasValid(order.catalogExtrasV1))return unavailable('O preço ou o custo guardado dos extras não coincide com as quantidades.');
 const c=api.order(order);
 if(!c.boxReplaced&&((order.box&&(!value(order.boxes)||Number(order.boxes)<=0))||
   (order.boxes!=null&&(!value(order.boxes)||!Number.isInteger(Number(order.boxes))))||
   (Number(order.boxes)>0&&!value(order.boxCostSnapshot))))
  return unavailable('Falta confirmar a quantidade ou o custo histórico da embalagem.');
 const b=api.components(order);
 if(c.missingCost||b.missing||![c.total,c.cost,c.itemCost,b.total,b.plannedMaterials,b.labor,b.fixed,b.other].every(value))
  return unavailable('Falta o custo histórico de um ou mais artigos. Revê os registos no Mapa de Fundos.');
 const discounts=api.discounts([order]),fees=api.gateway(order);
 const ids=new Set();
 for(const fee of fees.rows){
  if(!value(fee?.total)||fee.paymentId&&ids.has(fee.paymentId))return unavailable('Revê as comissões de pagamento em falta ou repetidas.');
  if(fee.paymentId)ids.add(fee.paymentId);
 }
 const saved=savedDetails(order,api.verified);
 const notes=[],sales=[],costs=[],comparison=[];
 const sale=cents(c.total),extras=cents(c.catalogExtraTotal),shipping=online?cents(c.fulfillmentFee):0,themed=online?cents(c.thematicExtra):0;
 const quoteReductions=cents(discounts.total)-cents(c.discountTotal);
 sales.push(['Artigos antes dos descontos',cents(c.subtotal)+quoteReductions]);
 for(const [title,amount] of [['Vouchers utilizados',discounts.used],['Vouchers reservados',discounts.reserved],
  ['Outros descontos',discounts.other],['Códigos por classificar',discounts.unknown]])
  if(amount)sales.push([title,-cents(amount)]);
 if(themed)sales.push(['Personalização temática',themed]);
 if(extras)sales.push(['Sacos e extras cobrados',extras]);
 if(shipping)sales.push(['Portes cobrados',shipping]);
 const difference=sale-sum(sales);
 if(difference)sales.push([Math.abs(difference)<=1?'Arredondamento':'Diferença para o total guardado',difference]);
 if(shipping)notes.push('Os portes cobrados entram na venda. O custo da deslocação não está individualizado.');
 const item=cents(c.itemCost),box=cents(c.boxCost),extrasCost=cents(c.catalogExtraCost);
 const split=[['Materiais das fichas',cents(b.plannedMaterials-c.boxCost)],['Trabalho',cents(b.labor)],
  ['Custos fixos imputados',cents(b.fixed)],['Outros custos dos artigos',cents(b.other)]];
 if(saved.waste!==null)split.push(['Desperdício previsto no lote',saved.waste]);
 if(saved.packaging)split.push(['Embalagem incluída no lote',saved.packaging]);
 const residual=item-sum(split);
 const details=saved.complete&&residual>=-2&&split.every(([,n])=>money(n));
 if(details){
  costs.push(...split.filter(([,n])=>n));
  if(residual)costs.push([Math.abs(residual)<=2?'Arredondamento dos artigos':'Custo guardado sem discriminação',residual]);
 }else{
  costs.push(['Custo dos artigos',item]);
  notes.push('O custo guardado não tem uma repartição fiável. Mantém-se o total histórico.');
 }
 if(c.boxReplaced)notes.push('Os extras substituem a embalagem da encomenda. Os materiais das fichas mantêm-se.');
 else if(Number(order.boxes)>0)costs.push(['Embalagem da encomenda',box]);
 if(order.catalogExtrasV1?.items.length)costs.push(['Custo dos sacos e extras',extrasCost]);
 // O Dashboard retira os extras ao custo de produção antes da comparação.
 // Substituir apenas a parcela de materiais aceite pela regra existente.
 const recorded=value(b.recordedMaterials),applied=!!(recorded&&details&&b.productionMaterials&&number(b.materialVariance));
 const variance=applied?cents(b.materialVariance):0;
 if(recorded){
  if(details)comparison.push(['Materiais previstos com embalagem',cents(b.plannedMaterials)]);
  comparison.push(['Materiais registados com embalagem',cents(b.recordedMaterials)]);
  if(details&&number(b.materialVariance))comparison.push([applied?'Desvio aplicado':'Desvio por conciliar',cents(b.materialVariance)]);
  if(!applied)notes.push('O consumo registado precisa de conferência. O resultado mantém o custo previsto.');
 }
 if(variance)costs.push(['Acerto de materiais da produção',variance]);
 const fee=cents(fees.fee);
 if(fee)costs.push(['Comissões de pagamento',fee]);
 const cost=cents(c.cost+(applied?b.materialVariance:0))+fee;
 const rounding=cost-sum(costs);
 if(Math.abs(rounding)>2||!money(cost)||!money(sale))return unavailable('Os custos ou os totais não coincidem. Confirma a ficha.');
 if(rounding)costs.push(['Arredondamento do total',rounding]);
 if(saved.manual)notes.push('Inclui valores conciliados no Mapa de Fundos.');
 const waste=list(api.waste?.(order));
 if(waste.length){
  for(const row of waste)notes.push('Desperdício registado · '+row.item+' · '+row.qty+(row.unit?' '+row.unit:'')+'.');
  notes.push('Confirma se estas perdas já entraram na produção. Não foi acrescentado um custo sem confirmação.');
 }else notes.push('Sem registo de desperdício real ligado à encomenda. Não se repartem perdas gerais do stock.');
 if(fee)notes.push('As comissões da encomenda entram uma única vez. O resumo do período mostra as taxas nas saídas de caixa.');
 if(details&&residual>2)notes.push('Mantém-se o custo total guardado. A parte sem detalhe pode explicar diferenças face ao resumo do período.');
 const conflict=recorded&&!applied||Math.abs(difference)>1||waste.length>0;
 const observed=applied&&!b.estimated&&!saved.estimated&&order.status==='Entregue'&&!shipping&&!saved.waste&&residual<=2&&!fees.rows.some(f=>f.calculated);
 const reconciled=order.source==='direct_sale'&&saved.manual&&details&&!saved.estimated&&!b.productionMaterials&&order.status==='Entregue';
 const state=conflict?'review':observed?'recorded':reconciled?'reconciled':'estimate';
 const label={recorded:'Consumo registado',reconciled:'Custo conciliado',estimate:'Estimativa',review:'A conferir'}[state];
 if(observed)notes.push('Consumos registados na produção. Trabalho e custos fixos seguem a repartição guardada.');

 if(!recorded&&order.source!=='direct_sale')notes.push('Sem consumo valorizado por encomenda. Usa-se o custo guardado nos artigos.');
 const profit=sale-cost;
 return {state,label,sale,cost,profit,margin:sale>0?profit/sale:null,sales,costs,comparison,notes,applied};
}
function periodOrders(orders,period,open){
 return list(orders).filter(o=>valid(o)&&period.matchDate(o.delivery||o.created)&&(open?o.status!=='Entregue':o.status==='Entregue'))
  .sort((a,b)=>String(b.delivery||b.created||'').localeCompare(String(a.delivery||a.created||''))||String(a.id).localeCompare(String(b.id)));
}
if(typeof module!=='undefined'&&module.exports){module.exports={calculate,periodOrders};return}
const node=(tag,text,cls)=>{
 const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
};
const amount=n=>reportCostLabelV20261202(n==null?null:n/100);
const margin=n=>reportCostLabelV20261202(n,true);
const api={
 order:o=>calcOrder(o),components:o=>dashboardOrderCostComponentsV1769(o),discounts:rows=>reportDiscounts(rows),
 gateway:o=>orderGatewaySummaryV12621(o),verified:(...args)=>window.aeFundsVerifiedLineCostV20261206?.(...args),
 waste:o=>list(db.stockMoves).filter(m=>m?.type==='waste'&&!m.voidedAt&&m.orderId===o.id&&m.item&&value(m.qty)&&Number(m.qty)>0)
};
function inspect(o){
 try{return calculate(o,api)}
 catch{return unavailable('Não foi possível conciliar os custos desta encomenda.')}
}
function available(){
 return orderEditorAvailableV2()&&!localAccountMismatchV1();
}
function card(o,result,fromReport=false){
 const box=node('details','','ae-opv1 ae-order-detail-section'),head=node('summary');
 box.dataset.section='Rentabilidade';
 const text=node('span'),metrics=node('strong',result.profit==null?'N/D':amount(result.profit)+' · '+margin(result.margin),'op-result');
 text.append(node('b',fromReport?String(o.id):'Rentabilidade da encomenda'),node('small',(fromReport?o.status+' · ':'')+result.label));
 if(result.profit<0)metrics.classList.add('op-loss');
 head.append(text,metrics);box.append(head);
 box.addEventListener('toggle',()=>{
  if(!box.open||box.children.length>1||!available())return;
  const body=node('div','','op-body');
  function group(title,lines,total){
   if(!lines.length)return;
   const dl=node('dl');
   for(const [label,n] of [...lines,...(total?[total]:[])]){
    const row=node('div');
    if(total&&dl.children.length===lines.length)row.className='op-total';
    row.append(node('dt',label),node('dd',amount(n)));dl.append(row);
   }
   body.append(node('h4',title),dl);
  }
  group('Venda',result.sales,['Total da encomenda',result.sale]);
  group('Custos',result.costs,['Custo total',result.cost]);
  group('Conferência da produção',result.comparison);
  if(result.profit!=null)body.append(node('p','Resultado calculado · '+amount(result.profit)+' · Margem '+margin(result.margin),'op-bottom'));
  for(const note of result.notes)body.append(node('p',note,'op-note'));
  box.append(body);
 });
 return box;
}
function detail(root){
 const layout=root.querySelector('.ae-order-detail-layout');
 if(!layout||layout.querySelector('.ae-opv1')||!available())return;
 const id=root.dataset.orderId,orders=list(db.orders).filter(o=>String(o.id)===id);
 if(orders.length!==1)return;
 const order=orders[0],totals=layout.querySelector('.totalbox');
 if(!totals)return;
 const old=[...totals.querySelectorAll('.mini')].find(x=>x.querySelector('span')?.textContent.trim()==='Margem');
 if(!valid(order)){if(old)old.hidden=true;return}
 const result=inspect(order);
 if(old){
  old.querySelector('span').textContent=['recorded','reconciled'].includes(result.state)?'Margem calculada':result.state==='missing'?'Margem indisponível':'Margem estimada';
  const strong=old.querySelector('strong');if(strong)strong.textContent=margin(result.margin);
 }
 totals.after(card(order,result));
}
function report(kpis){
 const screen=kpis.closest('#reports'),panel=node('details','','ae-opv1-report card');
 panel.id='orderProfitabilityV1';
 panel.append(node('summary','Rentabilidade por encomenda'));
 const controls=node('div','','op-controls'),range=node('small'),select=node('select');
 select.setAttribute('aria-label','Estado das encomendas');
 select.add(new Option('Entregues','delivered'));select.add(new Option('Em aberto','open'));
 const prev=node('button','Anterior','btn'),next=node('button','Seguinte','btn'),rows=node('div');
 prev.type=next.type='button';range.setAttribute('role','status');
 controls.append(select,prev,next);
 panel.append(controls,range,rows);kpis.after(panel);
 let page=0,periodKey='';
 function render(){
  rows.replaceChildren();
  if(!panel.open||!available()||screen&&!screen.classList.contains('active'))return;
  const period=reportPeriodV1927();
  if(periodKey!==period.pref){periodKey=period.pref;page=0}
  const data=periodOrders(db.orders,period,select.value==='open');
  const size=8;
  page=Math.min(Math.max(0,page),Math.max(0,Math.ceil(data.length/size)-1));
  const start=page*size,end=Math.min(start+size,data.length);
  prev.disabled=page===0;next.disabled=end>=data.length;
  range.textContent=period.pref+' · '+(data.length?(start+1)+'–'+end+' de '+data.length:'Sem encomendas nesta seleção');
  for(const order of data.slice(start,end))rows.append(card(order,inspect(order),true));
 }
 panel.addEventListener('toggle',render);
 select.addEventListener('change',()=>{page=0;render()});
 prev.addEventListener('click',()=>{page--;render()});next.addEventListener('click',()=>{page++;render()});
 const changes=new MutationObserver(()=>{if(panel.open)render()});
 changes.observe(kpis,{childList:true});
 if(screen)changes.observe(screen,{attributes:true,attributeFilter:['class']});
 return panel;
}
function init(){
 const root=document.getElementById('orderDetail'),kpis=document.getElementById('reportKpis'),gate=document.getElementById('authGateV1880');
 if(root){new MutationObserver(()=>detail(root)).observe(root,{childList:true});detail(root)}
 const panel=kpis&&!document.getElementById('orderProfitabilityV1')?report(kpis):null;
 if(gate)new MutationObserver(()=>{
  if(available())return;
  if(panel)panel.open=false;
  root?.querySelector('.ae-opv1')?.remove();
 }).observe(gate,{attributes:true,attributeFilter:['class']});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
