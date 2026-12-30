const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const {keys,areas,valid,matching,toggle,pinsFor}=require('../dashboard-navigation-v1.js');
test('Cobertura das treze vistas sem duplicações',()=>{
 assert.equal(keys.length,13);
 assert.deepEqual(new Set(keys),new Set(Object.keys(areas)));
 for(const key of keys)assert.ok(matching(areas[key][0]).includes(key));
});
test('Encontra a área por acentos, palavras de tarefa e combinações',()=>{
 const searches={precificacao:'pricing',margem:'pricing',rentabilidade:'pricing',salario:'funds','mapa de fundos':'funds',numerario:'cash',feira:'sales',fornecedor:'supplies','  PRODUCAO  ':'workshop',orcamentos:'quotes',entregas:'week',
  'quadro encomendas':'board',produto:'products','CAIXA receber':'finance','matéria-prima':'supplies',cliente:'clients'};
 for(const [text,area] of Object.entries(searches))assert.deepEqual(matching(text),[area]);
 assert.deepEqual(matching('preco'),['pricing','products']);
 assert.deepEqual(matching(''),keys);assert.deepEqual(matching('xyz-08521'),[]);
 assert.deepEqual(matching('fornecedor',['today','board']),[]);
});
test('Atalhos ausentes, repetidos, desconhecidos ou manipulados voltam aos valores iniciais',()=>{
 for(const bad of [null,undefined,{},false,['today','week'],['board','board'],['week'],['clients','alien'],
  ['week','board','workshop'],['__proto__','finance'],['<b>','week']]){
  assert.equal(valid(bad),false);
  assert.deepEqual(pinsFor(bad),['week','board']);
 }
 assert.deepEqual(pinsFor(['quotes','cash']),['quotes','cash']);
 assert.deepEqual(pinsFor(['quotes','cash'],['today','finance','week','board']),['week','board']);
});
test('Mantém Hoje, limita a dois atalhos e preserva a ordem sem modificar o original',()=>{
 const original=Object.freeze(['board','workshop']);
 for(const k of ['today','economato','__proto__'])assert.deepEqual(toggle(original,k),original);
 const first=toggle(original,'board');
 assert.ok(!valid(first));assert.deepEqual(first,['workshop']);
 assert.deepEqual(toggle(first,'supplies'),['workshop','supplies']);
 assert.deepEqual(original,['board','workshop']);
});
test('As preferências da aplicação são locais por conta e não estão no HTML autónomo',()=>{
 const bucket=new Map();
 const ctx=vm.createContext({window:{localStorage:{getItem:k=>bucket.get(k),setItem:(k,v)=>bucket.set(k,v)}},cloudUser:null});
 vm.runInContext(read('dashboard-navigation-prefs-v1.js'),ctx);
 const store=ctx.window.aeNavPrefsV1;
 assert.equal(store.account(),'');assert.equal(store.write('',[]),false);assert.equal(bucket.size,0);
 ctx.cloudUser={id:'a'};const a=store.account();
 assert.ok(store.write(a,['week','economato']));assert.equal(bucket.get(a),'["week","economato"]');
 ctx.cloudUser={id:'b'};const b=store.account();assert.notEqual(a,b);assert.equal(store.read(a),null);
 assert.equal(store.write(a,['finance','week']),false);assert.equal(store.read(b),null);
 bucket.set(b,'[broken');assert.equal(store.read(b),null);
 ctx.cloudUser={id:'a'};assert.equal(JSON.stringify(store.read(a)),'["week","economato"]');
 assert.ok(!read('scripts/hoje-ensaio/build.cjs').includes('dashboard-navigation-prefs-v1.js'));
});
test('Armazenamento indisponível não bloqueia a navegação',()=>{
 const ctx=vm.createContext({window:{get localStorage(){throw Error('Indisponível')}},cloudUser:{id:'b'}});
 vm.runInContext(read('dashboard-navigation-prefs-v1.js'),ctx);
 const store=ctx.window.aeNavPrefsV1;
 assert.equal(store.read(store.account()),null);assert.equal(store.write(store.account(),['week','board']),false);
});
test('Ligação à vista, bloqueio, alteração de conta e atualização dos recursos em cache',()=>{
 const app=read('index.html'),sw=read('sw.js'),script=read('scripts/hoje-ensaio/build.cjs');
 for(const f of ['dashboard-navigation-v1.css','dashboard-navigation-v1.js','dashboard-navigation-prefs-v1.js']){
  for(const s of [sw,app])assert.ok(s.includes(f));
  if(!f.includes('prefs'))assert.ok(script.includes(f));
 }
 assert.equal(app.split('window.aeClearNavigationV1?.();').length,3);
 assert.ok(read('dashboard-week-v1.js').includes('aeMountNavigationV1'));
 assert.doesNotMatch(read('dashboard-navigation-v1.js'),/\b(?:fetch|db|localStorage|sessionStorage|setItem|sendBeacon|indexedDB)\b/);
});
