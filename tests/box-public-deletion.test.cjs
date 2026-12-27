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
