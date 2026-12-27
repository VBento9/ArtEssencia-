'use strict';
// Apenas memória. A e B representam separadores com a mesma conta de ensaio.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm=require('node:vm');
const source = name => fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const app = source('index.html'), editor = source('catalog-cover-admin.js');
const home = app.slice(app.indexOf('let homepageWritesV1='),app.indexOf('async function uploadHomepageImageV12637('));
const key='catalogCoverImageV1', user={id:'11111111-1111-4111-8111-111111111111'};
const url='https://cloud.invalid/storage/v1/object/public/artessencia-shop/'+user.id+'/homepage/catalog-cover-33333333-3333-4333-8333-333333333333.webp';
const fresh=()=>({data:{other:{v:1},homepage:{title:'A', [key]:{url,alt:'Flores'}}},updated_at:'2099-12-01T10:00:00.001800Z'});
function database(row=fresh()) {
 const state={row,writes:0};
 function from(table) {
  assert.equal(table,'artessencia_shop_settings');
  const match={};
  let payload,op;
  return {
   select(){return this},eq(k,v){match[k]=v;return this},is(k,v){return this.eq(k,v)},
   update(x){op='update';payload=x;return this},insert(x){op='insert';payload=x;return this},
   upsert(x){op='upsert';payload=x;return this},
   async maybeSingle(){
    assert.equal(match.user_id??payload?.user_id,user.id);
    if(!op){
     const result={data:structuredClone(state.row)}, pause=state.pause;
     if(pause){delete state.pause;pause.seen();await pause.wait}
     return result;
    }
    if(op==='insert'&&state.row)return {error:{code:'23505'}};
    if(op==='update'&&(!state.row||!Object.hasOwn(match,'updated_at')||match.updated_at!==state.row.updated_at))return {data:null};
    state.writes++;
    state.row=structuredClone(payload);
    if(state.lost){state.lost=false;throw new TypeError('rede')}
    return {data:{user_id:user.id}};
   }
  };
 }
 state.client={from};
 state.hold=()=>{
  const read=Promise.withResolvers(), release=Promise.withResolvers();
  state.pause={seen:read.resolve,wait:release.promise};
  return {seen:read.promise,resume:release.resolve};
 };
 return state;
}
function tab(db) {
 const widgets=new Map(), get=sel=>{
  if(!widgets.has(sel))widgets.set(sel,{value:'',classList:{toggle(){}},getAttribute(k){return this[k]},setAttribute(k,v){this[k]=v},hasAttribute(){return false},querySelector:get,querySelectorAll(){return []}});
  return widgets.get(sel);
 };
 const root=get('root'),input=k=>get('[data-cover="'+k+'"]');
 const ctx={URL,document:{getElementById:()=>root},addEventListener(){},cloudCfg:()=>({url:'https://cloud.invalid'}),
  cloudUser:user,initCloudClient:()=>db.client,ensureCloudSession:async()=>user,HOME_DEFAULTS_V12637:{},
  homepageAdminV12637:{},homepageFormV12637:()=>({title:'B'}),fillHomepageFormV12637:x=>{ctx.filled=x},
  toast:text=>{ctx.message=text},cloudErrText:e=>e.message};
 ctx.window=ctx;
 vm.createContext(ctx);
 vm.runInContext(editor,ctx);vm.runInContext(home,ctx);
 const api=ctx.catalogCoverEditorV1;
 api.load(api.begin(),db.row?.data?.homepage,user.id);
 return {ctx,api,input,save(alt){input('alt').value=alt;input('alt').oninput();return input('save').onclick()}};
}
test('uma gravação atrasada da página não repõe a capa anterior',async()=>{
 const db=database(),a=tab(db),b=tab(db),pause=db.hold();
 const waiting=b.ctx.saveHomepageAdminV12637();
 await pause.seen;await a.save('Sinos');pause.resume();await waiting;
 assert.equal(db.row.data.homepage[key].alt,'Sinos');assert.equal(db.writes,1);
 assert.match(b.ctx.message,/mudaram/);
 await b.ctx.saveHomepageAdminV12637();
 assert.equal(db.row.data.homepage.title,'B');assert.equal(db.row.data.homepage[key].alt,'Sinos');
});
test('a primeira gravação de dois separadores não substitui uma linha acabada de criar',async()=>{
 const db=database(null),a=tab(db),b=tab(db),pause=db.hold();
 const waiting=b.ctx.saveHomepageAdminV12637();
 await pause.seen;await a.ctx.persistHomepageHeroMediaV1862('heroImage','fundo');pause.resume();await waiting;
 assert.equal(db.row.data.homepage.heroImage,'fundo');assert.equal(db.writes,1);assert.match(b.ctx.message,/mudaram/);
});
test('uma leitura iniciada durante a gravação não repõe a pré-visualização antiga',async()=>{
 const db=database(),a=tab(db),pause=db.hold();
 const writing=a.save('Anjos');await pause.seen;
 const late=db.hold(), reading=a.ctx.loadHomepageAdminV12637(true);
 await late.seen;pause.resume();await writing;late.resume();await reading;
 assert.equal(a.input('alt').value,'Anjos');assert.equal(a.ctx.homepageAdminV12637[key].alt,'Anjos');
 assert.equal(a.ctx.filled,undefined);assert.equal(a.api.dirty(),false);
});
test('alterar só a descrição mantém os metadados e avança a revisão mesmo com relógio atrasado',async()=>{
 const db=database(),before=db.row.updated_at;
 db.row.data.homepage[key].foco={x:1,y:0};
 const a=tab(db);await a.save('Ramo');
 assert.deepEqual(db.row.data.homepage[key],{url,alt:'Ramo',foco:{x:1,y:0}});
 assert.ok(Date.parse(db.row.updated_at)>Date.parse(before));
});
test('uma capa remota inválida não equivale a uma reposição confirmada',async()=>{
 const db=database(),a=tab(db);
 a.input('reset').onclick();db.row.data.homepage[key].url='https://outro.invalid/x';
 await a.input('save').onclick();
 assert.equal(a.api.dirty(),true);assert.equal(db.writes,0);assert.match(a.input('status').textContent,/mudou/);
});
test('uma alteração só nos metadados preserva a edição e recusa a versão antiga',async()=>{
 const db=database(),a=tab(db);db.row.data.homepage[key].foco='novo';
 await a.save('Novo');assert.equal(a.api.dirty(),true);assert.equal(db.writes,0);
 assert.equal(db.row.data.homepage[key].foco,'novo');
});
test('a perda da resposta permite confirmar a gravação sem duplicar a escrita',async()=>{
 const db=database(),a=tab(db);db.lost=true;
 await a.save('Ramo');assert.equal(a.api.dirty(),true);
 await a.input('save').onclick();assert.equal(db.writes,1);assert.equal(a.api.dirty(),false);
 assert.equal(a.ctx.homepageAdminV12637[key].alt,'Ramo');
});
test('a mudança de sessão durante a leitura impede a escrita',async()=>{
 const db=database(),a=tab(db),pause=db.hold(),save=a.save('Ramo');
 await pause.seen;a.ctx.cloudUser=null;pause.resume();await save;
 assert.equal(db.writes,0);assert.equal(a.api.dirty(),true);
});
test('uma revisão nula é comparada explicitamente e não permite substituir alterações',async()=>{
 const db=database();db.row.updated_at=null;
 const a=tab(db);await a.save('Sinos');assert.equal(db.writes,1);assert.ok(db.row.updated_at);
});
test('os seis pontos de gravação das definições usam a revisão da linha',()=>{
 assert.doesNotMatch(app,/from\('artessencia_shop_settings'\)\.upsert/);
 assert.equal((app.match(/await window\.saveShopSettingsV1\(c,u.id,q.data,/g)||[]).length,6);
 assert.equal((app.match(/from\('artessencia_shop_settings'\)\.select\('data,updated_at'\)/g)||[]).length,6);
});
