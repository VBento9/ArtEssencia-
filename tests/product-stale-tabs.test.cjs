'use strict';
// Dois contextos da mesma origem. Sem eventos storage, Realtime ou temporizadores:
// cada separador pode ficar atrasado mesmo depois de o outro confirmar um envio.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function block(start,end){
 const i=html.indexOf(start),j=html.indexOf(end,i);
 assert.ok(i>=0&&j>i,start);return html.slice(i,j);
}
const source=[
 block('function historyCopyV1(', 'function relOrderPendingSet('),
 block('function stableStringify(','// Backoffice-only production transaction'),
 block('function pendingProductEditsV19102(', 'function saveFromCloud('),
 block('function persistManualOrderV1(', 'async function saveOrder('),
 block('function withSharedProductsV1(', 'async function relationalHydrateCore('),
 block('function productEditorDraftV1(','function productUsableV1803('),
 block('function cloudMeta()', 'function cloudLogMsg('),
 block('function mergeOperationalProductRecipesV19186(', 'function mergeDirectSaleCashV19190('),
 block('let productReadCacheV19231=', 'async function cloudPushNow('),
 block('function relClone(x){','function manualOrderNumber(')
].join('\n');
const copy=x=>JSON.parse(JSON.stringify(x));
const noop=()=>{},no=()=>false;
const owner='11111111-1111-4111-8111-111111111111';
const first='TEST-1',second='TEST-2';
const product=n=>({
 code:'TEST-'+n,_rid:'22222222-2222-4222-8222-'+String(n).padStart(12,'0'),
 name:'Amostra '+n,price:12,stock:4,category:'Exemplo',shopVisible:true,
 catalogGroupV191:'velas-recipiente',catalogSubgroupV191:'copos',
 seasonalTagsV1761:['inverno'],editionIds:['teste'],details:{instructions:'Teste'}
});

function scenario(){
 const products=[product(1),product(2)];
 const storage=new Map([
  ['db',JSON.stringify({products,orders:[],stock:[{name:'Cera',qty:5,unitCost:1}],
   productRecipes:{[first]:[],[second]:[]}})],
  ['meta',JSON.stringify({verified:true,localOwnerV1:owner})]
 ]);
 const localStorage={
  getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)
 };
 const persisted=()=>JSON.parse(storage.get('db'));
 const saved=code=>persisted().products.find(p=>p.code===code);
 const pending=()=>JSON.parse(storage.get('pending')||'{}');
 const rows=new Map(products.map(p=>[p.code,{id:p._rid,data:copy(p),updated_at:'2026-01-01T00:00:00.000Z'}]));
 const writes=[],effects=[],reads=[];
 let duringWrite;
 const remote=code=>rows.get(code)?.data;
 // Verificar os filtros da escrita condicional e registar o conteúdo enviado.
 const cloud={from(table){
  assert.equal(table,'products');
  const filters={};
  let method,payload;
  return {
   select(){return this},eq(k,v){filters[k]=v;return this},
   async in(k,values){
    assert.equal(filters.user_id,owner);assert.equal(k,'data->>code');
    reads.push(copy(values));
    return {data:copy(values.map(code=>rows.get(code)).filter(Boolean))};
   },
   update(value){method='update';payload=copy(value);return this},
   insert(value){method='insert';payload=copy(value);return this},
   async maybeSingle(){
    if(!method){
     assert.equal(filters.user_id,owner);
     return {data:copy([...rows.values()].find(r=>r.id===filters.id)??null)};
    }
    const code=payload.data.code,old=rows.get(code);
    writes.push({method,code,data:copy(payload.data)});
    if(method==='update'){
     assert.equal(filters.user_id,owner);
     if(!old||filters.id!==old.id||filters.updated_at!==old.updated_at)return {data:null};
    }else{
     assert.equal(payload.user_id,owner);
     if(old)return {error:new Error('Código duplicado')};
    }
    const row={id:payload.id||old.id,updated_at:payload.updated_at,data:payload.data};
    rows.set(code,row);
    if(duringWrite){const f=duringWrite;duringWrite=undefined;await f()}
    return {data:copy(row)};
   }
  };
 }};
 function tab(){
  const c={
   db:persisted(),localStorage,KEY:'db',PRODUCT_PENDING_V19102:'pending',
   CLOUD_META:'meta',REL_DIRTY:'dirty',REL_TABLES:{products:'products'},
   document:{getElementById:()=>null},cloudClient:cloud,cloudUser:{id:owner},navigator:{onLine:true},
   cloudApplying:false,cloudBusy:false,cloudStartupDone:true,cloudHydrating:false,cloudPushRunning:false,
   cloudConflict:null,localSaveFailedV1926:false,localAccountMismatchV1:no,productionBlockedV1926:no,
   hasRestorePendingV12645:no,calculatedProductCost:()=>1,cloudErrText:e=>e.message,
   syncProductEditionAvailabilityV12618:()=>true,syncProductPublicCharacteristicsV1820:()=>true,
   syncStoreCatalogV1421:(u,codes,snapshots)=>effects.push(...copy(snapshots)),
   renderCloudUI:noop,renderAfterSaveV1800:noop,renderAll:noop,scheduleCloudPushV1860:noop,
   relDetectChangedOrders:noop,toast:noop,operationWarning:noop,cloudLogMsg:noop,showLocalSaveRecoveryV1926:noop
  };
  c.window=c;vm.createContext(c);vm.runInContext(source,c,{filename:'index.html'});
  const current=code=>c.findProductByCodeV147(code);
  function edit(code,fields){
   const p=current(code),base=copy(p);
   Object.assign(p,c.productEditorDraftV1(base,p,fields).merged);
   return c.save('products',{code,base});
  }
  return {c,current,edit,sync:()=>c.syncPendingProductsIndependentV19104()};
 }
 return {a:tab(),b:tab(),tab,rows,persisted,saved,pending,remote,writes,reads,effects,
  revision:code=>JSON.parse(storage.get('ae_product_revisions_19107')||'{}')[code],
  beforeReply:fn=>{duringWrite=fn},
  setPersisted:db=>localStorage.setItem('db',JSON.stringify(db))};
}

const changed={...product(1),name:'Novo nome de A'};
async function firstEdit(confirmed){
 const s=scenario();
 assert.equal(s.a.edit(first,{name:changed.name}),true);
 assert.deepEqual(s.saved(first),changed);
 if(confirmed){
  assert.equal(await s.a.sync(),true);
  assert.deepEqual(s.remote(first),changed);
  assert.deepEqual(s.pending(),{});
 }else assert.deepEqual(s.pending()[first].base,product(1));
 assert.deepEqual(s.b.current(first),product(1));
 return s;
}

test('No mesmo separador, duas alterações seguidas produzem um envio e a repetição é inócua',async()=>{
 const s=scenario();
 assert.equal(s.a.edit(first,{name:changed.name}),true);
 assert.equal(s.a.edit(first,{price:23}),true);
 assert.deepEqual(s.pending()[first].base,product(1));
 assert.equal(await s.a.sync(),true);
 assert.equal(await s.b.sync(),true);
 assert.deepEqual(s.writes.map(w=>w.data),[{...changed,price:23}]);
 assert.deepEqual(s.saved(first),s.remote(first));
 assert.deepEqual(s.pending(),{});
});

for(const confirmed of [true,false]){
 const state=confirmed?'confirmado':'pendente';
 test('B guarda TEST-2 sem substituir TEST-1 '+state+' em A',async()=>{
  const s=await firstEdit(confirmed);
  const originalQueue=s.pending();
  assert.equal(s.b.edit(second,{price:15}),true);
  const queue=s.pending();
  assert.deepEqual(queue[first],originalQueue[first]);
  assert.deepEqual(queue[second].base,product(2));
  assert.deepEqual(s.saved(first),changed);
  assert.deepEqual(s.saved(second),{...product(2),price:15});
  await s.b.sync();
  if(Object.keys(s.pending()).length)await s.tab().sync();
  assert.deepEqual(s.pending(),{});
  assert.deepEqual(s.remote(first),changed);
  assert.deepEqual(s.remote(second),{...product(2),price:15});
  assert.deepEqual(s.writes.map(w=>w.code).sort(),[first,second]);
  assert.deepEqual(s.writes.filter(w=>w.code===first).map(w=>w.data),[changed]);
  assert.deepEqual(s.effects.filter(p=>p.code===first),[changed]);
  if(confirmed)assert.deepEqual(s.reads,[[first],[second]]);
 });

 test('B não substitui o nome '+state+' em A por um nome incompatível',async()=>{
  const s=await firstEdit(confirmed),before=s.pending(),db=s.persisted();
  assert.equal(s.b.edit(first,{name:'Nome de B'}),false);
  assert.deepEqual(s.persisted(),db);
  assert.deepEqual(s.pending(),before);
  assert.equal(s.b.current(first).name,'Nome de B');
  await s.a.sync();
  assert.deepEqual(s.remote(first),changed);
  assert.deepEqual(s.writes.map(w=>w.data),[changed]);
 });

 test('O preço em B é compatível com o nome '+state+' em A na mesma ficha',async()=>{
  const s=await firstEdit(confirmed);
  assert.equal(s.b.edit(first,{price:19}),true);
  const expected={...changed,price:19};
  assert.deepEqual(s.saved(first),expected);
  assert.deepEqual(s.pending()[first].base,confirmed?changed:product(1));
  assert.equal(await s.b.sync(),true);
  assert.deepEqual(s.remote(first),expected);
  assert.deepEqual(s.pending(),{});
  assert.deepEqual(s.writes.map(w=>w.data),confirmed?[changed,expected]:[expected]);
 });
}

test('Uma gravação de produtos sem editor em B envia só a revisão de TEST-2',async()=>{
 const s=await firstEdit(true);
 s.b.current(second).technicalInfoVerified=true;
 assert.equal(s.b.c.save('products'),true);
 assert.deepEqual(Object.keys(s.pending()),[second]);
 assert.equal(await s.b.sync(),true);
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(s.remote(first),changed);
 assert.deepEqual(s.writes.map(w=>w.data),[changed,{...product(2),technicalInfoVerified:true}]);
});

test('Sem alterações locais, guardar em B não volta a enviar o produto confirmado',async()=>{
 const s=await firstEdit(true);
 assert.equal(s.b.c.save('products'),true);
 await s.b.sync();
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(s.remote(first),changed);
 assert.deepEqual(s.writes.map(w=>w.data),[changed]);
 assert.deepEqual(s.pending(),{});
});

test('B altera apenas o nome de TEST-2 e mantém as mudanças de stock e receita em A',async()=>{
 const s=scenario();
 s.a.c.db.stock[0].qty=3;
 s.a.c.db.productRecipes[first]=[{item:'Cera',qty:0.25}];
 assert.equal(s.a.c.save('all'),true);
 assert.deepEqual(s.pending(),{});
 const expected=s.persisted();
 assert.equal(expected.stock[0].qty,3);
 assert.deepEqual(expected.productRecipes[first],[{item:'Cera',qty:0.25}]);
 expected.products[1].name='Novo nome de B';
 assert.equal(s.b.edit(second,{name:expected.products[1].name}),true);
 assert.deepEqual(s.persisted(),expected);
 assert.deepEqual(Object.keys(s.pending()),[second]);
 assert.equal(await s.b.sync(),true);
 assert.deepEqual(s.writes.map(w=>w.data),[expected.products[1]]);
 assert.deepEqual(s.persisted(),expected);
 assert.equal(s.b.c.cloudMeta().dirty,true);
 assert.equal(s.b.c.cloudMeta().productOnlyV19107,false);
});

test('Uma confirmação tardia de A não apaga uma edição mais recente de outro separador',async()=>{
 const s=await firstEdit(false);
 const later=s.tab(),expected={...changed,name:'Edição posterior'};
 let saved;
 s.beforeReply(()=>{saved=later.edit(first,{name:expected.name})});
 await s.a.sync();
 assert.equal(saved,true);
 assert.deepEqual(s.saved(first),expected);
 assert.deepEqual(s.remote(first),changed);
 assert.deepEqual(s.pending()[first]?.base,changed);
 assert.equal(await later.sync(),true);
 assert.deepEqual(s.remote(first),expected);
 assert.deepEqual(s.writes.map(w=>w.data),[changed,expected]);
 assert.deepEqual(s.pending(),{});
});

test('A resposta antiga de A não recua a revisão nem o preço já confirmado e publicado por B',async()=>{
 const s=await firstEdit(false);
 const later=s.tab(),expected={...changed,price:89};
 let saved,synced;
 s.beforeReply(async()=>{
  saved=later.edit(first,{price:expected.price});
  synced=await later.sync();
 });
 await s.a.sync();
 assert.equal(saved,true);
 assert.equal(synced,true);
 assert.deepEqual(s.remote(first),expected);
 assert.deepEqual(s.saved(first),expected);
 assert.deepEqual(s.pending(),{});
 assert.deepEqual(s.writes.map(w=>w.data),[changed,expected]);
 assert.deepEqual(s.effects,[expected]);
 assert.equal(s.revision(first),s.rows.get(first).updated_at);
});

test('Uma atualização recebida em B de TEST-2 preserva o rascunho local de A em TEST-1',async()=>{
 const s=await firstEdit(false);
 const row=s.rows.get(second);
 row.data.price=18;row.updated_at='2026-01-02T00:00:00.000Z';
 await s.b.c.receiveProductEventV19107(row);
 assert.deepEqual(s.saved(second),row.data);
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(Object.keys(s.pending()),[first]);
 assert.equal(await s.tab().sync(),true);
 assert.deepEqual(s.writes.map(w=>w.data),[changed]);
});

test('B não dá por enviado um rascunho de A que só existe na cópia partilhada',async()=>{
 const s=await firstEdit(false);
 await s.b.sync();
 if(!s.pending()[first])assert.deepEqual(s.remote(first),changed);
 await s.a.sync();
 assert.deepEqual(s.pending(),{});
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(s.writes.map(w=>w.data),[changed]);
});

test('B não ressuscita TEST-1 removido ao guardar outro produto',async()=>{
 const s=scenario(),db=s.persisted();
 db.products=db.products.filter(p=>p.code!==first);
 s.rows.delete(first);s.setPersisted(db);
 assert.equal(s.b.edit(second,{price:19}),true);
 await s.b.sync();
 assert.equal(s.saved(first),undefined);
 assert.equal(s.remote(first),undefined);
 assert.deepEqual(s.writes.map(w=>[w.method,w.code]),[['update',second]]);
 assert.deepEqual(s.pending(),{});
});

for(const replaced of [false,true]){
 test('B recusa a edição de uma ficha '+(replaced?'substituída por outra identidade':'removida'),async()=>{
  const s=scenario(),db=s.persisted();
  if(replaced){
   db.products[0]._rid=product(3)._rid;
   s.rows.get(first).id=db.products[0]._rid;s.rows.get(first).data=copy(db.products[0]);
  }else{
   db.products.shift();s.rows.delete(first);
  }
  s.setPersisted(db);
  assert.equal(s.b.edit(first,{price:17}),false);
  assert.deepEqual(s.persisted(),db);
  assert.deepEqual(s.pending(),{});
  await s.b.sync();
  assert.deepEqual(s.writes,[]);
 });
}

test('Uma nova ficha criada e confirmada em A continua guardada depois de B editar TEST-2',async()=>{
 const s=scenario(),added=product(3);
 s.a.c.db.products.push(copy(added));
 assert.equal(s.a.c.save('products',{code:added.code,base:null}),true);
 assert.equal(await s.a.sync(),true);
 assert.equal(s.b.edit(second,{price:19}),true);
 assert.deepEqual(s.saved(added.code),added);
 assert.equal(await s.b.sync(),true);
 assert.deepEqual(s.remote(added.code),added);
 assert.deepEqual(s.writes.map(w=>[w.method,w.code]),[['insert',added.code],['update',second]]);
});

test('O custo usa o stock partilhado e uma gravação seguinte não volta ao stock antigo',async()=>{
 const s=scenario();
 s.a.c.db.stock[0].unitCost=3;
 assert.equal(s.a.c.save('all'),true);
 s.b.c.calculatedProductCost=()=>s.b.c.db.stock[0].unitCost;
 assert.equal(s.b.edit(second,{price:15}),true);
 assert.equal(s.b.c.db.stock[0].unitCost,3);
 s.b.c.db.notes=['nota de ensaio'];
 assert.equal(s.b.c.save('all'),true);
 assert.equal(s.persisted().stock[0].unitCost,3);
});
test('Uma ficha derivada no arranque não substitui o conteúdo da fila guardada',async()=>{
 const s=await firstEdit(false),later=s.tab();
 later.current(first).laborMinutes=10;
 assert.equal(await later.sync(),true);
 assert.deepEqual(s.remote(first),changed);
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(s.pending(),{});
});
test('A abertura de outra ficha não envia valores por omissão calculados pelo ecrã',async()=>{
 const s=scenario();
 s.b.current(first).marginPct=45;
 assert.equal(s.b.edit(second,{price:20}),true);
 assert.deepEqual(Object.keys(s.pending()),[second]);
 assert.equal(await s.b.sync(),true);
 assert.deepEqual(s.saved(first),product(1));
 assert.deepEqual(s.remote(first),product(1));
});
test('Sem espaço para a ficha, o índice anterior mantém-se e a edição pode ser repetida',async()=>{
 const s=await firstEdit(false),prev=s.persisted(),queue=s.pending();
 const storage=s.b.c.localStorage,write=storage.setItem;
 storage.setItem=(key,value)=>{if(key==='db')throw Error('quota');write(key,value)};
 assert.equal(s.b.edit(second,{price:32}),false);
 assert.deepEqual(s.persisted(),prev);
 assert.deepEqual(s.pending(),queue);
 assert.deepEqual(s.writes,[]);
 storage.setItem=write;
 assert.equal(s.b.c.save(),true);
 assert.equal(await s.b.sync(),true);
 assert.deepEqual(s.remote(first),changed);
 assert.equal(s.remote(second).price,32);
});
test('Uma resposta de coleções não repõe o nome nem elimina uma edição pendente',async()=>{
 const s=await firstEdit(false),c=s.b.c;
 Object.assign(c,{specialEditionsAdmin:[],productEditionIdsV138:p=>[...p.editionIds],editionIdV1244:x=>x.id});
 vm.runInContext(block('function reconcileProductEditionMembershipV138()', 'function specialEditionBoolV1759('),c);
 c.reconcileProductEditionMembershipV138();
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(s.saved(second).editionIds,[]);
 assert.equal(await s.a.sync(),true);
 assert.deepEqual(s.remote(first),changed);
});
test('Uma segunda gravação espera pelo fim dos efeitos da primeira sem bloquear o editor',async()=>{
 const s=await firstEdit(false),later=s.tab();
 let release,started;
 const start=new Promise(r=>{started=r}),gate=new Promise(r=>{release=r});
 let tail=Promise.resolve();
 const locks={request(key,run){const next=tail.then(run);tail=next.catch(noop);return next}};
 s.a.c.navigator.locks=later.c.navigator.locks=locks;
 s.a.c.syncStoreCatalogV1421=async(u,codes,values)=>{started();await gate;s.effects.push(...copy(values))};
 const a=s.a.sync();
 await start;
 assert.equal(later.edit(first,{price:89}),true);
 const b=later.sync();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(s.remote(first),changed);
 assert.equal(s.saved(first).price,89);
 release();
 await Promise.all([a,b]);
 assert.equal(s.remote(first).price,89);
 assert.equal(s.effects.at(-1).price,89);
 assert.deepEqual(s.pending(),{});
});
test('A mudança de conta enquanto o envio aguarda confirmação não consome a fila',async()=>{
 const s=await firstEdit(false),pending=s.pending();
 s.beforeReply(()=>{s.a.c.cloudUser=null});
 assert.equal(await s.a.sync(),false);
 assert.deepEqual(s.pending(),pending);
 assert.deepEqual(s.effects,[]);
 assert.equal(await s.tab().sync(),true);
 assert.equal(s.writes.length,1);
 assert.deepEqual(s.pending(),{});
});
test('Um código novo igual ao de outra ficha é recusado, mesmo com caixa ou espaços diferentes',()=>{
 const s=scenario(),fresh={...product(3),code:' test-1 '};
 s.b.c.db.products.push(fresh);
 assert.equal(s.b.c.save('products',{code:fresh.code,base:null}),false);
 assert.deepEqual(s.persisted().products,[product(1),product(2)]);
 assert.deepEqual(s.pending(),{});
});

test('Guardar a nota de uma venda não cria um conflito com as fichas acabadas de gravar',()=>{
 const s=scenario(),{c}=s.a;
 c.db.products.push(product(3));
 c.db.orders.push({id:'ENSAIO',notes:''});
 s.setPersisted(c.db);
 c.db.orders[0].notes='Entregar de manhã';
 assert.equal(c.save(),true);
 assert.equal(s.persisted().orders[0].notes,'Entregar de manhã');
 assert.deepEqual(s.saved('TEST-3'),product(3));
 assert.deepEqual(s.pending(),{});
});

test('Duas fichas novas com o mesmo código e preços diferentes continuam em conflito',()=>{
 const s=scenario();
 s.a.c.db.products.push(product(3));
 assert.equal(s.a.c.save('products',{code:'TEST-3',base:null}),true);
 const before=s.persisted(),pending=s.pending();
 s.b.c.db.products.push({...product(3),price:45});
 assert.equal(s.b.c.save(),false);
 assert.deepEqual(s.persisted(),before);
 assert.deepEqual(s.pending(),pending);
});

test('Mesmo com valores idênticos, o editor não pode criar de novo o código de A',()=>{
 const s=scenario();
 for(const {c} of [s.a,s.b])c.db.products.push(product(3));
 const intent={code:'TEST-3',base:null};
 assert.equal(s.a.c.save('products',intent),true);
 const before=s.persisted(),pending=s.pending();
 assert.equal(s.b.c.save('products',intent),false);
 assert.deepEqual(s.persisted(),before);
 assert.deepEqual(s.pending(),pending);
});

test('Uma encomenda manual em B conserva a ficha, o stock, a receita e a fila de A',async()=>{
 const s=await firstEdit(false),{c}=s.b,pending=s.pending();
 const latest=s.persisted();
 latest.stock[0].qty=2;
 latest.productRecipes[first]=[{item:'Cera',qty:1}];
 s.setPersisted(latest);
 Object.assign(c,{REL_ORDER_PENDING:'orders-q',relMarkOrderPending:noop,upsertClientFromOrder:()=>1});
 assert.equal(c.persistManualOrderV1({id:'ENSAIO',notes:'',paymentHistory:[]}),true);
 c.db.orders[0].notes='Entregar de manhã';
 assert.equal(c.save(),true);
 assert.equal(s.persisted().orders[0].notes,'Entregar de manhã');
 assert.deepEqual(s.saved(first),changed);
 assert.deepEqual(s.persisted().stock,latest.stock);
 assert.deepEqual(s.persisted().productRecipes,latest.productRecipes);
 assert.deepEqual(s.pending(),pending);
});
