/* ArtEssencia — Mapa de Fundos V1.9.140
   Reservas calculadas a partir do Caixa. Não cria nem altera pagamentos. */
(function(){
'use strict';
const DEPTS=['materials','labor','expenses','fixed','profit','unclassified'];
const FUNDS_DEPTS=DEPTS.filter(k=>k!=='unclassified');
const LABEL={materials:'Materiais e embalagens',labor:'Mão de obra / salário',expenses:'Custos extras',fixed:'Custos fixos',profit:'Lucro',unclassified:'Pendente de conciliação histórica'};
const SOURCES=new Set(['order_payment','order_payment_correction','quote_payment']);
const TODAY=new Date();
const state={mode:'month',year:TODAY.getFullYear(),slot:TODAY.getMonth()+1,page:1,reconcileOrderId:null,reconcileMode:'pending'};
const PAGE_SIZE=15;
const euroC=c=>(Number(c||0)/100).toLocaleString('pt-PT',{style:'currency',currency:'EUR'});
const cents=n=>Number.isFinite(Number(n))?Math.round(Number(n)*100):0;
const date=v=>{const s=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s:''};
const base=()=>Object.fromEntries(DEPTS.map(k=>[k,0]));
const total=x=>DEPTS.reduce((a,k)=>a+(x[k]||0),0);
const distributed=x=>FUNDS_DEPTS.reduce((a,k)=>a+(x[k]||0),0);
const fill=(a,b)=>DEPTS.forEach(k=>a[k]+=(b[k]||0));

/* Conciliações históricas: guardadas em costMeta (já sincronizado pela Cloud),
   separadas da encomenda original, imutável para este efeito. */
const HISTORY_KEY='__fundsHistoricalLineCostsV1';
function reference(value){
 return typeof value==='string'||Number.isSafeInteger(value)?String(value).trim():'';
}
function historicalKey(order){return reference(order?.id)}
function inactiveOrder(o){
 return !o||o.voidedAt||o.promoReconciliationPending?.newOrder||['Cancelado','Cancelada'].includes(o.status);
}
// Índices temporários por leitura. Uma referência repetida nunca escolhe a primeira venda da lista.
function orderLinks(){
 const orders=new Map(),quotes=new Map(),records=new Map();
 function add(map,key,order){
  if(key)map.set(key,map.has(key)?null:order);
 }
 for(const o of Array.isArray(db?.orders)?db.orders:[]){
  add(orders,historicalKey(o),o);
  add(quotes,reference(o?.sourceQuoteId),o);
  add(records,reference(o?._rid),o);
 }
 for(const [id,o] of orders){
  const rid=reference(o?._rid);
  if(rid&&records.get(rid)!==o)orders.set(id,null);
 }
 return {orders,quotes};
}
function historicalFingerprint(line){
 return JSON.stringify([String(line?.code??''),String(line?.name??''),Number(line?.qty)||0,Number(line?.price)||0,Number(line?.cost)||0,String(line?.type||'')]);
}
/* 1.9.169 — A revisão do preço altera receita, não o custo comprovado.
   Aceitar a conciliação anterior apenas se o histórico da própria encomenda
   documentar esse preço e TODO o resto do fingerprint permanecer idêntico. */
function verifiedHistoricalPriceFingerprintV19169(line,order,index,recordedFingerprint){
 if(recordedFingerprint===historicalFingerprint(line))return true;
 const events=Array.isArray(order?.priceAdjustmentHistoryV19168)?order.priceAdjustmentHistoryV19168:[];
 let currentPrice=Number(line?.price);
 for(let i=events.length-1;i>=0;i--){
  const event=events[i];
  if(Number(event?.lineIndex)!==index)continue;
  if(String(event?.productCode??'')!==String(line?.code??'')||
    String(event?.productName??'')!==String(line?.name??''))return false;
  const previous=Number(event.previousPrice),updated=Number(event.newPrice);
  if(!Number.isFinite(previous)||previous<0||!Number.isFinite(updated)||updated<0||
    Math.abs(updated-currentPrice)>0.000001)return false;
  if(recordedFingerprint===historicalFingerprint({...line,price:previous}))return true;
  currentPrice=previous;
 }
 return false;
}
function historicalRecords(){
 const meta=db?.costMeta;
 const value=meta&&typeof meta==='object'&&!Array.isArray(meta)?meta[HISTORY_KEY]:null;
 return value&&typeof value==='object'&&!Array.isArray(value)?value:{};
}
function unknownHistoricalLineCost(line,order){
 return order?.source==='direct_sale'&&!!line&&(line.cost==null||line.cost===''||(line.readyCostStatusV20261202==='unknown'&&Number(line.cost)===0));
}
function manualHistoricalLineCost(line,order,index){
 if(!order?.id||!Number.isInteger(index))return null;
 const rec=historicalRecords()?.[historicalKey(order)]?.[String(index)];
 if(!rec||rec.source!=='manual_historical_verified'||!verifiedHistoricalPriceFingerprintV19169(line,order,index,rec.fingerprint)||typeof rec.confirmedAt!=='string')return null;
 // A conciliação manual é guardada pelo número da venda. Não a copiar para outra ficha.
 const key=historicalKey(order),rid=reference(order._rid);
 if(!key||!Array.isArray(db.orders))return null;
 const matches=db.orders.filter(o=>historicalKey(o)===key||(rid&&reference(o?._rid)===rid));
 if(matches.length!==1||historicalKey(matches[0])!==key||reference(matches[0]._rid)!==rid)return null;
 const qty=Number(line?.qty),cost=Number(line?.cost);
 if(!Number.isFinite(qty)||qty<=0)return null;
 const fields=['materials','labor','fixed','other'];
 if(fields.some(k=>!Number.isSafeInteger(rec[k])||rec[k]<0))return null;
 const sum=fields.reduce((n,k)=>n+rec[k],0);
 if(!Number.isSafeInteger(sum))return null;
 const unknown=unknownHistoricalLineCost(line,order);
 if(unknown){
  if(rec.recoveredUnknown!==true||rec.originalCostCents!==null||typeof rec.lastCorrectionReason!=='string'||rec.lastCorrectionReason.trim().length<8)return null;
 }else if(rec.recoveredUnknown===true||line.cost==null||line.cost===''||!Number.isFinite(cost)||cost<0||sum!==cents(qty*cost)||rec.originalCostCents!==cents(qty*cost))return null;
 return {materials:rec.materials/100,labor:rec.labor/100,fixed:rec.fixed/100,expenses:rec.other/100,total:unknown?sum/100:qty*cost,adjusted:0,manual:true};
}

/* Histórico contabilístico: nunca recalcular uma venda com custos atuais do produto. */
/* Respeitar o total de custo registado na venda, sem consultar a ficha
   atual. Uma pequena diferença positiva confirmada pelo total histórico
   representa custo complementar e é imputada aos custos extras. */
function frozenSaleEstimate(line,qty){
 const s=line.saleEstimateV1;
 if(s?.version!==1||s.source!=='technical_sheet'||s.estimated!==true||s.code!==line.code||s.qty!==qty||
    !Number.isSafeInteger(s.sheetQty)||s.sheetQty<1||s.sheetQty>qty||!Number.isFinite(Date.parse(s.capturedAt))||
    !['materials','labor','fixed','other','total'].every(k=>Number.isFinite(s[k])&&s[k]>=0)||s.total<=0||
    Math.abs(s.total-s.materials-s.labor-s.fixed-s.other)>1e-7)return null;
 return {materials:s.materials,labor:s.labor,fixed:s.fixed,expenses:s.other,total:s.total,estimated:true,adjusted:0};
}
function historicalLineCost(line,order,index){
 function reconcile(materials,labor,fixed,other,cost,verifiedTotal){
  const vals=[materials,labor,fixed,other,cost];
  if(vals.some(v=>!Number.isFinite(v)||v<0))return null;
  const diff=cost-(materials+labor+fixed+other);
  const rounding=Math.abs(diff)<=0.03;
  const smallAdjustment=verifiedTotal&&diff>0&&diff<=Math.max(0.03,cost*0.05);
  if((!rounding&&!smallAdjustment)||other+diff<0)return null;
  return {materials,labor,fixed,expenses:other+diff,adjusted:smallAdjustment&&!rounding?diff:0};
 }
 const qty=Number(line?.qty),cost=Number(line?.cost);
 if(!line||!Number.isFinite(qty)||qty<=0)return null;
 if(unknownHistoricalLineCost(line,order))return manualHistoricalLineCost(line,order,index)||frozenSaleEstimate(line,qty);
 if(line.cost==null||line.cost===''||!Number.isFinite(cost)||cost<0)return null;
 if(line.type==='quote_extra')return {materials:0,expenses:cost*qty,fixed:0,labor:0,total:cost*qty,adjusted:0};
 let parts=null;
 const snap=line.costBreakdownSnapshotV1769;
 if(snap&&typeof snap==='object'){
  const fifo=order?.saleCostVersion===1&&order?.source==='direct_sale'&&line.readyCostStatusV20261202==='fifo_estimated'&&snap.source==='ready_stock_fifo';
  if((snap.estimated!==true||fifo)&&['materials','labor','fixed','other'].every(k=>snap[k]!=null&&snap[k]!==''&&Number.isFinite(Number(snap[k]))&&Number(snap[k])>=0)){
   const verified=snap.total!=null&&snap.total!==''&&Number.isFinite(Number(snap.total))&&Math.abs(Number(snap.total)-cost)<=0.03;
   parts=reconcile(Number(snap.materials),Number(snap.labor),Number(snap.fixed),Number(snap.other),cost,verified);
  }
 }else if(line.quantityPricingSnapshot&&Number(line.quantityPricingSnapshot.units)>0){
  const p=line.quantityPricingSnapshot,u=Number(p.units);
  if(['materialsCost','laborCost','fixedCost','otherCost'].every(k=>p[k]!=null&&p[k]!==''&&Number.isFinite(Number(p[k]))&&Number(p[k])>=0))
   parts=reconcile(Number(p.materialsCost)/u,Number(p.laborCost)/u,Number(p.fixedCost)/u,Number(p.otherCost)/u,cost,false);
 }
 if(!parts)return manualHistoricalLineCost(line,order,index);
 return {materials:parts.materials*qty,expenses:parts.expenses*qty,fixed:parts.fixed*qty,labor:parts.labor*qty,total:cost*qty,adjusted:parts.adjusted*qty};
}
function matchedOrder(c,links=orderLinks()){
 const hasOrder=c.orderId!=null&&c.orderId!=='',hasQuote=c.quoteId!=null&&c.quoteId!=='';
 const order=hasOrder?links.orders.get(reference(c.orderId)):null;
 const quote=hasQuote?links.quotes.get(reference(c.quoteId)):null;
 // O orçamento só identifica a venda sozinho quando o movimento não indica encomenda.
 if((hasOrder&&!order)||(hasQuote&&!quote)||(order&&quote&&order!==quote))return null;
 const o=order||quote;
 return o&&links.orders.get(historicalKey(o))===o?o:null;
}
function orderReserveCosts(o,calculated=calcOrder(o)){
 if(calculated.missingBoxCost||calculated.invalidExtras||!Number.isFinite(calculated.cost))return null;
 const items=Array.isArray(o.items)?o.items:[];
 const lines=items.map((line,index)=>({line,index})).filter(({line})=>!['quote_discount','quote_adjustment'].includes(line?.type)&&Number(line?.qty)>0);
 if(!lines.length)return null;
 const sums={materials:0,expenses:0,fixed:0,labor:0,adjusted:0};let cost=0;
 for(const {line,index} of lines){
  const p=historicalLineCost(line,o,index);
  if(!p)return null;
  for(const k of ['materials','expenses','fixed','labor'])sums[k]+=p[k];
  if(p.estimated)sums.estimated=true;
  sums.adjusted+=p.adjusted||0;cost+=p.total;
 }
 const packaging=(calculated.boxCost??0)+(calculated.catalogExtraCost??0);
 sums.materials+=packaging;cost+=packaging;
 if(Math.abs(calculated.cost-cost)>0.04)return null;
 return sums;
}
// A Caixa diária é carregada depois do Mapa. Consultá-la só na leitura dos movimentos.
function movementDay(c){
 const daily=globalThis.aeDailyCashV1;
 return daily?.dayOf?daily.dayOf(c.date):date(c.date);
}
function signedCents(c){
 const daily=globalThis.aeDailyCashV1;
 const amount=daily?.amountCents?daily.amountCents(c):cents(c.value);
 return amount===null?null:amount*(c.type==='Entrada'?1:-1);
}
function paymentBreakdown(c,n=signedCents(c),o=matchedOrder(c)){
 if(!o)return {amounts:{unclassified:n},why:'As referências do pagamento não identificam uma única encomenda'};
 if(o.promoReconciliationPending?.newOrder)return {amounts:{unclassified:n},why:'Encomenda por confirmar'};
 // Preservar a classificação histórica de uma venda presencial integralmente devolvida.
 const refundedDirect=o?.source==='direct_sale'&&o.status==='Cancelado'&&!!o.voidedAt&&Number(o.paid)===0&&
   Array.isArray(o.paymentHistory)&&o.paymentHistory.length===2&&o.paymentHistory[0].type==='payment'&&o.paymentHistory[1].type==='correction'&&
   cents(o.paymentHistory[0].amount)===cents(calcOrder(o).total)&&cents(o.paymentHistory[1].amount)===-cents(o.paymentHistory[0].amount)&&
   o.paymentHistory.some(p=>p.id===c.paymentId&&cents(p.amount)===n);
 if(inactiveOrder(o)&&!refundedDirect)return {amounts:{unclassified:n},why:'Encomenda anulada'};
 const calculated=calcOrder(o);
 if(calculated.invalidExtras)return {amounts:{unclassified:n},why:'Confirma as quantidades, os preços e os custos históricos dos sacos e extras'};
 if(calculated.missingBoxCost)return {amounts:{unclassified:n},why:'Falta confirmar a quantidade ou o custo histórico da embalagem'};
 const gross=cents(calculated.total),cost=orderReserveCosts(o,calculated);
 if(gross<=0||!cost||Math.abs(n)>gross+1)return {amounts:{unclassified:n},why:'É necessária a conciliação dos custos históricos desta venda'};
 const amount=Math.abs(n),sign=n<0?-1:1;
 const materials=Math.round(amount*cents(cost.materials)/gross);
 const expenses=Math.round(amount*cents(cost.expenses)/gross);
 const fixed=Math.round(amount*cents(cost.fixed)/gross);
 const labor=Math.round(amount*cents(cost.labor)/gross);
 const profit=amount-materials-expenses-fixed-labor;
 return {amounts:{materials:sign*materials,expenses:sign*expenses,fixed:sign*fixed,labor:sign*labor,profit:sign*profit},
  why:cost.estimated?'Repartição estimada pela ficha técnica'+(profit<0?' · margem negativa':''):profit<0?'Venda com margem negativa':cost.adjusted>0?'Repartição automática; complemento histórico nos custos extras':'Repartição automática pelos custos históricos'};
}
function movements(){
 const links=orderLinks();
 const cash=Array.isArray(db?.cash)?db.cash:[];
 return cash.map((c,i)=>{
  const day=movementDay(c),signed=signedCents(c),source=String(c.source||'manual');
  if(!day||signed===null)return {c,i,date:'',signed,amounts:{unclassified:signed},why:!day?'Data inválida':'Valor inválido'};
  if(SOURCES.has(source))return {c,i,date:day,signed,...paymentBreakdown(c,signed,matchedOrder(c,links))};
  const previous=c.fundsDepartmentV1929==='extras'?'expenses':c.fundsDepartmentV1929;
  const dept=source==='purchase'?'materials':source==='gateway_fee'?'expenses':DEPTS.includes(previous)?previous:'unclassified';
  return {c,i,date:day,signed,amounts:{[dept]:signed},why:source==='purchase'?'Compra de materiais':source==='gateway_fee'?'Taxa de pagamento':dept==='unclassified'?'Movimento sem classificação':'Classificado manualmente'};
 });
}
function period(){
 const y=Math.max(2000,Math.min(2200,Math.floor(Number(state.year)||TODAY.getFullYear())));
 const slot=Math.max(1,Math.floor(Number(state.slot)||1));
 let m1=1,m2=12,label='Ano de '+y;
 if(state.mode==='month'){m1=m2=Math.min(12,slot);label=new Date(y,m1-1,1).toLocaleDateString('pt-PT',{month:'long',year:'numeric'})}
 if(state.mode==='quarter'){m1=(Math.min(slot,4)-1)*3+1;m2=m1+2;label=Math.ceil(m1/3)+'.º trimestre de '+y}
 if(state.mode==='semester'){m1=slot===2?7:1;m2=m1+5;label=(m1===1?'1.º':'2.º')+' semestre de '+y}
 const from=y+'-'+String(m1).padStart(2,'0')+'-01';
 const until=y+'-'+String(m2).padStart(2,'0')+'-'+String(new Date(y,m2,0).getDate()).padStart(2,'0');
 return {from,until,label,year:y,firstMonth:m1,lastMonth:m2};
}
function calculate(p=period(),records=movements()){
 const opening=base(),inflow=base(),outflow=base(),closing=base(),rows=[],invalid=[];
 for(const m of records){
  if(!m.date){invalid.push(m);continue}
  if(m.date<p.from){fill(opening,m.amounts);continue}
  if(m.date>p.until)continue;
  rows.push(m);
  for(const k of DEPTS){const v=m.amounts[k]||0;if(v>=0)inflow[k]+=v;else outflow[k]-=v}
 }
 for(const k of DEPTS)closing[k]=opening[k]+inflow[k]-outflow[k];
 return {period:p,opening,inflow,outflow,closing,rows,invalid};
}
// Cenário de leitura. As metas são as da configuração atual, mesmo num
// período passado. Os movimentos, os saldos e a exportação permanecem intactos.
function coverage(r,settings){
 const months=r.period.lastMonth-r.period.firstMonth+1;
 const fixedRows=settings.pricingFixedCosts;
 const valid=x=>x!==null&&x!==undefined&&String(x).trim()!==''&&Number.isFinite(Number(x))&&Number(x)>=0;
 const fixedMonthly=Array.isArray(fixedRows)&&fixedRows.length&&
  fixedRows.every(x=>valid(x?.value))&&fixedRows.some(x=>Number(x.value)>0||String(x.name||'').trim())
  ?cents(fixedRows.reduce((sum,x)=>sum+Number(x.value),0)):null;
 const hourly=settings.pricingLaborMode==='hourly';
 const rate=settings.pricingHourlyRate,hours=settings.pricingProductiveHoursMonthly;
 // Valor da hora de mão de obra, sem o rateio dos fixos nem custos de produção.
 const salary=hourly?(valid(rate)&&valid(hours)&&Number(hours)>=1&&Number(hours)<=744?Number(rate)*Number(hours):null):settings.pricingSalaryMonthly;
 const laborMonthly=valid(salary)&&cents(salary)>0?cents(salary):null;
 let basis=0,pending=0;
 for(const {c,amounts,signed} of r.rows){
  if(!SOURCES.has(c.source))continue;
  if(amounts.unclassified){pending++;continue}
  // Proteger materiais e extras também nas vendas com margem negativa.
  // Numa devolução, inverter o mesmo limite aplicado ao recebimento.
  const share=Math.abs((amounts.fixed||0)+(amounts.labor||0));
  const limit=Math.max(0,Math.abs(signed)-Math.abs(amounts.materials||0)-Math.abs(amounts.expenses||0));
  basis+=Math.sign(signed)*Math.min(share,limit);
 }
 const pool=Math.max(0,basis);
 const row=(monthly,available)=>{
  const goal=monthly===null?null:monthly*months;
  const covered=goal===null||available===null?null:Math.min(goal,available);
  return {goal,covered,missing:covered===null?null:goal-covered};
 };
 const fixed=row(fixedMonthly,pool);
 const labor=row(laborMonthly,fixed.covered===null?null:pool-fixed.covered);
 return {months,hourly,fixed,labor,pool,pending,
  missing:labor.missing===null?null:fixed.missing+labor.missing};
}
function renderCoverage(r,kpi){
 if(!kpi||!kpi.parentElement)return;
 let panel=document.getElementById('fundsCoverage');
 if(!panel){
  panel=document.createElement('section');panel.id='fundsCoverage';
  panel.className='card';panel.setAttribute('aria-labelledby','fundsCoverageTitle');
  kpi.before(panel);
 }
 const s=db.settings||{},v=coverage(r,s),opened=panel.querySelector('details')?.open;
 const money=n=>n===null?'Por definir':euroC(n);
 const cells=(name,line)=>'<tr><th scope="row">'+name+'</th>'+
  ['goal','covered','missing'].map((key,i)=>'<td><span aria-hidden="true">'+['Meta','Coberto','Em falta'][i]+'</span>'+
   (key!=='goal'&&line[key]===null?'—':money(line[key]))+'</td>').join('')+'</tr>';
 const reference=v.hourly&&v.labor.goal!==null
  ?'Referência mensal pelo valor da hora de trabalho ('+euroC(cents(s.pricingHourlyRate))+' × '+Number(s.pricingProductiveHoursMonthly).toLocaleString('pt-PT')+' h).'
  :'A meta de remuneração usa o rendimento mensal pretendido.';
 const missing=v.fixed.goal===null||v.labor.goal===null;
 panel.innerHTML='<header><h3 id="fundsCoverageTitle">Simulação de cobertura</h3><span>'+escapeHtml(r.period.label)+'</span></header>'+
  '<p>A simulação aplica <b>'+euroC(v.pool)+'</b> das vendas recebidas primeiro às despesas fixas e depois à remuneração.</p>'+
  '<table aria-labelledby="fundsCoverageTitle"><thead><tr><th scope="col">Objetivo</th><th scope="col">Meta</th><th scope="col">Coberto</th><th scope="col">Em falta</th></tr></thead>'+
  '<tbody>'+cells('Despesas fixas',v.fixed)+cells('Remuneração',v.labor)+'</tbody></table>'+
  '<div class="funds-coverage-total"><b>Total em falta</b><strong>'+ (missing?'Por apurar':money(v.missing))+'</strong></div>'+
  (missing?'<p role="status">Revê '+(v.fixed.goal===null?'os custos fixos mensais':'')+
    (v.labor.goal===null?((v.fixed.goal===null?' e ':'')+(v.hourly?'o valor da hora e as horas produtivas':'o rendimento mensal pretendido')):'')+
    ' em Configuração → Precificação.'+(v.fixed.goal===null?' Sem a meta das despesas fixas não se calcula a cobertura da remuneração.':'')+'</p>':'')+
  (v.hourly&&v.labor.goal!==null?'<p>'+reference+'</p>':'')+
  (v.pending||r.invalid.length?'<p>Há movimentos por conciliar ou com data ou valor inválidos. Estes valores estão fora da simulação.</p>':'')+
  '<p class="funds-reserves"><b>Saldos do mapa</b> · Custos fixos '+euroC(r.closing.fixed)+' · Mão de obra '+euroC(r.closing.labor)+'. Esta simulação não reserva dinheiro nem altera a Caixa.</p>'+
  '<details'+(opened?' open':'')+'><summary>Como se calcula a cobertura?</summary>'+
  '<p>Metas mensais da Precificação atual × '+v.months+(v.months===1?' mês. ':' meses. ')+
    (v.labor.goal===null||v.hourly?'':reference)+'</p>'+
  '<p>Somam-se as parcelas de custos fixos e mão de obra das vendas recebidas, descontando correções e perdas de vendas com margem negativa. Ficam de fora os materiais, os extras, o lucro, os movimentos manuais e os saldos anteriores.</p>'+
  '<p>Os pagamentos de despesas e as retiradas refletem-se nos saldos do mapa. A simulação mede o que as vendas geraram no período, mesmo que já tenha sido usado.</p>'+
  '</details>';
}
function slotOptions(){
 const el=document.getElementById('fundsSlotV1929');if(!el)return;
 const options=[];
 if(state.mode==='month')for(let i=1;i<=12;i++)options.push([i,new Date(2026,i-1,1).toLocaleDateString('pt-PT',{month:'long'})]);
 else if(state.mode==='quarter')for(let i=1;i<=4;i++)options.push([i,i+'.º trimestre']);
 else if(state.mode==='semester')for(let i=1;i<=2;i++)options.push([i,i+'.º semestre']);
 else options.push([1,'Ano completo']);
 if(!options.some(o=>o[0]===state.slot))state.slot=1;
 el.innerHTML=options.map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('');
 el.disabled=state.mode==='year';el.value=String(state.slot);
}
function controls(){
 const mode=document.getElementById('fundsPeriodV1929'),year=document.getElementById('fundsYearV1929');
 if(mode)mode.value=state.mode;
 if(year)year.value=String(state.year);
 slotOptions();
}
/* Os recebimentos históricos são agrupados por encomenda, incluindo períodos
   anteriores ao filtro atual. Não se pode imputar um custo desconhecido ao lucro. */
function pendingHistoricalOrders(){
 const groups=new Map(),links=orderLinks();
 for(const c of Array.isArray(db?.cash)?db.cash:[]){
  if(!SOURCES.has(String(c?.source||'')))continue;
  const signed=signedCents(c);
  if(signed===null)continue;
  const match=matchedOrder(c,links),result=paymentBreakdown(c,signed,match);
  if(!result.amounts.unclassified)continue;
  const o=inactiveOrder(match)?null:match;
  const key=o?'order:'+historicalKey(o):'cash:'+groups.size;
  if(!groups.has(key)){
   const refs=[reference(c.orderId),reference(c.quoteId)].filter(Boolean);
   const name=o?'Encomenda '+historicalKey(o):['Pagamento por verificar',...refs].join(' · ');
   groups.set(key,{key,name,order:o,payments:0,amount:0,lastDate:'',reason:result.why});
  }
  const row=groups.get(key);
  row.payments++;row.amount+=result.amounts.unclassified;
  const day=movementDay(c);
  if(day>row.lastDate)row.lastDate=day;
 }
 return Array.from(groups.values()).sort((a,b)=>b.lastDate.localeCompare(a.lastDate));
}
function verifiedHistoricalOrders(){
 const records=historicalRecords();
 return (Array.isArray(db?.orders)?db.orders:[]).filter(order=>{
  const lines=Array.isArray(order.items)?order.items:[];
  if(inactiveOrder(order))return false;
  const entry=records[historicalKey(order)];
  return entry&&typeof entry==='object'&&Object.keys(entry).some(key=>{
   const i=Number(key);
   return Number.isInteger(i)&&i>=0&&i<lines.length&&!!manualHistoricalLineCost(lines[i],order,i);
  });
 });
}
function historicEditor(order,mode='pending'){
 const lines=(Array.isArray(order.items)?order.items:[]).map((line,index)=>({line,index})).filter(({line,index})=>Number(line?.qty)>0&&!['quote_discount','quote_adjustment'].includes(line?.type)&&(mode==='amend'?!!manualHistoricalLineCost(line,order,index):!historicalLineCost(line,order,index)));
 const calculated=calcOrder(order);
 if(!lines.length&&calculated.invalidExtras)return '<p>Confirma as quantidades, os preços e os custos históricos dos sacos e extras. O valor recebido fica em conciliação.</p>';
 if(!lines.length&&calculated.missingBoxCost)return '<p>Falta confirmar a quantidade ou o custo histórico da embalagem. O valor recebido fica em conciliação. Os custos dos artigos mantêm-se.</p>';
 if(!lines.length)return '<p>Esta encomenda não tem linhas por conciliar. Verifica a associação do pagamento ou o total da encomenda.</p>';
 const input=(index,k,label)=>{
  const prior=historicalRecords()[historicalKey(order)]?.[String(index)];
  const c=prior?.[k];
  return '<label>'+label+'<input inputmode="decimal" type="number" min="0" step="0.01" required data-funds-field="'+k+'" data-funds-line="'+index+'"'+
   (Number.isSafeInteger(c)&&c>=0?' value="'+(c/100).toFixed(2)+'"':'')+
   ' placeholder="0,00" aria-label="'+label+' da linha '+(index+1)+'"></label>';
 };
 return '<form id="fundsHistoryFormV1" data-funds-order="'+escapeAttr(historicalKey(order))+'" data-funds-mode="'+mode+'">'+
  '<p>Indica os <strong>custos totais de cada linha</strong> (para todas as unidades), tal como eram na data da venda. Não usar preços ou custos atuais sem comprovativo. Quando existe um custo histórico, a soma deve coincidir ao cêntimo. Quando é desconhecido numa venda direta, indica o custo comprovado e explica a sua origem.</p>'+
  lines.map(({line,index})=>'<fieldset class="funds-history-line-v1"><legend>'+escapeHtml(String(line.name||line.code||'Produto'))+'</legend>'+
   '<small>Quantidade: '+escapeHtml(String(line.qty))+' · Custo histórico da linha: <strong>'+(unknownHistoricalLineCost(line,order)?'Desconhecido — por comprovar':line.cost==null||line.cost===''?'Não registado':euroC(cents(Number(line.cost)*Number(line.qty))))+'</strong></small>'+
   '<div class="funds-history-grid-v1">'+input(index,'materials','Materiais')+input(index,'labor','Mão de obra')+input(index,'fixed','Custos fixos')+input(index,'other','Custos extras')+'</div></fieldset>').join('')+
  (mode==='amend'||lines.some(({line,index})=>unknownHistoricalLineCost(line,order)||!!historicalRecords()[historicalKey(order)]?.[String(index)])?
   '<label class="funds-history-reason-v1">Comprovativo / motivo da retificação<textarea name="correctionReason" required minlength="8" maxlength="500" rows="2" placeholder="Comprovativo ou motivo da correção"></textarea></label>':'')+
  '<label class="funds-history-confirm-v1"><input type="checkbox" name="confirmed" required> Confirmo que os valores foram verificados com os registos históricos da venda.</label>'+
  '<p role="alert" class="funds-history-error-v1" id="fundsHistoryErrorV1" hidden></p>'+
  '<div class="funds-history-actions-v1"><button class="btn primary" type="submit">Guardar conciliação</button><button class="btn ghost" type="button" data-funds-cancel="1">Cancelar</button></div></form>';
}
function renderHistoricalPanel(){
 const screen=document.getElementById('funds');if(!screen)return;
 let panel=document.getElementById('fundsHistoryV1');
 if(!panel){panel=document.createElement('section');panel.id='fundsHistoryV1';panel.className='card funds-card-v1929 funds-history-v1';screen.appendChild(panel)}
 const outstanding=pendingHistoricalOrders(),verified=verifiedHistoricalOrders();
 // Evita perder campos que estão a ser preenchidos durante renderizações de sincronização.
 if(panel.querySelector('#fundsHistoryFormV1')?.contains(document.activeElement))return;
 panel.hidden=!outstanding.length&&!verified.length;
 if(panel.hidden){state.reconcileOrderId=null;return}
 const amount=outstanding.reduce((n,x)=>n+x.amount,0);
 panel.innerHTML='<div class="funds-card-head-v1929"><div><h3 class="section-title">Conciliação histórica</h3>'+
 '<small>'+outstanding.length+' registo(s) por verificar · '+euroC(amount)+' fora dos fundos disponíveis</small></div></div>'+
 '<p class="funds-history-intro-v1">Os valores mantêm-se na Caixa até confirmar a encomenda e os custos históricos. A conciliação preserva as encomendas e os pagamentos.</p>'+
 '<div class="funds-history-list-v1">'+outstanding.map(x=>{
  return '<div class="funds-history-row-v1"><div><strong>'+escapeHtml(x.name)+'</strong><small>'+escapeHtml(x.lastDate||'Data por confirmar')+' · '+x.payments+' movimento(s) · '+escapeHtml(x.reason)+'</small></div>'+
   '<div class="funds-history-row-actions-v1"><b>'+euroC(x.amount)+'</b>'+
   (x.order?'<button type="button" class="btn ghost" data-funds-review="'+escapeAttr(historicalKey(x.order))+'">Conciliar</button>':'<small>Verificar em Encomendas</small>')+'</div></div>';
 }).join('')+'</div>'+
 (state.reconcileOrderId?(()=>{const o=(state.reconcileMode==='amend'?verified:outstanding.map(x=>x.order)).find(x=>x&&historicalKey(x)===state.reconcileOrderId);return o?'<div class="funds-history-editor-v1"><h4>Verificar composição da venda</h4>'+historicEditor(o,state.reconcileMode)+'</div>':''})():'');
 if(verified.length)panel.insertAdjacentHTML('beforeend',
  '<details class="funds-history-verified-v1"><summary>'+verified.length+' conciliação(ões) confirmada(s) — consultar e retificar</summary>'+
  '<div class="funds-history-list-v1">'+verified.map(o=>'<div class="funds-history-row-v1"><strong>'+escapeHtml('Encomenda '+historicalKey(o))+
  '</strong><button type="button" class="btn ghost" data-funds-amend="'+escapeAttr(historicalKey(o))+'">Rever valores</button></div>').join('')+'</div></details>');

}
function historicalError(message){
 const note=document.getElementById('fundsHistoryErrorV1');
 if(note){note.hidden=false;note.textContent=message}
}
function saveHistoricalReview(form){
 const key=reference(form?.dataset.fundsOrder),o=orderLinks().orders.get(key);
 if(!o)return historicalError('A referência não identifica uma única encomenda. Atualiza os dados antes de continuar.');
 if(inactiveOrder(o))return historicalError('Não é possível conciliar uma encomenda anulada ou por confirmar.');
 const mode=String(form.dataset.fundsMode||'pending');
 if(!['pending','amend'].includes(mode))return historicalError('Modo de conciliação inválido.');
 if(mode==='pending'&&!pendingHistoricalOrders().some(row=>row.order===o))
  return historicalError('O pagamento já não está pendente nesta encomenda. Atualiza o Mapa de Fundos.');
 const pending=(Array.isArray(o.items)?o.items:[]).map((line,index)=>({line,index})).filter(({line,index})=>
  Number(line?.qty)>0&&!['quote_discount','quote_adjustment'].includes(line?.type)&&
  (mode==='amend'?!!manualHistoricalLineCost(line,o,index):!historicalLineCost(line,o,index)));
 const oldRecords=historicalRecords()[key]||{};
 const hasPrevious=pending.some(({index})=>!!oldRecords[String(index)]);
 const reason=String(form.querySelector('[name="correctionReason"]')?.value||'').trim();
 const recovering=pending.some(({line})=>unknownHistoricalLineCost(line,o));
 if((hasPrevious||recovering)&&(reason.length<8||reason.length>500))return historicalError('Indica a origem comprovada dos custos ou o motivo da retificação (8 a 500 caracteres).');
 if(!pending.length)return historicalError('Não existem linhas pendentes. Atualiza o Mapa de Fundos.');
 if(!form.querySelector('[name="confirmed"]')?.checked)return historicalError('Confirma que verificaste os registos históricos.');
 const updates={};
 for(const {line,index} of pending){
  const values={};
  for(const k of ['materials','labor','fixed','other']){
   const field=form.querySelector('[data-funds-line="'+index+'"][data-funds-field="'+k+'"]');
   const raw=String(field?.value??'').trim().replace(',','.');
   if(!/^\d+(?:\.\d{1,2})?$/.test(raw))return historicalError('Preenche '+LABEL[k==='other'?'expenses':k]+' com um valor válido (duas casas decimais) na linha '+(index+1)+'.');
   values[k]=cents(Number(raw));
  }
  const unknown=unknownHistoricalLineCost(line,o);
  const expected=unknown?null:cents(Number(line.qty)*Number(line.cost));
  const actual=values.materials+values.labor+values.fixed+values.other;
  if(!Number.isSafeInteger(actual)||Object.values(values).some(v=>!Number.isSafeInteger(v)||v<0))return historicalError('Custo inválido na linha '+(index+1)+'.');
  if(!unknown&&(line.cost==null||line.cost===''||!Number.isFinite(Number(line.cost))||Number(line.cost)<0))return historicalError('Não existe um custo histórico válido na linha '+(index+1)+'.');
  if(!unknown&&actual!==expected)return historicalError('Linha '+(index+1)+': a soma é '+euroC(actual)+', mas o custo histórico é '+euroC(expected)+'. Corrige antes de guardar.');
  const previous=oldRecords[String(index)],now=new Date().toISOString();
  const history=Array.isArray(previous?.history)?previous.history.slice():[];
  if(previous)history.push({changedAt:now,reason,previous:{
   materials:previous.materials,labor:previous.labor,fixed:previous.fixed,other:previous.other,
   fingerprint:previous.fingerprint,confirmedAt:previous.confirmedAt,revision:previous.revision||1,originalCostCents:previous.originalCostCents,recoveredUnknown:previous.recoveredUnknown===true,lastCorrectionReason:previous.lastCorrectionReason||''
  }});
  updates[String(index)]={...values,originalCostCents:expected,fingerprint:historicalFingerprint(line),confirmedAt:now,
   source:'manual_historical_verified',revision:previous?Math.max(1,Number(previous.revision)||1)+1:1,
   ...(history.length?{history}:{}),...(unknown?{recoveredUnknown:true}:{}),...((previous||unknown)?{lastCorrectionReason:reason}:{})};
 }
 const before=db.costMeta;
 const meta=before&&typeof before==='object'&&!Array.isArray(before)?before:{};
 const existing=historicalRecords();
 db.costMeta={...meta,[HISTORY_KEY]:{...existing,[key]:{...oldRecords,...updates}}};
 if(!save('none')){db.costMeta=before;return historicalError('A conciliação não ficou guardada. Verifica o armazenamento e tenta novamente.')}
 state.reconcileOrderId=null;state.reconcileMode='pending';render();
 toast('Conciliação guardada localmente. Confirma a sincronização Cloud antes de trabalhar noutro dispositivo.');
}

function movementsTable(r){
 const body=document.getElementById('fundsMovementBodyV1929');if(!body)return;
 const rows=r.rows.slice().sort((a,b)=>b.date.localeCompare(a.date)||b.i-a.i),pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
 state.page=Math.min(pages,Math.max(1,state.page));
 const sub=rows.slice((state.page-1)*PAGE_SIZE,state.page*PAGE_SIZE);
 body.innerHTML=sub.length?sub.map(m=>{
  const c=m.c,src=String(c.source||'manual');
  const automatic=SOURCES.has(src)||src==='purchase'||src==='gateway_fee';
  const currently=DEPTS.find(k=>m.amounts[k])||'unclassified';
  const split=DEPTS.filter(k=>m.amounts[k]).map(k=>'<span class="funds-part-v1936"><b>'+LABEL[k]+'</b> '+euroC(m.amounts[k])+'</span>').join('');
  const cls=automatic?'<span class="funds-auto-v1929">'+(SOURCES.has(src)?'Distribuição automática':LABEL[currently])+'</span>':
  '<select class="funds-dept-v1929" aria-label="Departamento do movimento" data-cashid="'+escapeAttr(String(c.id||''))+'">'+DEPTS.map(k=>'<option value="'+k+'" '+(currently===k?'selected':'')+'>'+LABEL[k]+'</option>').join('')+'</select>';
  return '<tr><td>'+escapeHtml(m.date)+'</td><td><strong>'+escapeHtml(String(c.desc||'Movimento'))+'</strong><small>'+escapeHtml(m.why)+'</small>'+(SOURCES.has(src)?'<div class="funds-split-v1936">'+split+'</div>':'')+'</td><td>'+cls+'</td><td class="'+(m.signed<0?'funds-debit-v1929':'funds-credit-v1929')+'">'+(m.signed<0?'−':'+')+euroC(Math.abs(m.signed))+'</td></tr>';
 }).join(''):'<tr><td colspan="4" class="empty">Sem movimentos no período selecionado.</td></tr>';
 const pagesNode=document.getElementById('fundsPaginationV1929');
 if(pagesNode)pagesNode.innerHTML=pages>1?'<button class="btn" type="button" data-funds-page="-1" '+(state.page===1?'disabled':'')+'>Anterior</button><span>Página '+state.page+' de '+pages+'</span><button class="btn" type="button" data-funds-page="1" '+(state.page===pages?'disabled':'')+'>Seguinte</button>':'';
 const count=document.getElementById('fundsMovementCountV1929');if(count)count.textContent=rows.length+' movimento(s)';
}
function annualRows(r){
 const months=Array.from({length:12},(_,i)=>({month:i+1,entries:0,exits:0,count:0,closing:0}));
 for(const m of r.rows){
  const month=Number(m.date.slice(5,7));if(month<1||month>12)continue;
  const row=months[month-1];row.count++;
  if(m.signed>=0)row.entries+=m.signed;else row.exits-=m.signed;
 }
 let balance=total(r.opening);
 for(const row of months){balance+=row.entries-row.exits;row.closing=balance}
 return months;
}
function renderAnnualBreakdown(r){
 const body=document.getElementById('fundsTableBodyV1929'),wrapper=body?.closest?.('.funds-tablewrap-v1929');if(!wrapper)return;
 let panel=document.getElementById('fundsAnnualBreakdownV1930');
 if(!panel){panel=document.createElement('section');panel.id='fundsAnnualBreakdownV1930';panel.className='funds-annual-v1930';wrapper.insertAdjacentElement('afterend',panel)}
 panel.hidden=state.mode!=='year';if(panel.hidden)return;
 panel.innerHTML='<h3>Resumo mensal de '+r.period.year+'</h3><p>O saldo acumulado inclui o saldo inicial e os movimentos por conciliar. O total distribuído inclui apenas os valores atribuídos aos departamentos.</p>'+
 '<div class="funds-tablewrap-v1929"><table><thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th><th>Variação</th><th>Saldo acumulado</th></tr></thead><tbody>'+
 annualRows(r).map(row=>'<tr><th scope="row">'+new Date(r.period.year,row.month-1,1).toLocaleDateString('pt-PT',{month:'long'})+
 '</th><td>'+euroC(row.entries)+'</td><td>'+euroC(row.exits)+'</td><td>'+euroC(row.entries-row.exits)+'</td><td>'+euroC(row.closing)+'</td></tr>').join('')+
 '</tbody></table></div>'+(!r.rows.length?'<p>Sem movimentos de Caixa registados neste ano; o saldo inicial transita de anos anteriores.</p>':'');
}
function render(){
 const body=document.getElementById('fundsTableBodyV1929');if(!body)return;
 const r=calculate(),label=document.getElementById('fundsAppliedV1929');if(label)label.textContent='Período: '+r.period.label;
 const kpi=document.getElementById('fundsKpisV1929'),inSum=total(r.inflow),outSum=total(r.outflow);
 renderCoverage(r,kpi);
 if(kpi)kpi.innerHTML=[...FUNDS_DEPTS.map(k=>[LABEL[k],r.closing[k]]),['Total distribuído',distributed(r.closing)]].map(([name,v])=>'<div class="funds-kpi-v1929"><small>'+name+'</small><strong>'+euroC(v)+'</strong></div>').join('');
 body.innerHTML=FUNDS_DEPTS.map(k=>'<tr><th scope="row">'+LABEL[k]+'</th><td>'+euroC(r.opening[k])+'</td><td>'+euroC(r.inflow[k])+'</td><td>'+euroC(r.outflow[k])+'</td><td class="'+(r.closing[k]<0?'funds-negative-v1929':'')+'"><strong>'+euroC(r.closing[k])+'</strong></td></tr>').join('')+
 '<tr class="funds-total-v1929"><th scope="row">Total distribuído</th><td>'+euroC(distributed(r.opening))+'</td><td>'+euroC(distributed(r.inflow))+'</td><td>'+euroC(distributed(r.outflow))+'</td><td><strong>'+euroC(distributed(r.closing))+'</strong></td></tr>';
 const note=document.getElementById('fundsQualityV1929');
 if(note){
  const uncertain=r.rows.filter(x=>SOURCES.has(x.c.source)&&x.amounts.unclassified).length,manual=r.rows.filter(x=>!SOURCES.has(x.c.source)&&x.amounts.unclassified).length;
  const parts=[
   r.rows.length===0?'Sem movimentos registados neste período.':r.rows.length===1?'1 movimento no período.':r.rows.length+' movimentos no período.',
   'O saldo inicial de '+euroC(total(r.opening))+' transitou de períodos anteriores.',
   'A repartição usa os custos históricos de cada venda quando estão completos.'
  ];
  if(r.closing.unclassified)parts.push('O valor de '+euroC(r.closing.unclassified)+' aguarda conciliação e fica fora do total distribuído.');
  if(uncertain)parts.push(uncertain===1?'1 pagamento com dados históricos insuficientes.':uncertain+' pagamentos com dados históricos insuficientes.');
  if(manual)parts.push(manual===1?'1 movimento avulso por conciliar.':manual+' movimentos avulsos por conciliar.');
  if(r.invalid.length)parts.push(r.invalid.length===1?'Foi excluído 1 movimento com data ou valor inválido.':'Foram excluídos '+r.invalid.length+' movimentos com data ou valor inválido.');
  parts.push('Esta estimativa interna não comprova o saldo bancário nem o lucro fiscal.');
  note.textContent=parts.join(' ');
 }
 renderAnnualBreakdown(r);movementsTable(r);renderHistoricalPanel();
}
function modeChange(){
 const nextMode=document.getElementById('fundsPeriodV1929')?.value||'month';
 const yearField=document.getElementById('fundsYearV1929');
 if(!yearField.value||!yearField.validity.valid){
  yearField.value=String(state.year);
  toast('Indique um ano entre 2000 e 2200. Mantém-se '+state.year+'.');
 }
 const nextYear=Number(yearField.value);
 if(nextMode!==state.mode)state.slot=nextMode==='month'&&nextYear===TODAY.getFullYear()?TODAY.getMonth()+1:1;
 state.mode=nextMode;state.year=nextYear;state.page=1;slotOptions();render();
}
function classify(id,dept){
 if(!DEPTS.includes(dept))return;
 const c=(db.cash||[]).find(x=>String(x.id)===String(id));if(!c)return;
 if(SOURCES.has(c.source)||['purchase','gateway_fee'].includes(c.source))return;
 const was=c.fundsDepartmentV1929||'unclassified';if(was===dept||(was==='extras'&&dept==='expenses'))return;
 c.fundsDepartmentV1929=dept;
 if(!save()){c.fundsDepartmentV1929=was;render();return toast('Classificação não guardada.')}
 render();toast('Departamento atualizado: '+LABEL[dept]);
}
function printSummary(){
 const preview=window.open('','_blank');
 if(!preview)return toast('Permita abrir uma janela para imprimir o resumo.');
 const doc=preview.document;
 doc.open();
 doc.write(`<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Mapa de Fundos · ArtEssencia</title><style>
 @page{size:A4;margin:14mm}
 body{font:15px/1.4 system-ui,sans-serif;color:#332a24;max-width:900px;margin:auto;padding:16px}
 h1{font-size:22px} h2,h3{font-size:16px} p{margin:8px 0}
 table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
 th,td{padding:5px;border-bottom:1px solid #ccc;text-align:right}
 th:first-child{text-align:left}td{white-space:nowrap}
 .table-scroll,.funds-tablewrap-v1929{overflow-x:auto}
 button{min-height:44px;padding:8px 16px}
 @media print{body{padding:0;font-size:10pt}button{display:none}.table-scroll,.funds-tablewrap-v1929{overflow:visible}tr{break-inside:avoid}h2,h3{break-after:avoid}}
 </style></head><body>
 <button type="button">Imprimir / Guardar PDF</button><h1>ArtEssencia · Mapa de Fundos</h1>
 <p id="period"></p><h2>Saldo por departamento</h2><div class="table-scroll"></div><p id="quality"></p>
 </body></html>`);
 doc.close();
 doc.getElementById('period').textContent=document.getElementById('fundsAppliedV1929').textContent;
 doc.querySelector('.table-scroll').append(doc.importNode(document.getElementById('fundsTableBodyV1929').closest('table'),true));
 doc.getElementById('quality').textContent=document.getElementById('fundsQualityV1929').textContent;
 const annual=document.getElementById('fundsAnnualBreakdownV1930');
 if(annual&&!annual.hidden)doc.body.append(doc.importNode(annual,true));
 doc.querySelector('button').addEventListener('click',()=>preview.print());
}
function exportCsv(){
 const r=calculate(),fmt=n=>(n/100).toFixed(2).replace('.',',');
 const rows=[['Departamento','Saldo inicial (EUR)','Entradas (EUR)','Saídas (EUR)','Saldo final (EUR)']];
 FUNDS_DEPTS.forEach(k=>rows.push([LABEL[k],fmt(r.opening[k]),fmt(r.inflow[k]),fmt(r.outflow[k]),fmt(r.closing[k])]));
 rows.push(['Total distribuído',fmt(distributed(r.opening)),fmt(distributed(r.inflow)),fmt(distributed(r.outflow)),fmt(distributed(r.closing))]);
 if(r.opening.unclassified||r.inflow.unclassified||r.outflow.unclassified||r.closing.unclassified)rows.push(['Em conciliação histórica (não disponível)',fmt(r.opening.unclassified),fmt(r.inflow.unclassified),fmt(r.outflow.unclassified),fmt(r.closing.unclassified)]);
 rows.push(['Saldo contabilístico de Caixa',fmt(total(r.opening)),fmt(total(r.inflow)),fmt(total(r.outflow)),fmt(total(r.closing))]);
 const csv=rows.map(line=>line.map(x=>'"'+String(x).replace(/"/g,'""')+'"').join(';')).join('\r\n');
 downloadBlob(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}),'ArtEssencia_mapa_fundos_'+r.period.from+'_'+r.period.until+'.csv');
}
function bind(){
 const screen=document.getElementById('funds');if(!screen||screen.dataset.boundFundsV1929)return;
 screen.dataset.boundFundsV1929='1';controls();
 document.getElementById('fundsPeriodV1929')?.addEventListener('change',modeChange);
 document.getElementById('fundsYearV1929')?.addEventListener('change',modeChange);
 document.getElementById('fundsSlotV1929')?.addEventListener('change',e=>{state.slot=Number(e.target.value)||1;state.page=1;render()});
 document.getElementById('fundsPrint')?.addEventListener('click',printSummary);
 document.getElementById('fundsExportV1929')?.addEventListener('click',exportCsv);
 document.getElementById('fundsMovementBodyV1929')?.addEventListener('change',e=>{if(e.target?.classList.contains('funds-dept-v1929'))classify(e.target.dataset.cashid,e.target.value)});
 document.getElementById('fundsPaginationV1929')?.addEventListener('click',e=>{const btn=e.target.closest('button[data-funds-page]');if(!btn)return;state.page+=Number(btn.dataset.fundsPage)||0;render()});
 screen.addEventListener('click',e=>{
  const review=e.target.closest?.('[data-funds-review]'),cancel=e.target.closest?.('[data-funds-cancel]');
  const amend=e.target.closest?.('[data-funds-amend]');
  if(review){state.reconcileOrderId=review.dataset.fundsReview;state.reconcileMode='pending';renderHistoricalPanel()}
  if(amend){state.reconcileOrderId=amend.dataset.fundsAmend;state.reconcileMode='amend';renderHistoricalPanel()}
  if(cancel){state.reconcileOrderId=null;state.reconcileMode='pending';renderHistoricalPanel()}
 });
 screen.addEventListener('submit',e=>{
  if(e.target?.id!=='fundsHistoryFormV1')return;
  e.preventDefault();saveHistoricalReview(e.target);
 });
 render();
}
window.aeFundsVerifiedLineCostV20261206=(line,order,index)=>{
 const p=historicalLineCost(line,order,index);
 return p?.manual||p?.estimated?p:null;
};
window.renderFundsV1929=render;
// Consulta isolada. Não altera o período selecionado no Mapa de Fundos.
window.aeFundsSnapshotV1=(period,valid=()=>true)=>{
 const records=movements().map(m=>valid(m)?m:{...m,date:''});
 const r=calculate(period,records);
 const pending=records.filter(m=>m.date&&m.date<=period.until&&m.amounts.unclassified);
 return {r,pending,coverage:coverage(r,db.settings||{}),isPayment:source=>SOURCES.has(source)};
};
window.aeFundsCalculateV1929=()=>calculate();
window.aeReportFunds=({start,end})=>{
 const r=calculate({from:start,until:end});
 return DEPTS.map(k=>[LABEL[k],r.opening[k]/100,r.inflow[k]/100,r.outflow[k]/100,r.closing[k]/100]);
};
window.aeFundsAnnualRowsV1930=annualRows;
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind);else bind();
})();
