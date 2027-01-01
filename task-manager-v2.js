/* ArtEssencia — Gestor operacional V2. Cloud existente, sem mexer em encomendas ou stock. */
(()=>{'use strict';
const ENTITY='operational_tasks_v1',TABLE='artessencia_cloud_records',ROOT='aeTaskManagerV2';
const PAGE=6,TZ='Europe/Lisbon';
const sections=[['today','Hoje'],['week','Semana'],['calendar','Calendário'],['editions','Edições'],['done','Concluídas'],['rules','Rotinas'],['capacity','Capacidade']];
const statuses=[['pendente','Pendente'],['em_curso','Em curso'],['concluida','Concluída']];
const priorities=[['alta','Alta'],['normal','Normal'],['baixa','Baixa']];
const categories=['Gestão','Comercial','Produção','Criação','Marketing','Segurança'];
const frequencies=[['daily','Diária'],['weekly','Semanal'],['monthly','Mensal'],['yearly','Anual']];
const seeded=[
 {id:'ae-routine-daily-comms-v2',title:'Verificar mensagens, pedidos e pagamentos pendentes',category:'Comercial',estimate_min:10},
 {id:'ae-routine-daily-priorities-v2',title:'Rever prioridades, prazos e tarefas do dia',category:'Gestão',estimate_min:5}
];
const $=id=>document.getElementById(id),node=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=String(txt);return n};
const button=(label,click,cls='')=>{
 const b=node('button','btn '+cls,label);b.type='button';
 b.addEventListener('click',event=>{
  if(b.isConnected&&!busy&&!refreshing)click(event);
 });
 return b;
};
const select=(opts,current)=>{const s=node('select','ae-tm-select');opts.forEach(([value,label])=>{const o=node('option','',label);o.value=value;s.append(o)});s.value=current;return s};
const dateParts=()=>Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:TZ,day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(new Date()).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
const today=()=>{const p=dateParts();return p.year+'-'+p.month+'-'+p.day};
const dt=iso=>new Date(String(iso)+'T12:00:00Z');
const valid=iso=>/^\d{4}-\d{2}-\d{2}$/.test(String(iso||''))&&Number.isFinite(+dt(iso))&&dt(iso).toISOString().startsWith(iso);
const iso=d=>d.toISOString().slice(0,10);
const shift=(date,days)=>{const d=dt(date);d.setUTCDate(d.getUTCDate()+days);return iso(d)};
const monthShift=(date,n)=>{const d=dt(date);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);return iso(d)};
const pretty=date=>valid(date)?dt(date).toLocaleDateString('pt-PT',{timeZone:'UTC',day:'numeric',month:'short'}):'Sem prazo';
const uid=()=>globalThis.crypto?.randomUUID?.()||('tm-'+Date.now()+'-'+Math.random().toString(36).slice(2));
const priorityWeight={alta:0,normal:1,baixa:2};
let rows=[],screen='today',daySelected=today(),calendarMonth=today().slice(0,7)+'-01';
const groupPages=new Map();
const taskGroups=[['request','Pedidos por registar'],['manual','Outras tarefas manuais'],['automatic','Tarefas automáticas']];
function taskGroup(task){
 if(task.origin_rule_id||task.occurrence_date)return 'automatic';
 if(task.source==='manual-request')return 'request';
 if(!task.source||task.source==='manual')return 'manual';
 return 'automatic';
}
function taskOrigin(task){
 if(task.origin_rule_id||task.occurrence_date)return 'Rotina automática';
 if(task.source==='edition-plan')return 'Plano de edição';
 const group=taskGroup(task);
 return group==='request'?'Pedido por registar':group==='manual'?'Tarefa manual':'Tarefa automática';
}
function resetTaskPages(){groupPages.clear()}
let replanDraft=null;
// Só em memória, enquanto a conta e a versão da disponibilidade forem as mesmas.
let availabilityAttempt=null;
let loaded=false,busy=false,refreshing=null,message='',filterText='',editor=null,owner=null,detailTaskId=null,weekSelected=null;
let editions=[],fetchEditions=false,root=null,body=null,toolbar=null;
function client(){if(typeof cloudClient==='undefined'||!cloudClient?.from)throw Error('É necessária uma sessão Cloud no Backoffice.');return cloudClient}
async function session(){const {data,error}=await client().auth.getSession();if(error)throw error;if(!data?.session?.user?.id)throw Object.assign(Error('Inicia sessão na Cloud.'),{sessionExpired:true});return data.session.user.id}
async function getAll(user){
 const out=[];
 for(let n=0;n<5000;n+=250){
  const {data,error}=await client().from(TABLE).select('record_id,data,client_updated_at')
  .eq('user_id',user).eq('entity',ENTITY).is('deleted_at',null)
  .order('record_id',{ascending:true}).range(n,n+249);
  if(error)throw error;
  out.push(...(data||[]));if(!data||data.length<250)return out;
 }
 throw Error('Limite de registos excedido; não foram efetuadas alterações.');
}
function objects(){return rows.map(r=>({...r.data,id:r.record_id})).filter(r=>r.id)}
function tasks(){return objects().filter(r=>r.kind!=='recurring_rule'&&r.kind!=='planning_settings')}
function rules(){return objects().filter(r=>r.kind==='recurring_rule')}
function dependencyState(task){
 const id=String(task?.depends_on_id||'');
 if(!id)return {blocking:false,previous:null,label:''};
 const previous=tasks().find(t=>t.id===id)||null;
 if(!previous)return {blocking:true,previous:null,label:'Tarefa anterior indisponível'};
 return {blocking:previous.status!=='concluida',previous,label:previous.title||'Tarefa anterior'};
}
function createsDependencyCycle(taskId,candidateId){
 if(!taskId||!candidateId)return false;
 const seen=new Set([String(taskId)]);
 let current=String(candidateId);
 for(let i=0;current&&i<5000;i++){
  if(seen.has(current))return true;
  seen.add(current);
  const entry=tasks().find(t=>t.id===current);
  if(!entry)return false;
  current=String(entry.depends_on_id||'');
 }
 return !!current;
}
function candidateDependencies(edited){
 const records=tasks().filter(t=>!t.origin_rule_id&&t.id!==edited?.id&&!createsDependencyCycle(edited?.id,t.id))
  .sort((a,b)=>String(a.title||'').localeCompare(String(b.title||''),'pt-PT')).slice(0,250);
 const options=[['','Nenhuma — pode começar sem outra tarefa'],...records.map(t=>[t.id,(t.title||'Sem título').slice(0,70)+(t.status==='concluida'?' ✓':'')])];
 if(edited?.depends_on_id&&!records.some(t=>t.id===edited.depends_on_id))options.push([edited.depends_on_id,'Ligação indisponível — selecionar outra']);
 return options;
}
// Mesmas restrições para o detalhe, o painel de capacidade e a confirmação.
function atelierAvailability(records){
 const current=today(),done=new Set(),latest=new Map(),used=new Map();
 const cfg=records.find(r=>r.record_id==='ae-capacity-settings-v1')?.data?.minutes||{};
 const minutes=t=>Math.max(0,Math.min(600,Number(t.estimate_min)||0));
 for(const {record_id,data:t} of records){
  if(!t||t.kind==='recurring_rule'||t.kind==='planning_settings')continue;
  if(t.status==='concluida'){done.add(record_id);continue}
  const date=t.planned_date||t.due_date;
  if(date)used.set(date,(used.get(date)||0)+minutes(t));
  // Uma etapa anterior não deve ser deslocada para depois da seguinte.
  if(t.depends_on_id){
   for(const limit of [t.planned_date,t.due_date]){
    if(valid(limit)&&(!latest.has(t.depends_on_id)||limit<latest.get(t.depends_on_id)))latest.set(t.depends_on_id,limit);
   }
  }
 }
 return (task,date)=>{
  if(!task||task.status!=='pendente'||taskGroup(task)==='automatic'||!['Criação','Produção'].includes(task.category))return false;
  if(task.depends_on_id&&!done.has(task.depends_on_id))return false;
  if(!valid(date)||date<current||date===(task.planned_date||task.due_date))return false;
  if((valid(task.due_date)&&date>task.due_date)||(latest.has(task.id)&&date>latest.get(task.id)))return false;
  const dow=dt(date).getUTCDay(),duration=minutes(task),limit=Number(cfg[String(dow)]??240);
  return (dow===0||dow===1)&&duration>0&&Number.isFinite(limit)&&(used.get(date)||0)+duration<=limit;
 };
}
function suggestedAtelierDate(task){
 if(availabilityAttempt?.confirmed)return null;
 const fits=atelierAvailability(rows),current=today();
 for(let i=0;i<28;i++){
  const date=shift(current,i);
  if(fits(task,date))return date;
 }
 return null;
}
function applySuggestion(task,date){
 const version=rows.find(r=>r.record_id===task.id)?.client_updated_at;
 return mutate(async user=>{
  // A disponibilidade pode ter mudado desde que a sugestão apareceu.
  const snapshot=await getAll(user);
  const latest=snapshot.find(r=>r.record_id===task.id);
  if(!version||latest?.client_updated_at!==version||!atelierAvailability(snapshot)(task,date)){
   await refresh();
   throw Error('A tarefa ou a disponibilidade mudou. Revê o plano antes de reagendar.');
  }
  await upsert(user,{...task,planned_date:date});
 });
}
function availabilityVersion(){
 const row=rows.find(r=>r.record_id==='ae-capacity-settings-v1');
 return row?JSON.stringify([row.client_updated_at,row.data?.minutes]):null;
}
function submitAvailability(settings){
 if(busy||refreshing||!loaded||!owner||availabilityAttempt?.confirmed)return;
 // mutate volta a desenhar o painel antes de consultar a sessão.
 availabilityAttempt={version:availabilityVersion(),minutes:settings.minutes,confirmed:false};
 return mutate(user=>saveAvailability(user,settings));
}
function discardAvailability(){
 if(!availabilityAttempt||availabilityAttempt.confirmed||busy||refreshing)return;
 availabilityAttempt=null;message='Alterações à disponibilidade descartadas.';render();
}
async function saveAvailability(user,settings){
 if(rows.some(r=>r.record_id===settings.id))await upsert(user,settings);
 // A primeira gravação não substitui uma configuração entretanto criada.
 else if(!await upsert(user,settings,true)){
  await refresh();
  throw Error('A disponibilidade já foi definida. Revê os minutos antes de guardar.');
 }
 // Uma falha de leitura posterior não justifica repetir uma escrita confirmada.
 if(availabilityAttempt)availabilityAttempt.confirmed=true;
}
function occurrences(rule){return tasks().filter(t=>t.origin_rule_id===rule.id).sort((a,b)=>String(b.occurrence_date||b.due_date||'').localeCompare(String(a.occurrence_date||a.due_date||'')))}
function nextOccurrence(anchor,freq,after){
 if(!valid(anchor)||!valid(after))return null;
 const source=dt(anchor),last=dt(after);
 if(freq==='daily'||freq==='weekly'){
  const size=freq==='weekly'?7:1;
  const delta=Math.max(0,Math.floor((+last-+source)/86400000/size)+1);
  return shift(anchor,delta*size);
 }
 if(freq==='monthly'||freq==='yearly'){
  const a=source.getUTCFullYear()*12+source.getUTCMonth(),b=last.getUTCFullYear()*12+last.getUTCMonth();
  const step=freq==='yearly'?12:1;
  for(let k=Math.max(0,Math.floor((b-a)/step)-1);k<1500;k++){
   const x=new Date(Date.UTC(source.getUTCFullYear(),source.getUTCMonth()+k*step,1,12));
   const maximum=new Date(Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,0,12)).getUTCDate();
   x.setUTCDate(Math.min(source.getUTCDate(),maximum));
   if(+x>+last&&+x>=+source)return iso(x);
  }
 }
 return null;
}
async function upsert(user,record,unique=false,opened=null){
 const now=new Date().toISOString(),payload={...record,updatedAt:now};
 const existing=rows.find(r=>r.record_id===record.id);
 // As tarefas novas usam inserção única. Uma ação de edição nunca recria uma tarefa removida.
 if(!existing&&!unique&&record.kind==='task')throw Error('A tarefa deixou de estar disponível. Atualiza a lista.');
 // O formulário representa a versão lida ao abrir, mesmo após um refresh.
 if(opened&&(!existing||user!==opened.owner||record.id!==opened.id||!opened.version||existing.client_updated_at!==opened.version)){
  throw Error('A tarefa foi alterada ou eliminada noutro dispositivo. Copia as alterações que quiseres conservar e volta a abrir a tarefa.');
 }
 // Optimistic concurrency: a stale device cannot overwrite another device's edit.
 if(existing&&!unique){
  const {data,error}=await client().from(TABLE).update({
   data:payload,client_updated_at:now,device_id:'task-manager-v2'
  }).eq('user_id',user).eq('entity',ENTITY).eq('record_id',record.id)
   .eq('client_updated_at',existing.client_updated_at).is('deleted_at',null).select('record_id');
  if(error)throw error;
  if(!Array.isArray(data)||data.length!==1){
   await refresh();
   if(record.kind==='planning_settings')throw Error('A disponibilidade mudou. Atualiza e revê os minutos antes de guardar.');
   throw Error('Esta tarefa foi alterada noutro dispositivo. A lista foi atualizada; revê a alteração antes de guardar.');
  }
  return;
 }
 const {data,error}=await client().from(TABLE).upsert({
  user_id:user,entity:ENTITY,record_id:record.id,data:payload,client_updated_at:now,
  deleted_at:null,device_id:'task-manager-v2'
 },{onConflict:'user_id,entity,record_id',ignoreDuplicates:unique}).select('record_id');
 if(error)throw error;
 if(!unique&&(!Array.isArray(data)||data.length!==1))throw Error('A Cloud não confirmou a gravação.');
 return Array.isArray(data)&&data.length===1&&data[0].record_id===record.id;
}
// O mesmo formulário conserva o identificador até obter confirmação.
// Se a primeira resposta se perder, a repetição nunca substitui outra versão.
async function insertTask(user,record){
 if(await upsert(user,record,true))return;
 const {data,error}=await client().from(TABLE).select('record_id,data')
  .eq('user_id',user).eq('entity',ENTITY).eq('record_id',record.id).is('deleted_at',null).limit(1);
 if(error)throw error;
 const copy=data?.[0]?.data;
 if(data?.[0]?.record_id===record.id&&copy&&Object.keys(record).every(key=>copy[key]===record[key]))return;
 throw Error('A primeira gravação pode já ter sido recebida. Atualiza a lista e compara o pedido antes de continuar.');
}
async function archive(user,id){
 const current=rows.find(r=>r.record_id===id);
 if(!current)throw Error('Tarefa não encontrada. Atualiza a lista antes de eliminar.');
 const {data,error}=await client().from(TABLE).update({deleted_at:new Date().toISOString(),device_id:'task-manager-v2'})
 .eq('user_id',user).eq('entity',ENTITY).eq('record_id',id)
 .eq('client_updated_at',current.client_updated_at)
 .is('deleted_at',null).select('record_id');
 if(error)throw error;
 if(!Array.isArray(data)||data.length!==1){
  await refresh();throw Error('Não foi possível eliminar: o registo foi alterado noutro dispositivo.');
 }
}
async function seedDaily(user){
 let changed=false,ids=new Set(rows.map(r=>r.record_id));
 for(const item of seeded){
  if(ids.has(item.id))continue;
  // Não reativar uma rotina anteriormente apagada.
  const {data:prior,error}=await client().from(TABLE).select('record_id').eq('user_id',user)
   .eq('entity',ENTITY).eq('record_id',item.id).limit(1);
  if(error)throw error;
  if(prior?.length)continue;
  await upsert(user,{...item,kind:'recurring_rule',frequency:'daily',anchor_date:today(),active:true,priority:'normal',createdAt:new Date().toISOString()},true);
  changed=true;
 }
 return changed;
}
async function generate(user){
 let changed=false,all=tasks(),horizon=shift(today(),14);
 for(const rule of rules().filter(r=>r.active!==false)){
  const prev=occurrences(rule)[0];
  if(prev&&prev.status!=='concluida')continue;
  const floor=prev?[prev.occurrence_date||prev.due_date,shift(today(),-1)].sort().at(-1):shift(today(),-1);
  const due=nextOccurrence(rule.anchor_date,rule.frequency,floor);
  if(!due||due>horizon)continue;
  const id='ae-occ-'+rule.id+'-'+due;
  if(all.some(t=>t.id===id))continue;
  await upsert(user,{id,kind:'task',title:rule.title,category:rule.category||'Gestão',
   priority:rule.priority||'normal',estimate_min:rule.estimate_min||0,due_date:due,
   status:'pendente',origin_rule_id:rule.id,occurrence_date:due,createdAt:new Date().toISOString()},true);
  changed=true;
 }
 return changed;
}
function clearAccount(){
 availabilityAttempt=null;
 owner=null;rows=[];loaded=false;replanDraft=null;editor=null;detailTaskId=null;editions=[];filterText='';resetTaskPages();
}
function syncBusy(){
 if(!root)return;
 const pending=busy||!!refreshing;
 root.classList.toggle('busy',pending);
 root.inert=pending;
 root.setAttribute('aria-busy',String(pending));
}
async function refresh(){
 if(refreshing)return refreshing;
 refreshing=(async()=>{
  try{
   let user;
   try{user=await session()}catch(e){if(!e.sessionExpired)throw e;clearAccount();throw e}
   if(owner&&owner!==user){clearAccount();render()}
   rows=await getAll(user);owner=user;
   const changed=availabilityAttempt&&!availabilityAttempt.confirmed&&availabilityAttempt.version!==availabilityVersion();
   if(changed||availabilityAttempt?.confirmed)availabilityAttempt=null;
   if(await seedDaily(user))rows=await getAll(user);
   if(await generate(user))rows=await getAll(user);
   loaded=true;message=changed?'A disponibilidade mudou. Revê os minutos atuais antes de guardar.':'';render();return true;
  }catch(e){message='Cloud: '+String(e.message||e);render();return false;}
  finally{refreshing=null;syncBusy()}
 })();
 syncBusy();
 return refreshing;
}
async function mutate(fn){
 // Uma ação da lista anterior não pode ser executada com a revisão recém-lida.
 if(busy||refreshing||!loaded)return;const expectedOwner=owner;busy=true;render();
 try{
  const user=await session();
  if(!expectedOwner||expectedOwner!==user||owner!==user){
   if(owner!==user)clearAccount();
   throw Error('A conta mudou. Atualiza as tarefas da conta atual.');
  }
  await fn(user);
  const refreshed=await refresh();
  if(refreshed&&user===owner)message='Alteração guardada na Cloud.';
  else if(user===owner)message='Gravação confirmada. Não foi possível atualizar a lista. Usa Atualizar para consultar os dados atuais.';
 }catch(e){if(e.sessionExpired)clearAccount();message='Não foi possível guardar: '+String(e.message||e);}
 finally{busy=false;render()}
}
function readEditions(){
 try {
  if(typeof specialEditionsAdmin!=='undefined'&&Array.isArray(specialEditionsAdmin)){
   editions=specialEditionsAdmin.filter(ed=>ed&&ed.name).map(ed=>({
    id:String(ed.id||ed.edition_id||ed.slug||ed.name),
    name:String(ed.name),start:ed.starts_at?String(ed.starts_at).slice(0,10):null,
    end:ed.ends_at?String(ed.ends_at).slice(0,10):null,active:ed.active!==false
   }));
  }
 }catch(_){}
}
async function updateEditions(){
 if(fetchEditions)return;fetchEditions=true;
 try{if(typeof loadSpecialEditionsAdmin==='function')await loadSpecialEditionsAdmin(false)}catch(_){}
 readEditions();fetchEditions=false;render();
}
function top(){
 root.className='ae-task-shell ae-tm';
 const header=node('div','ae-tm-header');
 const left=node('div','ae-tm-heading');left.append(node('strong','','Planeamento e tarefas'),node('small','','Gestão diária · Cloud'));
 const side=node('div','ae-tm-head-actions');
 side.append(button('+ Nova tarefa',()=>openEditor(),'primary'));
 side.append(button('Atualizar',refresh));
 header.append(left,side);root.append(header);
 const stats=node('div','ae-tm-kpis');
 const list=tasks(),pending=list.filter(t=>t.status!=='concluida'),now=today();
 const counts=[['Em atraso',pending.filter(t=>t.due_date&&t.due_date<now).length],['Hoje',pending.filter(t=>(t.planned_date||t.due_date)===now).length],['Próximos 7 dias',pending.filter(t=>(t.planned_date||t.due_date)>now&&(t.planned_date||t.due_date)<=shift(now,7)).length],['Concluídas',list.length-pending.length]];
 counts.forEach(([label,n],i)=>{const card=node('div','ae-tm-kpi'+(i===0&&n?' is-late':''));card.append(node('strong','',n),node('small','',label));stats.append(card)});
 root.append(stats);
 const tabbar=node('div','ae-tm-tabs');tabbar.setAttribute('role','tablist');
 sections.forEach(([id,label])=>{const tab=button(label,()=>{screen=id;resetTaskPages();filterText='';render()});tab.className='ae-tm-tab'+(screen===id?' active':'');tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(screen===id));tabbar.append(tab)});
 root.append(tabbar);
 body=node('div','ae-tm-main');root.append(body);
 const footer=node('div','ae-tm-footer');
 footer.append(node('span','','As tarefas são pessoais e sincronizadas na Cloud. Não alteram encomendas, stock nem edições.'));
 const help=node('details');help.append(node('summary','','Como funciona?'));
 const p=node('p','','Tarefa = ação concreta, concluída uma vez. Rotina = regra que cria uma tarefa a cada período; só gera a seguinte quando a anterior está concluída. Pausar pára novas ocorrências. Eliminar a rotina preserva tarefas e histórico. A geração ocorre quando abres/atualizas o Backoffice com Internet, não em segundo plano.');
 help.append(p);footer.append(help);root.append(footer);
}
function input(label,value,type='text',required=false){
 const l=node('label','ae-tm-field'),name=node('span','',label),x=node('input');
 x.type=type;x.value=value||'';x.required=required;
 l.append(name,x);return {wrap:l,input:x};
}
function choice(label,options,current){
 const l=node('label','ae-tm-field');l.append(node('span','',label));const s=select(options,current);l.append(s);return {wrap:l,input:s};
}
function openEditor(task=null){
 if(!loaded||busy)return;
 if(editor&&editor.dataset.changed==='true'&&!window.confirm('Descartar as alterações não guardadas e abrir outro formulário?'))return;
 detailTaskId=null;
 editor=taskForm(task);render();
 editor.querySelector('input[type=text]')?.focus();
}
function taskForm(formEdit=null){
 const recordId=formEdit?.id||uid(),createdAt=formEdit?.createdAt||new Date().toISOString();
 const opened=formEdit?.id?{owner,id:formEdit.id,version:rows.find(r=>r.record_id===formEdit.id)?.client_updated_at}:null;
 const form=node('form','ae-tm-form');
 for(const event of ['input','change'])form.addEventListener(event,()=>{form.dataset.changed='true'});
 form.append(node('strong','',' '+(formEdit?.id?'Editar tarefa':'Nova tarefa')));
 const name=input('O que fazer?',formEdit?.title,'text',true);name.input.maxLength=160;
 const automatic=!!formEdit?.id&&taskGroup(formEdit)==='automatic';
 const origin=automatic?null:choice('Tipo de trabalho',[['manual','Tarefa manual'],['manual-request','Pedido de cliente por registar']],formEdit?.source==='manual-request'?'manual-request':'manual');
 if(origin){origin.input.addEventListener('change',()=>{if(origin.input.value==='manual-request'&&category.input.value==='Gestão')category.input.value='Produção'});form.append(origin.wrap);form.append(node('p','ae-tm-subtext','Um pedido por registar é apenas planeamento: não cria encomenda nem reserva stock.'))}
 const date=input('Prazo final',opened?formEdit.due_date:(formEdit?.due_date||today()),'date');
 const planned=input('Data prevista de execução',opened?formEdit.planned_date:(formEdit?.due_date||today()),'date');
 const category=choice('Área',categories.map(c=>[c,c]),formEdit?.category||'Gestão');
 const pri=choice('Prioridade',priorities,formEdit?.priority||'normal');
 const estimate=input('Minutos estimados',String(formEdit?.estimate_min??15),'number');estimate.input.min='0';estimate.input.max='600';
 const related=choice('Edição especial',[['','Sem ligação'],...editions.map(ed=>[ed.id,ed.name])],formEdit?.edition_id||'');
 const notes=input('Notas',formEdit?.details||'');
 const depends=choice('Tarefa anterior obrigatória',candidateDependencies(formEdit),formEdit?.depends_on_id||'');
 const fields=node('div','ae-tm-form-grid');[name,date,planned,category,pri,estimate,related,depends,notes].forEach(x=>fields.append(x.wrap));
 form.append(fields);
 const actions=node('div','ae-tm-actions');
 actions.append(button('Cancelar',()=>{editor=null;render()}));
 const save=node('button','btn primary','Guardar tarefa');save.type='submit';actions.append(save);form.append(actions);
 form.onsubmit=event=>{
  event.preventDefault();if(editor!==form||busy)return;const title=name.input.value.trim();if(!title)return;
  if(date.input.value&&planned.input.value&&planned.input.value>date.input.value&&!window.confirm('A execução está prevista para depois do prazo final. Guardar mesmo assim?'))return;
  if(depends.input.value&&createsDependencyCycle(formEdit?.id,depends.input.value))return window.alert('Não é possível criar uma dependência circular.');
  const data={...formEdit,id:recordId,kind:'task',title,
   category:category.input.value,priority:pri.input.value,due_date:date.input.value||null,planned_date:planned.input.value||null,
   estimate_min:Math.max(0,Math.min(600,Number(estimate.input.value)||0)),
   edition_id:related.input.value||null,depends_on_id:depends.input.value||null,details:notes.input.value.trim().slice(0,600),
   status:formEdit?.status||'pendente',createdAt};
  if(origin)data.source=origin.input.value;
  mutate(async user=>{
   if(editor!==form)throw Error('Volta a abrir o formulário.');
   if(opened)await upsert(user,data,false,opened);
   else await insertTask(user,data);
   editor=null;
  });
 };
 return form;
}
function showTaskDetails(task){
 detailTaskId=task.id;
 render();
 root?.querySelector('.ae-tm-detail')?.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function taskDetails(){
 const task=tasks().find(t=>t.id===detailTaskId);
 if(!task){detailTaskId=null;replanDraft=null;return null;}
 const version=rows.find(r=>r.record_id===task.id)?.client_updated_at;
 if(replanDraft&&(replanDraft.id!==task.id||replanDraft.owner!==owner||replanDraft.version!==version||task.status==='concluida'))replanDraft=null;
 const detail=node('section','ae-tm-detail');
 detail.setAttribute('role','region');
 detail.setAttribute('aria-label','Detalhes da tarefa');
 const heading=node('div','ae-tm-detail-head');
 const label=node('div','ae-tm-detail-heading');
 label.append(node('small','','DETALHES DA TAREFA'),node('h3','',task.title||'Sem título'));
 heading.append(label,button('Fechar ×',()=>{detailTaskId=null;render()}));
 detail.append(heading);
 const ed=editions.find(e=>e.id===task.edition_id);
 const origin=taskOrigin(task);
 const status=statuses.find(([v])=>v===task.status)?.[1]||'Pendente';
 const fields=[
  ['Estado',status],['Prioridade',priorities.find(([v])=>v===task.priority)?.[1]||'Normal'],
  ['Execução prevista',task.planned_date||task.due_date?pretty(task.planned_date||task.due_date):'Sem data'],
  ['Prazo final',pretty(task.due_date)],
  ['Duração estimada',Math.max(0,Number(task.estimate_min)||0)+' min'],
  ['Área',task.category||'Gestão'],['Origem',origin]
 ];
 if(ed)fields.push(['Edição associada',ed.name]);
 const required=dependencyState(task);
 if(task.depends_on_id)fields.push(['Depende de',required.label+(required.blocking?' — por concluir':' — concluída')]);
 if(task.completed_at)fields.push(['Concluída em',new Date(task.completed_at).toLocaleDateString('pt-PT')]);
 const grid=node('div','ae-tm-detail-grid');
 for(const [name,value] of fields){
  const cell=node('div','ae-tm-detail-field');
  cell.append(node('small','',name),node('strong','',value));grid.append(cell);
 }
 detail.append(grid);
 const notes=node('div','ae-tm-detail-notes');
 notes.append(node('strong','','Instruções e notas'));
 notes.append(node('p','',String(task.details||'Sem instruções adicionais.')));
 detail.append(notes);
 if(required.blocking&&task.status!=='concluida')detail.append(node('p','ae-tm-dependency-warning',required.previous?'Bloqueada: conclui primeiro «'+required.label+'».':'Bloqueada: a tarefa anterior já não está disponível. Edita a ligação.'));
 const actions=node('div','ae-tm-detail-actions');
 if(task.status==='pendente'&&!required.blocking){
  actions.append(button('Iniciar tarefa',()=>mutate(user=>upsert(user,{...task,status:'em_curso'})),'primary'));
 }
 if(task.status!=='concluida'&&!required.blocking){
  actions.append(button('✓ Marcar como concluída',()=>mutate(user=>upsert(user,{...task,status:'concluida',completed_at:new Date().toISOString()}))));
 }else if(task.status==='concluida'){
  actions.append(button('Reabrir tarefa',()=>mutate(user=>upsert(user,{...task,status:'pendente',completed_at:null}))));
 }
 actions.append(button('Editar',()=>openEditor(task)));
 detail.append(actions);
 if(task.status!=='concluida'&&!task.origin_rule_id){
  const schedule=node('form','ae-tm-replan');
  const date=input('Reagendar execução (mantém o prazo final)',replanDraft?.date??(task.planned_date||task.due_date||today()),'date');
  const remember=()=>{if(schedule.isConnected)replanDraft={id:task.id,owner,version,date:date.input.value}};
  date.input.addEventListener('input',remember);
  date.input.addEventListener('change',remember);
  date.input.required=true;
  const submit=node('button','btn','Guardar nova data');submit.type='submit';
  schedule.append(date.wrap,submit);
  schedule.onsubmit=event=>{
   event.preventDefault();if(!schedule.isConnected)return;const chosen=date.input.value;
   if(!valid(chosen))return;
   if(valid(task.due_date)&&chosen>task.due_date&&
    !window.confirm('A data prevista fica depois do prazo final. Queres continuar?'))return;
   remember();
   mutate(async user=>{
    await upsert(user,{...task,planned_date:chosen},false,{id:task.id,owner,version});
    replanDraft=null;
   });
  };
  detail.append(schedule);
 }
 const suggestion=suggestedAtelierDate(task);
 if(suggestion&&!required.blocking){
  const proposal=node('div','ae-tm-replan-suggestion');
  proposal.append(node('span','','Sugestão: executar em '+pretty(suggestion)+', dentro da capacidade estimada e antes do prazo.'));
  proposal.append(button('Aplicar sugestão',()=>{
   if(!window.confirm('Agendar «'+task.title+'» para '+pretty(suggestion)+'? O prazo final mantém-se.'))return;
   applySuggestion(task,suggestion);
  }));
  detail.append(proposal);
 }
 if(task.origin_rule_id)detail.append(node('p','ae-tm-subtext','Esta tarefa pertence a uma rotina. A rotina só gera a ocorrência seguinte após a conclusão da atual, quando a Cloud for atualizada.'));
 return detail;
}
function taskCard(task){
 const line=node('article','ae-tm-task'+(task.status==='concluida'?' done':''));
 const content=node('div','ae-tm-task-content');
 const title=node('strong','',task.title||'Tarefa sem título');content.append(title);
 const meta=node('small','');
 const ed=editions.find(e=>e.id===task.edition_id);
 meta.textContent=[task.planned_date||task.due_date?'Execução: '+pretty(task.planned_date||task.due_date):'Sem data',
  task.planned_date&&task.planned_date!==task.due_date?'Prazo: '+pretty(task.due_date):'',
  task.category||'Gestão',ed?'Edição: '+ed.name:'',
  task.estimate_min?task.estimate_min+' min':'',
  taskOrigin(task)].filter(Boolean).join(' · ');
 content.append(meta);
 const required=dependencyState(task);
 if(required.blocking&&task.status!=='concluida')content.append(node('small','ae-tm-dependency-warning','Aguarda: '+required.label));
 if(task.due_date&&task.due_date<today()&&task.status!=='concluida')
  content.append(node('small','ae-tm-overdue','Prazo ultrapassado'));
 line.append(content);
 const side=node('div','ae-tm-task-buttons');
 side.append(node('span','ae-tm-priority '+(task.priority||'normal'),
  task.priority==='alta'?'Alta':task.priority==='baixa'?'Baixa':'Normal'));
 side.append(button('Ver detalhes',()=>showTaskDetails(task),'ae-tm-view'));
 if(task.status==='pendente'&&!required.blocking)side.append(button('Iniciar',()=>mutate(user=>upsert(user,{...task,status:'em_curso'}))));
 else if(task.status==='em_curso'&&!required.blocking)side.append(button('✓ Concluir',()=>mutate(user=>upsert(user,{...task,status:'concluida',completed_at:new Date().toISOString()}))));
 else if(task.status==='concluida')side.append(node('span','ae-tm-done-mark','✓ Concluída'));
 else side.append(node('span','ae-tm-dependency-warning',required.blocking?'Bloqueada':'Por verificar'));
 const more=node('details','ae-tm-more'),summary=node('summary','','•••');
 summary.setAttribute('aria-label','Mais ações para '+(task.title||'esta tarefa'));more.append(summary);
 const menu=node('div','ae-tm-more-menu');
 menu.append(button('Editar',()=>openEditor(task)));
 if(task.status==='pendente'&&!required.blocking)menu.append(button('Concluir diretamente',()=>mutate(user=>upsert(user,{...task,status:'concluida',completed_at:new Date().toISOString()}))));
 if(task.status==='concluida')menu.append(button('Reabrir',()=>mutate(user=>upsert(user,{...task,status:'pendente',completed_at:null}))));
 menu.append(button('Eliminar tarefa',()=>{
  if(!window.confirm('Eliminar esta tarefa? Esta ação não elimina a rotina associada.'))return;
  mutate(user=>archive(user,task.id));
 },'ae-tm-danger'));
 more.append(menu);side.append(more);
 line.append(side);return line;
}
function sorted(list){
 return list.sort((a,b)=>{
  const now=today(),urgent=x=>x.due_date&&x.due_date<now?0:x.status==='em_curso'?1:2;
  const planned=x=>x.planned_date||x.due_date||'9999';
  const blocked=Number(dependencyState(a).blocking)-Number(dependencyState(b).blocking);
  return blocked||urgent(a)-urgent(b)||(priorityWeight[a.priority]??1)-(priorityWeight[b.priority]??1)
   ||planned(a).localeCompare(planned(b))
   ||(Number(a.planning_order)||999)-(Number(b.planning_order)||999)
   ||(a.due_date||'9999').localeCompare(b.due_date||'9999')
   ||String(a.title).localeCompare(String(b.title),'pt-PT');
 });
}
function taskList(list,empty,host=body){
 const all=sorted(list.filter(t=>!filterText||String(t.title+' '+(t.category||'')+' '+(t.details||'')).toLocaleLowerCase('pt-PT').includes(filterText)));
 if(!all.length){host.append(node('p','ae-tm-empty',filterText?'Sem resultados para esta pesquisa.':empty));return}
 for(const [key,label] of taskGroups){
  const subset=all.filter(t=>taskGroup(t)===key);
  const section=node('section','ae-tm-origin-group');section.dataset.taskOrigin=key;
  section.setAttribute('aria-label',label);
  const title=node('h4','ae-tm-origin-heading',label+' · '+subset.length);section.append(title);
  if(!subset.length){section.append(node('p','ae-tm-empty','Sem tarefas neste grupo.'));host.append(section);continue}
  const pages=Math.max(1,Math.ceil(subset.length/PAGE)),page=Math.min(pages-1,groupPages.get(key)||0);
  groupPages.set(key,page);
  const wrap=node('div','ae-tm-list');
  subset.slice(page*PAGE,(page+1)*PAGE).forEach(t=>wrap.append(taskCard(t)));section.append(wrap);
  if(pages>1){const pag=node('div','ae-tm-pagination');
   pag.append(node('small','',(page+1)+' / '+pages+' · '+subset.length+' tarefas'));
   if(page)pag.append(button('Anterior',()=>{groupPages.set(key,page-1);render()}));
   if(page<pages-1)pag.append(button('Seguinte',()=>{groupPages.set(key,page+1);render()}));
   section.append(pag)}
  host.append(section);
 }
}
function currentView(){
 const date=today(),uncompleted=tasks().filter(t=>t.status!=='concluida');
 const q=node('input','ae-tm-search');q.type='search';q.placeholder='Pesquisar tarefas';q.setAttribute('aria-label','Pesquisar tarefas');q.value=filterText;
 q.onchange=()=>{filterText=q.value.trim().toLocaleLowerCase('pt-PT');resetTaskPages();render()};
 if(screen==='today'){
  body.append(node('h3','','Prioridades de hoje'));
  body.append(node('p','ae-tm-subtext','Verifica primeiro os atrasos e os trabalhos com prazo para hoje. No resto da semana, dá prioridade a tarefas curtas de gestão.'));
  const unscheduled=uncompleted.filter(t=>!t.planned_date&&!t.due_date);
  const focus=uncompleted.filter(t=>{
   const planned=t.planned_date||t.due_date;
   return planned&&(t.status==='em_curso'||(t.due_date&&t.due_date<=date)||planned<=date);
  });
 const minutes=focus.reduce((sum,t)=>sum+Math.max(0,Number(t.estimate_min)||0),0);
 const weekend=[0,1].includes(dt(date).getUTCDay());
 body.append(node('p','ae-tm-subtext',focus.length+' tarefa(s) a acompanhar · '+minutes+' minutos previstos. '+(weekend?'Dia de atelier: dá prioridade à produção e criação.':'Dia de gestão: verifica pedidos, prazos e bloqueios; reserva a produção para domingo/segunda.')));
 if(unscheduled.length)body.append(node('p','ae-tm-subtext','Sem data: '+unscheduled.length+' · Não contam para a capacidade até serem agendadas.'));
 body.append(q);taskList([...focus,...unscheduled],'Não há tarefas em curso, pendentes ou atrasadas para hoje.');
 }else if(screen==='week'){
  body.append(node('h3','','Agenda dos próximos sete dias'));
  body.append(node('p','ae-tm-subtext','Escolhe um dia para veres as tarefas por prioridade e pela ordem de execução. A capacidade é uma estimativa, não uma obrigação de cumprir todas as tarefas.'));
  const range=Array.from({length:8},(_,i)=>shift(date,i));
  const weekTasks=uncompleted.filter(t=>{const plan=t.planned_date||t.due_date;return plan&&plan>=date&&plan<=shift(date,7)});
  if(!weekSelected||!range.includes(weekSelected)||(!weekTasks.some(t=>(t.planned_date||t.due_date)===weekSelected)&&weekSelected===date)){
   weekSelected=range.find(d=>weekTasks.some(t=>(t.planned_date||t.due_date)===d))||date;
  }
  const days=node('div','ae-tm-week-select');
  for(const d of range){
   const subset=weekTasks.filter(t=>(t.planned_date||t.due_date)===d);
   const minutes=subset.reduce((n,t)=>n+Math.max(0,Number(t.estimate_min)||0),0);
   const name=dt(d).toLocaleDateString('pt-PT',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
   const btn=button(name+' · '+subset.length+' tarefas · '+minutes+' min',()=>{weekSelected=d;resetTaskPages();detailTaskId=null;render()});
   btn.className='ae-tm-week-choice'+(weekSelected===d?' active':'');
   btn.setAttribute('aria-pressed',String(weekSelected===d));
   days.append(btn);
  }
  body.append(days);
  const chosen=weekTasks.filter(t=>(t.planned_date||t.due_date)===weekSelected);
  const duration=chosen.reduce((n,t)=>n+Math.max(0,Number(t.estimate_min)||0),0);
  body.append(node('h3','',dt(weekSelected).toLocaleDateString('pt-PT',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'})+' · '+duration+' minutos'));
  body.append(q);
  taskList(chosen,'Não existem tarefas planeadas para este dia.');
 }else if(screen==='done'){
  body.append(node('h3','','Histórico concluído'));
  body.append(q);taskList(tasks().filter(t=>t.status==='concluida').sort((a,b)=>String(b.completed_at||'').localeCompare(String(a.completed_at||''))),'Ainda não existem tarefas concluídas.');
 }else if(screen==='calendar')renderCalendar();
 else if(screen==='editions'&&typeof window.aeSeasonalCalendarV1==='function')window.aeSeasonalCalendarV1({body,editions,tasks:tasks(),today,shift,pretty,node,button,createEditionPlan,updateEditions,renderEditionPlanning,render});
 else if(screen==='editions')body.append(node('p','ae-tm-empty','A carregar o calendário das edições…'));
 else if(screen==='rules')renderRules();
 else if(typeof window.aeTaskCapacityV1==='function')window.aeTaskCapacityV1({body,tasks:tasks(),rows,upsert,valid,saveAvailability,mutate,today,dt,shift,pretty,node,button,canSuggest:atelierAvailability(rows),applySuggestion,
  submitAvailability,discardAvailability,availabilityAttempt,busy});
 else body.append(node('p','ae-tm-empty','O painel de capacidade não está disponível.'));
}
function renderCalendar(){
 const moveMonth=delta=>{calendarMonth=monthShift(calendarMonth,delta);daySelected=calendarMonth;detailTaskId=null;resetTaskPages();render()};
 const head=node('div','ae-tm-calendar-top');
 const previous=button('‹',()=>moveMonth(-1)),next=button('›',()=>moveMonth(1));
 previous.setAttribute('aria-label','Mês anterior');next.setAttribute('aria-label','Mês seguinte');
 head.append(previous);
 head.append(node('strong','',dt(calendarMonth).toLocaleDateString('pt-PT',{timeZone:'UTC',month:'long',year:'numeric'})));
 head.append(button('Hoje',()=>{calendarMonth=today().slice(0,7)+'-01';daySelected=today();detailTaskId=null;resetTaskPages();render()}));
 head.append(next);body.append(head);
 const grid=node('div','ae-tm-month');
 ['S','T','Q','Q','S','S','D'].forEach(w=>grid.append(node('span','ae-tm-weekday',w)));
 const d=dt(calendarMonth),offset=(d.getUTCDay()+6)%7,last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0,12)).getUTCDate();
 for(let i=0;i<Math.ceil((offset+last)/7)*7;i++){
  const date=shift(calendarMonth,i-offset),inMonth=date.slice(0,7)===calendarMonth.slice(0,7);
  const due=tasks().filter(t=>(t.planned_date||t.due_date)===date&&t.status!=='concluida').length;
  const editionStart=editions.filter(e=>e.start===date);
  const b=button(String(dt(date).getUTCDate())+(due?' · '+due:'')+(editionStart.length?' ✦':''),()=>{daySelected=date;calendarMonth=date.slice(0,7)+'-01';detailTaskId=null;resetTaskPages();render()});
  b.className='ae-tm-day'+(!inMonth?' outside':'')+(daySelected===date?' selected':'')+(date===today()?' today':'');
  b.setAttribute('aria-label',date+' · '+due+(due===1?' tarefa por concluir':' tarefas por concluir')+(editionStart.length?' · '+editionStart.length+' edições':''));
  grid.append(b);
 }
 body.append(grid);
 const detail=node('div','ae-tm-calendar-detail');
 detail.append(node('h3','','Dia '+pretty(daySelected)));
 detail.append(node('p','ae-tm-subtext','O calendário conta as tarefas por concluir. A lista do dia inclui também as concluídas.'));
 const markers=editions.filter(e=>e.start===daySelected||e.end===daySelected);
 for(const ed of markers){
  const bar=node('div','ae-tm-edition');
  bar.append(node('span','',(ed.start===daySelected?'Início':'Fim')+' da edição «'+ed.name+'»'));
  bar.append(button('Abrir edição',()=>{if(typeof go==='function')go('specialEditions')}));
  detail.append(bar);
 }
 const selected=tasks().filter(t=>(t.planned_date||t.due_date)===daySelected);
 taskList(selected,'Sem tarefas neste dia.',detail);
 detail.append(button('+ Tarefa para este dia',()=>openEditor({due_date:daySelected}),'primary'));
 body.append(detail);
}
function lastAtelierDay(date){
 if(!valid(date))return null;
 const week=dt(date).getUTCDay();
 return week===0||week===1?date:shift(date,-(week-1));
}
async function createEditionPlan(ed){
 if(!valid(ed.start)){message='Define primeiro uma data válida de início da edição.';render();return;}
 // Os identificadores antigos são preservados para não duplicar as quatro etapas existentes.
 const steps=[
  {key:'preparacao-35',days:-35,title:'Definir conceito, produtos e objetivos comerciais',category:'Criação',estimate_min:90},
  {key:'materiais-28',days:-28,title:'Verificar materiais em falta e prazos de fornecedores',category:'Gestão',estimate_min:45},
  {key:'0',days:-21,title:'Definir produtos e capacidade de produção',category:'Criação',estimate_min:90},
  {key:'7',days:-14,title:'Validar custos, fichas técnicas e materiais',category:'Gestão',estimate_min:45},
  {key:'14',days:-7,title:'Preparar fotografia, textos e catálogo',category:'Marketing',estimate_min:60},
  {key:'20',days:-1,title:'Rever publicação e confirmar disponibilidade',category:'Comercial',estimate_min:20},
  {key:'lancamento',days:0,title:'Publicar a edição e comunicar o lançamento',category:'Marketing',estimate_min:30},
  {key:'revisao-7',days:7,title:'Analisar interesse, pedidos e estatísticas da edição',category:'Comercial',estimate_min:30}
 ];
 if(valid(ed.end)&&ed.end>=ed.start)steps.push({key:'fecho',date:ed.end,title:'Encerrar campanha e rever resultados',category:'Gestão',estimate_min:30});
 const existing=new Set(rows.map(r=>r.record_id));
 const proposed=steps.map(step=>{
  const date=step.date||shift(ed.start,step.days);
  const due_date=['Criação','Produção'].includes(step.category)?lastAtelierDay(date):date;
  const id='ae-edition-'+encodeURIComponent(ed.id).slice(0,110)+'-'+step.key;
  return {...step,id,due_date,planned_date:due_date};
 });
 const planned=proposed.filter(step=>valid(step.due_date)&&step.due_date>=today()&&!existing.has(step.id));
 const skippedPast=proposed.filter(step=>valid(step.due_date)&&step.due_date<today()).length;
 const already=proposed.filter(step=>existing.has(step.id)).length;
 if(!planned.length){
  message='Não existem novas tarefas futuras para «'+ed.name+'». '+already+' etapa(s) já registada(s).';
  render();return;
 }
 if(!window.confirm('Criar '+planned.length+' tarefa(s) para «'+ed.name+'»? '
  +already+' etapa(s) existente(s) serão preservadas.'
  +(skippedPast?' '+skippedPast+' etapa(s) ultrapassada(s) serão ignoradas.':'')
  +' Não publica a edição nem modifica produtos, stock ou preços.'))return;
 await mutate(async user=>{
  for(const step of planned){
   await upsert(user,{id:step.id,kind:'task',title:step.title+' — '+ed.name,
    category:step.category,priority:step.days===0?'alta':'normal',
    due_date:step.due_date,planned_date:step.planned_date,edition_id:ed.id,
    status:'pendente',source:'edition-plan',estimate_min:step.estimate_min,
    createdAt:new Date().toISOString()},true);
  }
 });
}

function renderEditionPlanning(){
 const detail=node('details','ae-tm-edition-planning');
 detail.append(node('summary','','Planeamento ligado às edições especiais'));
 const wrap=node('div');
 wrap.append(node('p','ae-tm-subtext','Estas são as edições já guardadas na Cloud. O plano cria apenas etapas futuras, incluindo lançamento e acompanhamento. Não publica a edição nem altera produtos ou preços.'));
 if(!editions.length)wrap.append(node('p','ae-tm-empty','Ainda não foram carregadas edições com datas.'));
 for(const ed of editions.filter(x=>x.active).slice(0,12)){
  const row=node('div','ae-tm-edition');
  row.append(node('span','',ed.name+' · '+(ed.start?pretty(ed.start):'Sem data de início')));
  if(ed.start)row.append(button('Criar plano',()=>createEditionPlan(ed)));
  wrap.append(row);
 }
 wrap.append(button('Atualizar edições',updateEditions));
 detail.append(wrap);body.append(detail);
}
function renderRules(){
 body.append(node('h3','','Rotinas automáticas'));
 body.append(node('p','ae-tm-subtext','As duas verificações diárias básicas são criadas uma única vez. Cada rotina gera, no máximo, uma ocorrência em aberto. As rotinas são executadas quando abres ou atualizas o Backoffice.'));
 const list=node('div','ae-tm-rule-list');
 for(const rule of rules().sort((a,b)=>String(a.title).localeCompare(String(b.title),'pt-PT'))){
  const row=node('div','ae-tm-rule');
  const detail=node('div','ae-tm-rule-info');
  detail.append(node('strong','',rule.title));
  const active=occurrences(rule).find(t=>t.status!=='concluida');
  detail.append(node('small','',(frequencies.find(([id])=>id===rule.frequency)?.[1]||rule.frequency)+' · '+(rule.active===false?'Pausada':'Ativa')+(active?' · pendente: '+pretty(active.due_date):'')));
  row.append(detail);
  const actions=node('div','ae-tm-rule-actions');
  actions.append(button(rule.active===false?'Reativar':'Pausar',()=>mutate(user=>upsert(user,{...rule,active:rule.active===false}))));
  actions.append(button('Eliminar',()=>{
   if(!window.confirm('Eliminar a rotina «'+rule.title+'»? As tarefas já criadas permanecem no histórico.'))return;
   mutate(user=>archive(user,rule.id));
  },'ae-tm-danger'));
  row.append(actions);list.append(row);
 }
 if(!rules().length)list.append(node('p','ae-tm-empty','Sem rotinas.'));
 body.append(list);
 const form=node('form','ae-tm-form');
 form.append(node('strong','','Nova rotina'));
 const title=input('Nome',undefined,'text',true);title.input.maxLength=160;
 const start=input('Primeiro dia',today(),'date',true);
 const repeat=choice('Periodicidade',frequencies,'weekly');
 const cat=choice('Área',categories.map(c=>[c,c]),'Gestão');
 const pri=choice('Prioridade',priorities,'normal');
 const estimate=input('Duração prevista (min)', '10','number');estimate.input.min='0';estimate.input.max='600';
 const fields=node('div','ae-tm-form-grid');[title,start,repeat,cat,pri,estimate].forEach(x=>fields.append(x.wrap));form.append(fields);
 const save=node('button','btn primary','Criar rotina');save.type='submit';form.append(save);
 form.onsubmit=e=>{e.preventDefault();const name=title.input.value.trim();if(!name||!valid(start.input.value))return;
  mutate(user=>upsert(user,{id:uid(),kind:'recurring_rule',title:name,
   anchor_date:start.input.value,frequency:repeat.input.value,category:cat.input.value,
   priority:pri.input.value,estimate_min:Math.max(0,Math.min(600,Number(estimate.input.value)||0)),
   active:true,createdAt:new Date().toISOString()}));};
 body.append(form);
}
function render(){
 if(!root)return;
 root.replaceChildren();top();
 syncBusy();
 if(!loaded){body.append(node('p','ae-tm-empty',message||'A ligar à Cloud para carregar as tarefas…'));return;}
 if(message){const notice=node('p','ae-tm-info',message);notice.setAttribute('role','status');body.append(notice)}
 if(editor)body.append(editor);
 if(detailTaskId){const detail=taskDetails();if(detail)body.append(detail)}else replanDraft=null;
 currentView();
}
function mount(){
 if($(ROOT))return;
 const dash=$('dashboard');if(!dash)return;
 const screenId='taskPlanning';
 let taskScreen=$(screenId);
 if(!taskScreen){
  taskScreen=node('section','screen ae-task-screen-v19165');
  taskScreen.id=screenId;
  const intro=node('div','ae-task-screen-intro-v19165');
  const heading=node('div');
  heading.append(node('span','dashboard-kicker','ORGANIZAÇÃO DO TRABALHO'));
  heading.append(node('h2','','Planeamento de Tarefas'));
  heading.append(node('p','','Organiza tarefas, rotinas, prazos e capacidade sem sair do gestor Cloud.'));
  intro.append(heading,button('Voltar ao Dashboard',()=>go('dashboard')));
  taskScreen.append(intro);
  dash.after(taskScreen);
 }
 const shell=node('div','ae-task-shell');taskScreen.append(shell);root=shell;root.id=ROOT;
 // Regista uma página real, reutilizando o router, sem duplicar o gestor nem os dados.
 if(typeof pages!=='undefined'&&Array.isArray(pages)&&!pages.some(p=>p[0]===screenId))pages.splice(1,0,[screenId,'Planeamento de Tarefas']);
 if(typeof pageIcons!=='undefined')pageIcons[screenId]='📋';
 const dashboardNav=document.querySelector('#nav button[data-page="dashboard"]');
 if(dashboardNav&&!document.querySelector('#nav button[data-page="'+screenId+'"]')){
  const navButton=node('button','ae-task-nav-v19165');
  navButton.type='button';navButton.dataset.page=screenId;
  navButton.append(node('span','nav-icon','📋'),node('span','nav-label','Planeamento de Tarefas'),node('span','nav-active-dot'));
  navButton.addEventListener('click',()=>go(screenId));
  dashboardNav.after(navButton);
 }
 const guide=dash.querySelector('.ae-ux-daily-guide');
 if(guide&&!$('aeTaskDashboardShortcutV19165')){
  const shortcut=button('Abrir Planeamento de Tarefas',()=>go(screenId));
  shortcut.id='aeTaskDashboardShortcutV19165';shortcut.classList.add('ae-task-shortcut-v19165');
  guide.after(shortcut);
 }
 if(!document.getElementById('aeTaskManagerV2Styles')){
  const style=document.createElement('link');style.id='aeTaskManagerV2Styles';
  style.rel='stylesheet';style.href='/task-manager-v2.css';document.head.append(style);
 }
 render();
 // Apenas o módulo de tarefas desencadeia a leitura ao regressar, sem afetar o Dashboard.
 let lastPull=0;
 function refreshOnReturn(){
  if(!taskScreen.classList.contains('active')||busy||refreshing)return;
  const heading=document.getElementById('pageContext');
  if(heading)heading.textContent='PLANEAMENTO OPERACIONAL';
  if(Date.now()-lastPull<20000)return;
  if(!lastPull)updateEditions();
  lastPull=Date.now();
  refresh();
 }
 new MutationObserver(refreshOnReturn).observe(taskScreen,{attributes:true,attributeFilter:['class']});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshOnReturn()});
 window.addEventListener('online',refreshOnReturn);
 window.addEventListener('pageshow',refreshOnReturn);
 window.addEventListener('focus',refreshOnReturn);
 refreshOnReturn();
}
function start(){
 if($('dashboard'))mount();
 else{
  const watcher=new MutationObserver(()=>{if($('dashboard')){watcher.disconnect();mount()}});
  watcher.observe(document.body,{childList:true,subtree:true});
 }
}
import('./edition-calendar-v1.js').then(()=>{if(screen==='editions')render()}).catch(e=>console.warn('Calendário sazonal indisponível',e));
import('./task-capacity-v1.js').then(()=>{if(!document.getElementById('aeTaskCapacityStyles')){const link=document.createElement('link');link.id='aeTaskCapacityStyles';link.rel='stylesheet';link.href='/task-capacity-v1.css';document.head.append(link)}if(screen==='capacity')render()}).catch(e=>console.warn('Capacidade indisponível',e));
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
