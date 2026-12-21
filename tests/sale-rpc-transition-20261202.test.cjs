'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8'),pos=fs.readFileSync('direct-sale-pos.js','utf8');
const start=html.indexOf('function productionPendingRpcV20261202('),end=html.indexOf('async function resumeProductionV1926(',start);
assert.ok(start>=0&&end>start);
const c=vm.createContext({});vm.runInContext(html.slice(start,end),c);
const pending=(version,order={status:'Entregue'})=>JSON.parse(JSON.stringify({kind:'ready_sale',rpcVersion:version,args:{p_order:order}}));
test('pending legacy sales and promotional sales retain v1 after reload',()=>{
 assert.equal(c.productionPendingRpcV20261202(pending(undefined)),'artessencia_commit_ready_sale_v1');
 assert.equal(c.productionPendingRpcV20261202(pending(undefined,{status:'Entregue',promoCode:'TEST'})),'artessencia_commit_promo_ready_sale_v1');
});
test('pedidos v2 mantêm o contrato e novas vendas usam a transação de fragrâncias',()=>{
 assert.match(pos,/rpcVersion:order.fragranceContractV1 && order.status==='Entregue'\?3:2/);
 for(const promoCode of ['', 'TEST'])assert.equal(c.productionPendingRpcV20261202(pending(3,{status:'Entregue',promoCode})),'artessencia_commit_fragrance_sale_v1');
 assert.equal(c.productionPendingRpcV20261202(pending(2)),'artessencia_commit_ready_sale_v2');
 assert.equal(c.productionPendingRpcV20261202(pending(2,{status:'Entregue',promoCode:'TEST'})),'artessencia_commit_promo_ready_sale_v2');
 assert.match(html,/cloudClient\.rpc\(productionPendingRpcV20261202\(pending\),pending\.args\)/);
});
test('refunds and production preserve independent endpoints',()=>{
 for(const v of [undefined,2])assert.equal(c.productionPendingRpcV20261202(pending(v,{status:'Cancelado',promoCode:'TEST'})),'artessencia_commit_ready_sale_v'+(v||1));
 assert.equal(c.productionPendingRpcV20261202({kind:'ready_stock'}),'artessencia_register_ready_stock_v1');
 assert.equal(c.productionPendingRpcV20261202({}),'artessencia_complete_production_backoffice_v1');
});
test('candidate SQL adds v2 without replacing v1 or legacy promotion RPC',()=>{
 const ready=fs.readFileSync('sql/ready-stock-fifo-validation-REVIEW_ONLY.sql','utf8'),promo=fs.readFileSync('sql/promotional-ready-gift-fifo-REVIEW_ONLY.sql','utf8');
 assert.match(ready,/CREATE OR REPLACE FUNCTION public\.artessencia_commit_ready_sale_v2\(/i);
 assert.doesNotMatch(ready,/CREATE OR REPLACE FUNCTION public\.artessencia_commit_ready_sale_v1\(/i);
 assert.match(promo,/create or replace function public\.artessencia_commit_promo_ready_sale_v2\(/i);
 assert.match(promo,/core:=public\.artessencia_commit_ready_sale_v2\(/);
 assert.doesNotMatch(promo,/create or replace function ae_promo_private\.commit_pos\(/i);
 assert.doesNotMatch(promo,/create or replace function public\.artessencia_commit_promo_ready_sale_v1\(/i);
});

test('vendas com local e devoluções usam sempre a mesma transação ao retomar',()=>{
 for(const data of [{status:'Entregue'},{promoCode:'FICTICIO'},{status:'Cancelado',readyRestocked:false},{saleMaterialNeedsV1:{}}]){
  assert.equal(c.productionPendingRpcV20261202(pending(4,data)),'artessencia_commit_located_sale_v1');
 }
});
