const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

const html=readFileSync('index.html','utf8');
const start=html.indexOf('async function resumeAuthenticatedCloudV19133(){');
const end=html.indexOf('function mergeRemoteRelationalRow(',start);
assert.ok(start>=0&&end>start,'O código de recuperação da sessão existe');
const source=html.slice(start,end);

function setup({session,validUser,offline=false,failSync=false}={}){
 const events=[],inputs={
  authGateEmailV1880:{value:'atelier@example.test'},
  authGatePasswordV1880:{value:'example-password'},
  authGateButtonV1880:{disabled:false,textContent:'Entrar'}
 };
 const user={id:'valid-user',email:'atelier@example.test'};
 const auth={
  getSession:async()=>{events.push('getSession');return {data:{session:session===undefined?{user,access_token:'token',expires_at:Math.floor(Date.now()/1000)+3600}:session},error:null}},
  getUser:async()=>{events.push('getUser');return {data:{user:validUser===undefined?user:validUser},error:null}},
  signInWithPassword:async()=>{events.push('signInWithPassword');return {data:{user},error:null}}
 };
 const ctx={
  console,Date,Math,Number,String,Object,Promise,
  cloudUser:null,cloudStartupDone:false,cloudHydrating:false,
  cloudValidationStartedV19129:0,cloudValidationStageV19131:'',cloudValidationFailureV19131:'',
  cloudStartup:async()=>{events.push('cloudStartup');if(failSync)throw Error('falha da receção');return true},
  cloudErrText:e=>e.message,cloudLogMsg:s=>events.push('log:'+s),
  setCloudMeta:patch=>events.push('meta:'+JSON.stringify(patch)),
  renderCloudUI:()=>events.push('renderCloudUI'),
  initCloudClient:()=>({auth}),
  attachCloudAuthListenerV19134:()=>events.push('attachAuthListener'),
  boundedCloudAuthV19134:async action=>action(),
  refreshLockMethodsV19135:()=>events.push('refreshLock'),
  finishAppUnlockV19135:()=>events.push('unlock'),
  authGateHideV1880:()=>events.push('hide'),
  authGateShowV1880:()=>events.push('show'),
  authGateMessageV1880:()=>{},
  navigator:{onLine:!offline},
  cloudCfg:()=>({email:'atelier@example.test'}),
  localStorage:{setItem:()=>{}},CLOUD_CFG:'cfg',
  document:{getElementById:id=>inputs[id]||null}
 };
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,events,inputs};
}
test('Recarregar com sessão válida restaura Auth e retoma a Cloud',async()=>{
 const {ctx,events}=setup();
 assert.equal(await ctx.authGateStartupV1880(),true);
 assert.equal(ctx.cloudUser.id,'valid-user');
 assert.deepEqual(events.filter(x=>['getSession','getUser','cloudStartup','hide','show','refreshLock','unlock'].includes(x)),['getSession','getUser','hide','refreshLock','cloudStartup']);
});
test('Sem sessão guardada mantém o ecrã de entrada',async()=>{
 const {ctx,events}=setup({session:null});
 assert.equal(await ctx.authGateStartupV1880(),false);
 assert.ok(events.includes('show'));
 assert.ok(!events.includes('cloudStartup'));
});
for(const [name,code] of [['QuotaExceededError',22],['SecurityError',18]]){
 test('Entrada sem sessão · '+name+' ao guardar o email permite nova tentativa',async()=>{
  const {ctx,events,inputs}=setup({session:null});
  ctx.cloudCfg=()=>({email:''});
  assert.equal(await ctx.authGateStartupV1880(),false);
  const password=inputs.authGatePasswordV1880.value;
  const messages=[],writes=[];
  ctx.authGateMessageV1880=m=>messages.push(m);
  ctx.authGateShowV1880=m=>messages.push(m);
  let blocked=true;
  ctx.localStorage.setItem=(key,value)=>{
   writes.push([key,value]);
   if(blocked)throw Object.assign(Error('falha simulada'),{name,code});
  };
  assert.equal(await ctx.authGateLoginV1880(),false);
  assert.equal(ctx.cloudUser,null);
  assert.equal(writes.length,1);
  assert.equal(writes[0][0],ctx.CLOUD_CFG);
  assert.match(messages.at(-1),/armazenamento|espaço|guardar|gravar|dados locais/i);
  assert.ok(!messages.at(-1).includes(password));
  assert.equal(inputs.authGatePasswordV1880.value,'');
  assert.equal(inputs.authGateButtonV1880.disabled,false);
  assert.equal(inputs.authGateEmailV1880.value,'atelier@example.test');
  assert.ok(!events.some(e=>['signInWithPassword','hide','unlock','cloudStartup'].includes(e)));

  blocked=false;
  inputs.authGatePasswordV1880.value=password;
  assert.equal(await ctx.authGateLoginV1880(),true);
  assert.equal(ctx.cloudUser.id,'valid-user');
  assert.deepEqual(events.filter(e=>['signInWithPassword','unlock','cloudStartup'].includes(e)),
   ['signInWithPassword','unlock','cloudStartup']);
  assert.equal(inputs.authGatePasswordV1880.value,'');
  assert.equal(writes.length,2);
  assert.equal(JSON.parse(writes[1][1]).email,inputs.authGateEmailV1880.value);
  assert.ok(writes.every(([k,v])=>k===ctx.CLOUD_CFG&&!v.includes(password)));
 });
}
test('Uma falha ao iniciar o cliente deixa a entrada disponível para nova tentativa',async()=>{
 const {ctx,events,inputs}=setup({session:null});
 const init=ctx.initCloudClient,password=inputs.authGatePasswordV1880.value;
 let message;
 ctx.authGateMessageV1880=m=>{message=m};
 for(const fail of [()=>null,()=>{throw Error('cliente indisponível')}]){
  ctx.initCloudClient=fail;
  inputs.authGatePasswordV1880.value=password;
  assert.equal(await ctx.authGateLoginV1880(),false);
  assert.match(message,/autenticação/);
  assert.equal(inputs.authGatePasswordV1880.value,'');
  assert.equal(inputs.authGateButtonV1880.disabled,false);
  assert.ok(!events.includes('signInWithPassword'));
 }
 ctx.initCloudClient=init;
 inputs.authGatePasswordV1880.value=password;
 assert.equal(await ctx.authGateLoginV1880(),true);
 assert.equal(events.filter(x=>x==='signInWithPassword').length,1);
});
test('Identidade divergente não restaura a sessão',async()=>{
 const {ctx,events}=setup({validUser:{id:'different-user'}});
 assert.equal(await ctx.authGateStartupV1880(),false);
 assert.equal(ctx.cloudUser,null);
 assert.ok(events.includes('show'));
});
test('Sessão offline não expirada preserva acesso local sem alegar sincronização',async()=>{
 const {ctx,events}=setup({offline:true});
 assert.equal(await ctx.authGateStartupV1880(),true);
 assert.equal(ctx.cloudStartupDone,true);
 assert.ok(events.includes('hide'));
 assert.ok(!events.includes('getUser'));
 assert.ok(!events.includes('cloudStartup'));
});
test('Erro de sincronização não invalida a sessão Auth recuperada',async()=>{
 const {ctx,events}=setup({failSync:true});
 assert.equal(await ctx.authGateStartupV1880(),false);
 assert.equal(ctx.cloudUser.id,'valid-user');
 assert.ok(events.includes('hide'));
 assert.ok(!events.includes('show'));
 assert.match(ctx.cloudValidationFailureV19131,/falha da receção/);
});
test('Palavra-passe correta mantém sessão mesmo se a sincronização falhar',async()=>{
 const {ctx,events,inputs}=setup({failSync:true});
 assert.equal(await ctx.authGateLoginV1880(),false);
 assert.equal(ctx.cloudUser.id,'valid-user');
 assert.ok(events.includes('hide'));
 assert.ok(!events.includes('show'));
 assert.ok(events.includes('unlock'));
 assert.equal(inputs.authGateButtonV1880.disabled,false);
 assert.equal(inputs.authGatePasswordV1880.value,'');
});

test('Entrada por passkey desbloqueia a aplicação e inicia a sincronização uma vez',async()=>{
 const {ctx,events}=setup();
 ctx.PASSKEY_PREVIEW_V20261008=true;
 ctx.location={protocol:'https:',hostname:'art-essencia.vercel.app'};
 const auth=ctx.initCloudClient().auth;
 auth.signInWithPasskey=async()=>{
  events.push('passkey');
  return {data:{session:{access_token:'fixture'},user:{id:'valid-user'}},error:null};
 };
 assert.equal(await ctx.authGatePasskeyLoginV20261008(),true);
 assert.equal(ctx.cloudUser.id,'valid-user');
 assert.deepEqual(events,['passkey','attachAuthListener','hide','unlock','cloudStartup']);
});
