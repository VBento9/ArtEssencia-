/* Gestão privada de capacidade: sem alterações a encomendas, stock ou entregas. */
(function(root,factory){
 const api=factory(typeof module==='object'&&module.exports?require('./catalog-capacity.js'):root.ArtEssenciaCatalogCapacity);
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ArtEssenciaCapacityAdmin=api;
})(typeof window!=='undefined'?window:globalThis,function(engine){
 'use strict';
 const KEY='catalogCapacityV20261204';
 function config(db){
  const c=db.settings?.[KEY];
  if(c==null)return {rules:[],plans:[]};
  if(!Array.isArray(c.rules)||!Array.isArray(c.plans))throw Error('Configuração de capacidade inválida');
  engine.rulesOf(c.rules);
  const ids=new Set();
  for(const p of c.plans){if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id))throw Error('Planeamento inválido');engine.add(p.date,0);ids.add(p.id)}
  return c;
 }
 function pending(db,produced){
  const seen=new Set(),out=[];
  for(const o of db.orders||[]){
   if(!o?.id||seen.has(String(o.id))||o.voidedAt||!['Confirmada','Em produção','Produção'].includes(o.status)||produced(o.id))continue;
   seen.add(String(o.id));
   const units=(o.items||[]).reduce((a,i)=>a+Math.max(0,Number(i.qty)||0),0);
   out.push({id:String(o.id),client:String(o.client||''),delivery:String(o.delivery||''),status:o.status,units});
  }
  return out;
 }
 function snapshot(db,produced,today,requests=[]){
  const c=config(db),orders=pending(db,produced),plans=new Map(c.plans.map(p=>[p.id,p.date])),byDate=new Map(),unplanned=[],late=[];
  const requestMap=new Map(requests.map(r=>[String(r.request_id),r]));
  const linked=new Set((db.orders||[]).map(o=>String(o.sourceCatalogRequestId||'')).filter(Boolean));
  const orderMap=new Map((db.orders||[]).map(o=>[String(o.id),o]));
  const estimate=r=>{const d=r?.personalization?.catalogCapacityV1?.estimatedDate;return typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)?d:null};
  for(const o of orders){const source=orderMap.get(o.id)?.sourceCatalogRequestId;o.reservedDate=estimate(requestMap.get(String(source||'')));o.plannedDate=plans.get(o.id)||o.reservedDate||null;}
  const seen=new Set(),consultation=[];
  for(const r of requests){
   const id=String(r.request_id||''),p=r.personalization||{};
   if(!id||seen.has(id)||linked.has(id)||!['new','reviewing'].includes(r.status)||p.source!=='catalog'||p.intent!=='order')continue;
   seen.add(id);
   const lines=p.requested_order?.items;
   const units=Array.isArray(lines)?lines.reduce((n,x)=>n+(Number.isSafeInteger(x.quantity)&&x.quantity>0?x.quantity:0),0):0;
   const o={id:'Pedido '+id.slice(0,8).toUpperCase(),requestId:id,status:r.status==='new'?'Por confirmar':'Em análise',units,client:'Catálogo Digital',delivery:'',plannedDate:estimate(r),isRequest:true};
   if(p.catalogCapacityV1?.quote===true){consultation.push(o);continue}
   orders.push(o);
  }
  for(const o of orders){
   const date=o.plannedDate;
   if(date&&date>=today){if(!byDate.has(date))byDate.set(date,[]);byDate.get(date).push(o)}
   else unplanned.push({...o,previousPlan:date||null});
   if(o.delivery&&o.delivery<today)late.push(o);
  }
  return {c,orders,byDate,unplanned,late,consultation};
 }
 const sum=orders=>orders.reduce((a,o)=>a+o.units,0);
 function dayInfo(s,date){
  const c=engine.calendar(s.c.rules,date),orders=s.byDate.get(date)||[],used=sum(orders),w=engine.week(date);
  let weeklyUsed=0;for(let i=0;i<7;i++)weeklyUsed+=sum(s.byDate.get(engine.add(w,i))||[]);
  const remain=c.closed?0:Math.min(c.daily==null?Infinity:Math.max(0,c.daily-used),c.weekly==null?Infinity:Math.max(0,c.weekly-weeklyUsed));
  const over=(c.closed&&used>0)||(c.daily!=null&&used>c.daily)||(c.weekly!=null&&weeklyUsed>c.weekly);
  const ratio=Math.max(c.daily==null?0:used/c.daily,c.weekly==null?0:weeklyUsed/c.weekly);
  return {...c,orders,used,weeklyUsed,remaining:Number.isFinite(remain)?remain:null,key:over?'full':c.closed?'closed':ratio>=1?'full':ratio>=.7?'busy':'free',label:over?'SOBRECARGA':c.closed?'FECHADO':ratio>=1?'LOTADO':ratio>=.7?'A ENCHER':c.daily==null&&c.weekly==null?'SEM LIMITE':'DISPONÍVEL'};
 }
 function setRule(c,r){engine.validate(r);const rules=c.rules.filter(x=>x.id!==r.id).concat(r);engine.rulesOf(rules);return {...c,rules}}
 function setPlan(c,id,date){if(typeof id!=='string'||!id)throw Error('Encomenda inválida');if(date)engine.add(date,0);return {...c,plans:c.plans.filter(p=>p.id!==id).concat(date?[{id,date}]:[])}}
 const months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
 const dayNames=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
 let offset=0,editing=null;
 function el(tag,txt,cls){const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n}
 function button(label,fn){const b=el('button',label,'btn');b.type='button';b.addEventListener('click',fn);return b}
 function select(opts){const n=el('select');for(const [v,t] of opts){const o=el('option',t);o.value=v;n.append(o)}return n}
 function input(type){const n=el('input');n.type=type;if(type==='number'){n.step='1';n.min='1'}return n}
 function field(grid,label,n){const d=el('label',label,'field');d.append(n);grid.append(d);return n}
 function saveConfig(ctx,next){const db=ctx.db();const prev=db.settings[KEY];db.settings[KEY]=next;if(ctx.save()===false){if(prev===undefined)delete db.settings[KEY];else db.settings[KEY]=prev;throw Error('Não foi possível guardar as regras neste dispositivo')} }
 function form(ctx,host,r){
  const f=el('form'),grid=el('div',null,'form-grid'),msg=el('p',null,'muted');
  const scope=field(grid,'Tipo de regra',select([['general','Geral'],['monthly','Mensal'],['period','Período personalizado / época sazonal']]));
  const name=field(grid,'Nome da regra',input('text'));name.maxLength=100;
  const month=field(grid,'Mês',select(months.map((m,i)=>[String(i+1),m])));
  const start=field(grid,'Início do período',input('date')),end=field(grid,'Fim do período',input('date'));
  const product=field(grid,'Produto',select([['','Todos os produtos'],...(ctx.db().products||[]).filter(p=>p?.code).map(p=>[String(p.code),String(p.name||p.code)+' · '+p.code])]));
  if(r?.product&&!Array.from(product.options).some(o=>o.value===r.product)){const o=el('option',r.product+' (referência histórica)');o.value=r.product;product.append(o)}
  const min=field(grid,'Quantidade mínima',input('number')),max=field(grid,'Quantidade máxima',input('number'));
  const days=field(grid,'Antecedência mínima (dias adicionais)',input('number'));days.min='0';days.max='365';
  const daily=field(grid,'Capacidade diária (unidades)',input('number')),weekly=field(grid,'Capacidade semanal (unidades)',input('number'));
  const tri=[['','Herdar'],['true','Sim'],['false','Não']];
  const quote=field(grid,'Sob consulta',select(tri)),closed=field(grid,'Encerrar produção',select(tri));
  const weekdays=el('fieldset');weekdays.append(el('legend','Dias de produção (opcional)'));
  const setDays=el('input');setDays.type='checkbox';const setLabel=el('label','Definir dias explicitamente ');setLabel.append(setDays);weekdays.append(setLabel);
  const checks=dayNames.map((day,i)=>{const label=el('label',day+' '),n=el('input');n.type='checkbox';n.value=String(i);label.append(n);weekdays.append(label);return n});
  grid.append(weekdays);
  const enabled=el('input');enabled.type='checkbox';field(grid,'Regra ativa',enabled);
  scope.value=r?.scope||'general';name.value=r?.name||'';month.value=String(r?.month||1);start.value=r?.start||'';end.value=r?.end||'';product.value=r?.product||'';
  for(const [n,k] of [[min,'minQty'],[max,'maxQty'],[days,'days'],[daily,'daily'],[weekly,'weekly'],[quote,'quote'],[closed,'closed']])n.value=r?.[k]==null?'':String(r[k]);
  setDays.checked=Array.isArray(r?.weekdays);checks.forEach((n,i)=>n.checked=r?.weekdays?.includes(i)??true);enabled.checked=r?.enabled??true;
  function refresh(){month.disabled=scope.value!=='monthly';start.disabled=end.disabled=scope.value!=='period';const limited=!!(product.value||min.value||max.value);daily.disabled=weekly.disabled=closed.disabled=setDays.disabled=limited;checks.forEach(n=>n.disabled=limited||!setDays.checked)}
  for(const n of [scope,product,min,max,setDays])n.addEventListener('change',refresh);refresh();
  const submit=el('button','Guardar regra','btn primary');submit.type='submit';const controls=el('div',null,'btnrow');controls.append(submit,button('Cancelar',()=>{editing=null;ctx.render()}));f.append(grid,el('p','Campos vazios herdam regras de menor prioridade. Limites e calendário aplicam-se apenas a regras globais sem escalões.','muted'),msg,controls);
  f.addEventListener('submit',e=>{e.preventDefault();try{
   const rule={id:r?.id||crypto.randomUUID(),enabled:enabled.checked,scope:scope.value,name:name.value.trim()};
   if(rule.scope==='monthly')rule.month=Number(month.value);if(rule.scope==='period'){rule.start=start.value;rule.end=end.value}
   if(product.value)rule.product=product.value;
   for(const [n,k] of [[min,'minQty'],[max,'maxQty'],[days,'days'],[daily,'daily'],[weekly,'weekly']])if(!n.disabled&&n.value!=='')rule[k]=Number(n.value);
   for(const [n,k] of [[quote,'quote'],[closed,'closed']])if(!n.disabled&&n.value!=='')rule[k]=n.value==='true';
   if(!setDays.disabled&&setDays.checked)rule.weekdays=checks.filter(n=>n.checked).map(n=>Number(n.value));
   const current=config(ctx.db());if(r&&JSON.stringify(current.rules.find(x=>x.id===r.id))!==JSON.stringify(r))throw Error('Regra alterada noutra sessão. Cancela e volta a abrir.');
   saveConfig(ctx,setRule(current,rule));editing=null;ctx.render();ctx.notify('Regra guardada; sincronização Cloud pelo processo habitual');
  }catch(err){msg.textContent=err.message}});host.append(f);
 }
 function describe(r){return [r.scope==='monthly'?months[r.month-1]:r.scope==='period'?r.start+' a '+r.end:'Geral',r.product?'Produto '+r.product:null,r.minQty!=null||r.maxQty!=null?(r.minQty??1)+'–'+(r.maxQty??'∞')+' un.':null,r.days!=null?r.days+' dias adicionais':null,r.daily!=null?r.daily+' un./dia':null,r.weekly!=null?r.weekly+' un./semana':null,r.weekdays?('Dias: '+(r.weekdays.map(i=>dayNames[i]).join(', ')||'nenhum')):null,r.closed!=null?(r.closed?'Fechado':'Aberto'):null,r.quote!=null?(r.quote?'Sob consulta':'Sem consulta obrigatória'):null].filter(Boolean).join(' · ')}
 function renderRules(ctx,c){
  const host=document.getElementById('catalogCapacityRulesV1');if(!host)return;
  // Não substituir um formulário em edição durante sincronização ou outros renders.
  if(editing!==null&&host.querySelector('form'))return;
  host.replaceChildren(el('h3','Gestão de capacidade e prazos'),el('p','Configura regras gerais, meses e períodos sazonais. Sem regras ativas mantém-se o funcionamento atual.','muted'));
  if(editing!==null){form(ctx,host,editing==='new'?null:c.rules.find(r=>r.id===editing));return}
  host.append(button('Adicionar regra',()=>{editing='new';ctx.render()}));
  if(!c.rules.length)host.append(el('p','Ainda não existem regras configuradas.','muted'));
  for(const r of c.rules){
   const row=el('div',null,'card');row.append(el('strong',(r.name||'Regra')+' · '+(r.enabled?'Ativa':'Desativada')),el('p',describe(r),'muted'));
   const controls=el('div',null,'btnrow');
   controls.append(button('Editar',()=>{editing=r.id;ctx.render()}),button(r.enabled?'Desativar':'Ativar',()=>{try{const current=config(ctx.db()),fresh=current.rules.find(x=>x.id===r.id);if(!fresh)throw Error('Regra já não encontrada');saveConfig(ctx,setRule(current,{...fresh,enabled:!fresh.enabled}));ctx.render()}catch(e){ctx.notify(e.message)}}));row.append(controls);host.append(row);
  }
 }
 function renderAgenda(ctx,s){
  const box=document.getElementById('shopCapacityAgenda'),kpis=document.getElementById('capacityMonthKpis'),label=document.getElementById('capacityMonthLabel');if(!box)return;
  const now=new Date(ctx.today()+'T12:00:00'),month=new Date(now.getFullYear(),now.getMonth()+offset,1,12),y=month.getFullYear(),m=month.getMonth();
  if(label)label.textContent=months[m]+' '+y;
  const dates=Array.from({length:new Date(y,m+1,0).getDate()},(_,i)=>y+'-'+String(m+1).padStart(2,'0')+'-'+String(i+1).padStart(2,'0')),rows=dates.map(d=>({d,...dayInfo(s,d)}));
  if(kpis){kpis.replaceChildren();for(const [t,n] of [['Encomendas comprometidas',s.orders.length],['Unidades por distribuir',sum(s.unplanned)],['Entregas atrasadas',s.late.length],['Dias fechados neste mês',rows.filter(r=>r.closed).length]]){const c=el('div',null,'capacity-kpi-card');c.append(el('span',t),el('b',String(n)));kpis.append(c)}}
  box.replaceChildren(el('p','Agenda por data prevista de conclusão, não por entrega. Cada artigo encomendado ocupa capacidade, incluindo pedidos do Catálogo por confirmar.','muted'));
  if(ctx.requestsReady&&!ctx.requestsReady())box.append(el('p','Reservas do Catálogo por atualizar: a capacidade apresentada pode estar incompleta.','muted'));
  if(ctx.refreshRequests)box.append(button('Atualizar reservas do Catálogo',()=>ctx.refreshRequests()));
  if(s.consultation.length)box.append(el('p',s.consultation.length+' pedido(s) sob consulta, sem reserva automática de data.','muted'));
  const cal=el('div',null,'capacity-calendar'),head=el('div',null,'capacity-weekdays'),days=el('div',null,'capacity-days');
  for(const n of ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'])head.append(el('b',n));
  for(let i=0;i<(month.getDay()+6)%7;i++)days.append(el('div',null,'capacity-day empty'));
  for(const r of rows){
   const b=button('',()=>detail(ctx,r));b.className='capacity-day capacity-day-pro '+r.key+(r.d===ctx.today()?' today':'');
   b.append(el('strong',r.d.slice(-2),'capacity-date'),el('span',r.label,'capacity-state '+r.key),el('span',r.orders.length+' enc. · '+r.used+' un.','capacity-count'),el('span',r.remaining==null?'Sem limite':r.remaining+' un. restantes','capacity-remaining'));
   if(r.weekly!=null)b.append(el('span','Semana: '+r.weeklyUsed+'/'+r.weekly,'capacity-count'));days.append(b);
  }cal.append(head,days);box.append(cal);
  const list=el('section');list.append(el('h4','Encomendas comprometidas · planeamento'),el('p','Atribui ou altera a data de produção planeada; não muda a encomenda nem a entrega. Planos em atraso regressam à carga por distribuir.','muted'));
  if(!s.orders.length)list.append(el('p','Sem encomendas pendentes.','muted'));
  const map=new Map(s.c.plans.map(p=>[p.id,p.date]));
  for(const o of [...s.orders].sort((a,b)=>(a.delivery||'9999').localeCompare(b.delivery||'9999'))){
   const row=el('div',null,'card'),d=input('date');d.value=o.plannedDate||'';d.min=ctx.today();
   if(o.isRequest){row.append(el('strong',o.id+' · '+o.units+' un.'),el('p',o.status+' · Conclusão: '+(o.plannedDate||'por distribuir'),'muted'),button('Rever pedido',()=>ctx.openRequest?.(o.requestId)));list.append(row);continue;}
   row.append(el('strong',o.id+' · '+o.units+' un.'),el('p',(o.client||'Cliente')+' · Entrega: '+(o.delivery||'por definir')+(o.delivery&&o.delivery<ctx.today()?' · ATRASADA':''),'muted'));
   if(o.plannedDate&&o.plannedDate<ctx.today())row.append(el('p','Plano anterior em atraso: '+o.plannedDate,'muted'));
   const controls=el('div',null,'btnrow');controls.append(d,button('Guardar planeamento',()=>{try{
    if(!d.value||d.value<ctx.today())throw Error('Seleciona uma data de produção futura ou de hoje');
    const fresh=snapshot(ctx.db(),ctx.produced,ctx.today(),ctx.requests?.()||[]);if(!fresh.orders.some(x=>x.id===o.id))throw Error('Encomenda já não está pendente');
    if((fresh.c.plans.find(p=>p.id===o.id)?.date||'')!==(map.get(o.id)||''))throw Error('Planeamento alterado noutra sessão. Atualiza a agenda.');
    saveConfig(ctx,setPlan(fresh.c,o.id,d.value));ctx.render();
   }catch(e){ctx.notify(e.message)}}),button(o.reservedDate?'Repor previsão do Catálogo':'Retirar planeamento',()=>{try{const fresh=config(ctx.db());if((fresh.plans.find(p=>p.id===o.id)?.date||'')!==(map.get(o.id)||''))throw Error('Planeamento alterado noutra sessão');saveConfig(ctx,setPlan(fresh,o.id,null));ctx.render()}catch(e){ctx.notify(e.message)}}));row.append(controls,button('Abrir encomenda',()=>ctx.open(o.id)));list.append(row);
  }box.append(list);
 }
 function detail(ctx,r){const overlay=el('div',null,'capacity-overlay'),modal=el('div',null,'capacity-modal');modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.append(el('h3',r.d+' · '+r.label),el('p',r.used+' unidades planeadas · '+(r.remaining==null?'sem limite':r.remaining+' restantes')));for(const o of r.orders)modal.append(button(o.id+' · '+o.units+' un.',()=>{overlay.remove();if(o.isRequest)ctx.openRequest?.(o.requestId);else ctx.open(o.id)}));modal.append(button('Fechar',()=>overlay.remove()));overlay.append(modal);document.body.append(overlay);modal.querySelector('button').focus()}
 function render(ctx){try{const s=snapshot(ctx.db(),ctx.produced,ctx.today(),ctx.requests?.()||[]);renderRules(ctx,s.c);renderAgenda(ctx,s)}catch(e){const box=document.getElementById('shopCapacityAgenda');if(box)box.replaceChildren(el('p','Capacidade indisponível: '+e.message));}}
 function change(ctx,n){offset+=n;render(ctx)}function today(ctx){offset=0;render(ctx)}
 return Object.freeze({KEY,config,pending,snapshot,dayInfo,setRule,setPlan,render,change,today});
});
