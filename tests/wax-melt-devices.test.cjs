'use strict';
// Página do ensaio com transporte em memória. Sem rede, utilizadores nem credenciais reais.
const test=require('node:test'),assert=require('node:assert/strict');
const {JSDOM,VirtualConsole}=require('jsdom');
const build=require('../scripts/wax-ensaio/dispositivos.cjs');
const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'ensaio/caixas-wax-melts-doses',
 VERCEL_URL:'art-essencia-test437-vascobento9-4541.vercel.app',UIUX_ISOLATED_SUPABASE_URL:'https://thqhyetvxledlgjdtmzp.supabase.co',
 UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_FAKE'};
const html=build(env),wait=()=>new Promise(r=>setImmediate(r));
const table='artessencia_v1_orders';
test('Página só no ramo protegido com destino de teste e configuração pública',()=>{
 assert.equal(build({}),null);
 for(const wrong of [{VERCEL_ENV:'production'},{VERCEL_TARGET_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},
  {VERCEL_URL:'outro.example.invalid'},{UIUX_ISOLATED_SUPABASE_URL:'https://test.invalid'},{UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY:'invalid'},
  {UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY:''},{UIUX_ISOLATED_SUPABASE_URL:''}])assert.throws(()=>build({...env,...wrong}));
 assert.doesNotMatch(html,/SDK_SOURCE|SDK_HASHES|ISOLATED_HTTP|localStorage|sessionStorage|service_role|cdn\.jsdelivr/i);
 assert.ok(html.includes('src="https://'+env.VERCEL_URL+'/supabase-preview-2.105.0.js" integrity="sha384-'));
 assert.ok(html.includes('connect-src '+env.UIUX_ISOLATED_SUPABASE_URL+' '+env.UIUX_ISOLATED_SUPABASE_URL.replace('https','wss')));
 for(const [,js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.ok(html.includes('sha256-'+require('node:crypto').createHash('sha256').update(js).digest('base64')));
});
function suite(t){
 const s={events:[],writes:[],reads:0,logouts:[],errors:[],row:null,rows:new Map()};
 function profile(opts={}){
  const who={id:'ficticio',app_metadata:{artessencia_promo_test:true}};
  const api={
   auth:{
    async signInWithPassword(){return {data:{user:who,session:opts.noSession?null:{user:who}}}},
    async getUser(){return {data:{user:opts.user||who}}},
    async signOut(v){s.logouts.push(v.scope);return {}}
   },
   async removeAllChannels(){},
   channel(){return {
    on(kind,rule,fn){s.events.push({kind,rule,fn})},
    subscribe(fn){fn('SUBSCRIBED');opts.notify=fn}
   }},
   from(name){
    if(name!==table){s.errors.push('Outra tabela');throw Error()}
    const f={};let change='',body;
    const run=()=>{
     if(change!=='insert')assert.ok(f.id&&f.user_id===who.id);
     if((change&&change!=='insert')||f['data->>id'])assert.ok(f['data->>id'].startsWith('TESTE-437-'));
     if(change==='update'||change==='delete')assert.ok(f.updated_at);
     if(!change&&f['data->>id']||change==='delete')assert.ok(f['data->trial437->>ref']);
     if(change==='delete')assert.ok(f.data&&f.total===20&&f.subtotal===20&&f.order_date==='2090-02-01'&&f.notes===null&&f.client_id===null&&f.due_at===null);
     const key=change==='insert'?body.id:f.id;
     s.row=s.rows.get(key)??null;
     const matches=s.row&&Object.entries(f).every(([k,v])=>{
      const actual=k==='data->>id'?s.row.data.id:k==='data->trial437->>ref'?s.row.data.trial437.ref:
       k==='data'?JSON.stringify(s.row.data):s.row[k];
      return actual===v;
     });
     if(!change){
      s.reads++;
      if(s.failCheck&&!f['data->>id'])return {data:null,error:{code:'timeout'}};
      return {data:matches?structuredClone(s.row):null};
     }
     if(change==='insert'?!!s.row:!matches)return {data:[],error:{code:'conflict'}};
     const row=structuredClone(change==='delete'?s.row:body);
     s.row=change==='delete'?null:row;
     if(s.row)s.rows.set(key,row);else s.rows.delete(key);
     s.writes.push(change);
     if(s.row)setImmediate(()=>{
      for(const {fn,rule} of s.events){
       if(rule.filter==='id=eq.'+row.id&&rule.event===(change==='insert'?'INSERT':'UPDATE'))fn({new:structuredClone(row),eventType:rule.event});
      }
     });
     return {data:[structuredClone(row)]};
    };
    return {
     eq(k,v){f[k]=v;return this},is(k,v){f[k]=v;return this},insert(obj){change='insert';body=obj;return this},
     update(obj){change='update';body=obj;return this},delete(){change='delete';return this},
     select(){return this},maybeSingle(){return run()},then(ok,fail){return Promise.resolve().then(run).then(ok,fail)}
    };
   }
  };
  const vc=new VirtualConsole();vc.on('jsdomError',e=>s.errors.push(e.message));
  const dom=new JSDOM(html,{url:'https://'+(opts.host||env.VERCEL_URL)+'/dispositivos.html',runScripts:'dangerously',
   pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    w.confirm=()=>true;
    if(opts.ref)w.crypto.getRandomValues=values=>{values.set(opts.ref);return values};
    w.supabase={createClient(url,key,{auth}){
     if(url!==env.UIUX_ISOLATED_SUPABASE_URL||key!==env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY||auth.persistSession||auth.detectSessionInUrl||auth.autoRefreshToken)throw Error();
     return api;
    }};
   }});
  t.after(()=>dom.window.close());
  const w=dom.window,$=id=>w.document.getElementById(id);
  const act=async id=>{if($(id).hidden||$(id).disabled)throw Error('Indisponível '+id+' · '+$('state').textContent);$(id).click();await wait();await wait()};
  return {w,$,act,opts,async login(){$('email').value='teste@example.invalid';$('pass').value='valor-ficticio';await act('enter');assert.equal($('pass').value,'')}};
 }
 async function pair(ref){
  const count=s.events.length;
  const a=profile({ref}),b=profile();await a.login();await b.login();
  await a.act('create');b.$('ref').value=a.$('token').textContent;await b.act('join');
  assert.equal(s.events.length,count+4);assert.ok(s.events.every(e=>e.kind==='postgres_changes'&&e.rule.table===table&&e.rule.filter.startsWith('id=eq.e437a001-')));
  return {a,b};
 }
 t.after(()=>assert.deepEqual(s.errors,[]));
 return {s,profile,pair};
}
test('Acesso recusado fora da pré-visualização e sem permissão ou com identidade divergente',async t=>{
 const {profile,s}=suite(t);
 assert.ok(profile({host:'test.example.invalid'}).$('login').hidden);
 for(const user of [{id:'ficticio',app_metadata:{},user_metadata:{artessencia_promo_test:true}},{id:'outro',app_metadata:{artessencia_promo_test:true}}]){
  const p=profile({user});await p.login();assert.ok(p.$('roles').hidden);
 }
 const absent=profile({noSession:true});await absent.login();assert.ok(absent.$('roles').hidden);
 assert.equal(s.events.length,0);assert.deepEqual(s.writes,[]);assert.deepEqual(s.logouts,['local','local','local']);
});
test('Três passos com entrega automática em ambos os sentidos, sem consulta, seguidos de limpeza verificada',async t=>{
 const {pair,s}=suite(t),{a,b}=await pair();
 await a.act('action');assert.match(b.$('boxes').textContent,/Caixa 1 · 1 \+ 4/);
 await b.act('action');assert.match(a.$('boxes').textContent,/Caixa 1 · 2 \+ 3/);
 await a.act('action');assert.match(b.$('boxes').textContent,/Caixa 1 · 3 \+ 2/);
 for(const p of [a,b]){
  assert.equal(p.$('boxes').textContent,a.$('boxes').textContent);
  assert.match(p.$('events').textContent,/Receção automática/);
  assert.equal(p.w.localStorage.length+p.w.sessionStorage.length,0);
 }
 assert.equal(s.reads,0);assert.equal(s.row.total,20);
 assert.deepEqual(s.writes,['insert','update','update']);
 await a.act('clean');assert.ok(s.row);await a.act('confirm');
 assert.equal(s.row,null);assert.equal(s.reads,3);assert.match(a.$('state').textContent,/ausência/);
 for(const p of [b,a])await p.act('exit');
 assert.deepEqual(s.logouts,['local','local']);
});
for(const fault of ['perda da escuta','segundo plano','notificação com outro titular','distribuição incorreta'])test('Interromper perante '+fault,async t=>{
 const {pair,s}=suite(t),{a,b}=await pair();await a.act('action');
 if(fault==='perda da escuta')b.opts.notify('CHANNEL_ERROR');
 else if(fault==='segundo plano'){
  Object.defineProperty(b.w.document,'hidden',{value:true});
  b.w.document.dispatchEvent(new b.w.Event('visibilitychange'));
 }else{
  const row=structuredClone(s.row);
  if(fault==='distribuição incorreta')row.data.thematicBoxes[0].waxMeltDosesV1[0].qty=2;
  else row.user_id='outra';
  s.events.at(-1).fn({eventType:'UPDATE',new:row});
 }
 assert.ok(b.$('action').disabled);assert.match(b.$('events').textContent,/incompleta/);assert.equal(s.writes.length,1);
});
test('Versão desatualizada não é sobrescrita e uma alteração entre leitura e confirmação impede remover o pedido',async t=>{
 const {pair,s}=suite(t),{a,b}=await pair();await a.act('action');
 s.row.updated_at='2090-02-01T10:00:00Z';await b.act('action');
 assert.deepEqual(s.writes,['insert']);assert.match(b.$('events').textContent,/incompleta/);
 await a.act('clean');s.row.data.notes='Alteração imprevista';await a.act('confirm');
 assert.ok(s.row);assert.deepEqual(s.writes,['insert']);
});
test('Limpeza recuperável por referência após perder a sessão',async t=>{
 const {pair,s,profile}=suite(t),{a}=await pair();await a.act('action');
 const ref=a.$('token').textContent;await a.act('exit');
 const x=profile();await x.login();x.$('ref').value=ref;await x.act('recover');await x.act('confirm');
 assert.equal(s.row,null);assert.deepEqual(s.writes,['insert','delete']);
});
test('Duas provas completas · a confirmação identifica a tentativa removida e a outra pode ser recuperada',async t=>{
 const {pair,profile,s}=suite(t);
 async function complete(last){
  const {a,b}=await pair([1234,5678,last]);
  await a.act('action');await b.act('action');await a.act('action');
  assert.match(b.$('events').textContent,/Receção automática 3\/3/);
  assert.equal(a.$('boxes').textContent,b.$('boxes').textContent);
  return a;
 }
 const first=await complete(12),ref=first.$('token').textContent;
 await first.act('exit');
 const second=await complete(4321);
 assert.equal(s.rows.size,2);
 await second.act('clean');
 assert.match(second.$('state').textContent,/4321/);
 assert.match(second.$('confirm').textContent,/4321/);
 await second.act('confirm');
 assert.match(second.$('state').textContent,/4321.*ausência/);
 assert.match(second.$('events').textContent,/4321/);
 assert.equal(s.rows.size,1);
 assert.equal([...s.rows.values()][0].data.trial437.ref,ref.replaceAll(' ',''));
 await second.act('exit');assert.match(second.$('state').textContent,/4321/);
 const x=profile();await x.login();x.$('ref').value=ref;await x.act('recover');
 assert.match(x.$('next').textContent,/12 algarismos/);
 assert.match(x.$('confirm').textContent,/0012/);
 assert.ok(x.$('action').hidden);
 await x.act('confirm');assert.match(x.$('state').textContent,/0012.*ausência/);
 assert.equal(s.rows.size,0);
});
test('Recuperação com referência diferente · sem remoção nem indicação de escuta',async t=>{
 const {pair,profile,s}=suite(t),{a}=await pair([1234,5678,12]);
 await a.act('action');
 const x=profile();await x.login();x.$('ref').value='1234 5679 0012';await x.act('recover');
 assert.match(x.$('state').textContent,/Sem pedido.*0012/);
 assert.doesNotMatch(x.$('next').textContent,/ligação|escuta/i);
 assert.ok(x.$('confirm').hidden);x.$('confirm').click();await wait();
 assert.equal(s.rows.size,1);assert.deepEqual(s.writes,['insert']);
});
test('Apenas uma consulta de ausência bem-sucedida confirma a limpeza',async t=>{
 const {pair,s}=suite(t),{a}=await pair([1234,5678,12]);
 await a.act('action');await a.act('clean');s.failCheck=true;await a.act('confirm');
 assert.equal(s.rows.size,0);assert.match(a.$('state').textContent,/por confirmar.*0012/);
 assert.doesNotMatch(a.$('events').textContent,/Limpeza confirmada/);
 await a.act('exit');assert.doesNotMatch(a.$('state').textContent,/Remoção confirmada/);
});
