'use strict';
const {PGlite}=require('@electric-sql/pglite');
const {readFileSync:read}=require('node:fs');
const assert=require('node:assert/strict');
const {buildOrder,refundOrder,sheetEstimate}=require('../direct-sale-pos');
(async()=>{
 const pg=new PGlite();
 try{
  await require('./ready_stock_sql_fixture.cjs')(pg);
  await pg.exec(read('sql/ready-stock-fifo-validation-REVIEW_ONLY.sql','utf8'));
  await pg.exec(read('supabase/migrations/20261203120000_fragrance_ready_stock_atomic_v2.sql','utf8').split('CREATE OR REPLACE FUNCTION public.artessencia_register')[0]);
  await pg.exec(read('supabase/migrations/20261204170000_direct_sale_contention.sql','utf8').split('-- Fail fast')[0]);
  await pg.exec(read('sql/direct-sale-materials-239-REVIEW_ONLY.sql','utf8'));
  const owner='00000000-0000-4000-8000-000000000001',rid='00000000-0000-4000-8000-000000000023';
  const p={code:'A',price:17.60,name:'Ensaio'};
  const state={productionRuns:[],stockMoves:[],cash:[],stock:[{name:'Cera',qty:100,unitCost:.02},{name:'Fragrância',qty:30,unitCost:.1,unit:'ml'}],
   productRecipes:{A:[{item:'Cera',qty:20},{item:'Fragrância',qty:5}]},
   settings:{manualFragranceLibraryV1:[{id:'F',name:'Aroma',movements:[{type:'initial',delta:30000}]}]}};
  await pg.query('insert into artessencia_v1_state(user_id,data,revision) values($1,$2,0)',[owner,state]);
  await pg.query('insert into artessencia_v1_products values(gen_random_uuid(),$1,$2,now())',[owner,p]);
  const reserved={id:'R',status:'Confirmada',items:[{code:'A',qty:1}],technicalSnapshotV1757:{lines:[{index:0,materialsCaptured:true,materials:[{item:'Cera',qtyPerUnit:90}]}]}};
  await pg.query('insert into artessencia_v1_orders(id,user_id,data,status) values(gen_random_uuid(),$1,$2,$3)',[owner,reserved,reserved.status]);
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  await pg.exec('set role authenticated');
  const estimate=sheetEstimate(p,state.productRecipes.A,state.stock,1,()=>({materials:.9,waste:.1,labor:1,fixed:1,energy:0,editionLabor:0,other:2,total:5}));
  const line={...p,qty:1,readyStockTracked:false,cost:null,readyCostStatusV20261202:'unknown',saleEstimateV1:estimate,consumeMaterialsV1:true,
   fragranceLibraryPolicyV1:'consume_on_sale',fragranceSelectionV1:[{id:'F',name:'Aroma',qty:1,unit:'ml',quantityPerUnit:5}]};
  const order=buildOrder([line],'MB Way',{id:'VD-239',rid},'2026-12-14','2026-12-14T12:00:00Z','PAY-'+rid+'-SALE');
  Object.assign(order,{fragranceContractV1:true,stockPolicy:'selected_materials_on_sale',saleMaterialNeedsV1:{Cera:20,'Fragrância':5}});
  const commit=async o=>(await pg.query("select artessencia_commit_material_sale_v1(0,$1,'test') as receipt",[o])).rows[0].receipt;
  await assert.rejects(commit(order),/SALE_STOCK_UNAVAILABLE/);
  assert.deepEqual((await pg.query('select data from artessencia_v1_state')).rows[0].data,state);
  assert.equal((await pg.query('select * from artessencia_v1_orders')).rows.length,1);
  await pg.exec("update artessencia_v1_orders set data=data||'{\"status\":\"Cancelado\"}'::jsonb where data->>'id'='R'");
  await assert.rejects(commit({...order,saleMaterialNeedsV1:{Cera:1}}),/SALE_RECIPE_CHANGED/);
  const a=await commit(order),s=a.state.data;
  assert.equal(a.orders[0].data.items[0].saleEstimateV1.total,5);
  assert.deepEqual(s.stock.map(r=>r.qty),[80,25]);
  assert.equal(s.cash.length,1);assert.equal(s.stockMoves.length,2);
  assert.equal(s.settings.manualFragranceLibraryV1[0].movements.at(-1).after,25000);
  const replay=await commit(order);assert.equal(replay.replayed,true);assert.deepEqual(replay.state.data,s);
  const refund=refundOrder(a.orders[0].data,'2026-12-14T13:00:00Z','PAY-'+rid+'-REFUND');
  const after=(await pg.query("select artessencia_commit_ready_sale_v2($1,$2,'test') as r",[a.state.revision,refund])).rows[0].r.state.data;
  assert.equal(after.cash.length,2);assert.deepEqual(after.stock,s.stock);
  console.log('PASS: reserva, reversão, contrato, pagamento, materiais, fragrância, repetição e devolução.');
 }finally{await pg.close()}
})().catch(e=>{console.error(e.message,e.where,e.stack?.slice(0,350));process.exitCode=1});
