'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../catalog-navigation-admin-v1.js'),'utf8');
const start=source.indexOf(' const read=value=>{',source.indexOf('function initGiftIdeas()'));
const end=source.indexOf(' function say(message,state=',start);
assert.ok(start>0&&end>start);
const helpers=vm.runInNewContext(source.slice(start,end)+'\n({draftGroups,groupRecords,records})');
const previous=[
 {label:'Dia da Mãe',code:'A',enabled:true},
 {label:'Natal',code:'A',enabled:true},
 {label:'dia DA  mãe ',code:'B',enabled:true},
 {label:'Dia da Mãe',code:'C',enabled:false},
 {label:'Dia da Mãe',code:'A',enabled:true}
];
test('o editor mantém a ordem das ocasiões e dos produtos, sem reativar os ocultos',()=>{
 const groups=structuredClone(helpers.groupRecords(previous));
 assert.deepEqual(groups,[
  {label:'Dia da Mãe',codes:['A','B'],enabled:true},
  {label:'Natal',codes:['A'],enabled:true},
  {label:'Dia da Mãe',codes:['C'],enabled:false}
 ]);
 assert.deepEqual(structuredClone(helpers.records(groups)),[previous[0],{...previous[2],label:'Dia da Mãe'},previous[1],previous[3]]);
 assert.deepEqual(structuredClone(helpers.groupRecords(helpers.records(groups))),groups);
});
test('preserva rascunhos antigos e opções novas por completar no mesmo separador',()=>{
 const old=helpers.draftGroups({base:null,rows:previous});
 assert.deepEqual(old,helpers.groupRecords(previous));
 const groups=[{label:'Dia da Mãe',codes:['A',''],enabled:true}];
 assert.deepEqual(helpers.draftGroups({base:null,groups}),groups);
 assert.equal(helpers.draftGroups({groups:[{label:'Inválida'}]}),null);
 assert.deepEqual(structuredClone(helpers.records([])),[]);
});
function publicReader(fetch,cloudCfg=()=>({url:'https://isolado.invalid/',key:'public-key'})){
 const from=source.indexOf(' async function giftPublicContent()');
 const until=source.indexOf(' async function snapshot()',from);
 assert.ok(from>=0&&until>from);
 return vm.runInNewContext(source.slice(from,until)+'\ngiftPublicContent',{fetch,cloudCfg,AbortController,setTimeout,clearTimeout});
}
test('a confirmação pública dos destaques não leva cookies ou credenciais da sessão do gestor',async()=>{
 const data={homepage:{catalogGiftIdeasV1:previous}};
 let calls=0;
 const read=publicReader(async (url,options)=>{
  calls++;
  assert.equal(url,'https://isolado.invalid/rest/v1/rpc/store_public_content_v3');
  assert.equal(options.credentials,'omit');
  assert.equal(options.cache,'no-store');
  assert.equal(options.method,'POST');
  assert.equal(options.body,'{}');
  assert.deepEqual({...options.headers},{apikey:'public-key','Content-Type':'application/json'});
  return {ok:true,json:async()=>data};
 });
 assert.equal(await read(),data);
 assert.equal(calls,1);
});
test('recusa confirmar a sincronização por uma resposta de erro ou sem serviço configurado',async()=>{
 let calls=0;
 const fail=async()=>{calls++;return {ok:false,status:403,json:async()=>({homepage:{catalogGiftIdeasV1:previous}})}};
 await assert.rejects(publicReader(fail)(),/consultar os destaques públicos/);
 await assert.rejects(publicReader(fail,()=>({}))(),/Falta a ligação/);
 assert.equal(calls,1);
});
