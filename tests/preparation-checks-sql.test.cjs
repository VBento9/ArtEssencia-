'use strict';
// Base PostgreSQL em memória, sem URL, acesso de rede ou dados da aplicação.
const {PGlite}=require('@electric-sql/pglite');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const migration=fs.readFileSync(path.join(__dirname,'../supabase/sql/preparation_checks_v1.sql'),'utf8');
const uuid=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const first=uuid(101),second=uuid(102),one='a'.repeat(64),two='b'.repeat(64);
const expected={items:[{code:'VL',qty:3}],status:'Pronta',delivery:'2090-10-25',deliveryTime:'16:00',
 box:'Caixa',boxes:1,catalogExtrasV1:{items:[{name:'Saco',qty:1}]},notes:'Exemplo privado',
 thematicBoxes:[],promoCustomBenefit:{label:'Oferta'},technicalSnapshotV1757:{items:[]}};
const req=(n,fields=expected)=>({rid:uuid(n),id:'AE-'+n,expected:fields});
const ok=(n,revision=0,checked=[],state='ok')=>({rid:uuid(n),state,revision,checked});
const stale=n=>({rid:uuid(n),state:'stale'});
let db;
const query=async(sql,params=[])=>(await db.query(sql,params)).rows;
const rpc=async(orders,change=null,user=first)=>{
 const [row]=await query('select public.artessencia_preparation_v1($1::uuid,$2::jsonb,$3::jsonb) as result',
  [user,JSON.stringify(orders),change===null?null:JSON.stringify(change)]);
 return row.result;
};
async function as(user=first,role='authenticated'){
 await db.exec('reset role');
 await query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);
 await db.exec('set role '+role);
}
async function seed(n,changes={},owner=first,status='Pronta',due=null){
 const data={...expected,id:'AE-'+n,client:'Nome fictício excluído',paid:0,...changes};
 await query('insert into public.artessencia_v1_orders(id,user_id,data,status,due_at) values ($1,$2,$3::jsonb,$4,$5)',
  [uuid(n),owner,JSON.stringify(data),status,due]);
}
before(async()=>{
 db=new PGlite();
 await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
  $$;
  grant usage on schema auth to authenticated,anon;
  create table public.artessencia_v1_orders (
   id uuid primary key,user_id uuid not null,data jsonb,status text,due_at timestamptz,updated_at timestamptz default now()
  );
  alter table public.artessencia_v1_orders enable row level security;
  create policy only_mine on public.artessencia_v1_orders to authenticated using(user_id=auth.uid());
  grant select,update on public.artessencia_v1_orders to authenticated;
  set time zone 'Pacific/Auckland';
 `);
 await db.exec('begin;\n'+migration+'\ncommit;');
 for(let n=1;n<=7;n++)await seed(n);
 await seed(8,{id:'AE-1'},second);
 await seed(9,{source:'online_store',delivery:null,status:null},first,'Confirmada','2090-10-25T23:59:00Z');
 await seed(10,{source:'online_store',delivery:'2090-10-25'},first,'Pronta','2090-11-24T16:00:00Z');
 await seed(11);await seed(12,{id:'AE-11'});
 for(const [i,changes] of [{status:'Entregue'},{status:'Cancelado'},{status:'Pedido'},{voidedAt:'2090-10-24'},
  {deliveredAt:'2090-10-25'},{source:'direct_sale'},{promoReconciliationPending:{newOrder:true}}].entries())await seed(13+i,changes);
 for(const [i,status] of ['Confirmada','Confirmado','Em produção','Produção'].entries())await seed(20+i,{status},first,status);
 await seed(24,{items:[{code:'VL',qty:3,note:null}],promoReconciliationPending:{newOrder:false}});
 await seed(25,{notes:'Revista'});
 await seed(26,{_rid:uuid(27)});
 await as();
});
after(async()=>{if(db)await db.close()});
test('Leitura inicial, ordem da resposta e dados limitados aos vistos',async()=>{
 await as();
 assert.deepEqual(await rpc([req(26)]),[stale(26)]);
 assert.deepEqual(await rpc([req(3),req(99),req(1)]),[ok(3),stale(99),ok(1)]);
 const [r]=await query('select public.artessencia_preparation_v1($1::uuid,$2::jsonb) as answer',[first,JSON.stringify([req(2)])]);
 assert.deepEqual(r.answer,[ok(2)]);
 assert.deepEqual(await query('select revision from ae_preparation.order_checks_v1'),[]);
 const data=await rpc(Array.from({length:40},(_,i)=>req(800+i)));assert.equal(data.length,40);
});
test('Duas sessões não sobrescrevem os vistos. O stock e a encomenda não são regravados',async()=>{
 await as();
 const read=()=>query('select *,xmin::text as version from public.artessencia_v1_orders where id=$1',[uuid(1)]);
 const initial=await read();
 const write=(revision,checked)=>rpc([req(1)],{revision,checked});
 assert.deepEqual(await write(7,[one]),[ok(1,0,[],'conflict')]);
 assert.deepEqual(await write(0,[one]),[ok(1,1,[one])]);
 assert.deepEqual(await write(0,[two]),[ok(1,1,[one],'conflict')]);
 assert.deepEqual(await write(1,[two,one]),[ok(1,2,[two,one])]);
 assert.deepEqual(await write(1,[]),[ok(1,2,[two,one],'conflict')]);
 assert.deepEqual(await rpc([req(1)]),[ok(1,2,[two,one])]);
 assert.deepEqual(await write(2,[]),[ok(1,3)]);
 assert.deepEqual(await read(),initial);
 const [catalog]=await query("select proconfig,prosecdef from pg_proc where proname='artessencia_preparation_v1'");
 assert.equal(catalog.prosecdef,false);assert.deepEqual(catalog.proconfig,['search_path=""']);
});
test('Acesso negado a anónimos e a uma segunda conta, mesmo com número igual ou UUID conhecido',async()=>{
 await as();assert.deepEqual(await rpc([req(2)],{revision:0,checked:[one]}),[ok(2,1,[one])]);
 await assert.rejects(rpc([req(2)],null,null),/AUTH_REQUIRED/);
 await as(second);
 await assert.rejects(rpc([req(2)]),/AUTH_REQUIRED/);
 assert.deepEqual(await rpc([req(2)],{revision:1,checked:[two]},second),[stale(2)]);
 assert.deepEqual(await rpc([{...req(8),id:'AE-1'}],{revision:0,checked:[two]},second),[ok(8,1,[two])]);
 assert.deepEqual(await query('select order_id from ae_preparation.order_checks_v1'),[{order_id:uuid(8)}]);
 assert.deepEqual(await query('update ae_preparation.order_checks_v1 set revision=8 where order_id=$1 returning revision',[uuid(2)]),[]);
 await assert.rejects(query("insert into ae_preparation.order_checks_v1(user_id,order_id,checked,revision) values($1,$2,'{}',1)",[second,uuid(2)]),/row-level security/);
 await assert.rejects(query('delete from ae_preparation.order_checks_v1'),/permission denied/);
 await assert.rejects(query('update ae_preparation.order_checks_v1 set user_id=$1',[first]),/permission denied/);
 await as(null);
 await assert.rejects(rpc([req(2)]),/AUTH_REQUIRED/);
 await as(first,'anon');
 await assert.rejects(rpc([req(2)]),/permission denied/);
 await assert.rejects(query('select checked from ae_preparation.order_checks_v1'),/permission denied/);
 await as();assert.deepEqual(await rpc([req(2)]),[ok(2,1,[one])]);
});
test('A encomenda canónica prevalece. Campos de pagamento e cliente ficam de fora',async()=>{
 await as();
 for(const k of Object.keys(expected)){
  const fields={...expected};delete fields[k];
  assert.deepEqual(await rpc([req(3,fields)],{revision:0,checked:[one]}),[stale(3)],k);
 }
 assert.deepEqual(await rpc([req(3)]),[ok(3)]);
 assert.deepEqual(await rpc([req(4)],{revision:0,checked:[one]}),[ok(4,1,[one])]);
 await query(`update public.artessencia_v1_orders set data=data||'{"paid":15,"client":"Outro exemplo"}' where id=$1`,[uuid(4)]);
 assert.deepEqual(await rpc([req(4)]),[ok(4,1,[one])]);
 await query(`update public.artessencia_v1_orders set data=data||'{"boxes":2}' where id=$1`,[uuid(4)]);
 assert.deepEqual(await rpc([req(4)],{revision:1,checked:[]}),[stale(4)]);
 assert.deepEqual(await rpc([req(4,{...expected,boxes:2})]),[ok(4,1,[one])]);
 assert.deepEqual(await rpc([req(25)]),[stale(25)]);
});
test('Estados ativos, data UTC quando falta a entrega online e valores nulos internos',async()=>{
 await as();
 const rows=['Confirmada','Confirmado','Em produção','Produção'].map((status,i)=>req(20+i,{...expected,status}));
 assert.deepEqual(await rpc(rows),rows.map((r,i)=>ok(20+i)));
 assert.deepEqual(await rpc([req(9,{...expected,status:'Confirmada'}),req(10),req(24)]),[ok(9),ok(10),ok(24)]);
});
test('A normalização de encomendas antigas e os custos calculados no dispositivo não impedem a retoma',async()=>{
 await as();
 const enriched={...expected,items:[{...expected.items[0],cost:2.4,costSnapshotAt:'2090-10-24',costSnapshotSource:'online_order'}]};
 assert.deepEqual(await rpc([req(21,{...expected,status:'Confirmada'})]),[ok(21)]);
 assert.deepEqual(await rpc([req(10,enriched)],{revision:0,checked:[one]}),[ok(10,1,[one])]);
 assert.deepEqual(await rpc([req(10)]),[ok(10,1,[one])]);
 for(const change of [{qty:1},{code:'OUTRA'},{fragrance:'Outra'}]){
  const changed={...enriched,items:[{...enriched.items[0],...change}]};
  assert.deepEqual(await rpc([req(10,changed)],{revision:1,checked:[]}),[stale(10)]);
 }
 assert.deepEqual(await rpc([req(10)]),[ok(10,1,[one])]);
});
test('Duplicados, referências trocadas, entregas, anulações e vendas diretas não expõem vistos',async()=>{
 await as();
 assert.deepEqual(await rpc([req(5),req(5)]),[stale(5),stale(5)]);
 assert.deepEqual(await rpc([req(5),{...req(6),id:'AE-5'}]),[stale(5),stale(6)]);
 assert.deepEqual(await rpc([{...req(5),id:'AE-6'}]),[stale(5)]);
 for(const n of [11,12,13,14,15,16,17,18,19]){
  const fields=n===13?{status:'Entregue'}:n===14?{status:'Cancelado'}:n===15?{status:'Pedido'}:{};
  const item={...req(n,{...expected,...fields}),id:n===12?'AE-11':'AE-'+n};
  assert.deepEqual(await rpc([item],{revision:0,checked:[one]}),[stale(n)]);
 }
});
test('Objetos inesperados, tokens inválidos, repetidos ou em excesso e lotes excessivos são recusados',async()=>{
 await as();
 for(const orders of [null,{},[],Array(41).fill(req(6)),[null],[{}],[{...req(6),rid:'x'}],[{...req(6),id:6}],
  [{...req(6),id:' '}],[{...req(6),user_id:first}],[req(6,null)],[req(6,{...expected,phone:'123'})],[req(6,{...expected,notes:null})]])
  await assert.rejects(rpc(orders),/INVALID_ORDERS/);
 const tokens=Array.from({length:501},(_,n)=>n.toString(16).padStart(64,'0'));
 const write=(checked,revision=0)=>rpc([req(6)],{checked,revision});
 for(const change of [[],{},true,{checked:[]},{revision:0},{revision:0,checked:[],data:{}},{revision:0,checked:{}}])
  await assert.rejects(rpc([req(6)],change),/INVALID_CHANGE/);
 for(const list of [[one,one],['a'],['G'.repeat(64)],['C'.repeat(64)],['0'.repeat(65)],[{}],[null],[1],tokens])
  await assert.rejects(write(list),/INVALID_CHANGE/);
 for(const revision of [-1,0.5,'1',null,2147483647])await assert.rejects(write([],revision),/INVALID_CHANGE/);
 await assert.rejects(rpc([req(5),req(6)],{revision:0,checked:[]}),/INVALID_CHANGE/);
 assert.deepEqual(await rpc([req(6)]),[ok(6)]);
 tokens.pop();assert.deepEqual(await write(tokens),[ok(6,1,tokens)]);
 await assert.rejects(query("update ae_preparation.order_checks_v1 set checked=array['abc'] where order_id=$1",[uuid(6)]),/check constraint/);
});
test('A eliminação da encomenda remove os vistos e não cria campos de dados pessoais',async()=>{
 await as();
 assert.deepEqual(await rpc([req(7)],{revision:0,checked:[one]}),[ok(7,1,[one])]);
 await db.exec('reset role');
 const cols=await query("select column_name from information_schema.columns where table_schema='ae_preparation' and table_name='order_checks_v1' order by ordinal_position");
 assert.deepEqual(cols.map(c=>c.column_name),['user_id','order_id','checked','revision','updated_at']);
 await query('delete from public.artessencia_v1_orders where id=$1',[uuid(7)]);
 assert.deepEqual(await query('select * from ae_preparation.order_checks_v1 where order_id=$1',[uuid(7)]),[]);
 await as();assert.deepEqual(await rpc([req(7)]),[stale(7)]);
});
