'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync('index.html','utf8');
function part(first,next){
 const a=html.indexOf(first),b=html.indexOf(next,a);
 assert(a>=0&&b>a);return html.slice(a,b);
}
function setup(){
 const values=new Map([['meta','{"pendingOwnerV1":"A","dirty":true}'],['dirty','1']]);
 const callbacks=[],s={
  values,callbacks,cloudUser:{id:'A'},CLOUD_META:'meta',REL_DIRTY:'dirty',
  localStorage:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
  relPruneOrphanPendingOrdersV1741:()=>0,relOrderPendingSet:()=>new Set(),
  cloudLocalChangedMsV1739:()=>0,hasPendingProductEditsV19102:()=>false,renderCloudUI:()=>{},
  setTimeout:fn=>callbacks.push(fn),sendFailureV1:''
 };
 vm.createContext(s);
 vm.runInContext(part('function localOwnerV1(meta)','function cloudLogMsg(')+
  part('function finalizeCloudCleanV1739(','/* V1.9.104')+
  part('async function saveCloudStateSimple(','// V1.3.9 — sincronização'),s);
 return s;
}
test('a conta de uma edição fica protegida mesmo ao terminar a sincronização',()=>{
 const s=setup();
 assert.equal(s.finalizeCloudCleanV1739(1),true);
 assert.equal(s.cloudMeta().dirty,false);assert.equal(s.cloudMeta().pendingOwnerV1,undefined);
 assert.equal(s.cloudMeta().localOwnerV1,'A');
 s.cloudUser={id:'B'};
 assert.equal(s.localAccountMismatchV1(),true);
 assert.throws(()=>s.requireLocalAccountV1(s.cloudUser),/conta/);
 s.cloudUser={id:'A'};assert.equal(s.localAccountMismatchV1(),false);
});
test('uma confirmação tardia não limpa a fila quando a sessão muda',()=>{
 const s=setup();s.relOrderPendingSet=()=>new Set(['id:AE-002']);
 assert.equal(s.finalizeCloudCleanV1739(1),false);
 s.cloudUser={id:'B'};s.relOrderPendingSet=()=>new Set();
 for(const cb of s.callbacks.slice())assert.equal(cb(),false);
 assert.equal(s.values.get('dirty'),'1');assert.equal(s.cloudMeta().pendingOwnerV1,'A');
 assert.equal(s.finalizeCloudCleanV1739(2),false);
});
test('troca durante a leitura da revisão interrompe o envio da Caixa antes da escrita',async()=>{
 const s=setup(),writes=[];
 s.cloudStateQuery=()=>{writes.push(1);throw Error('Escrita inesperada')};
 s.fetchCloudRowAuthoritative=async()=>{s.cloudUser={id:'B'};return {revision:4,data:{}}};
 await assert.rejects(s.saveCloudStateSimple(s.cloudUser,{cash:[{value:3.5}]}),/conta/);
 assert.equal(writes.length,0);assert.equal(s.cloudMeta().pendingOwnerV1,'A');
});
test('o envio com a conta errada é recusado antes de consultar as tabelas mesmo se for forçado',async()=>{
 const s=setup();let reads=0;
 s.fetchCloudRowAuthoritative=async()=>{reads++;return null};
 await assert.rejects(s.saveCloudStateSimple({id:'B'},{cash:[]},{force:true}),/conta/);
 assert.equal(reads,0);assert.equal(s.cloudMeta().dirty,true);
});
