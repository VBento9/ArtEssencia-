'use strict';
// Execução do gestor e do adaptador fictício de ensaio. A apresentação é verificada no navegador.
const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const build=require('../scripts/planeamento-ensaio/build.cjs');
const html=build().replace(/<style>[\s\S]*?<\/style>/g,''),day='2027-01-01',tomorrow='2027-01-02',sun='2027-01-03',mon='2027-01-04',tue='2027-01-05';
const TABLE='artessencia_cloud_records',entity='operational_tasks_v1',user_id='ensaio-ficticio',settings='ae-capacity-settings-v1';
const wait=async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r))};
const task=(id,changes={})=>({id,title:'Fictício '+id,kind:'task',status:'pendente',priority:'normal',category:'Produção',source:'manual-request',estimate_min:45,planned_date:day,due_date:tue,...changes});
const remote={id:settings,kind:'planning_settings',minutes:{0:120,1:180,2:15,3:15,4:15,5:15,6:15}};
const inactive=['ae-routine-daily-comms-v2','ae-routine-daily-priorities-v2'].map(id=>({id,kind:'recurring_rule',active:false}));
async function setup(t,custom=null){
 const network=[],errors=[],alerts=[];
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 class Block extends ResourceLoader{fetch(url){network.push(url);return null}}
 const dom=new JSDOM(html,{url:'https://demo.invalid/',resources:new Block(),virtualConsole:vc,runScripts:'dangerously',beforeParse(w){
  const D=w.Date;w.Date=class extends D{constructor(...a){if(a.length)super(...a);else super(D.parse(day+'T11:00:00Z'))}static now(){return D.parse(day+'T11:00:00Z')}};
  w.alert=m=>alerts.push(m);w.confirm=()=>true;w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.fetch=()=>{network.push('fetch');throw Error('offline')};
 }});
 const w=dom.window,d=w.document;await wait();
 t.after(()=>{w.close();assert.deepEqual(errors,[]);assert.deepEqual(network,[])});
 const api=()=>w.cloudClient.from(TABLE),read=async()=>JSON.parse(JSON.stringify((await api().select().is('deleted_at',null).range(0,200)).data));
 let version=0;
 const set=async data=>api().upsert({record_id:data.id,user_id,entity,data,client_updated_at:'fixture-'+(++version),deleted_at:null},{}).select();
 const click=(label,host=d)=>{const b=[...host.querySelectorAll('button')].find(x=>x.textContent.trim()===label);assert.ok(b,label);b.click()};
 if(custom){await api().update({deleted_at:'removed'}).is('deleted_at',null).select();for(const x of [...inactive,...custom])await set(x);click('Atualizar');await wait()}
 click('Capacidade');
 const summary=()=>d.querySelector('.ae-tm-capacity-summary').textContent;
 const proposals=()=>[...d.querySelectorAll('.ae-cap-proposal span')].map(e=>e.textContent);
 const save=async values=>{const f=d.querySelector('.ae-cap-config');[...f.querySelectorAll('input')].forEach((input,i)=>input.value=String(values[i]));f.requestSubmit();await wait()};
 const detail=()=>{click('Hoje');click('Ver detalhes');const el=d.querySelector('.ae-tm-detail');assert.ok(el);return el};
 const feedback=()=>[...alerts,d.querySelector('.ae-tm-info')?.textContent].join(' ');
 return {d,w,click,read,save,summary,proposals,set,detail,feedback};
}
test('Amostra de 1 de janeiro, sobrecarga, agenda e tarefas concluídas',async t=>{
 const {summary,d,click}=await setup(t);
 assert.match(summary(),/^255 de 1260 minutos/);
 assert.match(d.querySelector('.ae-cap-day').textContent,/230 \/ 30 min · 13 tarefas/);
 assert.match(d.querySelector('.ae-cap-warning').textContent,/200 minutos/);
 click('Calendário');assert.match(d.querySelector('.ae-tm-day.selected').getAttribute('aria-label'),/2027-01-01.*\b13\b/);
 click('Concluídas');assert.match(d.querySelector('.ae-tm-main').textContent,/Pedido de demonstração concluído/);
});
test('Sem data e concluídas fora da carga, data de execução prioritária, prazo usado como alternativa, limites D+13 e D+14',async t=>{
 const {d,summary,click}=await setup(t,[
  task('s/data',{planned_date:null,due_date:null}),task('concluída',{status:'concluida'}),
  task('apenas prazo',{planned_date:null,due_date:day,estimate_min:20}),
  task('último',{planned_date:'2027-01-14',due_date:'2027-01-15',estimate_min:18}),
  task('fora',{planned_date:'2027-01-15',due_date:'2027-01-15'}),
  task('ontem',{planned_date:'2026-12-31',due_date:'2026-12-31'})
 ]);
 assert.match(summary(),/^38 de 1260 minutos/);
 assert.match(d.querySelector('.ae-cap-day').textContent,/20 \/ 30 min/);
 click('Hoje');assert.match(d.querySelector('.ae-tm-main').textContent,/Sem data: 1/);assert.match(d.querySelector('.ae-tm-main').textContent,/Fictício s\/data/);
});
test('Ajustes nos limites 0 e 900, passos de 15 e valores inválidos',async t=>{
 const {save,summary,read,d}=await setup(t,[task('x')]);const start=await read();
 for(const bad of [-15,901,16,7.5]){await save([0,bad,30]);assert.deepEqual(await read(),start)}
 await save([900,900,0]);assert.match(summary(),/^45 de 3600 minutos/);
 assert.match(d.querySelector('.ae-cap-warning').textContent,/45 minutos/);
 assert.equal(d.querySelector('.ae-cap-fill').style.width,'100%');
 await save([0,0,0]);assert.match(summary(),/^45 de 0 minutos/);
 assert.equal((await read()).filter(r=>r.record_id===settings).length,1);
});
test('Distribuição, prioridade, limite de três, ocupação cumulativa, rejeição e confirmação, sem mudar prazo ou origem',async t=>{
 const {proposals,d,w,read,click,summary}=await setup(t,['a','b','c','d','e'].map(id=>task(id,{priority:({a:'alta',b:'baixa'})[id]||'normal',estimate_min:120})));
 const p=proposals();assert.equal(p.length,3);assert.match(p[0],/Fictício b.*→ 3\b/);assert.match(p[1],/Fictício c.*→ 3\b/);assert.match(p[2],/Fictício d.*→ 4\b/);
 const start=await read();w.confirm=()=>false;click('Reagendar');await wait();assert.deepEqual(await read(),start);
 w.confirm=()=>true;click('Reagendar');await wait();
 const end=await read();assert.deepEqual(end.filter(r=>r.record_id!=='b'),start.filter(r=>r.record_id!=='b'));
 const data=end.find(r=>r.record_id==='b').data;assert.equal(data.planned_date,sun);assert.equal(data.due_date,tue);assert.equal(data.source,'manual-request');
 assert.match(summary(),/^600 de 1260 minutos/);
 click('Calendário');assert.match(d.querySelector('.ae-tm-day.selected').getAttribute('aria-label'),/2027-01-01.*\b4\b/);
 d.querySelector('[aria-label*="2027-01-03"]').click();assert.match(d.querySelector('.ae-tm-calendar-detail').textContent,/Fictício b/);
});
test('Não sugerir após prazo, com zero minutos, sem espaço, para rotinas com regra, edições, em curso ou Gestão',async t=>{
 const {proposals}=await setup(t,[
  task('prazo',{due_date:tomorrow}),task('zero',{estimate_min:0}),task('demasiado',{estimate_min:300}),
  task('rotina',{origin_rule_id:'r'}),task('edição',{source:'edition-plan'}),
  task('curso',{status:'em_curso'}),task('direção',{category:'Gestão'})
 ]);
 assert.deepEqual(proposals(),[]);
});
test('Um pedido bloqueado não pode ser proposto para antes do seu pré-requisito',async t=>{
 const {proposals}=await setup(t,[task('anterior',{planned_date:mon,due_date:mon}),task('dependente',{depends_on_id:'anterior'})]);
 assert.deepEqual(proposals(),[]);
});
test('Um pré-requisito não deve ser proposto para depois da tarefa que dele depende',async t=>{
 const {proposals}=await setup(t,[task('anterior'),task('seguinte',{planned_date:tomorrow,due_date:tomorrow,depends_on_id:'anterior',estimate_min:15})]);
 assert.deepEqual(proposals(),[]);
});
test('A disponibilidade vazia não deve transformar-se numa indisponibilidade total',async t=>{
 const {save,read}=await setup(t,[task('x')]);const before=await read();
 await save(['',240,30]);assert.deepEqual(await read(),before);
});
test('Uma ocorrência automática sem referência da regra não deve entrar nas sugestões manuais',async t=>{
 const {proposals}=await setup(t,[task('ocorrência',{occurrence_date:day,source:null})]);
 assert.deepEqual(proposals(),[]);
});
test('Uma alteração noutro separador não deve perder-se na primeira gravação de disponibilidade',async t=>{
 const {set,save,read}=await setup(t,[task('x')]);
 await set(remote);const before=await read();
 await save([240,240,30]);assert.deepEqual(await read(),before);
});
test('Depois de atualizar, os campos do formulário removido não podem substituir a nova disponibilidade',async t=>{
 const {set,read,d,click,w}=await setup(t,[task('x')]);const old=d.querySelector('.ae-cap-config');
 await set(remote);
 click('Atualizar');await wait();assert.equal(old.isConnected,false);
 old.dispatchEvent(new w.Event('submit',{cancelable:true}));await wait();
 assert.equal((await read()).find(r=>r.record_id===settings).data.minutes['0'],120);
});
test('Uma sugestão antiga não deve sobrecarregar um domingo entretanto preenchido noutro separador',async t=>{
 const {set,read,click,proposals}=await setup(t,[task('x')]);
 assert.equal(proposals().length,1);await set(task('y',{planned_date:sun,due_date:sun,estimate_min:240}));
 click('Reagendar');await wait();assert.equal((await read()).find(r=>r.record_id==='x').data.planned_date,day);
});
test('Um pedido sem data entra na capacidade após o agendamento e mantém o prazo em branco',async t=>{
 const {read,click,summary,d}=await setup(t,[task('x',{planned_date:null,due_date:null})]);
 assert.match(summary(),/^0 de 1260/);click('Hoje');click('Ver detalhes');
 const form=d.querySelector('.ae-tm-replan');form.querySelector('input').value=sun;form.requestSubmit();await wait();
 click('Capacidade');assert.match(summary(),/^45 de 1260/);assert.equal((await read()).find(r=>r.record_id==='x').data.due_date,null);
});
test('Quando o pré-requisito está concluído, continua a ser possível redistribuir',async t=>{
 const {proposals}=await setup(t,[task('anterior',{status:'concluida'}),task('dependente',{depends_on_id:'anterior'})]);
 assert.equal(proposals().length,1);
});
test('O detalhe de uma edição e a redistribuição global não oferecem datas automáticas incompatíveis',async t=>{
 const {detail,proposals}=await setup(t,[task('edicao',{source:'edition-plan'})]);assert.deepEqual(proposals(),[]);
 assert.equal(detail().querySelector('.ae-tm-replan-suggestion'),null);
});

test('Detalhe · uma tarefa bloqueada não recebe uma sugestão antes da anterior',async t=>{
 const {detail}=await setup(t,[task('anterior',{planned_date:mon,due_date:mon}),task('dependente',{depends_on_id:'anterior'})]);
 const view=detail();assert.match(view.textContent,/Fictício dependente/);assert.match(view.textContent,/Bloqueada/);
 assert.equal(view.querySelector('.ae-tm-replan-suggestion'),null);
});
test('Detalhe · não adiar o pré-requisito para além da execução da dependente',async t=>{
 const {detail}=await setup(t,[task('anterior'),task('seguinte',{planned_date:tomorrow,due_date:tomorrow,depends_on_id:'anterior',estimate_min:15})]);
 const view=detail();assert.match(view.textContent,/Fictício anterior/);
 assert.equal(view.querySelector('.ae-tm-replan-suggestion'),null);
});
test('A primeira gravação em conflito avisa o utilizador em vez de confirmar sucesso',async t=>{
 const {set,save,feedback}=await setup(t,[task('x')]);await set(remote);await save([240,240,30]);
 assert.match(feedback(),/outro dispositivo|outra janela|noutro separador|já (?:foi|existe)|alterad[ao]|conflito|atualiza|revê|mudou/i);
 assert.doesNotMatch(feedback(),/Alteração (?:simulada em memória|guardada na Cloud)/i);
});

test('Detalhe · uma redução entretanto registada deixa de permitir a sugestão de domingo',async t=>{
 const {detail,click,read,feedback,set}=await setup(t,[task('x')]);
 const view=detail();assert.match(view.querySelector('.ae-tm-replan-suggestion').textContent,/3\/01/);
 await set({...remote,minutes:{...remote.minutes,0:30}});
 const before=await read();
 click('Aplicar sugestão',view);await wait();
 assert.deepEqual(await read(),before);
 assert.match(feedback(),/disponibilidade mudou/);
});

test('Capacidade · uma dependência reaberta impede confirmar a sugestão',async t=>{
 const prev=task('anterior',{status:'concluida'});
 const {set,read,click,proposals,feedback}=await setup(t,[prev,task('seguinte',{depends_on_id:prev.id})]);
 assert.equal(proposals().length,1);
 await set({...prev,status:'pendente',planned_date:mon});
 const before=await read();
 click('Reagendar');await wait();
 assert.deepEqual(await read(),before);
 assert.match(feedback(),/mudou/);
});

test('Um zero intencional guarda indisponibilidade, um campo vazio preserva os três valores',async t=>{
 const {save,summary,read}=await setup(t,[task('x')]);
 await save([0,240,30]);assert.match(summary(),/^45 de 780 minutos/);
 const saved=await read();
 for(const row of [['',240,30],[120,'',30],[120,120,'']]){
  await save(row);assert.deepEqual(await read(),saved);
 }
});

test('Calendário · o contador só inclui pendentes e a lista do dia identifica as concluídas',async t=>{
 const {click,d}=await setup(t,[task('pendente'),task('terminada',{status:'concluida'})]);
 click('Calendário');
 assert.match(d.querySelector('.ae-tm-day.selected').getAttribute('aria-label'),/1 tarefa por concluir/);
 const detail=d.querySelector('.ae-tm-calendar-detail');
 assert.match(detail.textContent,/inclui também as concluídas/);
 assert.equal(detail.querySelectorAll('article').length,2);
 assert.equal(detail.querySelectorAll('article.done').length,1);
});

// O adaptador continua a guardar apenas em memória. Permite distinguir uma
// escrita recusada de uma leitura falhada depois de recebida a confirmação.
async function availability(t,existing=false){
 const ctx=await setup(t,existing?[task('x'),remote]:[task('x')]);
 const {w,d,click}=ctx,client=w.cloudClient;
 const state={writes:[],reject:false,failReadAfterWrite:false,changedUser:false};
 w.cloudClient={
  auth:{getSession:async()=>state.changedUser?{data:{session:{user:{id:'outro-ensaio'}}}}:client.auth.getSession()},
  from(name){
   const query=client.from(name),range=query.range;
   for(const method of ['upsert','update']){
    const write=query[method];
    query[method]=function(payload,...args){
     if(payload.data?.id===settings&&payload.device_id){
      state.writes.push(method);
      if(state.reject)throw Error('Escrita recusada no ensaio');
     }
     return write.call(this,payload,...args);
    };
   }
   query.range=async function(...args){
    if(state.failReadAfterWrite&&state.writes.length){
     state.failReadAfterWrite=false;
     throw Error('Falha simulada ao reler a disponibilidade');
    }
    return range.apply(this,args);
   };
   return query;
  }
 };
 const form=()=>d.querySelector('.ae-cap-config');
 const values=()=>[...form().querySelectorAll('input')].map(el=>el.valueAsNumber);
 const discard=()=>[...d.querySelectorAll('button')].find(b=>b.textContent.trim()==='Descartar alterações');
 const retry=async()=>{click('Guardar disponibilidade',form());await wait()};
 return {...ctx,state,form,values,discard,retry};
}

for(const existing of [false,true])test('Capacidade · repetir a '+(existing?'edição':'primeira gravação')+' sem perder os minutos nem antecipar a nova carga',async t=>{
 const {save,read,state,values,discard,retry,summary,proposals}=await availability(t,existing);
 const before=await read(),initial=summary(),suggestions=proposals();
 const submitted=existing?[90,0,60]:[0,90,60],method=existing?'update':'upsert';
 assert.equal(suggestions.length,1);
 state.reject=true;
 await save(submitted);
 state.reject=false;
 assert.deepEqual(state.writes,[method]);
 assert.deepEqual(await read(),before);
 assert.deepEqual(values(),submitted);
 assert.ok(discard());
 assert.equal(summary(),initial);
 assert.deepEqual(proposals(),suggestions);
 await retry();
 assert.deepEqual(state.writes,[method,method]);
 const result=await read(),saved=result.filter(row=>row.record_id===settings);
 assert.equal(saved.length,1);
 assert.deepEqual(saved[0].data.minutes,{0:submitted[0],1:submitted[1],2:60,3:60,4:60,5:60,6:60});
 assert.deepEqual(result.filter(row=>row.record_id!==settings),before.filter(row=>row.record_id!==settings));
 assert.deepEqual(values(),submitted);
 assert.ok(!discard());
 assert.match(summary(),/^45 de 780 minutos/);
 assert.deepEqual(proposals(),[]);
});

test('Capacidade · descartar a edição recusada repõe os três valores guardados sem reenviar',async t=>{
 const {save,read,state,values,discard,click}=await availability(t,true);
 const before=await read();
 state.reject=true;
 await save([75,60,0]);
 state.reject=false;
 assert.deepEqual(values(),[75,60,0]);
 click('Descartar alterações');await wait();
 assert.deepEqual(values(),[120,180,15]);
 assert.ok(!discard());
 assert.deepEqual(state.writes,['update']);
 assert.deepEqual(await read(),before);
});

test('Capacidade · um conflito ao repetir descarta a edição local e mostra a revisão entretanto guardada',async t=>{
 const {save,read,state,values,discard,retry,set,click}=await availability(t,true);
 state.reject=true;
 await save([0,90,60]);
 state.reject=false;
 await set({...remote,minutes:{...remote.minutes,0:300,1:0}});
 const latest=await read();
 await retry();
 assert.deepEqual(state.writes,['update','update']);
 assert.deepEqual(await read(),latest);
 assert.deepEqual(values(),[300,0,15]);
 assert.ok(!discard());
 click('Atualizar');await wait();
 assert.deepEqual(values(),[300,0,15]);
 assert.ok(!discard());
});

test('Capacidade · uma gravação confirmada seguida de erro de leitura não permite repetir antes de Atualizar',async t=>{
 const {save,read,state,form,values,discard,feedback,click}=await availability(t,true);
 const submitted=[0,90,60];
 state.failReadAfterWrite=true;
 await save(submitted);
 assert.match(feedback(),/Gravação confirmada/i);
 const latest=await read();
 assert.deepEqual(latest.find(row=>row.record_id===settings).data.minutes,{0:0,1:90,2:60,3:60,4:60,5:60,6:60});
 assert.deepEqual(values(),submitted);
 assert.ok(!discard());
 form().requestSubmit();await wait();
 assert.deepEqual(state.writes,['update']);
 assert.deepEqual(await read(),latest);
 click('Atualizar');await wait();
 assert.deepEqual(values(),submitted);
 assert.ok(!discard());
 assert.equal(form().querySelector('button[type="submit"]').disabled,false);
 assert.deepEqual(state.writes,['update']);
});

test('Capacidade · a troca de conta impede reenviar e elimina os minutos em rascunho',async t=>{
 const {save,read,state,values,discard,retry,click}=await availability(t,true);
 const before=await read();
 state.reject=true;
 await save([0,90,60]);
 state.reject=false;
 assert.ok(discard());
 state.changedUser=true;
 await retry();
 assert.ok(!discard());
 state.changedUser=false;
 click('Atualizar');await wait();
 assert.deepEqual(values(),[120,180,15]);
 assert.ok(!discard());
 assert.deepEqual(state.writes,['update']);
 assert.deepEqual(await read(),before);
});
