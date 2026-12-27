'use strict';
// Executar com node --test tests/catalog-ready-fragrances.cjs. Só PostgreSQL em memória.
const {PGlite}=require('@electric-sql/pglite');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const sql=fs.readFileSync(path.join(__dirname,'../supabase/sql/catalog_ready_fragrances_v1.sql'),'utf8');
const fn='ae_promo_private.catalog_ready_fragrances_v1';
const a={id:'a',name:'Aroma A'},b={id:'b',name:'Aroma B'};
const group=(ref,qty)=>({...ref,qty,unit:'ml',quantityPerUnit:5});
const row=(code,qty)=>({code,qty});
const lot=(id,groups,mode='consume',code='VEL')=>{
 const total=groups.reduce((n,x)=>n+x.qty,0);
 return {kind:'ready_stock',id,mode,products:[row(code,total)],total,
  fragranceSelectionV1:groups,fragranceLibraryPolicyV1:mode==='already'?'already_accounted':'consume_on_production'};
};
const move=(mode,qty,code='VEL')=>({kind:'ready_stock',mode,id:'move-'+mode,products:[row(code,qty)]});
const sale=(qty,groups,extra={})=>({source:'direct_sale',status:'Entregue',items:[
 {...row('VEL',qty),readyStockTracked:true,fragranceSelectionV1:groups}
],...extra});
const shop=(qty,signature='0/0/0',id='L')=>({id,consignment:true,items:[{...row('VEL',qty),signature}]});
const state=(productionRuns,readyShopsV1=[],manualFragranceLibraryV1=[a,b])=>({
 productionRuns,settings:{readyShopsV1,manualFragranceLibraryV1}
});
const mixed=lot('X',[group(a,2),group(b,1)]);
const onlyA={VEL:[a]},onlyB={VEL:[b]},both={VEL:[a,b]};
let db;
async function project(input,orders=[]){
 const result=await db.query('select '+fn+'($1::jsonb,$2::jsonb) as ready',
  [JSON.stringify(input),JSON.stringify(orders)]);
 return result.rows[0].ready;
}
before(async()=>{
 db=new PGlite();
 await db.exec('create schema ae_promo_private;create role anon;create role authenticated;');
 await db.exec(sql);
});
after(async()=>{if(db)await db.close()});

test('Só leitura, pesquisa de objetos limitada e sem acesso direto dos clientes',async()=>{
 const signature=fn+'(jsonb,jsonb)';
 const {rows}=await db.query(`select proconfig,provolatile,prosecdef,
  has_function_privilege('anon',oid,'execute') as anon_ok,
  has_function_privilege('authenticated',oid,'execute') as auth_ok
  from pg_proc where oid=$1::regprocedure`,[signature]);
 assert.deepEqual(rows,[{proconfig:['search_path=""'],provolatile:'s',prosecdef:false,anon_ok:false,auth_ok:false}]);
 await db.exec('begin read only');
 try{assert.deepEqual(await project(state([mixed])),both)}
 finally{await db.exec('rollback')}
});

test('Lotes dos dois modos, nomes atuais por ID e resposta sem saldos ou dados internos',async()=>{
 const input=state([mixed,lot('Y',[group(b,7)],'already','LATA')],[],[
  {...a,movements:[{delta:0}],supplier:'Interno',catalogMinimumUnitsV1:30000},
  {...b,originalName:'Interno'}
 ]);
 assert.deepEqual(await project(input),{VEL:[a,b],LATA:[b]});
 delete input.settings.readyShopsV1;
 assert.deepEqual(await project(input),{VEL:[a,b],LATA:[b]});
 assert.deepEqual(await project(state([],[],[a,b])),{});
});

test('Vendas diretas, anulações sem reposição, devoluções e produtos não controlados',async()=>{
 const input=state([mixed]);
 assert.deepEqual(await project(input,[sale(1,[group(b,1)])]),onlyA);
 assert.deepEqual(await project(input,[sale(2,[group(a,2)])]),onlyB);
 const sold=sale(3,[group(a,2),group(b,1)]);
 assert.deepEqual(await project(input,[sold]),{});
 const returned={...sold,status:'Cancelado',voidedAt:'2090-10-25T18:00:00Z'};
 assert.deepEqual(await project(input,[returned]),{});
 assert.deepEqual(await project(input,[{...returned,readyRestocked:true}]),both);
 assert.deepEqual(await project(input,[{...sold,readyRestocked:true}]),{});
 assert.deepEqual(await project(input,[sale(1,[],{items:[{...row('VEL',1),readyStockTracked:false}]})]),both);
});

test('Sem FIFO, toda a saída incerta reduz o mínimo demonstrável de cada aroma',async()=>{
 const input=state([mixed]);
 const ambiguous=sale(1);
 ambiguous.items[0].readyCostLotsV20261202=[{runId:'X',qty:1}];
 ambiguous.items[0].fragrance='Aroma A';
 assert.deepEqual(await project(input,[ambiguous]),onlyA);
 assert.deepEqual(await project(input,[ambiguous,sale(1)]),{});
 assert.deepEqual(await project(input,[sale(1,[group(a,2)])]),onlyA);
 assert.deepEqual(await project(input,[sale(1,[group({...a,name:'Outro aroma'},1)])]),onlyA);
 assert.deepEqual(await project(input,[sale(1,[group({...a,id:'sem-registo'},1)])]),onlyA);
 assert.deepEqual(await project(input,[sale(1,[{id:a.id,qty:1}])]),onlyA);
 assert.deepEqual(await project(input,[sale(2,[group(a,1),group(a,1)])]),{});
 assert.deepEqual(await project(input,[sale(2,[group(b,2)])]),{});
 assert.deepEqual(await project(input,[sale(1,[group(a,1)]),sale(1)]),{});
});

test('Perdas e quebras diminuem todos os mínimos. Correções positivas não inventam aromas',async()=>{
 for(const kind of ['damage','loss','correct_down']){
  assert.deepEqual(await project(state([mixed,move(kind,1)])),onlyA);
  assert.deepEqual(await project(state([mixed,move(kind,2)])),{});
 }
 const up={...move('correct_up',4),fragranceSelectionV1:[group(b,4)]};
 assert.deepEqual(await project(state([up])),{});
 assert.deepEqual(await project(state([mixed,move('loss',2),up])),{});
});

test('Lojas, consignações, limites por local e necessidade de reconferência',async()=>{
 assert.deepEqual(await project(state([mixed],[shop(1)])),onlyA);
 assert.deepEqual(await project(state([mixed],[{...shop(1),consignment:false},shop(1,'0/0/0','M')])),{});
 assert.deepEqual(await project(state([mixed],[shop(1),shop(1)])),{});
 assert.deepEqual(await project(state([mixed],[shop(1,'0/-1/0')])),{});
 assert.deepEqual(await project(state([mixed],[shop(4)])),{});
 const more=lot('Y',[group(a,2)],'already');
 assert.deepEqual(await project(state([mixed,more],[shop(1)]),[sale(1)]),{});
 assert.deepEqual(await project(state([mixed,more],[shop(1,'1/0/0')]),[sale(1)]),onlyA);
 assert.deepEqual(await project(state([mixed,more,move('loss',1)],[shop(1,'0/-1/1')]),
  [sale(1,undefined,{voidedAt:'2090-10-25T18:00:00Z'})]),onlyA);
});

test('Compromissos possíveis não são promovidos como peças livres',async()=>{
 const input=state([mixed]);
 for(const status of ['Pedido','Confirmada','Confirmado','Em produção','Produção','Pronta']){
  const o={status,items:[row('VEL',1)],source:'catalog'};
  assert.deepEqual(await project(input,[o]),onlyA);
  assert.deepEqual(await project(input,[o,sale(1)]),{});
  assert.deepEqual(await project(input,[{...o,items:[row('OUTRA',1)]}]),both);
 }
 for(const status of ['Cancelado','Entregue']){
  assert.deepEqual(await project(input,[{status,items:[row('VEL',3)]}]),both);
 }
});

test('Sem associação pelo nome, por um único aroma possível ou por lotes duvidosos',async()=>{
 assert.deepEqual(await project(state([mixed],[],[{...a,archived:true},b])),onlyB);
 assert.deepEqual(await project(state([mixed],[],[{...a,name:'Outro aroma'},b])),onlyB);
 assert.deepEqual(await project(state([mixed],[],[a,{...b,id:a.id},b])),onlyB);
 assert.deepEqual(await project(state([mixed],[],[{...a,id:'outro'}])),{});
 assert.deepEqual(await project(state([mixed,mixed])),{});
 for(const invalid of [
  {id:''},{archived:true},{total:2},{fragranceLibraryPolicyV1:'outra'},
  {products:[row('VEL',1),row('OUTRA',2)]},
  {fragranceSelectionV1:[group(a,1)]},{fragranceSelectionV1:[group(a,1),group(a,2)]},
  {fragranceSelectionV1:[group(b,2),group(a,'1')]},{fragranceSelectionV1:null}
 ])assert.deepEqual(await project(state([{...mixed,...invalid}])),{});
});

test('Dados incompletos, saída inválida ou unidade desconhecida falham de forma conservadora',async()=>{
 for(const input of [null,{},state(null),state([null]),state([mixed],{},[a]),state([mixed],[],null),
   state([mixed,{kind:'ready_stock'}]),state([mixed],[{}]),state([mixed,move('other',1)])]){
  assert.deepEqual(await project(input),{});
 }
 for(const orders of [null,{},[null],[{source:'direct_sale'}],[{status:'Pedido'}],
   [sale('2')],[sale(-1)],[sale(0)],[sale(1e40)],[sale({})],[sale(1,[],{items:[{readyStockTracked:true,qty:1}]})]]){
  assert.deepEqual(await project(state([mixed]),orders),{});
 }
 assert.deepEqual(await project(state([mixed,move('loss','2'),lot('Y',[group(a,1)],'already','LATA')])),{LATA:[a]});
});
