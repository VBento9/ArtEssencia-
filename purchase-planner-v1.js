/* Planeamento no ecrã Compras. Cada cálculo lê apenas os saldos deste dispositivo. */
(function(){
 'use strict';
 const items=value=>Array.isArray(value)?value:[];
 const clean=v=>String(v??'').trim();
 const norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT');
 const numeric=v=>(typeof v==='number'||typeof v==='string'&&clean(v))?Number(v):NaN;
 const valid=n=>Number.isFinite(n)&&n>=0;
 const EPS=1e-9;
 const cmp=(a,b)=>a.localeCompare(b,'pt-PT',{numeric:true});
 const unique=a=>[...new Set(a)];
 const q=(n,unit)=>n.toLocaleString('pt-PT',{maximumFractionDigits:6})+' '+(unit==='un'?'un.':unit);
 const euros=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
 const price=cents=>cents==null?'Por orçamentar':euros.format(cents/100);
 const unitCost=(value,unit)=>value.toLocaleString('pt-PT',{minimumFractionDigits:2,maximumFractionDigits:6})+' €/'+(unit==='un'?'un.':unit);
 function ceil(n,unit){
  const precision=unit==='un'?1:1000;
  return Math.max(0,Math.ceil((n-EPS)*precision)/precision);
 }
 function parseAmount(raw,unit){
  const text=clean(raw);
  if(!/^\d{1,10}(?:[.,]\d{1,3})?$/.test(text))return null;
  const n=Number(text.replace(',','.'));
  return unit==='un'&&!Number.isInteger(n)?null:n;
 }
 const pending=o=>['Confirmada','Confirmado','Em produção','Produção'].includes(o?.status);
 const eligible=o=>!!o?.id&&!o.voidedAt&&!o.deliveredAt&&o.source!=='direct_sale'&&!o.promoReconciliationPending?.newOrder;
 function day(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'0001-01-01')return '';
  const d=new Date(value+'T12:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:'';
 }
 const ptDate=date=>date.split('-').reverse().join('/');
 function obligations(state,api,alerts,timeline){
  const done=api.done(),open=state.orders.filter(o=>pending(o)&&!done.has(o.id));
  const orders=open.filter(eligible);
  const undated=orders.filter(o=>!day(o.delivery)).length;
  // A Produção inclui os sacos. Somar a mesma ficha uma só vez por encomenda,
  // mantendo a distribuição por dia necessária para avaliar os prazos.
  const needs=open.length?new Map():new Map(Object.entries(api.committed('')));
  for(const order of orders){
   // O calendário de Produção usa a data de entrega. A data real só existe depois do consumo.
   const due=day(order.delivery);
   const bags=order.catalogExtrasV1?(api.bagNeeds?api.bagNeeds(order):api.orderNeeds({catalogExtrasV1:order.catalogExtrasV1})):null;
   for(const [name,n] of Object.entries(api.orderNeeds(order))){
    if(!valid(n))throw Error('Quantidades por confirmar.');
    if(n<=0)continue;
    needs.set(name,(needs.get(name)||0)+n);
    if(!timeline.has(name))timeline.set(name,new Map());
    const days=timeline.get(name);
    if(!days.has(due))days.set(due,{due,qty:0,bags:0,ids:[]});
    const batch=days.get(due);
    if(bags&&Object.hasOwn(bags,name))batch.bags+=bags[name];
    batch.qty+=n;batch.ids.push(String(order.id));
   }
  }
  if(undated)alerts.push(undated===1?'Incluímos uma encomenda sem data de entrega.':'Incluímos '+undated+' encomendas sem data de entrega.');
  if(open.some(o=>o.promoReconciliationPending?.newOrder))alerts.push('Os pedidos com voucher por confirmar ficam de fora.');
  const incomplete=[...api.unresolved(orders),...api.missing(orders)];
  if(incomplete.length)alerts.push('Plano parcial. Faltam produtos ou fichas técnicas para '+unique(incomplete.map(x=>x.name)).join(', ')+'.');
  return needs;
 }
 // Uma entrada ainda não recebida pode evitar repetir a compra, mas só ajuda
 // um prazo se a previsão ainda for válida e anterior ao limite da entrega.
 function receiptPlan(physical,batches,records,today){
  const entries=records.map(p=>{
   const expected=day(p.expectedReceiptV1);
   const date=expected&&expected>=day(p.date)?expected:'';
   return {date,qty:numeric(p.qty),supplier:clean(p.supplier),late:!!date&&date<today};
  }).sort((a,b)=>cmp(a.date||'9999-12-31',b.date||'9999-12-31'));
  const dated=entries.filter(e=>e.date&&!e.late);
  const risks=[];
  const days=[...batches].sort((a,b)=>cmp(a.due,b.due));
  // Os sacos das entregas posteriores já estão reservados. Antecipar o aviso
  // para o primeiro prazo afetado, sem voltar a atribuir a mesma falta.
  let stock=physical-days.reduce((sum,b)=>sum+b.bags,0),i=0,warned=0;
  // Sem data, reservar primeiro. No mesmo dia não inventar prioridade entre encomendas.
  for(const batch of days){
   while(i<dated.length&&dated[i].date<batch.due){
    const qty=dated[i++].qty;
    stock+=qty;warned=Math.max(0,warned-qty);
   }
   stock-=batch.qty-batch.bags;
   const missing=Math.min(batch.qty,-stock-warned);
   if(missing<=EPS)continue;
   warned+=missing;
   const next=dated[i]?.date;
   risks.push({due:batch.due,qty:batch.qty,ids:batch.ids,missing,
    sameDay:!!batch.due&&next===batch.due,after:!!batch.due&&!!next&&next>batch.due});
  }
  return {entries,risks,review:risks.length>0||entries.some(e=>!e.date||e.late)};
 }
 function history(state,api){
  const map=new Map();
  for(const p of state.purchases){
   if(!p?.item||api.voided(p)||p.status&&p.status!=='ordered'&&p.status!=='received')continue;
   if(!map.has(p.item))map.set(p.item,[]);
   map.get(p.item).push(p);
  }
  return map;
 }
 function supplierData(records,stock,api,batches,today){
  // qty já está na unidade do stock. purchaseQtyEntered é a unidade do fornecedor.
  const same=p=>!p.baseUnit||p.baseUnit===stock.unit;
  const arrivals=records.filter(p=>api.status(p)==='ordered');
  const uncertain=arrivals.some(p=>!same(p)||!valid(numeric(p.qty))||numeric(p.qty)<=0);
  const incoming=uncertain?null:arrivals.reduce((s,p)=>s+numeric(p.qty),0);
  const date=p=>String(p.receivedDate||p.date||p.receivedAt||'');
  const received=records.filter(p=>api.status(p)==='received'&&same(p)).reverse().sort((a,b)=>cmp(date(b),date(a)));
  const preferred=clean(stock.preferredSupplier);
  const supplier=preferred||clean(received.find(p=>clean(p.supplier))?.supplier);
  const latest=received.find(p=>numeric(p.qty)>0&&numeric(p.total)>0&&Number.isFinite(numeric(p.total)/numeric(p.qty)));
  const average=numeric(stock.unitCost);
  const cost=valid(average)&&average>0?average:latest?numeric(latest.total)/numeric(latest.qty):null;
  const plan=incoming||batches.size?receiptPlan(numeric(stock.qty),batches.values(),arrivals,today):null;
  const schedule=incoming||plan?.review?plan:null;
  return {incoming,schedule,supplier,previous:!!supplier&&!preferred,cost,fromHistory:cost!=null&&!(valid(average)&&average>0)};
 }
 function snapshot(state,api){
  if(!Array.isArray(state?.stock)||!Array.isArray(state?.orders)||!Array.isArray(state?.purchases))throw Error('Dados incompletos.');
  const timeline=new Map(),alerts=[],needs=obligations(state,api,alerts,timeline);
  const today=day(api.today?.())||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon'}).format(new Date());
  const purchases=history(state,api),rows=[],counts=new Map(),names=new Set();
  const purchaseIds=new Set(),duplicates=new Set();
  for(const p of state.purchases){
   const id=clean(p?.id);
   if(!id)continue;
   if(purchaseIds.has(id))duplicates.add(id);
   purchaseIds.add(id);
  }
  for(const s of state.stock){
   const name=clean(s?.name),key=name.toLocaleLowerCase('pt-PT');
   counts.set(key,(counts.get(key)||0)+1);
   names.add(s?.name);
  }
  for(const [name,n] of needs)if(n>EPS&&!names.has(name))alerts.push('Material em falta no Stock · '+name+'. Confirma a unidade na ficha.');
  for(const [name,records] of purchases)if(!names.has(name)&&records.some(p=>api.status(p)==='ordered'))
   alerts.push('Compra a receber sem artigo de stock · '+name+'.');
  for(const s of state.stock){
   const name=clean(s?.name);
   if(!name||name!==s.name||counts.get(name.toLocaleLowerCase('pt-PT'))!==1){
    alerts.push('Confirma o nome em Stock · '+(name||'Artigo sem identificação')+'. Artigo excluído da estimativa.');continue;
   }
   const unit=s.unit,physical=numeric(s.qty),min=numeric(s.min??0);
   const target=api.target(s),held=needs.get(name)??0;
   const batches=timeline.get(name)||new Map();
   const bags=[...batches.values()].some(batch=>batch.bags>0);
   if(bags&&(unit!=='un'||!Number.isFinite(s.qty))||
     !['un','ml','g','cm'].includes(unit)||!valid(physical)||!valid(min)||!valid(target)||target<min||
     (s.target!=null&&s.target!==''&&!valid(numeric(s.target)))||!valid(held)){
    alerts.push('Confirma a quantidade, a unidade e o objetivo de '+name+'. Artigo excluído da estimativa.');continue;
   }
   const records=purchases.get(name)||[];
   if(records.some(p=>api.status(p)==='ordered'&&duplicates.has(clean(p.id)))){
    alerts.push(name+' · Referência de compra repetida. Confirma a quantidade a receber.');continue;
   }
   const meta=supplierData(records,s,api,batches,today);
   if(meta.incoming==null){
    alerts.push('Revê a quantidade ou a unidade a receber de '+name+'. Artigo excluído para evitar uma compra repetida.');continue;
   }
   rows.push({name,unit,physical,min,target,automatic:target>0&&!(numeric(s.target)>0),
     held,free:Math.max(0,physical-held),short:Math.max(0,held-physical),...meta});
  }
  return {rows,alerts:unique(alerts)};
 }
 // O limiar dispara a reposição. O objetivo indica o saldo livre desejado após os compromissos.
 function suggest(row,includeIncoming=true,mode='minimum'){
  const projected=row.physical-row.held+(includeIncoming?row.incoming:0);
  const need=ceil(-projected,row.unit),shortNow=row.short>EPS;
  const refill=mode==='target'||projected<=row.min+EPS;
  const suggested=mode==='orders'?need:refill?ceil(row.target-projected,row.unit):0;
  const waiting=includeIncoming&&row.incoming>0&&(shortNow||row.free<=row.min+EPS)&&!suggested;
  const undefinedGoal=!row.target&&projected<=EPS;
  const kind=need?'short':waiting?'wait':suggested?'low':undefinedGoal?'check':'ok';
  return {...row,suggested,projected,need,kind,undefinedGoal,includeIncoming};
 }
 function estimate(row,amount=row.suggested){
  const expense=amount==null?null:!amount?0:row.cost==null?null:Math.round((row.cost*amount+Number.EPSILON)*100);
  return {...row,amount,expense,after:amount==null?null:row.projected+amount};
 }
 function totals(rows){
  const out={count:0,cents:0,unpriced:0,invalid:0};
  for(const row of rows){
   if(row.amount==null){out.invalid++;continue}
   if(row.amount>0)out.count++;
   if(row.expense==null)out.unpriced++;else out.cents+=row.expense;
  }
  return out;
 }
 function groups(rows,search='',supplier='',view='plan'){
  const query=norm(search),result=new Map(),rank=['short','low','wait','check','ok'];
  for(const r of rows){
   if(supplier&&supplier!==r.supplier||supplier===null&&r.supplier)continue;
   if(query&&!norm(r.name+' '+r.supplier).includes(query))continue;
   if(view==='plan'&&r.kind==='ok'&&!r.schedule?.review||view==='short'&&r.short<=EPS||
      view==='incoming'&&r.incoming<=0||view==='deadline'&&!r.schedule?.review)continue;
   if(!result.has(r.supplier))result.set(r.supplier,[]);
   result.get(r.supplier).push(r);
  }
  for(const values of result.values())values.sort((a,b)=>rank.indexOf(a.kind)-rank.indexOf(b.kind)||cmp(a.name,b.name));
  return [...result].sort(([a],[b])=>!a?1:!b?-1:cmp(a,b));
 }
 // A biblioteca acompanha o aroma concreto. Não somar novamente ao material da ficha.
 function fragrances(state,ledger){
  const library=items(state.settings?.manualFragranceLibraryV1);
  if(!library.length)return [];
  if(!ledger)return ['Disponibilidade dos aromas por confirmar na Biblioteca.'];
  const orders=state.orders.filter(eligible).map(o=>o.status==='Confirmado'?{...o,status:'Confirmada'}:o);
  const reservations=ledger.fragranceCommitments(state,orders);
  if(!reservations)return ['Confirma as doses das encomendas na Biblioteca antes de comprar fragrâncias.'];
  const out=[];
  for(const row of library){
   if(!row||row.archived)continue;
   const {physical,committed,minimum}=ledger.fragranceAvailability(row,library,reservations);
   const name=(row.name||'Fragrância sem nome')+(row.supplier?' · '+row.supplier:'');
   if(physical==null||committed==null){out.push(name+' · Saldo por confirmar.');continue}
   const missing=Math.max(0,committed+(minimum??0)-physical);
   if(missing>0||minimum==null||physical===committed)
    out.push(name+' · '+q(physical/1000,'ml')+' em stock · '+q(committed/1000,'ml')+' reservados'+
     (minimum==null?' · Mínimo por definir':' · Mínimo '+q(minimum/1000,'ml'))+
     (missing?' · Faltam '+q(missing/1000,'ml')+(minimum==null?' para a produção':' para manter o mínimo após produção'):''));
  }
  return out.sort(cmp);
 }
 if(typeof module!=='undefined'&&module.exports){
  module.exports={snapshot,suggest,estimate,totals,groups,parseAmount,fragrances};
  return;
 }
 const el=(tag,cls,text)=>{
  const item=document.createElement(tag);
  if(cls)item.className=cls;
  if(text!==undefined)item.textContent=text;
  return item;
 };
 function button(text,action){
  const b=el('button','btn',text);b.type='button';b.addEventListener('click',action);return b;
 }
 function choice(caption,options){
  const label=el('label','',caption),select=el('select');
  for(const [key,text] of options)select.add(new Option(text,key));
  label.append(select);return {label,select};
 }
 function listNotes(lines,label){
  const notes=el('details','rp-notes'),list=el('ul');
  for(const s of lines)list.append(el('li','',s));
  notes.append(el('summary','',label+' ('+lines.length+')'),list);
  return notes;
 }
 function current(){
  const data=snapshot(db,{
   done:orderAlreadyProducedIds,today:typeof productionLisbonTodayV1==='function'?productionLisbonTodayV1:null,
   committed:productionCommittedNeedsV136,orderNeeds:productionOrderNeedsV12632,bagNeeds:o=>catalogBagNeedsV1(o),
   missing:productionMissingRecipesV1757,unresolved:productionUnresolvedLinesV148,
   voided:purchaseIsTestVoidedV1770,status:purchaseStatusV135,target:stockTargetValueV135
  });
  const meta=typeof cloudMeta==='function'?cloudMeta():{};
  if(meta.dirty||meta.conflict||meta.verified===false||typeof aeStockReadPendingV1==='function'&&aeStockReadPendingV1())
   data.alerts.unshift('Stock ou sincronização por confirmar. Revê os saldos antes de comprar.');
  try{data.fragrances=fragrances(db,window.FragranceLedger)}
  catch{data.fragrances=['Revê os saldos na Biblioteca de Fragrâncias.']}
  return data;
 }
 const canRead=()=>typeof unlocked!=='undefined'&&unlocked&&
  (typeof orderEditorAvailableV2!=='function'||orderEditorAvailableV2())&&
  (typeof localAccountMismatchV1!=='function'||!localAccountMismatchV1());
 const owner=()=>typeof cloudUser!=='undefined'?cloudUser?.id:null;
 function summary(result){
  return result.count+' '+(result.count===1?'artigo':'artigos')+' · '+
   (result.unpriced||result.invalid?'Subtotal conhecido ':'Estimativa ')+price(result.cents)+
   (result.unpriced?' · Sem custo confirmado em '+result.unpriced:'')+
   (result.invalid?' · Quantidades inválidas em '+result.invalid:'');
 }
 function receiptNotes(row){
  const {entries,risks}=row.schedule,notes=el('div','rp-receipts');
  for(const entry of entries){
   const text=!entry.date?'Sem previsão de receção':(entry.late?'Em atraso desde ':'Receção prevista a ')+ptDate(entry.date);
   notes.append(el('small',!entry.date||entry.late?'rp-warning':'',text+' · '+q(entry.qty,row.unit)+(entry.supplier?' · '+entry.supplier:'')));
  }
  if(risks.length){
   const lines=risks.map(r=>{
    const when=r.due?'Entrega até '+ptDate(r.due):'Sem data de entrega';
    const reason=r.sameDay?' A receção está prevista para o próprio dia.':r.after?' A próxima receção está prevista para depois da entrega.':'';
    return when+' · '+r.ids.join(', ')+' · Falta por garantir '+q(r.missing,row.unit)+'.'+reason;
   });
   const detail=listNotes(lines,'Prazos em risco');
   detail.open=true;
   notes.append(detail,el('small','rp-warning',entries.length?'Confirma a chegada com o fornecedor antes de repetir a compra.':'Sem compras a receber para este artigo.'));
  }
  return notes;
 }
 function material(row,edits,update){
  const line=el('article','rp-item'),main=el('div','rp-info');
  const label=row.schedule?.review&&row.incoming?'Confirmar prazo':{short:'Falta para produzir',low:'Reposição',wait:'Aguardar receção',check:'Sem objetivo',ok:'Coberto'}[row.kind];
  const heading=el('div','rp-heading');
  heading.append(el('strong','',row.name),el('span','rp-state rp-'+(row.schedule?.review?'short':row.kind),label));
  const balances=el('div','rp-balances');
  for(const [caption,n] of [['Em stock',row.physical],['Comprometido',row.held],['Livre hoje',row.free],['A receber',row.incoming]]){
   const b=el('span','',caption);b.append(el('b','',q(n,row.unit)));balances.append(b);
  }
  main.append(heading,balances,el('small','','Mínimo '+q(row.min,row.unit)+' · Objetivo '+
    (row.target?q(row.target,row.unit)+(row.automatic?' (2 × mínimo)':''):'por definir')+
    (row.previous?' · Último fornecedor registado':'')));
  if(row.short>EPS)main.append(el('small','rp-warning','Faltam hoje '+q(row.short,row.unit)+' para produzir.'));
  if(row.schedule)main.append(receiptNotes(row));
  const sim=el('div','rp-edit'),labelQty=el('label','','Simular ('+(row.unit==='un'?'un.':row.unit)+')');
  const field=el('input');field.type='text';field.inputMode=row.unit==='un'?'numeric':'decimal';field.maxLength=14;
  field.setAttribute('aria-label','Quantidade a simular de '+row.name+' em '+row.unit);
  field.value=edits.get(row.name)??String(row.suggested).replace('.',',');
  labelQty.append(field);
  const expense=el('strong','rp-cost'),note=el('small','rp-after');
  const detail=el('small','',row.cost==null?'Custo por confirmar':unitCost(row.cost,row.unit)+(row.fromHistory?' · última compra':' · custo médio'));
  sim.append(labelQty,expense,el('small','',(!row.includeIncoming&&row.incoming?'Simulação sem entradas ':'Sugestão ')+q(row.suggested,row.unit)),detail,note);
  function reflect(){
   const value=estimate(row,parseAmount(field.value,row.unit));
   Object.assign(row,value);
   const invalid=value.amount===null;
   field.setAttribute('aria-invalid',String(invalid));
   expense.textContent=invalid?'—':price(value.expense);
   note.textContent=invalid?(row.unit==='un'?'Indica unidades inteiras.':'Indica até três casas decimais.'):
    value.after < -EPS?'Ainda faltam '+q(-value.after,row.unit):
     (row.includeIncoming&&row.incoming?'Saldo após todas as receções ':'Saldo livre previsto ')+q(Math.max(0,value.after),row.unit);
   note.classList.toggle('rp-warning',invalid||value.after < -EPS);
  }
  field.addEventListener('input',()=>{edits.set(row.name,field.value);reflect();update()});
  reflect();line.append(main,sim);return line;
 }
 function panel(host,data){
  const controls=el('div','rp-controls'),edits=new Map();
  const search=el('input');search.type='search';search.placeholder='Material ou fornecedor';
  const query=el('label','','Pesquisar');query.append(search);
  const names=unique(data.rows.map(row=>row.supplier)).sort(cmp);
  const supplier=choice('Fornecedor',[['','Todos'],...names.map((name,i)=>[String(i),name||'Sem fornecedor'])]);
  const view=choice('Mostrar',[['plan','A repor e a rever'],['short','Faltas atuais'],['incoming','A receber'],['deadline','Prazos a confirmar'],['all','Todos os materiais']]);
  const mode=choice('Calcular para',[['minimum','Produção e mínimos'],['orders','Só produção'],['target','Stock ideal de todos']]);
  const check=el('input');check.type='checkbox';check.checked=true;
  const incoming=el('label','rp-check');incoming.append(check,document.createTextNode('Descontar as compras a receber'));
  const reset=button('Repor quantidades',()=>{edits.clear();draw()});
  const total=el('div','rp-total');total.setAttribute('role','status');
  const result=el('div','rp-results'),hint=el('small','rp-hint');
  controls.append(query,supplier.label,view.label,mode.label,incoming,reset);
  host.append(controls,hint,total,result);
  if(data.rows.some(row=>row.schedule))hint.before(el('p','rp-rule',
   'A data de entrega serve de limite para planear a produção. Só contam as receções previstas antes desse dia e sem atraso. O cálculo dá prioridade às encomendas sem data.'));
  if(data.fragrances.length){
   const notes=listNotes(data.fragrances,'Fragrâncias a rever na Biblioteca');
   notes.querySelector('summary').after(el('p','','Todos os aromas, sem aplicar os filtros da lista. As doses por aroma ficam fora do total para evitar contar novamente a fragrância da ficha técnica.'));
   host.append(notes);
  }
  function draw(){
   const rule=mode.select.value;
   hint.textContent=({minimum:'Ao atingir o mínimo, repõe até ao objetivo. Sem objetivo definido, usa o dobro do mínimo, como em Stock.',
    orders:'Cobre apenas as quantidades em falta para as encomendas em aberto.',
    target:'Completa todos os objetivos, mesmo acima do mínimo.'})[rule]+
    (check.checked?' Para evitar compras repetidas, a sugestão desconta tudo o que já está encomendado, mesmo sem prazo confirmado.':' Simulação sem entradas. Confirma o que já encomendaste antes de voltar a comprar.');
   const name=supplier.select.value===''?'':names[Number(supplier.select.value)]||null;
   const grouped=groups(data.rows.map(row=>suggest(row,check.checked,rule)),search.value,name,view.select.value);
   const visible=grouped.flatMap(g=>g[1]);
   result.replaceChildren();
   const update=()=>{
    total.textContent='Na lista visível · '+summary(totals(visible));
    reset.disabled=!edits.size;
   };
   for(const [supplierName,rows] of grouped){
    const group=el('section','rp-supplier'),head=el('div','rp-heading'),subtotal=el('span');
    head.append(el('h4','',supplierName||'Sem fornecedor'),subtotal);group.append(head);
    const refresh=()=>{subtotal.textContent=summary(totals(rows))};
    for(const row of rows)group.append(material(row,edits,()=>{refresh();update()}));
    refresh();result.append(group);
   }
   if(!visible.length)result.append(el('p','','Sem materiais para mostrar com estes filtros.'));
   update();
  }
  search.addEventListener('input',draw);
  for(const ctrl of [supplier.select,view.select])ctrl.addEventListener('change',draw);
  for(const ctrl of [mode.select,check])ctrl.addEventListener('change',()=>{edits.clear();draw()});
  draw();
 }
 function init(){
  const root=document.getElementById('purchases');
  const bar=document.getElementById('aePurchasesToolbar')||root?.querySelector('.purchase-hero');
  if(!root||!bar||document.getElementById('purchasePlannerV1'))return;
  const host=el('section','card rp-plan');
  host.id='purchasePlannerV1';host.hidden=true;host.setAttribute('aria-label','Planeamento de compras');
  let session,stamp;
  const toggle=button('Planear reposição',()=>{
   if(!host.hidden){close();return}
   if(!canRead())return;
   session=owner();host.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.textContent='Fechar planeamento';
   refresh(true);
  });
  toggle.setAttribute('aria-controls',host.id);toggle.setAttribute('aria-expanded','false');
  bar.append(toggle);bar.after(host);
  function close(){
   host.hidden=true;host.replaceChildren();session=stamp=undefined;
   toggle.textContent='Planear reposição';toggle.setAttribute('aria-expanded','false');
  }
  function refresh(initial=false){
   if(host.hidden)return;
   if(!canRead()||session!==owner()||!root.classList.contains('active')){close();return}
   try{
    const data=current(),next=JSON.stringify(data);
    if(!initial&&stamp===next)return;
    const changed=stamp!==undefined;
    stamp=next;
    const header=el('div','rp-heading');
    header.append(el('h3','','Plano de reposição'),button('Atualizar saldos',()=>refresh()));
    host.replaceChildren(header,el('p','','Todas as encomendas em aberto, incluindo caixas e sacos. Estimativa sem portes. Simular não regista compras nem altera o stock. Ao mudar o cálculo ou fechar, as quantidades voltam à sugestão.'));
    if(changed)host.append(el('p','rp-warning','Os dados mudaram. Recalculámos a lista e as quantidades.'));
    if(data.alerts.length){
     const alerts=listNotes(data.alerts,'Dados a confirmar');alerts.open=true;host.append(alerts);
    }
    panel(host,data);
   }catch{
    stamp=undefined;
    host.replaceChildren(el('p','rp-warning','Não foi possível confirmar os materiais e os compromissos de produção.'),button('Tentar novamente',()=>refresh()));
   }
  }
  const changes=new MutationObserver(()=>refresh());
  for(const target of [root,document.getElementById('lockScreen'),document.getElementById('authGateV1880')])
   if(target)changes.observe(target,{attributes:true,attributeFilter:['class','hidden']});
  const body=document.getElementById('purchasesBody');
  if(body)changes.observe(body,{childList:true});
  window.addEventListener('ae-stock-read-change',()=>refresh());
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
