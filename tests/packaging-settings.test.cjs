'use strict';
// Correr na raiz do Backoffice. A ficha e a gravação são inteiramente fictícias.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function savePackaging('),end=html.indexOf('function syncPackagingSelect(',start);
assert.ok(start>0&&end>start,'Falta o editor de embalagens');
const editor=new vm.Script(html.slice(start,end),{filename:'editor-de-embalagens.js'});
const name='Caixa de ensaio',original={name,capacity:4,cost:0.65};
function fixture({edit=false,write=true}={}){
 const db={packaging:edit?[{...original}]:[],stock:[{name,qty:12,unit:'un'}]};
 const values={packName:'  '+name+'  ',packCapacity:'5',packCost:'0.75'};
 const fields=Object.fromEntries(Object.entries(values).map(([id,value])=>[id,{value}]));
 const writes=[],messages=[];
 const notify=msg=>messages.push(msg);
 let refreshes=0;
 const c=vm.createContext({...fields,db,
  document:{getElementById:id=>fields[id]},operationWarning:notify,toast:notify,
  save(){writes.push(structuredClone(db.packaging));return write},
  syncPackagingSelect(){refreshes++}
 });
 editor.runInContext(c);
 const form=()=>Object.fromEntries(Object.entries(fields).map(([key,f])=>[key,f.value]));
 return {c,db,writes,messages,form,refreshes:()=>refreshes,submit:()=>c.savePackaging()};
}
function reject(fields){
 const s=fixture({edit:true});
 for(const [key,value] of Object.entries(fields))s.c[key].value=value;
 const initial=s.form(),before=structuredClone(s.db);
 s.submit();
 assert.equal(s.writes.length,0,'Uma entrada inválida não deve ser gravada');
 assert.deepEqual(s.db,before);
 assert.deepEqual(s.form(),initial);
 assert.ok(s.messages.length);
 assert.doesNotMatch(s.messages.join(' '),/embalagem guardada/i);
}
test('Embalagens · omitir o custo não substitui por zero o valor da caixa comprada',()=>{
 reject({packCost:''});
});
test('Embalagens · rejeitar capacidade fracionária sem a reduzir silenciosamente',()=>{
 reject({packCapacity:'5.9'});
});
test('Embalagens · conservar os campos e não anunciar sucesso quando a gravação falha',()=>{
 const s=fixture({edit:true,write:false}),initial=s.form();
 s.submit();
 assert.equal(s.writes.length,1);
 assert.doesNotMatch(s.messages.join(' '),/embalagem guardada/i);
 assert.deepEqual(s.form(),initial);
});
test('Embalagens · incluir uma referência com custo unitário sem alterar quantidades em Stock',()=>{
 const s=fixture(),before=structuredClone(s.db.stock);
 s.submit();
 assert.deepEqual(s.writes,[[{name,capacity:5,cost:0.75}]]);
 assert.deepEqual(structuredClone(s.db.packaging),s.writes[0]);
 assert.deepEqual(s.db.stock,before);
 assert.deepEqual(s.form(),{packName:'',packCapacity:'',packCost:''});
 assert.equal(s.refreshes(),1);
 assert.match(s.messages.join(' '),/embalagem guardada/i);
});
test('Embalagens · editar a capacidade e o custo sem duplicar referências',()=>{
 const s=fixture({edit:true});
 s.submit();
 assert.deepEqual(s.writes,[[{name,capacity:5,cost:0.75}]]);
 assert.deepEqual(structuredClone(s.db.packaging),s.writes[0]);
});
test('Embalagens · manter um custo zero quando indicado expressamente',()=>{
 const s=fixture();
 s.c.packCost.value='0';
 s.submit();
 assert.deepEqual(s.writes,[[{name,capacity:5,cost:0}]]);
});
test('Embalagens · manter a validação do nome, do custo negativo e da capacidade mínima',()=>{
 reject({packName:'   '});
 reject({packCost:'-0.01'});
 for(const value of ['','0','-1'])reject({packCapacity:value});
});
test('Embalagens · a vírgula e a precisão do custo de lote sobrevivem à reabertura',()=>{
 const s=fixture({edit:true});
 s.c.packCost.value='0,03026';
 s.submit();
 assert.equal(s.db.packaging[0].cost,0.03026);
 s.c.editPack(0);
 assert.equal(s.c.packCost.value,'0,03026');
 s.submit();
 assert.equal(s.db.packaging.length,1);
 assert.equal(s.db.packaging[0].cost,0.03026);
});
test('Embalagens · não interpretar expoentes, separadores trocados ou unidades impossíveis',()=>{
 for(const packCapacity of ['5,5','1e1','Infinity','9007199254740992'])reject({packCapacity});
 for(const packCost of ['  ','1,2.3','1e3','--1','1,','0x0','Infinity'])reject({packCost});
});
test('Embalagens · maiúsculas não alteram a ligação ao Stock nem à ficha original',()=>{
 const s=fixture({edit:true});
 s.db.packaging[0].reference='E-1';
 s.c.packName.value=name.toUpperCase();s.submit();
 assert.deepEqual(s.writes,[[{name,capacity:5,cost:0.75,reference:'E-1'}]]);
 assert.equal(s.db.packaging[0].name,s.db.stock[0].name);
 assert.equal(s.db.stock[0].qty,12);
});
test('Embalagens · uma referência ambígua não altera nenhuma das duas fichas',()=>{
 const s=fixture({edit:true});
 s.db.packaging.push({...original,name:name.toUpperCase()});
 const before=structuredClone(s.db);
 s.submit();
 assert.deepEqual(s.db,before);
 assert.equal(s.writes.length,0);
});
test('Embalagens · uma escrita recusada não deixa uma embalagem nova ou alterada em memória',()=>{
 for(const edit of [false,true]){
  const s=fixture({edit,write:false}),before=structuredClone(s.db);
  s.submit();
  assert.deepEqual(s.db,before);
  assert.equal(s.refreshes(),0);
 }
});
// Exercitar o save do Backoffice com um armazenamento descartável. Sem ligações.
const writeStart=html.indexOf("function save(scope='all'");
const writeEnd=html.indexOf('function saveFromCloud(',writeStart);
assert.ok(writeStart>0&&writeEnd>writeStart);
const saveReal=new vm.Script(html.slice(writeStart,writeEnd));
function withLocalStorage(fault){
 const s=fixture({edit:true});
 const state=new Map([['data',JSON.stringify(s.db)]]);
 const noop=()=>{};
 const historyCopyV1=()=>null;
 Object.assign(s.c,{
  KEY:'data',REL_DIRTY:'pending',CLOUD_META:'meta',cloudApplying:false,
  localSaveFailedV1926:false,historyCopyV1,stableStringify:JSON.stringify,
  planProductSaveV1:()=>s.db,relDetectChangedOrders:noop,renderAfterSaveV1800:noop,
  cloudMeta:()=>({}),setCloudMeta:noop,showLocalSaveRecoveryV1926:noop,scheduleCloudPushV1860:noop,
  localStorage:{
   getItem:key=>state.get(key)??null,
   setItem(key,value){if(key===fault)throw Error('Falha simulada de escrita');state.set(key,value)},
   removeItem:key=>state.delete(key)
  }
 });
 saveReal.runInContext(s.c);
 return {...s,local:()=>JSON.parse(state.get('data'))};
}
test('Embalagens · falha antes da gravação local conserva o custo anterior na aplicação e em disco',()=>{
 const s=withLocalStorage('data'),before=s.local(),fields=s.form();
 s.submit();
 assert.deepEqual(s.db,before);assert.deepEqual(s.local(),before);
 assert.equal(s.c.localSaveFailedV1926,true);
 assert.deepEqual(s.form(),fields);assert.equal(s.refreshes(),0);
 assert.doesNotMatch(s.messages.join(' '),/embalagem guardada/i);
});
test('Embalagens · se a marca de sincronização falhar, preservar a gravação local e avisar',()=>{
 const s=withLocalStorage('pending'),fields=s.form();
 s.submit();
 assert.equal(s.c.localSaveFailedV1926,true);
 assert.deepEqual(s.local().packaging,[{name,capacity:5,cost:0.75}]);
 assert.deepEqual(structuredClone(s.db),s.local());
 assert.deepEqual(s.form(),fields);
 assert.match(s.messages.join(' '),/sincroniza/i);
 assert.doesNotMatch(s.messages.join(' '),/embalagem guardada/i);
});
test('Embalagens · guardar no dispositivo preserva Stock e reabre com os valores confirmados',()=>{
 const s=withLocalStorage(null),before=s.local();
 s.submit();
 assert.deepEqual(s.local().packaging,[{name,capacity:5,cost:0.75}]);
 assert.deepEqual(s.local().stock,before.stock);
 assert.equal(s.c.localSaveFailedV1926,false);
 assert.equal(s.refreshes(),1);
 assert.match(s.messages.join(' '),/embalagem guardada/i);
});
