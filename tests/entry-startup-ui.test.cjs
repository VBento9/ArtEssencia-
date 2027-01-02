'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');

// Só o arranque síncrono do Backoffice. Não carregar recursos externos nem executar os temporizadores.
const source=fs.readFileSync('index.html','utf8');
const end=source.indexOf('<script id="artessencia-v1778-brand-splash">');
assert.ok(end>source.indexOf('function startEntryValidationV1()'));
const page=source.slice(0,end)
 .replace(/<head>[\s\S]*?<\/head>/,head=>head.replace(/<style[^>]*>[\s\S]*?<\/style>/g,''));
const historyKey='artessencia_v9_backup_meta',dataKey='artessencia_v9_app_state';
function start(mode,history,inspect=()=>{}){
 const dom=new JSDOM(page,{url:'https://ensaio.invalid/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,timers=[],calls=[];
 function block(){calls.push('pedido');throw Error('Ensaio sem rede')}
 Object.assign(w,{structuredClone,fetch:block,XMLHttpRequest:block,WebSocket:block,supabase:{createClient:block},
  matchMedia:()=>({matches:false,addEventListener(){}}),scrollTo(){},requestAnimationFrame:()=>0,
  setTimeout(fn,ms){timers.push([fn.name,ms]);return timers.length},setInterval:()=>0
 });
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 const storage=w.localStorage;
 if(history)storage.setItem(historyKey,history);
 if(mode==='corrupt')storage.setItem(dataKey,'{"orders":[');
 if(mode==='saved'){
  storage.setItem(dataKey,JSON.stringify({orders:[{id:'AS-2098-1234',paid:0,items:[]}],products:[],stock:[],clients:[]}));
  storage.setItem('artessencia_v1_cloud_log','{"length":1}');
 }
 const fail=()=>{throw new w.DOMException('Leitura impedida','SecurityError')};
 if(mode==='storage')Object.defineProperty(w,'localStorage',{get:fail});
 if(mode==='getItem'||mode==='data'){
  const read=w.Storage.prototype.getItem;
  w.Storage.prototype.getItem=function(key){
   if(this===storage&&(mode==='getItem'||key===dataKey))fail();
   return read.call(this,key)
  };
 }
 try{
  for(const node of [...d.scripts]){
   const file=node.getAttribute('src')?.split('?')[0];
   if(node.defer||file&&!/^(?:\.\/)?[a-z0-9-]+\.js$/i.test(file))continue;
   new vm.Script(file?fs.readFileSync(file,'utf8'):node.textContent,{filename:file||'index.html'}).runInContext(dom.getInternalVMContext());
  }
  const get=id=>d.getElementById(id),retry=get('retryEntryV1');
  assert.deepEqual(calls,[]);
  assert.equal(w.eval('unlocked'),false);
  assert.equal(w.eval('cloudUser'),null);
  assert.equal(d.querySelector('.app').inert,true);
  assert.equal(get('lockScreen').classList.contains('hidden'),false);
  inspect(w,get,storage);
  assert.deepEqual(calls,[]);
  return {timers:timers.filter(([name])=>name==='authGateStartupV1880').length,
   disabled:get('unlockCloudButtonV19135').disabled,issue:get('lockErrorV19135').textContent,
   retry:!!retry&&!retry.hidden&&!retry.disabled&&!retry.classList.contains('hidden'),
   history:history?storage.getItem(historyKey):null,notice:get('backupHistory').textContent};
 }finally{w.close()}
}

test('Arranque normal · uma validação da sessão, sem desbloqueio antecipado',()=>{
 const s=start();
 assert.equal(s.timers,1);
 assert.equal(s.disabled,false);
 assert.equal(s.retry,false);
});
test('Início de sessão · só o formulário em primeiro plano recebe o foco',()=>{
 start(null,null,(w,get)=>{
  const gate=get('authGateV1880'),lock=get('lockScreen'),app=w.document.querySelector('.app');
  assert.equal(!!lock.inert,false);
  w.authGateShowV1880();
  assert.equal(gate.classList.contains('hidden'),false);
  assert.equal(lock.inert,true);
  assert.equal(app.inert,true);
  w.configureLock();
  w.authGateShowV1880('Tenta novamente.');
  w.dispatchEvent(new w.Event('online'));
  assert.equal(get('authGateMessageV1880').textContent,'Tenta novamente.');
  assert.equal(lock.inert,true);
  w.authGateHideV1880();
  assert.equal(gate.classList.contains('hidden'),true);
  assert.equal(lock.inert,false);
  assert.equal(get('cloudUnlockPasswordV19135').disabled,false);
  assert.equal(app.inert,true);
  assert.equal(w.eval('unlocked'),false);
 });
});
test('Conta diferente · o ecrã subjacente continua inerte até ser confirmada a conta correta',()=>{
 start(null,null,(w,get,storage)=>{
  storage.setItem(w.eval('CLOUD_META'),JSON.stringify({localOwnerV1:'origem'}));
  w.eval("cloudUser={id:'outra'}");
  w.authGateShowV1880();
  w.authGateHideV1880();
  assert.equal(get('authGateV1880').classList.contains('hidden'),false);
  assert.equal(get('lockScreen').inert,true);
  w.eval("cloudUser={id:'origem'}");
  w.checkLocalAccountGateV1();
  assert.equal(get('authGateV1880').classList.contains('hidden'),true);
  assert.equal(get('lockScreen').inert,false);
  assert.equal(w.document.querySelector('.app').inert,true);
 });
});
test('Falha ao preparar a entrada · o botão de recuperação não fica atrás do início de sessão',()=>{
 const state=start(null,null,(w,get)=>{
  w.authGateShowV1880();
  w.stopEntryV1('setup');
  assert.equal(get('authGateV1880').classList.contains('hidden'),true);
  assert.equal(get('lockScreen').inert,false);
  assert.equal(w.document.querySelector('.app').inert,true);
  assert.equal(w.finishAppUnlockV19135(),false);
 });
 assert.equal(state.retry,true);
 assert.equal(state.disabled,true);
});
for(const [name,history] of [['JSON incompleto','['],['objeto em vez de lista','{"length":1}'],['elemento nulo','[null]']]){
 test('Arranque com histórico de backups ilegível · '+name,()=>{
  const s=start(null,history);
  assert.equal(s.history,history);
  assert.match(s.notice,/ilegível|indisponível|não foi possível|inválido|danificado|por confirmar/i);
  assert.equal(s.timers,1);
  assert.equal(s.disabled,false);
  assert.equal(s.retry,false);
 });
}
for(const [name,modes] of [['armazenamento bloqueado',['storage','getItem']],['leitura dos dados recusada',['data']]]){
 test('Arranque interrompido · '+name+' permite repetir sem iniciar sessão',()=>{
  for(const mode of modes){
   const s=start(mode);
   assert.equal(s.timers,0,mode);
   assert.equal(s.disabled,true,mode);
   assert.match(s.issue,/armazenamento|dados locais/i,mode);
   assert.equal(s.retry,true,mode);
  }
 });
}

test('Cópia local ilegível · repetir mantém o bloqueio e não substitui os dados por um atelier vazio',()=>{
 const s=start('corrupt',null,(w,get,storage)=>{
  w.dispatchEvent(new w.Event('pagehide'));
  w.dispatchEvent(new w.Event('online'));
  assert.equal(w.finishAppUnlockV19135(),false);
  assert.equal(storage.getItem(dataKey),'{"orders":[');
 });
 assert.equal(s.timers,0);assert.equal(s.retry,true);assert.equal(s.disabled,true);
});
test('Encomenda local, histórico de backups válido e registo Cloud danificado · arranque normal',()=>{
 const history=JSON.stringify([{at:'2027-01-02T09:00:00Z',kind:'Manual',orders:1,quotes:0,clients:0}]);
 const s=start('saved',history,(w,get,storage)=>{
  assert.equal(w.eval('db.orders[0].id'),'AS-2098-1234');
  assert.equal(JSON.parse(storage.getItem(dataKey)).orders[0].id,'AS-2098-1234');
  assert.match(get('backupHistory').textContent,/Manual/);
 });
 assert.equal(s.timers,1);assert.equal(s.disabled,false);assert.equal(s.retry,false);
});

// A partilha e a descarga são simuladas. Só o registo local pode falhar.
for(const canShare of [false,true]){
 for(const fault of ['histórico ilegível','gravação recusada']){
  test((canShare?'Partilha':'Descarga')+' única com '+fault,async()=>{
   const saved=fault==='histórico ilegível'?'[':'[]',events=[],notes=[];
   const ctx={File,Date,JSON,Number,Blob,db:{orders:[]},BACKUP_META:'meta',LAST:'last',
    localStorage:{getItem:()=>saved,setItem:()=>{
     events.push('gravação');
     throw Object.assign(Error('sem acesso'),{name:'SecurityError'});
    }},
    navigator:canShare?{canShare:()=>true,share:async()=>events.push('partilha')}:{},
    toast:msg=>notes.push(msg),backupBlob:()=>new Blob(['{}']),backupFileName:()=>'ensaio.json'};
   vm.runInNewContext(source.slice(source.indexOf('function backupHistoryV1()'),source.indexOf('function validateBackupPayload(')),ctx);
   ctx.downloadBlob=()=>events.push('descarga');
   await ctx.shareBackup();
   assert.deepEqual(events,[canShare?'partilha':'descarga',...(saved==='[]'?['gravação']:[])]);
   assert.equal(notes.length,1);assert.match(notes[0],/histórico/i);
  });
 }
}

function mailFixture(){
 const user={id:'ficticia'},calls=[],listeners={};
 const client={auth:{getSession:async()=>{
  calls.push('sessão');return {data:{session:{user,access_token:'apenas-no-ensaio'}}};
 }},from(){return {select(){return this},eq(){return this},order(){return this},limit:async()=>{calls.push('caixa');return {data:[]}}}}};
 const ctx={cloudClient:client,cloudUser:user,cloudStartupDone:true,cloudHydrating:false,entryReadyV1:null,
  localAccountMismatchV1:()=>false,unlocked:true,navigator:{onLine:true},EMAIL_LOAD_LIMIT_V1800:1,
  document:{hidden:false,addEventListener:(k,fn)=>listeners[k]=fn},
  window:{addEventListener:(k,fn)=>listeners[k]=fn},setTimeout(){},clearTimeout(){},
  initCloudClient:()=>client,ensureCloudSession:async()=>{calls.push('restaurar');return user},
  fetch:async()=>{calls.push('consultar');return {ok:true,json:async()=>({ok:true})}},
  renderEmailModuleV177:()=>calls.push('mostrar')};
 vm.runInNewContext(source.slice(source.indexOf('let emailAutoPollTimerV1710='),source.indexOf('function uid(prefix)')),ctx);
 return {ctx,calls,listeners};
}
test('Focar a janela antes de terminar a entrada não disputa a sessão com o Email',async()=>{
 for(const guard of [{entryReadyV1:{}},{cloudHydrating:true},{cloudStartupDone:false},{unlocked:false},
   {navigator:{onLine:false}},{cloudUser:null},{localAccountMismatchV1:()=>true}]){
  const {ctx,calls,listeners}=mailFixture();
  Object.assign(ctx,guard);listeners.focus();listeners.visibilitychange();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]);
 }
});
test('Email após a entrada · dois pedidos em simultâneo usam só a sessão ativa uma vez',async()=>{
 const {ctx,calls}=mailFixture();
 assert.deepEqual(await Promise.all([ctx.checkNewEmailsV1710(),ctx.checkNewEmailsV1710()]),[true,false]);
 assert.deepEqual(calls,['sessão','consultar','caixa','mostrar']);
});
test('Uma resposta do Email de outra conta ou após bloqueio não é aplicada',async()=>{
 for(const step of ['sessão','pedido','resultado']){
  const {ctx,calls}=mailFixture();
  if(step==='sessão')ctx.cloudClient.auth.getSession=async()=>({data:{session:{user:{id:'diferente'},access_token:'ficticio'}}});
  if(step==='pedido')ctx.fetch=async()=>{ctx.cloudUser=null;return {ok:true,json:async()=>({ok:true})}};
  if(step==='resultado'){
   const from=ctx.cloudClient.from;
   ctx.cloudClient.from=()=>{ctx.unlocked=false;return from()};
  }
  assert.equal(await ctx.checkNewEmailsV1710(true),false);
  assert.ok(!calls.includes('mostrar'));
  if(step==='sessão')assert.ok(!calls.includes('consultar'));
  if(step==='pedido')assert.ok(!calls.includes('caixa'));
 }
});
