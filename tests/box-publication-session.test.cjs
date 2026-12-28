'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','boxes-atelier-ui-v1.js'),'utf8');
const start=source.indexOf('let publicRows=new Map()'),end=source.indexOf('window.aeBoxesRenderPublicV1=',start);
assert.ok(start>=0&&end>start);
const script=new vm.Script(source.slice(start,end));

function fixture(onLookup=()=>{}){
 const box={id:'b1',name:'Box de ensaio',active:true,price:12,items:[{code:'demo',qty:1}],image:'https://demo.invalid/caixa.png'};
 const db={themedBoxes:[box]},writes=[],messages=[];
 const w={
  KEY:'base',db,stored:JSON.stringify(db),localStorage:{getItem:()=>w.stored},
  initCloudClient:()=>w.cloudClient,cloudUser:{id:'ensaio'},localAccountMismatchV1:()=>false,
  $:()=>null,match:()=>null,text:String,confirm:()=>true,toast:m=>messages.push(m),
  fetch(){throw Error('Sem acesso externo')},cloudClient:{from(table){
   assert.equal(table,'artessencia_boxes_public_v1');
   return {
    select(){return {data:[],eq(){return {maybeSingle:async()=>{onLookup(w);return {data:null}}}}}},
    async upsert(data){writes.push(data);return {}}
   };
  }}
 };
 script.runInNewContext(w);
 return {w,writes,messages,publish:()=>w.aePublishBoxV1('b1','catalog')};
}

test('A publicação de uma ficha guardada mantém o canal do Catálogo',async()=>{
 const f=fixture();await f.publish();
 assert.equal(f.writes.length,1);assert.equal(f.writes[0].visible_catalog,true);
 assert.equal(Object.hasOwn(f.writes[0],'visible_shop'),false);
});
for(const [name,change] of [
 ['mudou a conta',w=>w.cloudUser={id:'outra'}],
 ['mudou a ligação',w=>w.cloudClient={}],
 ['a Box foi editada',w=>w.db.themedBoxes[0].price=17],
 ['a Box foi apagada',w=>w.db.themedBoxes=[]],
 ['o armazenamento mudou',w=>w.stored='{}']
]){
 test('A publicação é cancelada se durante a consulta '+name,async()=>{
  const f=fixture(change);
  await assert.rejects(f.publish(),/Box/);
  assert.equal(f.writes.length,0);
 });
}
test('A conta é revalidada depois de preparar a imagem e antes de gravar',async()=>{
 const f=fixture();
 f.w.uploadBoxImageV1=async()=>{f.w.cloudUser=null;return 'https://demo.invalid/foto.png'};
 await assert.rejects(f.publish(),/Box/);
 assert.equal(f.writes.length,0);
});
test('Uma ficha já alterada noutro separador ou duplicada não é publicada',async()=>{
 for(const change of [w=>w.stored='{}',w=>{w.db.themedBoxes.push({...w.db.themedBoxes[0]});w.stored=JSON.stringify(w.db)}]){
  const f=fixture();change(f.w);
  await assert.rejects(f.publish(),/Box/);
  assert.equal(f.writes.length,0);
 }
});
test('Uma troca de conta antes do envio da imagem impede o carregamento',async()=>{
 const f=fixture(),w=f.w;
 w.db.themedBoxes[0].image='data:image/png;base64,QQ==';
 w.stored=JSON.stringify(w.db);
 let attempts=0;
 w.fetch=async()=>({blob:async()=>{w.cloudUser=null;return {type:'image/png',size:1}}});
 w.cloudClient.storage={from(){return {upload(){attempts++;return {error:Error('Não devia carregar a imagem')}}}}};
 await assert.rejects(f.publish(),/Box/);
 assert.equal(attempts,0);
 assert.equal(f.writes.length,0);
});
test('Uma resposta tardia da listagem não confirma o estado de outra sessão',async()=>{
 const {w}=fixture();
 w.cloudClient.from=()=>({select:async()=>{w.cloudUser={id:'outra'};return {data:[{id:'b1'}]}}});
 await w.reloadPublicBoxesV1();
 assert.equal(vm.runInNewContext('publicVerified',w),false);
});
test('Uma troca de sessão durante a gravação não anuncia sucesso',async()=>{
 const {w,publish,messages}=fixture();
 const read=w.cloudClient.from;
 w.cloudClient.from=t=>({...read(t),upsert:async()=>{w.cloudUser=null;return {}}});
 await assert.rejects(publish(),/enviada/);
 assert.equal(messages.length,0);
});

function withdrawal(reply){
 const f=fixture(),filters={};
 const previous={id:'b1',active:true,visible_catalog:true,updated_at:'2026-01-01T04:05:06Z'};
 f.w.cloudClient.from=()=>({
  select(){return {data:[],eq:()=>({maybeSingle:async()=>({data:previous})})}},
  update(data,opts){
   assert.equal(opts.count,'exact');
   assert.deepEqual(Object.keys(data).sort(),['updated_at','visible_catalog']);
   assert.equal(data.visible_catalog,false);
   f.writes.push(data);
   return {eq(k,v){filters[k]=v;return this},select(k){assert.equal(k,'id,visible_catalog');return reply}};
  },
  upsert(){assert.fail('Uma retirada não pode publicar a ficha nem criar outra linha')}
 });
 return {...f,filters,previous};
}
test('A retirada altera apenas a visibilidade e a data da versão consultada',async()=>{
 const f=withdrawal({count:1,data:[{id:'b1',visible_catalog:false}]});
 await f.publish();
 assert.deepEqual(f.filters,f.previous);
 assert.equal(f.writes.length,1);
 assert.deepEqual(f.messages,['Box retirada do Catálogo Digital']);
});
for(const [reason,reply] of [
 ['a ficha entretanto mudou ou desapareceu',{count:0,data:[]}],
 ['não houve contagem',{count:null,data:[{id:'b1',visible_catalog:false}]}],
 ['o canal continua ativo',{count:1,data:[{id:'b1',visible_catalog:true}]}],
 ['a referência é outra',{count:1,data:[{id:'b2',visible_catalog:false}]}],
 ['houve erro ao gravar',{error:{message:'recusado'}}]
]){
 test('A retirada não é anunciada se '+reason,async()=>{
  const f=withdrawal(reply);
  await assert.rejects(f.publish(),/Retirada não confirmada/);
  assert.equal(f.messages.length,0);
  assert.equal(f.writes.length,1);
  assert.equal(vm.runInNewContext('publicVerified',f.w),false);
 });
}
