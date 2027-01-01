'use strict';
// PostgreSQL em memória. Todos os intervenientes e registos são fictícios.
const {PGlite}=require('@electric-sql/pglite');
const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const uuid=n=>'74000000-0000-4000-8000-'+String(n).padStart(12,'0');
const first=uuid(101),second=uuid(102);
const product={name:'Peça de ensaio',code:'V-TEST',price:5.25,category:'Exemplos'};
const orderData={client:'Cliente de ensaio',contact:'900000000',email:'teste@example.invalid',
 items:[{code:product.code,name:product.name,qty:'2'}],personalization:'Bege',desiredDate:'2099-12-29',
 notes:'Exemplo',nextAction:'Confirmar por telefone',followUp:'2099-10-12',status:'ready'};
let db,today,prepare;
async function query(sql,params=[]){return (await db.query(sql,params)).rows}
async function as(user=first,role='authenticated'){
 await db.exec('reset role');
 await query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);
 await db.exec('set role '+role);
}
const one=async(sql,params)=>(await query('select (select '+sql+') as v',params))[0].v;
const save=(n,revision=0,data=orderData,account=first)=>one(
 'public.artessencia_save_request_v1($1,$2,$3,$4)',[account,uuid(n),revision,JSON.stringify(data)]);
const readRequest=async n=>(await query('select id,revision,data,updated_at from public.artessencia_pending_requests_v1 where id=$1',[uuid(n)]))[0];
const document=(n,kind='order',data=orderData)=>prepare(data,kind,(kind==='order'?'AS':'ORC')+'-2099-'+String(n).padStart(4,'0'));
const convert=(n,revision=1,kind='order',doc=document(n,kind),account=first)=>one(
 'public.artessencia_convert_request_v1($1,$2,$3,$4,$5)',[account,uuid(n),revision,kind,JSON.stringify(doc)]);
const reserve=(n,revision,token,doc,account=first)=>one(
 'public.artessencia_reserve_request_v1($1,$2,$3,$4,$5)',[account,uuid(n),revision,token,JSON.stringify(doc)]);
const counts=async()=>Promise.all(['clients','quotes','orders'].map(t=>one('count(*)::int from public.artessencia_v1_'+t)));
const state=()=>one('data from public.artessencia_v1_state where user_id=$1',[first]);
async function seedClient(n,data={},owner=first){
 const c={id:'CLI-'+n,_rid:uuid(n),phone:'+351 900 000 000',email:orderData.email,name:orderData.client,notes:'Conservar',...data};
 await db.exec('reset role');
 await query('insert into public.artessencia_v1_clients(id,user_id,name,phone,email,data) values ($1,$2,$3,$4,$5,$6)',
 [c._rid,owner,c.name,c.phone,c.email,c]);
 await as();
 return c;
}
before(async()=>{
 db=new PGlite();
 await db.exec("create role anon;create role authenticated;create schema auth;"+
  "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;"+
  "grant usage on schema auth to authenticated,anon;set time zone 'Pacific/Auckland';"+
  'create table artessencia_v1_clients(id uuid primary key,user_id uuid,name text,phone text,email text,notes text,data jsonb);'+
  'create table artessencia_v1_products(id uuid primary key,user_id uuid,data jsonb);'+
  'create table artessencia_v1_state(user_id uuid primary key,data jsonb,revision int default 1,updated_at timestamptz);'+
  'create table artessencia_v1_orders(id uuid primary key,user_id uuid,client_id uuid,status text,order_date date,due_at timestamptz,subtotal numeric,total numeric,notes text,data jsonb,created_at timestamptz,updated_at timestamptz);'+
  'create table artessencia_v1_quotes(id uuid primary key,user_id uuid,client_id uuid,status text,quote_date date,valid_until date,subtotal numeric,total numeric,notes text,data jsonb,updated_at timestamptz);'+
  'grant select on all tables in schema public to authenticated;');
 today=await one("to_char(now() at time zone 'Europe/Lisbon','YYYY-MM-DD')");
 const context={window:{},db:{products:[product]},productionLisbonTodayV1:()=>today,
  validEventDateV1284:()=>true,validCustomerPhone:()=>true,validCustomerEmail:()=>true,
  productUsableV1803:p=>!p.archivedV1803,productCostSnapshotV134:()=>({cost:2,costSnapshotAt:today,costBreakdownSnapshotV1769:{total:2}})};
 vm.runInNewContext(read('pending-conversion-v1.js'),context);
 prepare=context.window.aePendingConversionV1.document;
 // Percurso existente de reserva, com disponibilidade simulada para uma única referência.
 const ready=read('supabase/sql/ready_reservations_v1.sql');
 await db.exec("create function public.artessencia_ready_options_v1() returns jsonb language sql as $$select '[{\"code\":\"V-TEST\",\"name\":\"\",\"id\":\"\",\"free\":4}]'::jsonb$$;");
 for(const [name,tag] of [['ready_order_result','result'],['ready_action','action'],['reserve_ready','reserve']]){
  const start=ready.indexOf('create function public.artessencia_'+name+'_v1('),end='$'+tag+'$;';
  assert.ok(start>=0&&ready.indexOf(end,start)>start);
  await db.exec(ready.slice(start,ready.indexOf(end,start)+end.length));
 }
 await db.exec('begin;\n'+read('sql/pending_requests_v1.sql')+'\ncommit;');
 await query('insert into artessencia_v1_products values ($1,$2,$3),($4,$5,$6)',
   [uuid(201),first,product,uuid(202),second,{...product,price:8}]);
 await query('insert into artessencia_v1_state(user_id,data) values ($1,$2)',[first,{cash:[],stock:[{qty:10}],productionRuns:[],stockMoves:[]}]);
});
beforeEach(async()=>{
 await db.exec('reset role;truncate artessencia_pending_requests_v1, artessencia_v1_orders,artessencia_v1_quotes,artessencia_v1_clients;');
 await as();
});
after(async()=>{if(db)await db.close()});

test('Dados incompletos, seguimento, edição, arquivo, reabertura e histórico do servidor',async()=>{
 const original=await state();
 const r=await save(1,0,{client:'Exemplo',items:[{qty:''}],history:[{action:'intruso'}],target:{kind:'order'}});
 assert.deepEqual(Object.keys(r).sort(),['data','id','revision','updated_at']);
 assert.equal(r.data.status,'pending');assert.equal(r.revision,1);assert.equal(r.data.history.length,1);assert.ok(!r.data.target);
 await assert.rejects(save(1,0),/REQUEST_CONFLICT/);
 const revised=await save(1,1,{...r.data,notes:'Ensaio',followUp:'2099-12-14'});
 await assert.rejects(save(1,1,{notes:'Concorrente'}),/REQUEST_CONFLICT/);
 assert.equal((await readRequest(1)).data.notes,'Ensaio');
 await save(1,2,{...revised.data,status:'waiting'});
 await save(1,3,{...revised.data,status:'archived'});
 await assert.rejects(convert(1,4),/REQUEST_NOT_READY/);
 const res=await save(1,4,{...revised.data,status:'pending'});
 assert.deepEqual(res.data.history.map(h=>h.action),['created','edited','status','archived','restored']);
 assert.ok(res.data.history.every(h=>!h.snapshot.history&&!h.snapshot.target&&h.date));
 assert.equal(res.data.history[1].snapshot.followUp,'2099-12-14');
 assert.deepEqual(await counts(),[0,0,0]);assert.deepEqual(await state(),original);
});
test('Não é possível gravar o estado final nem adulterar linhas ou datas',async()=>{
 for(const data of [null,3,[],{items:3},{status:'converted'},{items:[{qty:-1}]},{items:[{qty:1.5}]},
  {items:[{qty:'0'}]},{items:[{qty:1,paid:10}]},{followUp:'2099-02-31'},{desiredDate:'amanhã'},{client:{}}]){
  await assert.rejects(save(1,0,data),/REQUEST_INVALID/);
 }
 assert.equal(await readRequest(1),undefined);
});
test('Cada conta só lê os seus pedidos. A gravação exige RPC e identidade coincidente',async()=>{
 await save(1);
 await assert.rejects(query('update artessencia_pending_requests_v1 set revision=10'),/permission denied/);
 await assert.rejects(query('delete from artessencia_pending_requests_v1'),/permission denied/);
 await assert.rejects(query('insert into artessencia_pending_requests_v1 default values'),/permission denied/);
 await as(second);
 assert.equal(await readRequest(1),undefined);
 await assert.rejects(save(1,1),/AUTH_REQUIRED/);
 await assert.rejects(convert(1),/AUTH_REQUIRED/);
 await assert.rejects(reserve(1,1,uuid(3),{}),/AUTH_REQUIRED/);
 await assert.rejects(convert(1,1,'order',document(1),second),/REQUEST_CONFLICT/);
 await save(1,0,{notes:'Outra conta'},second);
 assert.equal((await readRequest(1)).data.notes,'Outra conta');
 await as(null);await assert.rejects(save(1),/AUTH_REQUIRED/);
 await as(first,'anon');
 await assert.rejects(readRequest(1),/permission denied/);await assert.rejects(save(1),/permission denied/);
 await assert.rejects(convert(1),/permission denied/);await assert.rejects(reserve(1,1,uuid(3),{}),/permission denied/);
 await as();assert.equal((await readRequest(1)).data.client,orderData.client);
});
test('Revalida referência, preço, quantidades, contacto, data e estado antes da conversão',async()=>{
 await save(1);const original=await state();
 await assert.rejects(convert(1,2),/REQUEST_CONFLICT/);
 const doc=document(1);
 for(const change of [{paid:1},{paymentHistory:[{}]},{items:[]},{client:'Outro'},{notes:''},{email:'outra@example.invalid'},
  {contact:'900000002'},{status:'Pronta'},{delivery:today},{total:1},{discountTotal:1},{promoCode:'DESCONTO'}]){
  await assert.rejects(convert(1,1,'order',{...doc,...change}),/REQUEST_DOCUMENT_INVALID/);
 }
 for(const change of [{qty:1},{code:'outro'},{price:10},{name:'outro'},{fulfillment:'ready'},{type:'free'}]){
  await assert.rejects(convert(1,1,'order',{...doc,items:[{...doc.items[0],...change}]}),/REQUEST_(PRODUCT_CHANGED|DOCUMENT_INVALID)/);
 }
 assert.deepEqual(await counts(),[0,0,0]);assert.deepEqual(await state(),original);
 assert.equal((await readRequest(1)).revision,1);
});
test('Resposta perdida e segunda sessão não repetem a encomenda nem criam um orçamento',async()=>{
 const original=await state();await save(1);
 const firstTry=await convert(1);
 const {document:o,request:r,client}=firstTry;
 assert.equal(firstTry.reused,false);assert.equal(r.revision,2);
 assert.deepEqual(r.data.target,{kind:'order',id:o.id,rid:o._rid});
 assert.equal(o.status,'Pedido');assert.equal(o.clientId,client.id);assert.equal(o.paid,0);
 assert.equal(o.sourcePendingRequestId,uuid(1));assert.equal(o.items[0].cost,2);assert.equal(o.total,10.5);
 assert.equal(o.notes,'Personalização: Bege\nExemplo');assert.equal(r.data.history[1].snapshot.target.rid,o._rid);
 const retry=await convert(1,1,'order',document(2));
 assert.deepEqual(retry,{...firstTry,reused:true});
 await assert.rejects(convert(1,99),/REQUEST_CONFLICT/);
 await assert.rejects(save(1,2),/REQUEST_CONVERTED/);
 await assert.rejects(convert(1,1,'quote'),/REQUEST_CONVERTED/);
 await assert.rejects(reserve(1,1,uuid(3),{}),/REQUEST_CONVERTED/);
 assert.deepEqual(await counts(),[1,0,1]);assert.deepEqual(await state(),original);
 await save(2);await assert.rejects(convert(2,1,'order',document(1)),/REQUEST_REFERENCE_CONFLICT/);
 assert.equal((await readRequest(2)).revision,1);
});
test('Orçamento em rascunho, só email, sem pagamentos. Eliminar o orçamento não desbloqueia nova conversão',async()=>{
 const original=await state(),data={...orderData,contact:''};
 const c=await seedClient(45);await save(1,0,data);
 const doc=document(1,'quote',data);
 await assert.rejects(convert(1,1,'quote',{...doc,depositPaid:5}),/REQUEST_DOCUMENT_INVALID/);
 const result=await convert(1,1,'quote',doc);
 assert.deepEqual(result.client,c);assert.equal(result.document.status,'Rascunho');
 assert.equal(result.document.sourcePendingRequestId,uuid(1));assert.equal(result.document.orderId,null);
 assert.equal(result.document.depositPaid,0);assert.equal(result.document.paymentTerms,'50_50');
 assert.deepEqual(await counts(),[1,1,0]);assert.deepEqual(await state(),original);
 assert.equal((await convert(1,1,'quote',doc)).reused,true);
 await db.exec('reset role;delete from artessencia_v1_quotes;');await as();
 await assert.rejects(convert(1,1,'quote',doc),/REQUEST_TARGET_MISSING/);
 await assert.rejects(convert(1),/REQUEST_CONVERTED/);
 assert.deepEqual(await counts(),[1,0,0]);
});
test('Não altera fichas existentes nem associa automaticamente contactos ambíguos',async()=>{
 await seedClient(40,{},second);const c=await seedClient(41);
 await save(1);assert.deepEqual((await convert(1)).client,c);
 await save(2,0,{...orderData,client:'Nome diferente'});
 await assert.rejects(convert(2,1,'order',{...document(2),client:'Nome diferente'}),/REQUEST_CLIENT_AMBIGUOUS/);
 await seedClient(42);await save(3);await assert.rejects(convert(3),/REQUEST_CLIENT_AMBIGUOUS/);
 assert.deepEqual(await one('data from artessencia_v1_clients where id=$1',[uuid(41)]),c);
 assert.deepEqual(await counts(),[3,0,1]);
});
test('Falha ao inserir a encomenda reverte cliente e conversão, permitindo nova tentativa',async()=>{
 await save(1);await db.exec("reset role;alter table artessencia_v1_orders add constraint simulated_issue check(status <> 'Pedido')");
 try{
  await as();
  await assert.rejects(convert(1),/simulated_issue/);
  assert.deepEqual(await counts(),[0,0,0]);assert.equal((await readRequest(1)).revision,1);
 }finally{await db.exec('reset role;alter table artessencia_v1_orders drop constraint simulated_issue');await as()}
 assert.equal((await convert(1)).reused,false);
});
test('Reserva expressa com o percurso existente, divisão por produto e repetição do mesmo token',async()=>{
 const original=await state(),c=await seedClient(41),token=uuid(310);
 await save(1);
 const piece={...product,qty:1,fulfillment:'ready',fragranceSelectionV1:[]};
 const doc={id:'AS-2099-0010',client_id:c._rid,client:c.name,delivery:orderData.desiredDate,paid:0,payment:'MB Way',
  notes:'Personalização: Bege',items:[piece,piece]};
 for(const diff of [{delivery:today},{client:'Outro'},{items:[piece]},{items:[piece,{...piece,code:'outro'}]}])
  await assert.rejects(reserve(1,1,token,{...doc,...diff}),/REQUEST_DOCUMENT_INVALID/);
 await assert.rejects(reserve(1,1,token,{...doc,client_id:uuid(42)}),/REQUEST_CLIENT_AMBIGUOUS/);
 await assert.rejects(reserve(1,1,token,{...doc,items:[{...piece,price:1},piece]}),/READY_PRODUCT_CHANGED/);
 assert.equal((await readRequest(1)).revision,1);assert.deepEqual(await counts(),[1,0,0]);
 const result=await reserve(1,1,token,doc);
 assert.equal(result.order.readyTokenV1,token);assert.equal(result.order.status,'Pronta');assert.equal(result.reused,false);
 assert.deepEqual((await readRequest(1)).data.target,{kind:'reservation',rid:result.order._rid,id:doc.id});
 assert.deepEqual(await reserve(1,1,token,doc),{...result,reused:true});
 await assert.rejects(reserve(1,1,uuid(311),doc),/REQUEST_CONVERTED/);
 await assert.rejects(convert(1),/REQUEST_CONVERTED/);
 await save(2);await assert.rejects(reserve(2,1,token,doc),/REQUEST_REFERENCE_CONFLICT/);
 assert.equal((await readRequest(2)).revision,1);assert.deepEqual(await counts(),[1,0,1]);assert.deepEqual(await state(),original);
});
test('Uma resposta antiga não pode converter depois de arquivar e reabrir o pedido',async()=>{
 await save(1);await save(1,1,{...orderData,status:'archived'});await save(1,2,orderData);
 await assert.rejects(convert(1,1),/REQUEST_CONFLICT/);
 await assert.rejects(reserve(1,1,uuid(100),{}),/REQUEST_CONFLICT/);
 assert.deepEqual(await counts(),[0,0,0]);
 const result=await convert(1,3);
 assert.equal(result.request.revision,4);assert.equal(result.request.data.history.length,4);
 await assert.rejects(convert(1,1),/REQUEST_CONFLICT/);
 assert.equal((await convert(1,3)).reused,true);
});
test('Só a reserva confirmada com sinal altera a Caixa. Uma falha no último passo desfaz tudo',async()=>{
 const original=await state(),c=await seedClient(41),token=uuid(320);
 await save(1);
 const doc={id:'AS-2099-0015',client_id:c._rid,client:c.name,delivery:orderData.desiredDate,paid:3,payment:'MB Way',
  items:[{...product,qty:2,fulfillment:'ready',fragranceSelectionV1:[]}]};
 await db.exec("reset role;alter table artessencia_pending_requests_v1 add constraint simulated_issue check(revision=1)");
 try{
  await as();
  await assert.rejects(reserve(1,1,token,doc),/simulated_issue/);
  assert.deepEqual(await counts(),[1,0,0]);assert.equal((await readRequest(1)).revision,1);
  assert.deepEqual(await state(),original);
 }finally{await db.exec('reset role;alter table artessencia_pending_requests_v1 drop constraint simulated_issue');await as()}
 const confirmed=await reserve(1,1,token,doc);
 assert.equal(confirmed.order.paid,3);assert.equal(confirmed.order.paymentHistory.length,1);
 assert.equal((await reserve(1,1,token,doc)).reused,true);
 const next=await state();
 assert.equal(next.cash.length,original.cash.length+1);assert.equal(next.cash.at(-1).value,3);
 assert.deepEqual({...next,cash:original.cash},original);
});
