const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

const html=readFileSync('index.html','utf8');
const start=html.indexOf('/* V1.9.135 — sessão Supabase persistida');
const end=html.indexOf("['click','touchstart','keydown'].forEach",start);
assert.ok(start>=0&&end>start,'O bloqueio local V1.9.135 está disponível');
const source=html.slice(start,end);
assert.doesNotMatch(html,/#lockScreen\s*\{\s*display\s*:\s*none\s*!important/,'O ecrã de bloqueio não pode estar oculto por CSS');
assert.match(html,/id="lockScreen"/);
assert.match(html,/id="cloudUnlockPasswordV19135"/);
assert.match(html,/id="unlockBiometricButtonV19135"/);

function setup({offline=false,identityMismatch=false,passkey=false}={}){
 const elements=new Map(),events=[],listeners={};
 function el(id){
  if(!elements.has(id))elements.set(id,{
   value:'',disabled:false,textContent:'',inert:false,
   classList:{
    entries:new Set(),
    add(x){this.entries.add(x)},
    remove(x){this.entries.delete(x)},
    contains(x){return this.entries.has(x)},
    toggle(x,force){if(force)this.entries.add(x);else this.entries.delete(x)}
   },
   focus:()=>{}
  });
  return elements.get(id);
 }
 el('authGateV1880').classList.add('hidden');
 const user={id:'account-id',email:'owner@example.test'};
 const client={auth:{
  signInWithPassword:async ({password})=>{
   events.push('password-validation');
   if(password!=='correct-password')return {data:null,error:Error('Password incorrect')};
   return {data:{user:identityMismatch?{id:'other-id'}:user},error:null};
  },
  signInWithPasskey:async()=>{
   events.push('passkey-validation');
   return {data:{user,session:{access_token:'validated-token'}},error:null};
  }
 }};
 const ctx={
  document:{getElementById:el,querySelector:s=>s==='.app'?el('app'):null,
   addEventListener:(name,callback)=>{listeners[name]=callback},visibilityState:'visible'},
  window:{addEventListener:(name,callback)=>{listeners['window:'+name]=callback}},
  navigator:{onLine:!offline},
  location:{protocol:'https:',hostname:'art-essencia.vercel.app'},
  cloudUser:user,cloudClient:client,PASSKEY_PREVIEW_V20261008:true,
  sec:()=>({pinHash:'example-hash',lockMinutes:0}),
  idleTimer:null,unlocked:true,
  setTimeout:()=>0,clearTimeout:()=>{},
  localStorage:{setItem:()=>{}},SEC:'sec',
  hashPin:async()=>'',initCloudClient:()=>client,
  boundedCloudAuthV19134:fn=>fn(),
  attachCloudAuthListenerV19134:()=>events.push('listener'),
  Date,Math,Number,String,Object,Promise,Error
 };
 vm.createContext(ctx);
 vm.runInContext(source,ctx);
 return {ctx,el,events,listeners};
}
test('A aplicação inicia bloqueada e com o conteúdo inerte',()=>{
 const {ctx,el}=setup();
 ctx.configureLock();
 assert.equal(ctx.unlocked,false);
 assert.equal(el('app').inert,true);
 assert.equal(el('lockScreen').classList.contains('hidden'),false);
});
test('Palavra-passe errada não desbloqueia',async()=>{
 const {ctx,el}=setup();
 ctx.configureLock();
 el('cloudUnlockPasswordV19135').value='wrong-password';
 assert.equal(await ctx.unlockWithCloudPasswordV19135(),false);
 assert.equal(ctx.unlocked,false);
 assert.equal(el('app').inert,true);
});
test('Palavra-passe confirmada da mesma conta desbloqueia',async()=>{
 const {ctx,el,events}=setup();
 ctx.configureLock();
 el('cloudUnlockPasswordV19135').value='correct-password';
 assert.equal(await ctx.unlockWithCloudPasswordV19135(),true);
 assert.equal(ctx.unlocked,true);
 assert.equal(el('app').inert,false);
 assert.equal(el('lockScreen').classList.contains('hidden'),true);
 assert.ok(events.includes('password-validation'));
});
test('Palavra-passe de outra conta não desbloqueia',async()=>{
 const {ctx,el}=setup({identityMismatch:true});
 ctx.configureLock();
 el('cloudUnlockPasswordV19135').value='correct-password';
 assert.equal(await ctx.unlockWithCloudPasswordV19135(),false);
 assert.equal(ctx.unlocked,false);
});
test('Sem Internet, a palavra-passe não é aceite localmente',async()=>{
 const {ctx,el,events}=setup({offline:true});
 ctx.configureLock();
 el('cloudUnlockPasswordV19135').value='correct-password';
 assert.equal(await ctx.unlockWithCloudPasswordV19135(),false);
 assert.equal(ctx.unlocked,false);
 assert.ok(!events.includes('password-validation'));
});
function networkLock({preview=false}={}){
 const {ctx,el,events,listeners}=setup({offline:true});
 if(preview)ctx.location.hostname='art-essencia-ensaio.vercel.app';
 const client=ctx.cloudClient;
 ctx.initCloudClient=()=>{events.push('init');return client};
 for(const method of ['getUser','getSession'])client.auth[method]=async()=>{events.push(method)};
 ctx.cloudStartup=async()=>{events.push('sync')};
 ctx.configureLock();
 const hidden=id=>el(id).classList.contains('hidden');
 const change=async online=>{
  ctx.navigator.onLine=online;
  const type=online?'online':'offline';
  const listener=listeners['window:'+type];
  assert.equal(typeof listener,'function','Falta a atualização ao receber '+type);
  await listener({type});
  assert.deepEqual(events,[],'A mudança de rede não deve iniciar a autenticação');
  assert.equal(ctx.unlocked,false);
  assert.equal(el('app').inert,true);
  assert.equal(hidden('lockScreen'),false);
 };
 return {ctx,el,hidden,change};
}
test('A ligação recupera a biometria e retira o aviso sem reenviar a palavra-passe',async()=>{
 const {ctx,el,hidden,change}=networkLock();
 const error=el('lockErrorV19135');
 assert.equal(hidden('unlockBiometricButtonV19135'),true);
 el('cloudUnlockPasswordV19135').value='exemplo-fictício';
 assert.equal(await ctx.unlockWithCloudPasswordV19135(),false);
 assert.match(error.textContent,/Sem internet/i);
 await change(true);
 assert.doesNotMatch(error.textContent,/Sem internet/i);
 assert.equal(hidden('unlockBiometricButtonV19135'),false);
 await change(false);
 assert.equal(hidden('unlockBiometricButtonV19135'),true);
 assert.equal(hidden('authGatePasskeyV20261008'),true);
 assert.equal(hidden('lockPinPanelV19135'),false);
});
test('O regresso da rede conserva os avisos de PIN e de falha de gravação',async()=>{
 for(const message of ['PIN bloqueado durante 5 minutos. Usa a palavra-passe da conta.',
   'Não foi possível guardar a tentativa neste dispositivo.']){
  const {el,change}=networkLock();
  el('lockErrorV19135').textContent=message;
  await change(true);
  assert.equal(el('lockErrorV19135').textContent,message);
  await change(false);
  assert.equal(el('lockErrorV19135').textContent,message);
 }
});
test('A pré-visualização não oferece biometria em nenhum ecrã mesmo com o método disponível',async()=>{
 const {hidden,change}=networkLock({preview:true});
 for(const online of [true,false,true]){
  await change(online);
  assert.equal(hidden('unlockBiometricButtonV19135'),true);
  assert.equal(hidden('authGatePasskeyV20261008'),true);
 }
});
test('Sem sessão na origem oficial, a ligação só disponibiliza biometria no início de sessão',async()=>{
 const {ctx,el,hidden,change}=networkLock();
 ctx.cloudUser=null;
 el('authGateV1880').classList.remove('hidden');
 await change(true);
 assert.equal(hidden('authGateV1880'),false);
 assert.equal(hidden('authGatePasskeyV20261008'),false);
 assert.equal(hidden('unlockBiometricButtonV19135'),true);
 await change(false);
 assert.equal(hidden('authGatePasskeyV20261008'),true);
});
test('Passkey válida da mesma conta desbloqueia',async()=>{
 const {ctx,el,events}=setup();
 ctx.configureLock();
 assert.equal(await ctx.unlockWithBiometricsV19135(),true);
 assert.equal(ctx.unlocked,true);
 assert.ok(events.includes('passkey-validation'));
 assert.equal(el('lockScreen').classList.contains('hidden'),true);
});
for(const [name,code] of [['QuotaExceededError',22],['SecurityError',18]]){
 for(const correct of [true,false]){
  test('PIN '+(correct?'correto':'incorreto')+' · '+name+' preserva o bloqueio e as tentativas anteriores',async()=>{
   const {ctx,el}=setup();
   const original={pinHash:'example-hash',lockMinutes:0,failCount:3,blockedUntil:0};
   let stored=JSON.stringify(original),blocked=true;
   ctx.sec=()=>JSON.parse(stored);
   ctx.hashPin=async pin=>pin==='3456'?original.pinHash:'wrong-hash';
   ctx.localStorage.setItem=(key,value)=>{
    assert.equal(key,ctx.SEC);
    if(blocked)throw Object.assign(Error('falha simulada'),{name,code});
    stored=value;
   };
   ctx.configureLock();
   const submit=pin=>{el('pinInput').value=pin;return ctx.submitPin()};
   assert.equal(await submit(correct?'3456':'9999'),false);
   assert.equal(ctx.unlocked,false);
   assert.equal(el('app').inert,true);
   assert.equal(el('lockScreen').classList.contains('hidden'),false);
   assert.equal(el('pinInput').value,'');
   const message=el('lockErrorV19135').textContent;
   assert.match(message,/armazenamento|espaço|guardar|gravar|dados locais/i);
   assert.doesNotMatch(message,/PIN (?:in)?correto|tentativa [0-9]/i);
   assert.equal(await submit(correct?'9999':'3456'),false);
   assert.equal(el('lockErrorV19135').textContent,message);
   assert.deepEqual(ctx.sec(),original);

   blocked=false;
   if(correct){
    assert.equal(await submit('3456'),true);
    assert.equal(ctx.unlocked,true);
    assert.equal(el('app').inert,false);
    assert.deepEqual(ctx.sec(),{...original,failCount:0});
   }else{
    assert.equal(await submit('9999'),false);
    assert.equal(ctx.sec().failCount,4);
    assert.equal(ctx.sec().blockedUntil,0);
    assert.equal(await submit('9999'),false);
    assert.ok(ctx.sec().blockedUntil>Date.now());
    assert.equal(await submit('3456'),false);
    assert.equal(ctx.unlocked,false);
    assert.equal(el('app').inert,true);
   }
  });
 }
}
test('Ausência prolongada volta a bloquear a interface',()=>{
 const {ctx,el,listeners}=setup();
 ctx.configureLock();
 assert.ok(listeners.visibilitychange);
 assert.ok(listeners['window:pagehide']);
 listeners['window:pagehide']();
 assert.equal(ctx.unlocked,false);
 assert.equal(el('lockScreen').classList.contains('hidden'),false);
});
