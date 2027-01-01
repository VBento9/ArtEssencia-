'use strict';
// Apenas PGlite em memória. Os pedidos de leitura e a RPC não saem deste processo.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {PGlite}=require('@electric-sql/pglite');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html').split(/\r?\n/);
function fn(name){
 const i=html.findIndex(l=>l.startsWith('function '+name+'(')||l.startsWith('async function '+name+'('));
 assert.ok(i>=0,name);
 const j=html[i].endsWith('}')?i:html.indexOf('}',i);
 assert.ok(j>=i,name);
 return html.slice(i,j+1).join('\n');
}
const code=new vm.Script([
 html.find(l=>l.startsWith('const CLOUD_OPERATIONAL_KEYS_V139=')),
 html.find(l=>l.startsWith('const PRODUCTION_PENDING_V1926=')),
 ...[
  'parseLocal','stableStringify','relClone','productionSessionV2','productionSessionMatchesV2',
  'operationalCloudSnapshotV139','operationalCloudRowSnapshotV1858','productionComparableV1926','verifyWaxProductionReceiptV1',
  'productionBlockedV1926','productionPendingV1926','productionPendingRpcV20261202',
  'consumeProduction','completeProductionAtomicV1926','resumeProductionV1926','productionSelectionV2',
  'productionLisbonTodayV1','validProductionActualDateV1','orderAlreadyProducedIds','productionReadyOnlyV1',
  'productionLineIgnoredV148','productionUnresolvedLinesV148','productionMissingRecipesV1757',
  'captureOrderTechnicalSnapshotV1757','productionOrderNeedsV12632','productionRecipeForOrderLineV1757',
  'productionProductForLineV130','productProductionTypeV130','orderSnapshotLineV1757','productManufacturedV130',
  'stockByName','materialUnitCost','catalogBagNeedsV1','catalogReservedBagsV1','catalogReplacesBoxV1',
  'orderPackagingStockNeedV1757','productionNeedsSnapshotV148','productionOtherCommitmentsV20261021',
  'productionActiveCommitmentOrdersV136','productionCommittedNeedsV136','productionStockIssueV1',
  'productionOrderInstructionsV136','productionOrderPersonalizationV12653','dynamicPersonalizationLabelsV12658',
  'directOrderLineInstructionsV19158','calcOrder','knownLineCostV20261202','waxOrderWithDosesV1','waxOrderBoxesV1'
 ].map(fn),read('fragrance-ledger.js'),read('wax-melt-boxes-v1.js'),read('wax-melt-card-v1.js')
].join('\n'),{filename:'producao-local.js'});

const actor='10000000-0000-4000-8000-000000000001',date='2025-01-03';
const rpcName='artessencia_complete_production_fragrance_v1';
const sku='WM-TEST',box='Caixa de ensaio',wrap='Invólucro',id='ENS-01';
const empty=()=>{},plain=x=>JSON.parse(JSON.stringify(x));
const query=(pg,q,...args)=>pg.query(q,args).then(x=>x.rows);
async function database(pg){
 await pg.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
  create table artessencia_v1_state(user_id uuid primary key,data jsonb,revision bigint,updated_at timestamptz,device_id text,app_version text);
  create table artessencia_v1_orders(id uuid primary key,user_id uuid,status text,updated_at timestamptz,data jsonb);
  create table artessencia_v1_products(id uuid primary key,user_id uuid,updated_at timestamptz,data jsonb);
  grant usage on schema auth to authenticated;
  grant select,update on all tables in schema public to authenticated;
 `);
 // Carregar somente as duas funções SQL do projeto no esquema descartável.
 const ledger=read('supabase/migrations/20261203120000_fragrance_ready_stock_atomic_v2.sql');
 const production=read('supabase/sql/catalog_stock_v1.sql');
 const start=production.indexOf('CREATE OR REPLACE FUNCTION public.'+rpcName+'(');
 const end=production.indexOf('$function$;',start);
 assert(start>=0&&end>start);
 await pg.exec(ledger.split('CREATE OR REPLACE FUNCTION public.artessencia_register')[0]);
 await pg.exec(production.slice(start,end+'$function$;'.length));
}
function client(local,remote){
 const log=[],warn=m=>{log.push(m)};
 const c={db:JSON.parse(local.get('local')||'{}'),KEY:'local',REL_DIRTY:'dirty',localStorage:{
  getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)
 },log,toast:warn,productionOverlayV1926:warn,cloudLogMsg:warn,
  productionBusyV1926:false,localSaveFailedV1926:false,productionReviewGenerationV2:1,prodDate:{value:date},
  document:{getElementById:()=>null},addEventListener:empty,requestProductionActualDateV1:async()=>date,
  orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false,renderAll:empty,
  navigator:{onLine:true},cloudMeta:()=>({}),setCloudMeta:empty,saveConfirmedShadow:empty,
  cloudBusy:false,cloudPushRunning:false,cloudHydrating:false,cloudStartupDone:true,cloudClient:remote,
  cloudUser:{id:actor},ensureCloudSession:async()=>({id:actor}),fetchCloudRowAuthoritative:remote.state,
  REL_TABLES:{orders:'orders',products:'products'},relFetchAll:remote.rows,relOrderPendingSet:()=>new Set(),
  relDetectChangedOrders:empty,relClearOrderPending:empty,relShadowRememberOrder:empty,
  uid:()=> 'RUN-'+(++remote.sequence),getDeviceId:()=> 'ensaio'
 };
 c.window=c;
 code.runInNewContext(c);
 return c;
}
async function fixture(pg,count=2,options={}){
 const local=new Map(),calls=[],receipts=[];
 const remote={sequence:0,rows:table=>query(pg,'select to_jsonb(t) as r from artessencia_v1_'+table+' t').then(rows=>rows.map(x=>x.r)),
  state:async()=>(await remote.rows('state'))[0],
  async rpc(name,args){
   calls.push({name,args:plain(args),pending:c.productionPendingV1926()});
   const {p_revision,p_run,p_orders,p_products,p_device}=plain(args);
   remote.alterRun?.(p_run);
   if(name!==rpcName)throw Error('Contrato de fragrâncias ausente');
   try{
    const [{data}]=await query(pg,'select artessencia_complete_production_fragrance_v1($1,$2,$3,$4,$5) as data',
      p_revision,p_run,p_orders,p_products,p_device);
    receipts.push(data);
    if(remote.lose){remote.lose=false;throw Error('Ligação interrompida após a confirmação');}
    remote.truncate?.(data);
    return {data};
   }catch(error){if(!error.code)throw error;return {error};}
  }
 };
 const c=client(local,remote);
 const product={_rid:'20000000-0000-4000-8000-000000000001',name:'Dose de ensaio',code:sku,manufactured:true,productionType:'wax_melt'};
 const extra={_rid:'20000000-0000-4000-8000-000000000002',name:'Outro artigo',code:'EXTRA',manufactured:false,productionType:'other'};
 const library=['a','b','c','d','e'].map(key=>c.FragranceLedger.apply({id:key,name:'Aroma '+key,movements:[],catalogMinimumUnitsV1:0},
  {id:'entrada-'+key,type:'refill',quantity:'10',date}));
 const recipe=[{item:'Cera',qty:7,unit:'g'},{item:'Fragrância',qty:.5,unit:'ml'},{item:wrap,qty:1,unit:'un'}];
 const stock=[['Cera',100,'g',.01],['Fragrância',50,'ml',.2],[wrap,15,'un',.1],[box,3,'un',.75]]
  .map(([name,qty,unit,unitCost])=>({name,qty,unit,unitCost}));
 const db=c.db;
 Object.assign(db,{products:[product,extra],orders:[],settings:{manualFragranceLibraryV1:library},stock,
  productRecipes:{[sku]:recipe},packaging:[{name:box,capacity:6,cost:.75}],productionRuns:[],stockMoves:[],cash:[]});
 const boxes=[[2,1,1,1,0],[1,1,0,1,2]].slice(0,count).map(ns=>({box,capacity:6,
  doses:ns.map((qty,i)=>({qty,id:library[i].id})).filter(x=>x.qty)}));
 const totalDoses=count*5;
 const line=c.WaxMeltBoxes.cartLine({name:product.name,code:sku,qty:totalDoses,price:2,cost:.5},
  {orderId:id,product,library,recipe,boxes,totalDoses,state:db});
 const items=[{name:extra.name,code:extra.code,qty:1,price:3,cost:1},line];
 const o=c.waxOrderWithDosesV1({_rid:'30000000-0000-4000-8000-000000000001',id,delivery:date,items,paid:0,
  client:'Cliente de ensaio',status:'Pedido',total:3+2*totalDoses},sku,boxes,'create');
 db.orders.push(o);o.status='Confirmada';c.captureOrderTechnicalSnapshotV1757(o);
 o.status='Em produção';o.productionStartedAt=date;
 // A ficha atual mudou, mas a produção tem de respeitar a receita aceite.
 db.productRecipes[sku][0].qty=90;
 options.prepare?.(db,o);
 local.set('local',JSON.stringify(db));
 await pg.exec('reset role;truncate artessencia_v1_state,artessencia_v1_orders,artessencia_v1_products;');
 await query(pg,'insert into artessencia_v1_state values($1,$2,7,now(),null,null)',actor,c.operationalCloudSnapshotV139());
 for(const p of db.products)await query(pg,'insert into artessencia_v1_products values($1,$2,now(),$3)',p._rid,actor,p);
 await query(pg,'insert into artessencia_v1_orders values($1,$2,$3,now(),$4)',o._rid,actor,o.status,o);
 await pg.exec('set role authenticated');
 return {c,remote,calls,receipts,local,o,reload:()=>client(local,remote),before:plain(db)};
}
function audit(c,before,count){
 const d=c.db,n=count*5,splits=count===1?[2,1,1,1,0]:[3,2,1,2,2];
 const materials={Cera:n*7,'Fragrância':n*.5,[wrap]:n,[box]:count};
 assert.equal(d.productionRuns.length,1);assert.equal(d.stockMoves.length,4);
 const run=d.productionRuns[0];
 assert.equal(run.fragranceContractV1,true);
 assert.equal(run.materialCostTotal.toFixed(2),(.27*n+.75*count).toFixed(2));
 for(const b of before.orders[0].thematicBoxes)
  assert.ok(run.orderInstructions[0].instructions.some(text=>text.includes(b.personalization.message)));
 assert.deepEqual(plain(run.materials),materials);assert.deepEqual(plain(run.orderMaterials),{[id]:materials});
 assert.equal(run.fragranceAuditV1.length,1);assert.equal(run.fragranceAuditV1[0].lineIndex,1);
 for(const row of before.stock){
  const qty=materials[row.name],after=row.qty-qty;
  assert.equal(c.stockByName(row.name).qty,after);
  const moves=d.stockMoves.filter(m=>m.item===row.name);
  assert.equal(moves.length,1);
  assert.equal(moves[0].productionRunId,run.id);assert.equal(moves[0].qty,qty);assert.equal(moves[0].afterQty,after);
 }
 d.settings.manualFragranceLibraryV1.forEach((s,i)=>{
  assert.equal(c.FragranceLedger.balance(s),10000-splits[i]*500);
  assert.equal(s.movements.filter(m=>m.type==='consumption').length,splits[i]?1:0);
 });
 assert.equal(c.FragranceLedger.fragranceCommitments(d,d.orders).size,0);
 assert.deepEqual(plain(c.productionCommittedNeedsV136()),{});
 assert.equal(d.orders[0].status,'Pronta');assert.equal(d.orders[0].total,n*2+3);
 assert.deepEqual(plain(d.orders[0].thematicBoxes),before.orders[0].thematicBoxes);
 assert.deepEqual(plain(d.orders[0].items),before.orders[0].items);
 assert.deepEqual(plain(d.cash),[]);
 assert.equal(c.productionPendingV1926(),null);
}
test('Conclusão de wax melts em PostgreSQL local',async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 await database(pg);
 for(const count of [1,2])await t.test((count===1?'Uma caixa':'Duas caixas')+' em encomenda mista, movimentos únicos e repetição',async()=>{
  const {c,calls,receipts,before,reload}=await fixture(pg,count);
  assert.equal(c.productionCommittedNeedsV136()[box],count);
  assert.deepEqual([...c.FragranceLedger.fragranceCommitments(c.db,c.db.orders).values()],
   count===1?[1000,500,500,500]:[1500,1000,500,1000,1000]);
  assert.equal(await c.consumeProduction(),true,c.log.join(' '));
  audit(c,before,count);audit(reload(),before,count);
  assert.equal(receipts[0].state.revision,8);assert.equal(calls[0].name,rpcName);
  assert.deepEqual(plain(calls[0].pending.args),calls[0].args);
  await c.consumeProduction();assert.equal(calls.length,1);
 });
 const swap=o=>{
  o.thematicBoxes.reverse();
  o.thematicBoxes.forEach((b,i)=>{b.personalization.message=b.personalization.message.replace(/^Caixa [12]/,'Caixa '+(i+1))});
 };
 for(const [name,change] of [
  ['ficha já não fabricada',db=>db.products[0].manufactured=false],
  ['artigo trocado por extra',(_,o)=>o.items[1].type='quote_extra'],
  ['artigo trocado por peça pronta',(_,o)=>o.items[1].fulfillment='ready'],
  ['ficha congelada ausente',(_,o)=>delete o.technicalSnapshotV1757],
  ['ficha congelada sem receita',(_,o)=>o.technicalSnapshotV1757.lines[1].materials=[]],
  ['ficha congelada sem fragrância',(_,o)=>o.technicalSnapshotV1757.lines[1].materials.splice(1,1)],
  ['composição incoerente',(_,o)=>o.thematicBoxes[0].waxMeltDosesV1[0].qty++],
  ['distribuição sem ligação ao artigo',(_,o)=>delete o.waxMeltProductCodeV1],
  ['embalagem ausente',db=>db.stock.pop()],
  ['referência de stock repetida',db=>db.stock.push({...db.stock.at(-1)})],
  ['ficha da caixa em falta',db=>db.packaging=[]],
  ['ficha da caixa repetida',db=>db.packaging.push({...db.packaging[0]})],
  ['capacidade reduzida para quatro com cinco doses por caixa',db=>db.packaging[0].capacity=4],
  ['limites diferentes na mesma referência',(_,o)=>o.thematicBoxes[1].capacity=7],
  ['ambas as capacidades alteradas na encomenda',(_,o)=>o.thematicBoxes.forEach(b=>b.capacity=7)],
  ['embalagem com unidade errada',db=>db.stock.at(-1).unit='g'],
  ['embalagem repetida na receita',(_,o)=>o.technicalSnapshotV1757.lines[1].materials.push({item:box,qtyPerUnit:1,unit:'un'})],
  ['fragrância sem saldo suficiente',db=>db.settings.manualFragranceLibraryV1[0].movements[0].delta=1499]
 ])await t.test('Sem transação · '+name,async()=>{
  const {c,calls,remote,before}=await fixture(pg,2,{prepare:change});
  await c.consumeProduction();
  assert.equal(calls.length,0);assert.equal(c.productionPendingV1926(),null);
  assert.equal((await remote.state()).revision,7);assert.deepEqual(plain(c.db),before);
 });
 await t.test('A capacidade é revista depois de confirmar a data e antes de descontar materiais',async()=>{
  const {c,calls,remote,before}=await fixture(pg,2);
  c.requestProductionActualDateV1=async()=>{c.db.packaging[0].capacity=4;return date};
  await c.consumeProduction();
  assert.match(c.log.join(' '),/capacidade/);
  assert.equal(calls.length,0);assert.equal(c.productionPendingV1926(),null);
  assert.equal((await remote.state()).revision,7);assert.deepEqual(plain(c.db.stock),before.stock);
  assert.equal(c.db.orders[0].status,'Em produção');
 });
 for(const when of ['durante a confirmação','noutro dispositivo','durante a leitura remota'])
 await t.test('Redistribuição com totais iguais '+when,async()=>{
  const {c,o,calls,remote}=await fixture(pg);
  if(when==='durante a confirmação')c.requestProductionActualDateV1=async()=>{swap(o);c.WaxMeltCard.validate(o);return date};
  else{
   const changed=plain(o);swap(changed);c.WaxMeltCard.validate(changed);
   if(when==='durante a leitura remota'){
    // A ficha local e a cópia remota coincidem, mas já divergem da revisão confirmada.
    c.relFetchAll=async table=>{
     if(table==='orders')swap(o);
     return remote.rows(table);
    };
   }
   await query(pg,'update artessencia_v1_orders set data=$1 where id=$2',changed,o._rid);
  }
  await c.consumeProduction();
  assert.equal(calls.length,0);assert.equal(c.productionPendingV1926(),null);
  assert.equal((await remote.state()).revision,7);
  assert.match(c.log.join(' '),/mudaram|mudou/);
 });
 await t.test('O PostgreSQL rejeita o total de embalagens adulterado e repõe os saldos',async()=>{
  const {c,remote,before,calls}=await fixture(pg);
  const old=await remote.state();
  remote.alterRun=r=>r.materials[box]++;
  assert.equal(await c.consumeProduction(),false);
  assert.match(c.log.join(' '),/MATERIAL_CONTRACT_MISMATCH/);
  assert.deepEqual(await remote.state(),old);assert.equal((await remote.rows('orders'))[0].status,'Em produção');
  assert.equal(calls.length,1);assert.equal(c.productionPendingV1926(),null);
  assert.deepEqual(plain(c.db),before);
 });
 await t.test('Sem gravação do pedido de conclusão, o desconto nem sequer é solicitado',async()=>{
  const {c,calls,remote,before}=await fixture(pg);
  c.localStorage.setItem=()=>{throw Error('Sem espaço local')};
  assert.equal(await c.consumeProduction(),false);
  assert.equal(calls.length,0);assert.equal(c.productionPendingV1926(),null);
  assert.equal((await remote.state()).revision,7);assert.deepEqual(plain(c.db),before);
 });
 await t.test('Uma falha de escrita local após a transação permite recuperar a mesma produção',async()=>{
  const {c,calls,receipts,before,reload}=await fixture(pg);
  const write=c.localStorage.setItem;
  c.localStorage.setItem=(k,v)=>{if(k==='local')throw Error('Sem espaço local');write(k,v)};
  assert.equal(await c.consumeProduction(),false);
  assert.equal(receipts[0].state.revision,8);
  const restarted=reload();
  assert.deepEqual(plain(restarted.db),before);
  assert.equal(await restarted.consumeProduction(),true,restarted.log.join(' '));
  assert.equal(receipts[1].replayed,true);assert.equal(receipts[1].state.revision,8);
  assert.deepEqual(calls[0].args,calls[1].args);
  audit(restarted,before,2);audit(reload(),before,2);
 });
 await t.test('O identificador da linha chega para uma encomenda anterior sem identificador no JSON',async()=>{
  const {c,before}=await fixture(pg);
  await pg.exec("update artessencia_v1_orders set data=data-'_rid'");
  assert.equal(await c.consumeProduction(),true,c.log.join(' '));
  assert.equal(c.db.orders[0]._rid,before.orders[0]._rid);
  audit(c,before,2);
 });
 await t.test('O identificador da linha diverge do JSON antes de concluir',async()=>{
  const {c,calls,before}=await fixture(pg);
  await pg.exec(`update artessencia_v1_orders set data=jsonb_set(data,'{_rid}','"30000000-0000-4000-8000-000000000002"')`);
  assert.equal(await c.consumeProduction(),false);
  assert.equal(calls.length,0);
  assert.deepEqual(plain(c.db),before);
 });
 for(const [name,truncate] of [
  ['identificador divergente',d=>d.orders[0].data._rid='30000000-0000-4000-8000-000000000002'],
  ['ligação interrompida',null],
  ['encomendas ausentes',d=>d.orders=[]],
  ['stock ausente',d=>d.state.data.stock=[]],
  ['movimento de stock em duplicado',d=>d.state.data.stockMoves.push(d.state.data.stockMoves[0])],
  ['falta do movimento de um aroma',d=>d.state.data.settings.manualFragranceLibraryV1[0].movements.pop()],
  ['falta da auditoria das fragrâncias',d=>d.state.data.productionRuns[0].fragranceAuditV1=[]],
  ['caixas diferentes no recibo',d=>swap(d.orders[0].data)]
 ])await t.test('Gravação e retoma com o mesmo identificador · '+name,async()=>{
  const {c,remote,calls,receipts,before,reload}=await fixture(pg);
  if(truncate)remote.truncate=truncate;else remote.lose=true;
  assert.equal(await c.consumeProduction(),false,c.log.join(' '));
  assert.equal(receipts.length,1,c.log.join(' '));assert.equal(receipts[0].state.revision,8);
  assert.deepEqual(plain(c.db),before);
  const restarted=reload();
  remote.truncate=null;
  assert.equal(await restarted.consumeProduction(),true,restarted.log.join(' '));
  assert.equal(receipts[1].replayed,true);assert.equal(receipts[1].state.revision,8);
  assert.deepEqual(calls[0].args,calls[1].args);
  audit(restarted,before,2);audit(reload(),before,2);
 });
});
