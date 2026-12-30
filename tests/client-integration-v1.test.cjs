'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
const start=html.indexOf('function normalizePhone(v){');
const end=html.indexOf('function upsertClientFromOrder(',start);
assert.ok(start>=0&&end>start,'Faltam as funções de identificação da aplicação.');
const code=new vm.Script(html.slice(start,end)+'\n'+source('client-links-v1.js'),{filename:'clientes-ensaio.js'});
const name='Inês Matos';
const a={id:'CLI-01',name,phone:'900000001',email:'um@example.invalid'};
const b={id:'CLI-02',name,phone:'900000002',email:'dois@example.invalid'};
function setup(orders,clients=[a,b]){
 let created=0;
 const db=structuredClone({clients,orders});
 const env=vm.createContext({db,window:{},todayISO:()=> '2026-12-29',
  isQuarantinedProductClient:()=>false,uid:prefix=>prefix+'-AUTO-'+(++created)});
 code.runInContext(env);
 function read(){
  const before=JSON.stringify(db);
  const out=env.window.aeClientLinksV1(db.clients,db.orders,env.clientHistoryIdV1);
  assert.equal(JSON.stringify(db),before,'Consultar o painel não pode alterar as fichas nem as encomendas.');
  const result={unlinked:Array.from(out.unlinked,item=>item.order.id)};
  for(const row of out.rows)result[row.client.id]=Array.from(row.orders,o=>o.id);
  return result;
 }
 return {db,read,init:env.ensureClientsFromOrders,original:env.clientHistoryIdV1};
}
test('Clientes · manter a referência explícita e reservar o homónimo sem ID após várias inicializações',()=>{
 const {db,init,read,original}=setup([
  {id:'E-1',client:'  INÊS    MATOS ',clientId:b.id},
  {id:'E-2',client:name},
  {id:'E-3',client:name,clientId:a.id},
  {id:'E-4',client:name,clientId:'CLI-INEXISTENTE'}
 ]);
 const expected={'CLI-01':['E-3'],'CLI-02':['E-1'],unlinked:['E-2','E-4']};
 assert.deepEqual(read(),expected);
 for(let i=0;i<4;i++){
  init();
  assert.equal(original(db.orders[0]),b.id);
  assert.equal(original(db.orders[1]),undefined);
  assert.deepEqual(read(),expected);
  // A ordem das fichas pode mudar a primeira correspondência do inicializador.
  db.clients.reverse();
 }
});
test('Clientes · contacto único funciona mesmo sem nome e um contacto incompatível não troca o titular',()=>{
 const {init,read}=setup([
  {id:'T-1',contact:'+351 900 000 002'},
  {id:'T-2',client:'',email:'  UM@EXAMPLE.INVALID '},
  {id:'T-3',client:name,contact:b.phone,clientId:a.id},
  {id:'T-4',client:name,email:b.email},
  {id:'T-5',client:name,contact:a.phone,email:b.email}
 ]);
 const expected={'CLI-01':['T-2'],'CLI-02':['T-1','T-4'],unlinked:['T-3','T-5']};
 assert.deepEqual(read(),expected);
 init();init();
 assert.deepEqual(read(),expected);
});
test('Clientes · telefone partilhado e nome isolado não constituem prova de identidade',()=>{
 const {db,init,read}=setup([
  {id:'P-1',client:name,contact:a.phone},
  {id:'P-2',client:name,contact:a.phone,clientId:b.id},
  {id:'P-3',client:'Nome isolado'}
 ],[a,{...b,phone:a.phone}]);
 init();init();
 assert.equal(db.clients.length,3);
 assert.deepEqual(read(),{'CLI-01':[],'CLI-02':['P-2'],'CLI-AUTO-1':[],unlinked:['P-1','P-3']});
});
test('Clientes · a cópia automática do email de outra ficha não elimina a necessidade de rever o contacto',()=>{
 const {db,init,read}=setup([
  {id:'C-1',client:name,contact:a.phone,email:b.email},
  {id:'C-2',client:name,contact:a.phone}
 ],[{...a,email:''},b]);
 assert.deepEqual(read().unlinked,['C-1']);
 init();init();
 assert.equal(db.clients[0].email,b.email);
 assert.deepEqual(read(),{'CLI-01':['C-2'],'CLI-02':[],unlinked:['C-1']});
});
test('Clientes · uma referência atribuída posteriormente prevalece sobre a associação automática anterior',()=>{
 const {db,init,read,original}=setup([{id:'M-1',client:name}]);
 init();
 assert.deepEqual(read().unlinked,['M-1']);
 db.orders[0].clientId=b.id;
 assert.equal(original(db.orders[0]),b.id);
 assert.deepEqual(read()['CLI-02'],['M-1']);
 init();init();
 assert.deepEqual(read(),{'CLI-01':[],'CLI-02':['M-1'],unlinked:[]});
});
test('Clientes · não recuperar identidade apagada nem identificar uma venda anónima na inicialização',()=>{
 const {init,read}=setup([
  {id:'V-1',client:name,clientId:a.id,clientDeleted:true,contact:a.phone},
  {id:'V-2',client:name,source:'direct_sale'},
  {id:'V-3',client:name,source:'direct_sale',clientId:b.id}
 ]);
 init();init();
 assert.deepEqual(read(),{'CLI-01':[],'CLI-02':['V-3'],unlinked:[]});
});
