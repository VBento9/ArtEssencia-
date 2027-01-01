'use strict';
// Run the Backoffice handler against a simulated PostgREST response, with no network.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','boxes-atelier-ui-v1.js'),'utf8');
function section(start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert.ok(a>=0&&b>a,start);
 return source.slice(a,b);
}
const handler=new vm.Script(
 section('let publicRows=new Map()', 'async function reloadPublicBoxesV1()')+
 section('window.aeBoxesShowTabV1=showTab;', " showTab('pdf');")
);
const success=()=>({count:1,data:[{id:'BOX-A'}],error:null});
function fixture(reply=success(),options={}){
 const calls=[],messages=[];
 const a={id:'BOX-A',name:'A',active:false},b={id:'BOX-B',name:'B'};
 const client={from(table){
  const op={table};calls.push(op);
  const query={
   delete(opts){op.count=opts?.count;return query},
   eq(field,id){op.field=field;op.id=id;return query},
   select(fields){op.select=fields;return query},
   then(resolve,reject){
    return Promise.resolve().then(()=>typeof reply==='function'?reply(w):reply).then(resolve,reject);
   }
  };
  return query;
 }};
 const w={
  db:{themedBoxes:[a,b]},cloudClient:client,cloudUser:{id:'ensaio'},
  initCloudClient:()=>w.cloudClient,ensureCloudSession:async()=>null,
  localAccountMismatchV1:()=>Boolean(options.mismatch),
  confirm:()=>options.confirm!==false,toast:msg=>messages.push(msg),
  showTab(){},renderPublicationButtonsV1(){},saves:0,
  save(){w.saves++;if(options.saveThrows)throw Error('quota');return options.save!==false},
  KEY:'ensaio',localStorage:{getItem:()=>w.saved},saved:JSON.stringify({themedBoxes:[a,b]})
 };
 w.window=w;
 handler.runInNewContext(w);
 return {w,calls,messages,remove:()=>w.deleteThemedBox(a.id),a,b};
}
async function preserves(f){
 await f.remove();
 assert.deepEqual(Array.from(f.w.db.themedBoxes),[f.a,f.b]);
 assert.equal(f.w.saves,0);
 assert.ok(!f.messages.includes('Box apagada'));
}
test('Apenas a remoção confirmada de uma linha com o mesmo ID elimina a Box local',async()=>{
 const f=fixture();
 await f.remove();
 assert.deepEqual(f.calls,[{table:'artessencia_boxes_public_v1',count:'exact',field:'id',id:'BOX-A',select:'id'}]);
 assert.deepEqual(Array.from(f.w.db.themedBoxes),[f.b]);
 assert.equal(f.w.saves,1);
 assert.ok(f.messages.includes('Box apagada'));
});
for(const [scenario,reply] of [
 ['zero linhas mesmo sem erro, incluindo o caso de um rascunho',{count:0,data:[],error:null}],
 ['contagem desconhecida',{...success(),count:null}],
 ['contagem incoerente',{...success(),count:2}],
 ['sem representação da linha',{...success(),data:null}],
 ['mais de uma linha',{...success(),data:[{id:'BOX-A'},{id:'BOX-B'}]}],
 ['outra identidade',{...success(),data:[{id:'BOX-B'}]}],
 ['permissão recusada',{error:{code:'42501'}}],
 ['ligação interrompida',()=>{throw Error('sem rede')}],
 ['troca de sessão',w=>{w.cloudUser={id:'outra'};return success()}],
 ['troca de ligação',w=>{w.cloudClient={};return success()}],
 ['alteração noutro separador',w=>{w.saved='{}';return success()}],
 ['edição durante o pedido',w=>{w.db.themedBoxes[0].name='Editada';return success()}]
]){
 test('A Box é preservada perante '+scenario,async()=>{
  const f=fixture(reply);
  await preserves(f);
  assert.ok(f.messages.length);
 });
}
test('Cancelar, não ter sessão ou estar noutra conta evita o pedido de eliminação',async()=>{
 for(const option of [{confirm:false},{mismatch:true},{offline:true}]){
  const f=fixture(success(),option);
  if(option.offline)f.w.cloudUser=null;
  await preserves(f);
  assert.equal(f.calls.length,0);
 }
});
test('Referências locais repetidas bloqueiam a operação antes do pedido',async()=>{
 const f=fixture();
 f.b.id=f.a.id;
 await preserves(f);
 assert.equal(f.calls.length,0);
});
test('Uma falha na gravação local não é anunciada como sucesso',async()=>{
 for(const option of [{save:false},{saveThrows:true}]){
  const f=fixture(success(),option);
  await f.remove();
  assert.equal(f.w.saves,1);
  assert.deepEqual(Array.from(f.w.db.themedBoxes),[f.a,f.b]);
  assert.ok(f.messages.length&&!f.messages.includes('Box apagada'));
 }
});
test('Uma gravação anterior noutro separador bloqueia a retirada antes de contactar a Cloud',async()=>{
 for(const stale of [f=>[f.b],f=>[{...f.a,name:'Outra versão'},f.b],f=>[f.a,{...f.b,price:25}]]){
  const f=fixture();
  f.w.saved=JSON.stringify({themedBoxes:stale(f)});
  await preserves(f);
  assert.equal(f.calls.length,0);
 }
});
test('Uma cópia em falta ou ilegível bloqueia a eliminação',async()=>{
 for(const value of [null,'{','{}']){
  const f=fixture();f.w.saved=value;
  await preserves(f);assert.equal(f.calls.length,0);
 }
});

// Exercitar a gravação da aplicação. Uma gravação simulada
// apenas com as Boxes não detetaria alterações no pagamento de uma venda.
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function appSlice(first,last){
 const a=html.indexOf(first),b=html.indexOf(last,a);
 assert.ok(a>=0&&b>a,first);
 return html.slice(a,b);
}
const saveApp=new vm.Script([
 appSlice('function stableStringify(','// Backoffice-only production transaction'),
 appSlice('function productTabSnapshotV1(','function sharedProductV1('),
 appSlice('function relOrderKey(', '// ArtEssencia V1.7.53'),
 appSlice("function save(scope='all',editorIntent=null,writeResult=null)",'function saveFromCloud(')
].join('\n'));
function realSave(failKey){
 const f=fixture(),{w}=f;
 Object.assign(w.db,{orders:[{id:'W',_rid:'order-id',paid:0}],products:[],cash:[]});
 const mem=new Map([[w.KEY,JSON.stringify(w.db)]]);
 Object.assign(w,{REL_DIRTY:'dirty',CLOUD_META:'meta',REL_ORDER_PENDING:'pending',REL_ORDER_SHADOW:'shadow',
  localStorage:{getItem:k=>mem.get(k)??null,removeItem:k=>mem.delete(k),setItem(k,v){
   if(k===failKey)throw Error('quota');
   mem.set(k,String(v));
  }},
  cloudApplying:false,localSaveFailedV1926:false,relClone:structuredClone,productionBlockedV1926:()=>false,
  cloudMeta:()=>({}),setCloudMeta(){},scheduleCloudPushV1860(){},renderAfterSaveV1800(){},
  document:{getElementById:()=>null},showLocalSaveRecoveryV1926(e){assert.equal(e.message,'quota')}
 });
 saveApp.runInNewContext(w);
 return {...f,mem,read:()=>JSON.parse(mem.get(w.KEY))};
}
for(const [change,edit] of [
 ['pagamento',d=>{d.orders[0].paid=9}],
 ['movimento de caixa',d=>{d.cash.push({value:9})}],
 ['remoção de uma venda',d=>{d.orders=[]}]
]){
 test('A eliminação não perde uma alteração noutro separador antes do clique — '+change,async()=>{
  const f=realSave(),shared=f.read();edit(shared);
  f.mem.set(f.w.KEY,JSON.stringify(shared));
  await preserves(f);
  assert.equal(f.calls.length,0);
  assert.deepEqual(f.read(),shared);
  assert.equal(f.mem.has('pending'),false);
 });
}
test('Os valores de apresentação acrescentados ao abrir uma venda não impedem apagar uma Box',async()=>{
 const f=realSave();
 f.w.db.orders[0].paymentHistory=[];
 f.w.db.orders[0].items=[];
 await f.remove();
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.read().themedBoxes,[f.b]);
 assert.equal(f.mem.get('dirty'),'1');
 assert.ok(f.messages.includes('Box apagada'));
});
test('Uma falha na escrita principal preserva a Box em memória e no dispositivo',async()=>{
 const f=realSave('ensaio');
 await f.remove();
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.read().themedBoxes,[f.a,f.b]);
 assert.deepEqual(Array.from(f.w.db.themedBoxes),[f.a,f.b]);
 assert.ok(!f.messages.includes('Box apagada'));
});
test('Uma falha depois de gravar os dados não ressuscita a Box em memória',async()=>{
 const f=realSave('dirty');
 await f.remove();
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.read().themedBoxes,[f.b]);
 assert.deepEqual(Array.from(f.w.db.themedBoxes),[f.b]);
 assert.match(f.messages.at(-1),/sincronização/);
 assert.ok(!f.messages.includes('Box apagada'));
});
test('A remoção isolada não grava um recebimento reconstruído na apresentação da venda',async()=>{
 const f=realSave();
 const before=f.read();
 f.w.db.cash.push({orderId:'W',source:'order_payment',paymentId:'LEGACY-W',value:9});
 f.w.db.orders[0].paymentHistory=[];
 f.w.db.clients=[{id:'temporário'}];
 const shared={...before,quotes:[{id:'orçamento de outro separador'}]};
 f.mem.set(f.w.KEY,JSON.stringify(shared));
 await f.remove();
 assert.equal(f.calls.length,1);
 assert.deepEqual(f.read(),{...shared,themedBoxes:[f.b]});
 assert.equal(f.mem.has('pending'),false);
});
