'use strict';
// Dois separadores, sem eventos storage ou Realtime antes do save do segundo.
// A Cloud é simulada. Os dois contextos partilham apenas o armazenamento persistente
// e o servidor, tal como dois separadores autenticados da mesma origem.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.basename(__dirname)==='tests'?path.join(__dirname,'..'):path.join(__dirname,'integrado');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const html=read('index.html');
const copy=x=>JSON.parse(JSON.stringify(x));
const owner='11111111-1111-4111-8111-111111111111';
const group=['catalogGroupV191','catalogSubgroupV191'];
const navigation='catalogNavigationV1';
const before={catalogGroupV191:'resina-organica',catalogSubgroupV191:'saboneteiras'};
const after={catalogGroupV191:'velas-recipiente',catalogSubgroupV191:'copos'};
const choice={category_id:'aromas',subcategory_id:'aromas-descoberta'};
const pick=(data,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(data,k)).map(k=>[k,data[k]]));
const classification=data=>copy(pick(data,[...group,navigation]));
const revision=n=>'2026-01-01T00:00:00.'+String(n).padStart(6,'0')+'+00:00';
const noop=()=>{},no=()=>false;
function slice(a,b){
 const start=html.indexOf(a),end=html.indexOf(b,start);
 assert.ok(start>=0&&end>start,a);return html.slice(start,end);
}
const app=[
 slice('function stableStringify(','function parseLocal('),
 // A gravação partilhada também protege o histórico de vendas entre separadores.
 slice('function historyCopyV1(','function relOrderPendingSet('),
 slice('function pendingProductEditsV19102(','function persistManualMovementV1('),
 slice('function save(scope=', 'function saveFromCloud('),
 slice('const CATALOG_FAMILIES_V191=', 'function updateCatalogSubgroupsV191('),
 slice('function cloudMeta()', 'function cloudLogMsg('),
 slice('let productReadCacheV19231=', 'async function cloudPushNow(')
].join('\n');
const review=read('catalog-review-workflow-v1995.js').replace('function init(){',
 'window.reviewTest={mark,assessment,fingerprint};function init(){');
function storage(){
 const m=new Map();
 return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};
}
function dom(){
 const ids=new Map();
 function el(){
  return {value:'',showModal(){this.open=true},close(){this.open=false},querySelectorAll:()=>[],
   append(node){if(node.id)ids.set(node.id,node)},appendChild:noop,
   insertAdjacentElement(at,node){this.after=node},
   set innerHTML(html){for(const [,id] of html.matchAll(/\sid="([^"]+)"/g))ids.set(id,el())}};
 }
 ids.set('catalogClassificationProgressV191',el());
 return {readyState:'complete',body:el(),head:el(),createElement:el,getElementById:id=>ids.get(id)||null};
}
function product(n,fields){
 return {_rid:'22222222-2222-4222-8222-'+String(n).padStart(12,'0'),code:'TEST-'+n,
  name:'Amostra '+n,category:'Exemplo',price:12,manufactured:false,shopVisible:false,
  shopImageUrl:'imagem.webp',shopDescription:'Exemplo',...fields};
}
function scenario({managed=false,initial=before}={}){
 const seed=require(path.join(root,'catalog-navigation-seed-v1.js'));
 const structure=managed?{taxonomy:seed.initialTaxonomy(),legacy_rules:seed.initialRules()}:null;
 const products=[product(1,initial),product(2,before)];
 const rows=products.map(p=>({id:p._rid,data:copy(p),updated_at:revision(0)}));
 const localStorage=storage(),writes=[],receipts=[],failures=[];
 localStorage.setItem('db',JSON.stringify({products}));
 localStorage.setItem('meta',JSON.stringify({verified:true,localOwnerV1:owner}));
 const persisted=()=>JSON.parse(localStorage.getItem('db'));
 const cloud={
  async rpc(name,input){
   if(['artessencia_catalog_navigation_admin_v1','store_public_navigation_v1'].includes(name))
    return {data:copy(structure),error:null};
   const procedure=managed?'artessencia_save_catalog_classifications_v1':'artessencia_save_catalog_groups_v191';
   assert.equal(name,procedure);
   const changes=copy(input.p_changes);
   assert.equal(changes.length,1);
   const x=changes[0],r=rows[0];
   assert.equal(x.id,r.id);assert.equal(x.expected_updated_at,r.updated_at);
   if(managed){
    assert.deepEqual(x.before,{present:Object.hasOwn(r.data,navigation),value:r.data[navigation]??null});
    if(x.after.present)r.data[navigation]=x.after.value;else delete r.data[navigation];
   }else{
    assert.deepEqual(x.before,pick(r.data,group));
    for(const k of group)delete r.data[k];
    Object.assign(r.data,x.after);
   }
   r.updated_at=revision(receipts.length+1);
   const receipt={id:r.id,before:x.before,after:x.after,updated_at:r.updated_at};
   receipts.push(receipt);return {data:copy([receipt]),error:null};
  },
  from(table){
   assert.equal(table,'products');
   const filters={};let payload;
   return {select(){return this},eq(k,v){filters[k]=v;return this},order(){return this},
    async range(start,end){assert.equal(filters.user_id,owner);return {data:copy(rows.slice(start,end+1))}},
    async in(key,values){
     assert.equal(filters.user_id,owner);assert.ok(['id','data->>code'].includes(key));
     return {data:copy(rows.filter(r=>values.includes(key==='id'?r.id:r.data.code)))};
    },
    update(data){payload=copy(data);return this},
    async maybeSingle(){
     const r=rows.find(x=>x.id===filters.id);
     if(!r||filters.user_id!==owner||r.updated_at!==filters.updated_at)return {data:null};
     writes.push(payload.data);r.data=payload.data;r.updated_at=payload.updated_at;
     return {data:copy(r),error:null};
    }};
  }
 };
 function tab(){
  const document=dom(),messages=[];
  const c={document,localStorage,sessionStorage:storage(),navigator:{onLine:true},db:persisted(),
   KEY:'db',PRODUCT_PENDING_V19102:'pending',CLOUD_META:'meta',REL_DIRTY:'dirty',REL_TABLES:{products:'products'},
   cloudUser:{id:owner},cloudClient:cloud,initCloudClient:()=>cloud,cloudApplying:false,
   cloudStartupDone:true,cloudHydrating:false,cloudBusy:false,cloudPushRunning:false,cloudPushPending:false,
   cloudConflict:null,cloudValidationFailureV19131:'',localSaveFailedV1926:false,
   confirm:()=>true,relClone:copy,cloudErrText:e=>e.message,
   hasRestorePendingV12645:no,productionBlockedV1926:no,localAccountMismatchV1:no,
   showLocalSaveRecoveryV1926:e=>failures.push(e.message),toast:t=>messages.push(t),
   syncStoreCatalogV1421:noop,syncProductPublicCharacteristicsV1820:()=>true,
   syncProductEditionAvailabilityV12618:()=>true,productArchivedV1803:no,calculatedProductCost:()=>1,
   scheduleCloudPushV1860:noop,relDetectChangedOrders:noop,renderAfterSaveV1800:noop,renderProducts:noop,
   renderCloudUI:noop,renderAll:noop,cloudLogMsg:noop,addEventListener:noop};
  c.window=c;vm.createContext(c);
  vm.runInContext(app,c,{filename:'index.html'});
  // Reproduzir a inicialização do marcador feita na leitura da cópia Cloud.
  vm.runInContext('historyCopyV1.seen=historyCopyV1(db)',c);
  for(const name of ['catalog-navigation-v1.js','catalog-navigation-seed-v1.js','catalog-navigation-admin-v1.js','catalog-classification-bulk-v192.js'])
   vm.runInContext(read(name),c,{filename:name});
  vm.runInContext(review,c,{filename:'catalog-review-workflow-v1995.js'});
  const el=k=>document.getElementById('bulk'+k+'192');
  async function click(k){
   assert.equal(!!el(k).disabled,false,k+' '+el('Status').textContent);await el(k).onclick();
  }
  function change(k,value){const e=el(k);e.value=value;e.onchange({target:e})}
  async function apply(){
   await document.getElementById('catalogClassificationProgressV191').after.onclick();
   change('State','all');
   el('Search').oninput({target:{value:'TEST-1'}});
   await click('SelectPage');
   change('Family',managed?choice.category_id:after.catalogGroupV191);
   change('Sub',managed?choice.subcategory_id:after.catalogSubgroupV191);
   await click('Apply');assert.match(el('Status').textContent,/guardada e confirmada/i);
  }
  async function undo(){await click('Undo');assert.match(el('Status').textContent,/revertido e confirmado/i)}
  return {c,apply,undo,messages};
 }
 return {tab,persisted,rows,writes,receipts,failures};
}

// Em desfazer, B abre depois da aplicação e antes da reversão. Assim fica
// com a classificação do lote em memória, mesmo que a original estivesse ausente.
async function delayed(options={},reverse=false){
 const s=scenario(options),a=s.tab();
 if(reverse)await a.apply();
 const b=s.tab();
 await b.c.ArtEssenciaNavigationAdminV1.load();
 const stale=classification(b.c.db.products[0]);
 if(reverse)await a.undo();else await a.apply();
 assert.equal(s.receipts.length,reverse?2:1);
 const expected=classification(s.rows[0].data);
 assert.notDeepEqual(stale,expected);
 assert.deepEqual(classification(b.c.db.products[0]),stale);
 assert.deepEqual(classification(s.persisted().products[0]),expected);
 assert.deepEqual(classification(a.c.db.products[0]),expected);
 assert.equal(a.c.hasPendingProductEditsV19102(),false);
 return {...s,a,b,expected};
}
async function verify(s,editedCode){
 const {c}=s.b;
 const pending=Object.keys(c.pendingProductEditsV19102());
 const persisted=classification(s.persisted().products[0]);
 const synced=await c.syncPendingProductsIndependentV19104();
 assert.deepEqual(classification(s.rows[0].data),s.expected,'A sincronização voltou a gravar a classificação antiga');
 assert.deepEqual(persisted,s.expected,'A gravação local substituiu o lote confirmado');
 assert.deepEqual(s.failures,[]);
 assert.deepEqual(pending,[editedCode],'A fila só deve incluir a ficha editada');
 assert.equal(synced,true);
 assert.deepEqual(s.writes.map(p=>p.code),[editedCode]);
 assert.equal(c.hasPendingProductEditsV19102(),false);
 assert.deepEqual(classification(c.db.products[0]),s.expected);
 assert.deepEqual(classification(s.persisted().products[0]),s.expected);
}

for(const managed of [false,true])for(const reverse of [false,true]){
 const label=(managed?'Navegação':'Famílias')+' · '+(reverse?'desfazer':'aplicar');
 test(label+' · a aprovação manual no segundo separador não repõe a seleção antiga',async()=>{
  const s=await delayed({managed},reverse);
  await s.b.c.reviewTest.mark('TEST-1',true);
  await verify(s,'TEST-1');
  assert.equal(s.rows[0].data.catalogReviewV1995.status,'reviewed');
  if(!managed)assert.equal(s.b.c.reviewTest.assessment(s.rows[0].data).kind,'ready',
   'A aprovação da versão antiga não confirma automaticamente dados que o utilizador não viu');
  assert.equal(s.rows[0].data.price,12);
  assert.equal(s.rows[0].data.shopVisible,false);
 });
 test(label+' · editar outra ficha não enfileira a classificação antiga',async()=>{
  const s=await delayed({managed,initial:managed?{...before,[navigation]:null}:{}},reverse);
  const c=s.b.c;
  c.db.products[1].name='Alteração no segundo separador';
  assert.equal(c.save('products'),true);
  await verify(s,'TEST-2');
  assert.equal(s.rows[1].data.name,'Alteração no segundo separador');
 });
}

test('Guardar outra área num separador atrasado não cria edições de produtos',async()=>{
 const s=await delayed();
 const c=s.b.c;
 c.db.notes=['Alteração independente'];
 assert.equal(c.save('all'),true);
 assert.equal(c.hasPendingProductEditsV19102(),false);
 assert.deepEqual(classification(s.persisted().products[0]),s.expected);
 assert.deepEqual(s.persisted().notes,['Alteração independente']);
 assert.equal(s.writes.length,0);
});

test('Depois de receber a nova classificação é possível alterá-la intencionalmente na ficha',async()=>{
 const s=await delayed();
 const c=s.b.c;
 assert.equal(await c.receiveProductsV19107(),true);
 const current=c.db.products[0],opening=copy(current);
 assert.deepEqual(classification(opening),after);
 Object.assign(current,before);
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 assert.equal(await c.syncPendingProductsIndependentV19104(),true);
 assert.deepEqual(s.writes.map(classification),[before]);
 assert.deepEqual(classification(s.persisted().products[0]),before);
});

test('Duas alterações explícitas e distintas da mesma classificação requerem resolução',async()=>{
 const s=await delayed();
 const c=s.b.c;
 const current=c.db.products[0],opening=copy(current);
 const competing={catalogGroupV191:'wax-melts',catalogSubgroupV191:'formas'};
 Object.assign(current,competing);
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 assert.equal(await c.syncPendingProductsIndependentV19104(),false);
 assert.equal(c.productSyncStatesV19107()[current.code]?.status,'conflict');
 assert.equal(c.hasPendingProductEditsV19102(),true);
 assert.deepEqual(classification(c.db.products[0]),competing);
 assert.deepEqual(classification(s.rows[0].data),after);
 assert.equal(s.writes.length,0);
});

test('Reabrir uma ficha revista só altera a revisão e mantém a família do lote',async()=>{
 const fingerprint=scenario().tab().c.reviewTest.fingerprint(product(1,before));
 const reviewed={status:'reviewed',reviewedAt:'2025-12-01T00:00:00Z',fingerprint};
 const s=await delayed({initial:{...before,catalogReviewV1995:reviewed}});
 const {reviewTest,db}=s.b.c;
 assert.equal(reviewTest.assessment(db.products[0]).kind,'reviewed');
 await reviewTest.mark('TEST-1',false);
 await verify(s,'TEST-1');
 assert.equal(s.rows[0].data.catalogReviewV1995.status,'pending');
});

test('Uma revisão posterior recebida da Cloud prevalece sobre o marcador do lote',async()=>{
 const s=await delayed();
 const newer={catalogGroupV191:'laser',catalogSubgroupV191:'nomes'};
 Object.assign(s.rows[0].data,newer);
 s.rows[0].updated_at=revision(3);
 const c=s.b.c;
 assert.equal(await c.receiveProductsV19107(),true);
 assert.deepEqual(classification(s.persisted().products[0]),newer);
 c.db.products[1].name='Alteração independente';
 assert.equal(c.save('products'),true);
 await verify({...s,expected:newer},'TEST-2');
});

test('Uma ficha aberta antes do lote conserva a classificação nova ao mudar só o nome',async()=>{
 const s=await delayed();
 const c=s.b.c,current=c.db.products[0],opening=copy(current);
 current.name='Novo nome';
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 await verify(s,'TEST-1');
 assert.equal(s.rows[0].data.name,'Novo nome');
});

test('O marcador de um lote não se aplica a outra conta nem a uma ficha com nova identidade',async()=>{
 const s=await delayed();
 const c=s.b.c,raw=c.localStorage.getItem(c.KEY),current=c.db.products[0];
 c.cloudUser={id:'33333333-3333-4333-8333-333333333333'};
 c.reconcileCatalogBatchV191(raw,null);
 assert.deepEqual(classification(current),before);
 c.cloudUser={id:owner};
 current.code='TEST-NOVO';
 c.reconcileCatalogBatchV191(raw,null);
 assert.deepEqual(classification(current),before);
 current.code='TEST-1';
 c.reconcileCatalogBatchV191(raw,null);
 assert.deepEqual(classification(current),after);
 assert.equal(c.hasPendingProductEditsV19102(),false);
});

for(const initial of [{},{catalogGroupV191:null,catalogSubgroupV191:null}]){
 const kind=Object.hasOwn(initial,'catalogGroupV191')?'nulos':'ausentes';
 test('Ficha com campos '+kind+' · os controlos vazios não apagam o lote ao editar o nome',async()=>{
  const s=await delayed({initial});
  const c=s.b.c,current=c.db.products[0],opening=copy(current);
  Object.assign(current,{name:'Novo nome',catalogGroupV191:'',catalogSubgroupV191:''});
  assert.equal(c.save('products',{code:current.code,base:opening}),true);
  await verify(s,'TEST-1');
  assert.deepEqual(classification(s.rows[0].data),after);
  assert.equal(s.rows[0].data.name,'Novo nome');
 });
}

test('Uma alteração explícita na navegação alternativa não anula o lote da família atual',async()=>{
 const s=await delayed();
 const c=s.b.c,current=c.db.products[0],opening=copy(current);
 current[navigation]=choice;
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 await verify({...s,expected:{...after,[navigation]:choice}},'TEST-1');
});

// A fila é comum. O separador que inicia o envio pode ter uma cópia em memória
// anterior à classificação e também ao rascunho gravado no outro separador.
async function draftAfterBatch(){
 const s=await delayed();
 const c=s.a.c,current=c.db.products[0],opening=copy(current);
 current.name='Rascunho de A';
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 assert.equal(s.persisted().products[0].name,'Rascunho de A');
 assert.deepEqual(Object.keys(c.pendingProductEditsV19102()),['TEST-1']);
 return s;
}
async function checkDraft(s){
 // Quem não dispõe da versão durável pode adiar o envio, nunca substituí-la.
 await s.b.c.syncPendingProductsIndependentV19104();
 if(s.a.c.hasPendingProductEditsV19102())await s.a.c.syncPendingProductsIndependentV19104();
 assert.equal(s.a.c.hasPendingProductEditsV19102(),false);
 assert.deepEqual(classification(s.rows[0].data),after);
 assert.equal(s.rows[0].data.name,'Rascunho de A');
 assert.equal(s.persisted().products[0].name,'Rascunho de A');
 assert.deepEqual(s.writes.filter(p=>p.code==='TEST-1').map(p=>p.name),['Rascunho de A']);
}

test('B não envia uma ficha antiga nem consome o rascunho de A ao retomar a sincronização',async()=>{
 const s=await draftAfterBatch();
 assert.equal(await s.b.c.receiveProductsV19107(),true);
 await checkDraft(s);
});

test('Uma edição independente em B conserva o rascunho de A na fila partilhada',async()=>{
 const s=await draftAfterBatch();
 const c=s.b.c,current=c.db.products[1],opening=copy(current);
 current.name='Outro produto de B';
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 assert.equal(s.persisted().products[0].name,'Rascunho de A');
 await checkDraft(s);
 assert.equal(s.rows[1].data.name,'Outro produto de B');
});

test('A revisão em B não elimina a edição do nome ainda pendente em A',async()=>{
 const s=await draftAfterBatch();
 await s.b.c.reviewTest.mark('TEST-1',true);
 assert.equal(s.persisted().products[0].name,'Rascunho de A');
 await checkDraft(s);
 assert.equal(s.rows[0].data.catalogReviewV1995.status,'reviewed');
 assert.notEqual(s.b.c.reviewTest.assessment(s.rows[0].data).kind,'reviewed');
});

test('Preço em B e nome em A ficam preservados na mesma ficha após a classificação',async()=>{
 const s=await draftAfterBatch();
 const c=s.b.c,current=c.db.products[0],opening=copy(current);
 current.price=13;
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 assert.equal(s.persisted().products[0].name,'Rascunho de A');
 await checkDraft(s);
 assert.equal(s.rows[0].data.price,13);
});

test('Dois nomes incompatíveis mantêm o rascunho de B em memória e o de A na fila intacta',async()=>{
 const s=await draftAfterBatch();
 const c=s.b.c,current=c.db.products[0],opening=copy(current);
 const pending=c.localStorage.getItem(c.PRODUCT_PENDING_V19102);
 const shared=c.localStorage.getItem(c.KEY);
 current.name='Rascunho de B';
 assert.equal(c.save('products',{code:current.code,base:opening}),false);
 assert.match(s.failures.join(' '),/noutro separador/i);
 assert.equal(c.db.products[0].name,'Rascunho de B');
 assert.equal(s.a.c.db.products[0].name,'Rascunho de A');
 assert.equal(c.localStorage.getItem(c.PRODUCT_PENDING_V19102),pending);
 assert.equal(c.localStorage.getItem(c.KEY),shared);
 assert.equal(s.persisted().products[0].name,'Rascunho de A');
 assert.deepEqual(classification(s.persisted().products[0]),after);
 assert.equal(s.writes.length,0);
});

test('O recibo de A não apaga uma edição feita em B enquanto o envio estava em curso',async()=>{
 const s=scenario(),a=s.tab();
 await a.apply();
 const item=a.c.db.products[0],opening=copy(item);
 item.name='Rascunho de A';
 assert.equal(a.c.save('products',{code:item.code,base:opening}),true);
 const b=s.tab(),cloud=a.c.cloudClient,from=cloud.from;
 let saved;
 // A Cloud já aplicou o preço 12, mas o primeiro separador ainda não viu a resposta.
 cloud.from=table=>{
  const query=from(table),single=query.maybeSingle;
  query.maybeSingle=async()=>{
   const receipt=await single.call(query);
   const p=b.c.db.products[0],base=copy(p);
   p.price=13;
   saved=b.c.save('products',{code:p.code,base});
   return receipt;
  };
  return query;
 };
 try{await a.c.syncPendingProductsIndependentV19104()}finally{cloud.from=from}
 assert.equal(saved,true);
 assert.equal(s.rows[0].data.price,12);
 assert.equal(s.persisted().products[0].price,13);
 assert.equal(b.c.hasPendingProductEditsV19102(),true,'O preço novo ficou sem envio');
 assert.equal(await b.c.syncPendingProductsIndependentV19104(),true);
 assert.equal(b.c.hasPendingProductEditsV19102(),false);
 assert.deepEqual(s.writes.map(p=>p.price),[12,13]);
 assert.equal(s.rows[0].data.name,'Rascunho de A');
 assert.deepEqual(classification(s.rows[0].data),after);
});

test('Uma gravação geral atrasada não substitui uma venda do Catálogo e recebimento confirmados noutro separador',async()=>{
 const s=await delayed();
 const c=s.b.c;
 const current=s.persisted();
 current.orders=[{id:'FICT-1',source:'online_store',paymentHistory:[{value:12}]}];
 current.cash=[{id:'FICT-C1',orderId:'FICT-1',type:'Entrada',value:12}];
 c.localStorage.setItem(c.KEY,JSON.stringify(current));
 c.db.notes=['Trabalho ainda não guardado'];
 assert.equal(c.save('all'),false);
 assert.match(s.failures.join(' '),/vendas ou os recebimentos mudaram/);
 assert.deepEqual(s.persisted(),current);
 assert.deepEqual(c.db.notes,['Trabalho ainda não guardado']);
 assert.equal(c.hasPendingProductEditsV19102(),false);
 assert.equal(s.writes.length,0);
});

test('Uma edição explícita de produto não elimina o histórico comercial confirmado noutro separador',async()=>{
 const s=await delayed();
 const c=s.b.c,shared=s.persisted();
 shared.orders=[{id:'FICT-1',source:'online_store',paymentHistory:[{value:12}]}];
 shared.cash=[{id:'FICT-C1',orderId:'FICT-1',type:'Entrada',value:12}];
 c.localStorage.setItem(c.KEY,JSON.stringify(shared));
 const current=c.db.products[1],opening=copy(current);
 current.name='Nome fictício revisto';
 assert.equal(c.save('products',{code:current.code,base:opening}),true);
 await verify(s,'TEST-2');
 assert.deepEqual(s.persisted().orders,shared.orders);
 assert.deepEqual(s.persisted().cash,shared.cash);
});
