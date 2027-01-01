'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const manager=read('task-manager-v2.js');
const fixture=read('scripts/planeamento-ensaio/fixture.js');

// Cada execução tem uma cópia em memória. O segundo dispositivo só atua sobre
// o adaptador de ensaio. Nunca se inicializa uma sessão Supabase.
async function start(t){
 const errors=[],console=new VirtualConsole();
 console.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM('<section id="dashboard"></section><section id="taskPlanning" class="active"></section>',
   {runScripts:'outside-only',virtualConsole:console,url:'https://ensaio.invalid'});
 const w=dom.window,d=w.document;
 t.after(()=>{w.close();assert.deepEqual(errors,[])});
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.confirm=()=>true;
 w.eval(fixture);
 const remote=w.cloudClient;
 const state={writes:[],reject:false,changedUser:false};
 const table='artessencia_cloud_records';
 const get=async id=>(await remote.from(table).select().eq('record_id',id).range(0,0)).data[0];
 const changeRemote=async(id,payload)=>{
  const reply=await remote.from(table).update({...payload,client_updated_at:'outro-dispositivo'}).eq('record_id',id).select('record_id');
  assert.equal(reply.data.length,1);
 };
 w.cloudClient={
  auth:{getSession:async()=>state.changedUser?{data:{session:{user:{id:'outro-utilizador-ficticio'}}}}:remote.auth.getSession()},
  from(name){
   assert.equal(name,table);
   const query=remote.from(name);
   for(const method of ['upsert','update']){
    const write=query[method];
    query[method]=function(...args){
     state.writes.push(method);
     if(state.reject)throw Error('Escrita recusada no ensaio');
     const result=write.apply(this,args);
     if(method==='upsert'&&state.loseReceipt){
      state.lastId=args[0].record_id;
      state.loseReceipt=false;
      return {async select(){await result.select('record_id');throw Error('Confirmação perdida')}};
     }
     return result;
    };
   }
   return query;
  }
 };
 w.eval(read('task-capacity-v1.js'));
 w.eval(manager);
 await tick();await tick();
 const group=name=>d.querySelector('[data-task-origin="'+name+'"]');
 assert.ok(group('request'),'O adaptador carregou os pedidos de exemplo.');
 state.writes.length=0; // As rotinas iniciais já foram geradas.
 function click(text,host=d){
  const button=[...host.querySelectorAll('button')].find(el=>el.textContent.trim()===text);
  assert.ok(button,'Botão em falta: '+text);
  button.click();
 }
 function field(label){
  const row=[...d.querySelectorAll('form.ae-tm-form label')].find(el=>el.querySelector('span')?.textContent===label);
  assert.ok(row,'Campo em falta: '+label);
  return row.querySelector('input,select');
 }
 function input(el,value){
  el.value=value;
  assert.equal(el.value,value);
  for(const name of ['input','change'])el.dispatchEvent(new w.Event(name,{bubbles:true}));
 }
 const set=(label,value)=>input(field(label),value);
 const search=value=>input(d.querySelector('input[type=search]'),value);
 const save=async()=>{click('Guardar tarefa');await tick();await tick()};
 const card=title=>{
  const found=[...d.querySelectorAll('article')].find(el=>el.querySelector('strong')?.textContent===title);
  assert.ok(found,'Cartão em falta: '+title);
  return found;
 };
 async function edit(){
  const initial=await get('pedido-0');
  click('Editar',card(initial.data.title));
  set('O que fazer?','Rascunho do primeiro dispositivo');
  return initial;
 }
 function create(title){
  click('+ Nova tarefa');
  set('Tipo de trabalho','manual-request');
  set('O que fazer?',title);
 }
 return {d,w,state,click,card,field,set,create,group,search,save,edit,get,changeRemote};
}

for(const archive of [false,true])test('Planeamento · conservar o rascunho após atualização e impedir '+(archive?'reativar um pedido arquivado':'substituir a conclusão e as notas de outra sessão'),async t=>{
 const {click,field,save,edit,get,changeRemote}=await start(t);
 const original=await edit();
 await changeRemote('pedido-0',archive?{deleted_at:'2027-01-01T10:00:00Z'}:
  {data:{...original.data,status:'concluida',details:'Notas registadas noutro dispositivo'}});
 const other=await get('pedido-0');
 click('Atualizar');await tick();
 await save();
 assert.deepEqual(await get('pedido-0'),other);
 assert.equal(field('O que fazer?').value,'Rascunho do primeiro dispositivo');
});

test('Planeamento · diferença de revisão detetada durante a escrita também impede repetir por cima da edição alheia',async t=>{
 const {edit,changeRemote,get,save,field}=await start(t);
 const original=await edit();
 await changeRemote('pedido-0',{data:{...original.data,title:'Novo título no segundo dispositivo'}});
 const other=await get('pedido-0');
 await save();
 assert.deepEqual(await get('pedido-0'),other);
 assert.equal(field('O que fazer?').value,'Rascunho do primeiro dispositivo');
 await save();
 assert.deepEqual(await get('pedido-0'),other);
});

test('Planeamento · mudança de conta antes de guardar bloqueia o envio do pedido da sessão anterior',async t=>{
 const {state,create,save}=await start(t);
 create('Pedido exclusivo do primeiro utilizador');
 state.changedUser=true;
 await save();
 assert.deepEqual(state.writes,[],'Não enviar o pedido com a sessão de outro utilizador');
});

test('Planeamento · manter o pedido ao paginar e após falha, permitir nova tentativa sem duplicar',async t=>{
 const {create,set,click,field,group,state,save,search,card}=await start(t);
 const title='Pedido de ensaio em preparação';
 create(title);set('Notas','Detalhe fictício');set('Minutos estimados','35');
 click('Seguinte',group('request'));
 assert.equal(group('request').querySelectorAll('article').length,2);
 for(const label of ['O que fazer?','Notas','Minutos estimados','Tipo de trabalho'])assert.ok(field(label).value);
 assert.equal(field('O que fazer?').value,title);
 assert.equal(field('Tipo de trabalho').value,'manual-request');
 state.reject=true;
 await save();
 assert.equal(state.writes.length,1);
 assert.equal(field('O que fazer?').value,title);
 assert.equal(field('Notas').value,'Detalhe fictício');
 assert.equal(field('Minutos estimados').value,'35');
 assert.equal(field('Tipo de trabalho').value,'manual-request');
 state.reject=false;
 await save();search(title);
 assert.equal(group('request').querySelectorAll('article').length,1);
 assert.match(card(title).textContent,/35 min/);
});

test('Planeamento · pedido sem datas fica acessível em Hoje, sem ocupar capacidade nem receber datas ao editar notas',async t=>{
 const {d,click,create,set,save,search,card,field}=await start(t);
 const title='Pedido ainda sem prazo';
 click('Capacidade');
 const capacity=()=>d.querySelector('.ae-tm-capacity-summary').textContent;
 const before=capacity();
 click('Hoje');create(title);set('Prazo final','');set('Data prevista de execução','');
 await save();search(title);
 click('Editar',card(title));
 assert.equal(field('Prazo final').value,'');
 assert.equal(field('Data prevista de execução').value,'');
 set('Notas','Sem previsão de data');await save();
 click('Capacidade');assert.equal(capacity(),before);
 click('Hoje');search(title);assert.ok(card(title));
});

test('Planeamento · uma dependência em aberto não mostra conclusão nem permite reabrir',async t=>{
 const {d,click,create,set,save,search,card}=await start(t);
 const title='Pedido que aguarda materiais';
 create(title);set('Tarefa anterior obrigatória','manual-1');await save();
 search(title);
 const entry=card(title);
 assert.match(entry.textContent,/Organizar materiais do atelier/);
 assert.doesNotMatch(entry.textContent,/Concluída|Reabrir|Iniciar|Concluir/);
 click('Ver detalhes',entry);
 const detail=d.querySelector('.ae-tm-detail');
 assert.match(detail.textContent,/Pendente/);
 assert.doesNotMatch(detail.textContent,/Reabrir tarefa|Iniciar tarefa|Marcar como concluída/);
 click('Fechar ×');search('Organizar materiais do atelier');
 click('Concluir diretamente',card('Organizar materiais do atelier'));await tick();
 search(title);
 click('Iniciar',card(title));await tick();
 assert.match(card(title).textContent,/Concluir/);
});

test('Planeamento · avançar ou recuar o mês muda a seleção e as duas datas da nova tarefa',async t=>{
 const {d,click,field}=await start(t);
 click('Calendário');
 const current=d.querySelector('.ae-tm-day.today').getAttribute('aria-label').slice(0,10);
 for(const [label,offset] of [['›',1],['‹',0],['‹',-1]]){
  const expected=new Date(current.slice(0,7)+'-01T12:00:00Z');
  expected.setUTCMonth(expected.getUTCMonth()+offset);
  const iso=expected.toISOString().slice(0,10);
  click(label,d.querySelector('.ae-tm-calendar-top'));
  assert.equal(d.querySelector('.ae-tm-day.selected')?.getAttribute('aria-label').slice(0,10),iso);
  click('+ Tarefa para este dia');
  assert.equal(field('Prazo final').value,iso);
  assert.equal(field('Data prevista de execução').value,iso);
  click('Cancelar');
 }
});

for(const concurrent of [false,true])test('Planeamento · receção perdida após criar pedido '+(concurrent?'com revisão posterior':'sem duplicar'),async t=>{
 const {state,create,save,field,changeRemote,get,search,group,d}=await start(t);
 const title='Pedido com resposta perdida';
 create(title);state.loseReceipt=true;
 await save();
 const stored=await get(state.lastId);
 assert.equal(stored.data.title,title);
 assert.equal(field('O que fazer?').value,title);
 if(concurrent)await changeRemote(state.lastId,{data:{...stored.data,details:'Notas atualizadas noutro dispositivo'}});
 await save();
 if(concurrent){
  assert.equal((await get(state.lastId)).data.details,'Notas atualizadas noutro dispositivo');
  assert.match(d.querySelector('.ae-tm-info').textContent,/compara o pedido/);
  assert.equal(field('O que fazer?').value,title);
 }else{
  assert.equal(d.querySelector('.ae-tm-form'),null);
  search(title);
  assert.equal(group('request').querySelectorAll('article').length,1);
 }
});

for(const [action,change] of [
 ['Iniciar','conclusão'],['Iniciar','arquivo'],['Eliminar tarefa','alteração de notas']
])test('Planeamento · '+action+' durante Atualizar preserva '+change+' de outro dispositivo',async t=>{
 const {w,click,card,get,changeRemote}=await start(t);
 const id='pedido-0',initial=await get(id);
 const payload=change==='arquivo'?{deleted_at:'2027-01-01T10:00:00Z'}:
  {data:{...initial.data,details:'Notas atualizadas no segundo dispositivo',
   ...(change==='conclusão'?{status:'concluida',completed_at:'2027-01-01T10:00:00Z'}:{})}};
 await changeRemote(id,payload);
 const changed=await get(id);
 // Suspender só a primeira leitura, sem depender de temporizadores ou da rede.
 let release,waiting=false;
 const gate=new Promise(resolve=>{release=resolve});
 const from=w.cloudClient.from.bind(w.cloudClient);
 w.cloudClient.from=name=>{
  const query=from(name),range=query.range.bind(query);
  query.range=async(...args)=>{
   if(!waiting){waiting=true;await gate}
   return range(...args);
  };
  return query;
 };
 click('Atualizar');
 await tick();
 try{
  assert.ok(waiting,'A atualização deve estar pendente ao acionar o cartão');
  const current=card(initial.data.title);
  if(action==='Eliminar tarefa')current.querySelector('summary').click();
  click(action,current);
 }finally{release()}
 await tick();await tick();
 assert.deepEqual(await get(id),changed,'A ação no cartão antigo não pode substituir a revisão do outro dispositivo');
});

test('Planeamento · um cartão substituído após Atualizar não pode executar cliques antigos',async t=>{
 const {click,card,changeRemote,get,state}=await start(t);
 const id='pedido-0',old=await get(id);
 const stale=card(old.data.title);
 await changeRemote(id,{data:{...old.data,details:'Notas recentes'}});
 const other=await get(id);
 click('Atualizar');await tick();
 assert.equal(stale.isConnected,false);
 click('Iniciar',stale);await tick();
 assert.deepEqual(await get(id),other);
 assert.deepEqual(state.writes,[]);
 click('Iniciar',card(old.data.title));await tick();
 const after=await get(id);
 assert.equal(after.data.status,'em_curso');
 assert.equal(after.data.details,'Notas recentes');
 assert.deepEqual(state.writes,['update']);
});

test('Planeamento · uma atualização que falha desbloqueia a lista e mantém a tarefa em edição',async t=>{
 const {w,d,click,edit,field,get,save,state}=await start(t);
 const original=await edit(),root=d.getElementById('aeTaskManagerV2');
 const from=w.cloudClient.from.bind(w.cloudClient);
 w.cloudClient.from=name=>{
  const query=from(name);
  query.range=async()=>{throw Error('Falha de leitura no ensaio')};
  return query;
 };
 click('Atualizar');
 const locked=root.inert;
 await tick();
 assert.equal(locked,true);
 assert.equal(root.inert,false);
 assert.equal(root.getAttribute('aria-busy'),'false');
 assert.equal(field('O que fazer?').value,'Rascunho do primeiro dispositivo');
 assert.deepEqual(state.writes,[]);
 assert.deepEqual(await get('pedido-0'),original);
 w.cloudClient.from=from;
 await save();
 assert.equal((await get('pedido-0')).data.title,'Rascunho do primeiro dispositivo');
 assert.equal(root.inert,false);
});

async function openReplan438(t){
 const ctx=await start(t);
 const {w,d,click,card,get}=ctx;
 const id='pedido-0',initial=await get(id);
 const shifted=n=>{const day=new Date(initial.data.planned_date+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+n);return day.toISOString().slice(0,10)};
 const chosen=shifted(2),other=shifted(3);
 click('Ver detalhes',card(initial.data.title));
 const panel=()=>d.querySelector('.ae-tm-detail');
 const date=()=>panel().querySelector('.ae-tm-replan input[type=date]');
 const submit=async()=>{click('Guardar nova data',panel());await tick();await tick()};
 const selectDate=()=>{
  const field=date();
  field.value=chosen;
  for(const name of ['input','change'])field.dispatchEvent(new w.Event(name,{bubbles:true}));
  assert.equal(date().value,chosen);
 };
 const failRead=()=>{
  const from=w.cloudClient.from.bind(w.cloudClient);
  w.cloudClient.from=name=>{
   const query=from(name);
   query.range=async()=>{throw Error('Falha simulada de leitura')};
   return query;
  };
  return ()=>{w.cloudClient.from=from};
 };
 selectDate();
 return {...ctx,id,initial,chosen,other,date,panel,submit,failRead};
}

for(const mode of ['escrita','leitura'])test('Reagendar · repetir sem voltar a escolher a data depois de falhar a '+mode,async t=>{
 const {id,initial,state,click,date,get,chosen,submit,failRead,d}=await openReplan438(t);
 if(mode==='escrita'){
  state.reject=true;
  await submit();
  state.reject=false;
 }else{
  const restore=failRead();
  click('Atualizar');await tick();await tick();
  restore();
 }
 assert.deepEqual(await get(id),initial);
 assert.deepEqual(state.writes,mode==='escrita'?['update']:[]);
 assert.equal(d.getElementById('aeTaskManagerV2').inert,false);
 assert.equal(date().value,chosen,'A data escolhida deve continuar no detalhe para repetir a operação');
 await submit();
 const saved=await get(id);
 assert.equal(saved.data.planned_date,chosen);
 assert.equal(saved.data.due_date,initial.data.due_date);
 assert.equal(saved.data.details,initial.data.details);
 assert.equal(saved.data.status,initial.data.status);
 assert.deepEqual(state.writes,mode==='escrita'?['update','update']:['update']);
});

test('Reagendar · falha de leitura após gravação confirmada recupera a data sem voltar a gravar',async t=>{
 const {id,initial,state,click,date,get,chosen,submit,failRead,d}=await openReplan438(t);
 const restore=failRead();
 await submit();
 restore();
 const saved=await get(id);
 assert.equal(saved.data.planned_date,chosen);
 assert.equal(saved.data.due_date,initial.data.due_date);
 assert.match(d.querySelector('.ae-tm-info').textContent,/Gravação confirmada/);
 click('Atualizar');await tick();await tick();
 assert.equal(date().value,chosen);
 assert.deepEqual(await get(id),saved);
 assert.deepEqual(state.writes,['update']);
});

test('Reagendar · uma revisão remota substitui a data em rascunho e invalida o formulário anterior',async t=>{
 const {id,initial,w,state,click,date,get,changeRemote,other,panel}=await openReplan438(t);
 const stale=panel().querySelector('.ae-tm-replan');
 await changeRemote(id,{data:{...initial.data,planned_date:other,details:'Notas atualizadas noutro dispositivo'}});
 const latest=await get(id);
 click('Atualizar');await tick();await tick();
 assert.equal(date().value,other);
 assert.match(panel().textContent,/Notas atualizadas noutro dispositivo/);
 stale.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 await tick();await tick();
 assert.deepEqual(await get(id),latest);
 assert.deepEqual(state.writes,[]);
});
