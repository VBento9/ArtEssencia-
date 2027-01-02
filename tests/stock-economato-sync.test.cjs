'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
function extract(name){
 const first=html.match(new RegExp('^(?:async )?function '+name+'\\(.*$','m'));
 assert.ok(first,name);
 if(first[0].endsWith('}'))return first[0];
 const end=html.indexOf('\n}',first.index);
 assert.ok(end>first.index,name);
 return html.slice(first.index,end+2);
}
const code=[
 html.match(/^const APP_VERSION=.*$/m)[0],
 html.match(/^const CLOUD_OPERATIONAL_KEYS_V139=.*$/m)[0],
 html.slice(html.indexOf('function normalizeImportedDb('),html.indexOf('function saveRestoredSnapshotPendingV12645(')),
 ...[
  'relClone','stableStringify','dataFingerprint','parseLocal','cloudErrText','saveConfirmedShadow','readShadowV19245',
  'load','historyCopyV1','pendingProductEditsV19102','validateBackupPayload','simpleHash',
  'restorePreRestoreSnapshot','saveRestoredSnapshotPendingV12645',
  'stockSupplierReferenceV1','stockSupplierDimensionsV1','normalizeBaseUnitV120','normalizeBaseStockV120','ensureBaseUnitsV120',
  'stockPurchaseUnitInfoV1736','syncSimpleStockCreateV1736',
  'repairDuplicateManualOrdersV1412','ensureOrderPaymentCashLedger','ensureQuotePaymentModel',
  'ensureHistoricalCostSnapshotsV134','ensureCostModel','ensureRecordIds','ensureClientsFromOrders',
  'operationalCloudSnapshotV139','operationalCloudRowSnapshotV1858','assertManualFragranceHistoryV1',
  'pushOperationalCloudStateV139','saveCloudStateSimple','operationalLocalPendingV1949',
  'mergeOperationalCloudSnapshotV139','applyOperationalCloudRowSafelyV1949','withSharedProductsV1',
  'trySafeOperationalRebaseV19102','mergeDirectSaleCashV19190','mergeOperationalProductRecipesV19186'
 ].map(extract)
].join('\n');
const material=(name,extra={})=>({name,qty:7,unit:'un',unitCost:0.0215,min:2,target:15,
 preferredSupplier:'Armazém de ensaio',imageUrl:'',...extra});
const details={supplierReference:'001-A/7 <ensaio> & "P"',supplierDimensions:'10 × 10 × 6,4 cm'};
const sample=()=>[material('Caixa',details),material('Etiqueta',{reference:0,code:'INT'}),
 material('Fita',{code:'007-B'}),material('Pavio',{supplierReference:'',reference:'ANT',supplierDimensions:''}),
 material('Saco'),material('Teste de limites',{supplierReference:'R'.repeat(96),supplierDimensions:'M'.repeat(120)})];

// O transporte termina no JSON em memória. Não há cliente, sessão, armazenamento real ou rede.
function device(stock=[]){
 const db={stock:structuredClone(stock),products:[],orders:[],purchases:[],stockMoves:[],cash:[]};
 const storage=new Map([['local',JSON.stringify(db)]]),meta={},logs=[],writes=[];
 let packet=null;
 const c={
  db,SEED:{businessName:'Ensaio'},DEFAULT_PRODUCT_RECIPES:{},cloudUser:{id:'ensaio'},
  KEY:'local',REL_DIRTY:'dirty',CLOUD_SHADOW:'shadow',cloudConflict:null,cloudApplying:false,
  RESTORE_SAFETY:'backup',REL_RESTORE_PENDING:'restore',PRODUCT_PENDING_V19102:'pending',
  rememberTabProductsV1(){},renderAll(){},confirm:()=>true,toast:s=>logs.push(s),operationWarning:s=>logs.push(s),
  cloudPushRunning:false,cloudPushPending:false,cloudValidationFailureV19131:'',cloudLogMsg:s=>logs.push(s),
  cloudMeta:()=>meta,setCloudMeta:patch=>Object.assign(meta,patch),getDeviceId:()=>'local',
  productionBlockedV1926:()=>false,hasPendingProductEditsV19102:()=>false,hasRestorePendingV12645:()=>false,
  relOrderPendingSet:()=>new Set(),archiveShadowV19245:json=>storage.set('shadow',json),
  localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>{writes.push(k);storage.set(k,String(v))}},
  fetchCloudRowAuthoritative:async()=>JSON.parse(packet),
  cloudStateQuery(){
   const filters={};
   let body;
   return {
    insert(value){assert.equal(packet,null);body=value;return this},
    update(value){body=value;return this},
    eq(key,value){filters[key]=value;return this},
    select(){return this},
    async maybeSingle(){
     const old=JSON.parse(packet);
     if(old)assert.deepEqual(filters,{user_id:old.user_id,revision:old.revision});
     packet=JSON.stringify({...old,...body});
     return {data:JSON.parse(packet),error:null};
    }
   };
  }
 };
 vm.runInNewContext(code,c,{timeout:2000});
 return {c,meta,logs,storage,writes,stored:()=>JSON.parse(storage.get('local')),
  send:()=>c.pushOperationalCloudStateV139(c.cloudUser),receive:row=>c.applyOperationalCloudRowSafelyV1949(row)};
}

test('Economato · stock, preço, referência e medidas atravessam o envio, a cópia confirmada e a recuperação',async()=>{
 const stock=sample(),a=device(stock),b=device([material('Anterior')]);
 const row=await a.send();
 assert.equal(row.revision,1);
 assert.ok(!Object.hasOwn(row.data,'products')&&!Object.hasOwn(row.data,'orders'));
 assert.deepEqual(row.data.stock,stock);
 assert.deepEqual(structuredClone(a.c.operationalCloudRowSnapshotV1858(row).stock),stock);
 a.c.db.stock[0].supplierReference='Mudança posterior ao envio';
 assert.equal(b.receive(row),true);
 assert.deepEqual(b.stored().stock,stock);
 assert.deepEqual(structuredClone(b.c.db.stock),stock);
 assert.deepEqual(structuredClone(b.c.readShadowV19245().data.stock),stock);
 assert.deepEqual(Array.from(b.c.db.stock,b.c.stockSupplierReferenceV1),[details.supplierReference,'0','007-B','','','R'.repeat(96)]);
 assert.deepEqual(Array.from(b.c.db.stock,b.c.stockSupplierDimensionsV1),[details.supplierDimensions,'','','','','M'.repeat(120)]);
 row.data.stock[0].qty=199;
 assert.equal(b.c.db.stock[0].qty,7);
 assert.deepEqual(b.stored().stockMoves,[]);
 assert.deepEqual(b.stored().cash,[]);
 assert.deepEqual(b.stored().purchases,[]);
});

test('Economato · a ficha converte kg, litros e metros antes de enviar e a recuperação não volta a converter',async()=>{
 const a=device(),b=device(),expected=[];
 const fields={stockPurchaseQtyV1736:{value:'2'},stockPurchaseUnitV1736:{},stockPurchaseTotalV1736:{value:'7'},
  stockMinPurchaseV1736:{value:'1'},stockTargetPurchaseV1736:{value:'3'},
  stockQty:{},stockMin:{},stockTarget:{},stockUnit:{},stockUnitCost:{}};
 Object.assign(a.c,fields,{editingStockIndex:null,document:{getElementById:id=>fields[id]}});
 for(const [input,unit,factor] of [['kg','g',1000],['l','ml',1000],['m','cm',100]]){
  fields.stockPurchaseUnitV1736.value=input;
  a.c.syncSimpleStockCreateV1736();
  const name='Ensaio '+input;
  a.c.db.stock.push(material(name,{...details,qty:fields.stockQty.value,unit:fields.stockUnit.value,
   unitCost:fields.stockUnitCost.value,min:fields.stockMin.value,target:fields.stockTarget.value}));
  expected.push(material(name,{...details,qty:2*factor,unit,unitCost:3.5/factor,min:factor,target:3*factor}));
 }
 const row=await a.send();
 assert.deepEqual(row.data.stock,expected);
 assert.ok(b.receive(row));
 assert.deepEqual(b.stored().stock,expected);
});

test('Economato · a revisão seguinte pode limpar os campos sem reativar códigos antigos',async()=>{
 const a=device([material('Caixa',{...details,reference:'ANT',code:'CX'})]),b=device();
 const first=await a.send();
 assert.ok(b.receive(first));
 Object.assign(a.c.db.stock[0],{supplierReference:'',supplierDimensions:''});
 const next=await a.send();
 assert.equal(next.revision,2);
 assert.ok(b.receive(next));
 assert.equal(b.receive(first),false);
 assert.deepEqual(b.stored().stock,a.c.db.stock);
 assert.equal(b.c.stockSupplierReferenceV1(b.stored().stock[0]),'');
 assert.equal(b.c.stockSupplierDimensionsV1(b.stored().stock[0]),'');
 assert.equal(b.meta.baseRevision,2);
});

test('Economato · um material antigo conserva a referência original sem inventar medidas',()=>{
 const b=device(sample());
 const old={name:'Antigo',qty:4,unit:'un',unitCost:.32,code:123,dimensions:'não usar'};
 assert.ok(b.receive({revision:3,data:{stock:[old]}}));
 const [item]=b.stored().stock;
 assert.deepEqual(item,{...old,target:null,preferredSupplier:'',imageUrl:''});
 assert.equal(b.c.stockSupplierReferenceV1(item),'123');
 assert.equal(b.c.stockSupplierDimensionsV1(item),'');
});

test('Economato · distingue uma revisão sem stock de uma lista de stock explicitamente vazia',async()=>{
 const receiver=device();
 assert.ok(receiver.receive(await device(sample()).send()));
 const before=receiver.stored(),shadow=receiver.storage.get('shadow');
 assert.equal(receiver.receive({revision:2,data:{}}),false);
 assert.deepEqual(receiver.stored(),before);
 assert.equal(receiver.storage.get('shadow'),shadow);
 assert.equal(receiver.meta.baseRevision,1);
 assert.ok(receiver.receive({revision:2,data:{cash:[]}}));
 assert.deepEqual(receiver.stored().stock,sample());
 assert.deepEqual(structuredClone(receiver.c.db.stock),sample());
 assert.equal(receiver.meta.baseRevision,2);
 assert.ok(receiver.receive({revision:3,data:{stock:[]}}));
 assert.deepEqual(receiver.stored().stock,[]);
 assert.equal(receiver.c.db.stock.length,0);
 assert.equal(receiver.c.readShadowV19245().data.stock.length,0);
 assert.equal(receiver.meta.baseRevision,3);
 assert.equal(receiver.meta.remoteRevision,3);
});

const malformed=[
 ['com custo inválido em kg',{unit:'kg',unitCost:'inválido'}],
 ['com custo em branco',{unit:'kg',unitCost:'  '}],
 ['com quantidade booleana',{unit:'kg',qty:true}],
 ['com quantidade em lista',{unit:'kg',qty:[2]}],
 ['com separadores misturados',{unit:'kg',unitCost:'3,5.0'}],
 ['com custo inválido na unidade base',{unit:'g',unitCost:'inválido'}],
 ['com quantidade em branco em unidades',{unit:'un',qty:' '}],
 ['com custo em lista',{unit:'ml',unitCost:[]}],
 ['com mínimo inválido',{unit:'cm',min:'erro'}]
];
const invalid=[
 ['null',null],['objeto',{}],['com uma entrada nula',[material('Caixa'),null]],
 ['com uma ficha vazia',[{}]],['sem nome',[{unit:'un',qty:1}]],
 ['com nome vazio',[material('   ')]],['com saldo nulo',[material('Caixa',{qty:null})]],
 ['sem quantidade',[{name:'Caixa',unit:'un'}]],
 ...malformed.map(([label,values])=>[label,[material('Cera',values)]])
];
for(const [label,stock] of invalid)test('Economato · rejeita stock '+label+' antes de gravar ou confirmar a revisão',async()=>{
 const receiver=device();
 assert.ok(receiver.receive(await device(sample()).send()));
 const before=receiver.stored(),shadow=receiver.storage.get('shadow');
 receiver.writes.length=0;
 assert.throws(()=>receiver.receive({revision:2,data:{stock}}),/stock/i);
 assert.deepEqual(receiver.writes,[]);
 assert.deepEqual(receiver.stored(),before);
 assert.deepEqual(structuredClone(receiver.c.db.stock),sample());
 assert.equal(receiver.storage.get('shadow'),shadow);
 assert.equal(receiver.meta.baseRevision,1);
 assert.equal(receiver.meta.remoteRevision,1);
 assert.equal(receiver.c.cloudApplying,false);
});

for(const [old,unit,factor] of [['kg','g',1000],['L','ml',1000],['m','cm',100]]){
 test('Economato · recupera stock antigo em '+old+' e converte quantidade, custo e limites apenas uma vez',async()=>{
  const legacy=material('Ensaio '+old,{...details,qty:2,unit:old,unitCost:3.5,min:1,target:3});
  const expected={...legacy,unit,qty:2*factor,unitCost:3.5/factor,min:factor,target:3*factor};
  const receiver=device(),row={revision:1,data:{stock:[legacy]}};
  assert.ok(receiver.receive(row));
  assert.deepEqual(receiver.stored().stock,[expected]);
  assert.deepEqual(structuredClone(receiver.c.db.stock),[expected]);
  assert.equal(row.data.stock[0].unit,old);
  const next=await device(receiver.stored().stock).send();
  assert.deepEqual(next.data.stock,[expected]);
  assert.ok(receiver.receive({...next,revision:2}));
  assert.deepEqual(receiver.stored().stock,[expected]);
  assert.equal(receiver.meta.baseRevision,2);
 });
}

function inGrams(item){
 return {
  purchases:[{id:'P1',item,status:'received',cashId:null,qty:2000,baseUnit:'g',unitCost:0.0035,total:7,
   purchaseUnit:'kg',purchaseQtyEntered:2}],
  stockMoves:[{item,type:'initial',qty:2000,unit:'g',beforeQty:0,afterQty:2000,delta:2000}],
  productRecipes:{V1:[{item,unit:'g',qty:75}]}
 };
}
const oldWax=extra=>material('Cera de ensaio',{...details,qty:2,unit:'kg',unitCost:'3,50',min:1,target:3,...extra});
const waxInGrams=oldWax({unit:'g',qty:2000,min:1000,target:3000,unitCost:.0035});
test('Economato · 2 kg a 3,50 não voltam a multiplicar compras, movimentos e receitas já em gramas',()=>{
 const receiver=device(),legacy=oldWax(),related=inGrams(legacy.name);
 const before=structuredClone(related);
 assert.ok(receiver.receive({revision:1,data:{stock:[legacy],...related}}));
 assert.deepEqual(receiver.writes,[receiver.c.KEY],'A normalização não deve gravar dados intermédios');
 const stored=receiver.stored();
 assert.deepEqual(stored.stock,[waxInGrams]);
 for(const [key,value] of Object.entries(before)){
  assert.deepEqual(stored[key],value);
  assert.deepEqual(structuredClone(receiver.c.db[key]),value);
 }
 assert.deepEqual(related,before);
});

function localSource(record,restore){
 const receiver=device(),{c,storage}=receiver;
 const data={...receiver.stored(),stock:[record,material('Outro artigo')],...inGrams(record.name)};
 if(restore){
  storage.set(c.RESTORE_SAFETY,JSON.stringify({schema:7,data,checksum:c.simpleHash(JSON.stringify(data))}));
  c.restorePreRestoreSnapshot();
  assert.equal(c.cloudConflict?.type,'restore','O restauro local mantém a sincronização suspensa');
 }else{
  storage.set(c.KEY,JSON.stringify(data));
  c.db=c.load();
  c.ensureCostModel();
 }
 c.ensureBaseUnitsV120(); // A abertura da lista de Stock também volta a verificar as unidades.
 return receiver;
}
for(const restore of [false,true]){
 const source=restore?'restauro de cópia':'arranque local';
 test('Economato · '+source+' converte o custo português e respeita os dados já em gramas',()=>{
  const {c,writes,stored}=localSource(oldWax(),restore);
  assert.deepEqual(structuredClone(c.db.stock),[waxInGrams,material('Outro artigo')]);
  assert.equal(writes.filter(key=>key===c.KEY).length,restore?1:0);
  assert.deepEqual(stored().stock[0],restore?waxInGrams:oldWax());
  for(const [key,value] of Object.entries(inGrams(waxInGrams.name))){
   assert.deepEqual(structuredClone(c.db[key]),value);
   assert.deepEqual(stored()[key],value);
  }
 });
 test('Economato · '+source+' mantém fichas inválidas sem conversão, gravação automática ou perda de histórico',()=>{
  for(const [label,values] of malformed){
   const record=oldWax(values);
   const {c,writes,stored}=localSource(record,restore);
   assert.deepEqual(structuredClone(c.db.stock),[record,material('Outro artigo')],label);
   assert.deepEqual(stored().stock,[record,material('Outro artigo')],label);
   assert.equal(writes.filter(key=>key===c.KEY).length,restore?1:0,label);
   for(const [key,value] of Object.entries(inGrams(record.name))){
    assert.deepEqual(structuredClone(c.db[key]),value,label);
    assert.deepEqual(stored()[key],value,label);
   }
  }
 });
}

test('Economato · falha de escrita local repõe a memória e não confirma a revisão',async()=>{
 const b=device(sample()),a=device([material('Novo')]);
 const row=await a.send();
 b.c.localStorage.setItem=()=>{throw new Error('Sem espaço de ensaio')};
 assert.throws(()=>b.receive(row),/Sem espaço/);
 assert.deepEqual(structuredClone(b.c.db.stock),sample());
 assert.deepEqual(b.stored().stock,sample());
 assert.equal(b.c.cloudApplying,false);
 assert.equal(b.c.readShadowV19245(),null);
 assert.deepEqual(b.meta,{});
});

test('Economato · alterações simultâneas de stock em artigos distintos não se sobrepõem',async()=>{
 const a=device(sample()),b=device();
 assert.ok(b.receive(await a.send()));
 b.c.db.stock[1].supplierDimensions='52 × 21 mm';
 b.meta.dirty=true;
 a.c.db.stock[0].supplierReference='CX-02';
 const remote=await a.send();
 assert.equal(b.receive(remote),false);
 const before=structuredClone(b.c.db.stock);
 assert.equal(await b.c.trySafeOperationalRebaseV19102(remote,1),false);
 assert.match(b.logs.join(' '),/chave stock/);
 assert.deepEqual(structuredClone(b.c.db.stock),before);
 assert.equal(b.meta.baseRevision,1);
 assert.equal(b.meta.dirty,true);
});

// Uma alteração local na Caixa e uma revisão independente de stock passam pela
// reconciliação automática, uma entrada diferente da receção operacional direta.
async function reconcileFixture(stock){
 const source=device(sample()),receiver=device();
 assert.ok(receiver.receive(await source.send()));
 receiver.c.db.cash.push({id:'CX-1',type:'Entrada',value:7});
 receiver.meta.dirty=true;
 receiver.storage.set('local',JSON.stringify(receiver.c.db));
 receiver.writes.length=0;
 const remote=await source.send();
 remote.data.stock=structuredClone(stock);
 return {receiver,remote,run:()=>receiver.c.trySafeOperationalRebaseV19102(remote,1)};
}

test('Economato · uma ficha com nome e saldo zero é válida na receção e reconciliação',async()=>{
 const stock=[{name:'Sem stock',qty:0}];
 const direct=device(sample());
 assert.ok(direct.receive({revision:2,data:{stock}}));
 const {receiver,run}=await reconcileFixture(stock);
 assert.ok(await run());
 for(const d of [direct,receiver]){
  assert.equal(d.stored().stock.length,1);
  assert.equal(d.stored().stock[0].name,stock[0].name);
  assert.equal(d.stored().stock[0].qty,0);
  assert.equal(d.meta.baseRevision,2);
 }
});

for(const [label,stock] of invalid)test('Economato · reconciliação recusa stock '+label+' sem perder a alteração local',async()=>{
 const {receiver,run}=await reconcileFixture(stock);
 const before=receiver.stored(),shadow=receiver.storage.get('shadow');
 assert.equal(await run(),false);
 assert.ok(!receiver.writes.includes(receiver.c.KEY));
 assert.deepEqual(structuredClone(receiver.c.db),before);
 assert.deepEqual(receiver.stored(),before);
 assert.equal(receiver.storage.get('shadow'),shadow);
 assert.equal(receiver.meta.baseRevision,1);
 assert.equal(receiver.meta.remoteRevision,1);
 assert.equal(receiver.meta.dirty,true);
});

test('Economato · reconciliação converte stock antigo e custo por unidade sem perder a Caixa local',async()=>{
 const legacy=oldWax();
 const {receiver,remote,run}=await reconcileFixture([legacy]);
 const expected=[waxInGrams];
 const {cash}=receiver.stored();
 assert.equal(await run(),true);
 assert.deepEqual(receiver.stored().stock,expected);
 assert.deepEqual(structuredClone(receiver.c.db.stock),expected);
 assert.deepEqual(receiver.stored().cash,cash);
 assert.deepEqual(remote.data.stock,[legacy]);
 assert.equal(receiver.meta.baseRevision,2);
 assert.equal(receiver.meta.remoteRevision,2);
 assert.equal(receiver.meta.dirty,true);
});
