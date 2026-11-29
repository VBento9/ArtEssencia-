'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');const {PGlite}=require('@electric-sql/pglite');const init=require('../scripts/ready_stock_sql_fixture.cjs');const {buildOrder,refundOrder}=require('../direct-sale-pos.js');
(async()=>{const pg=new PGlite();try{
 await init(pg);await pg.exec('create table auth.users(id uuid primary key,email text);');
 for(const name of ['promotional-campaigns-v1','promotional-redemptions-v1','promotional-campaign-management-v2','promotional-report-v1','promotional-campaign-hardening-v1','promotional-pos-v1','promotional-benefits-v2','promotional-lifecycle-v2','promotional-stacking-v1','promotional-cancellation-v2','promotional-cost-snapshots-v1','promotional-order-create-v1','promotional-final-hardening-v1','promotional-legal-random-batches-v1','promotional-order-eligibility-v2','promotional-legal-change-guard-v1'])await pg.exec(fs.readFileSync('sql/'+name+'.sql','utf8'));
 const actor='05c76413-1afc-4bc8-82ec-16afdb1eb6f1';await pg.query('insert into auth.users(id) values($1)',[actor]);await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[actor]);
 await pg.exec("select set_config('artessencia.ready_writer','stock',false)");
 const state={productionRuns:[{id:'stock-test',kind:'ready_stock',mode:'already',products:[{code:'CANDLE',qty:10},{code:'GIFT',qty:3}]}],cash:[],stock:[{name:'Cera',qty:2000,unit:'g'}]};
 await pg.query('insert into artessencia_v1_state(user_id,data,revision) values($1,$2,1)',[actor,state]);
 await pg.exec("select set_config('artessencia.ready_writer','',false)");
 for(const [i,code] of ['CANDLE','GIFT'].entries())await pg.query('insert into artessencia_v1_products(id,user_id,data,updated_at) values($1,$2,$3,now())',['05c76413-1afc-4bc8-82ec-00000000000'+i,actor,{code,name:code,active:true,price:10}]);
 await pg.exec('set role authenticated');
 const manage=async(action,payload)=>(await pg.query('select artessencia_promo_manage_v1($1,$2) as r',[action,payload])).rows[0].r;
 async function code(kind='percent',extra={}){const c=await manage('create',{data:{name:'POS '+kind,prefix:'TEST',start:'2020-01-01',end:'2099-01-01',state:'active',budgetCents:10000,minimumCents:0,quantity:1,perCustomer:0,prizes:[{kind,label:'TEST '+kind,value:1000,quantity:1,costCents:0,...extra}]}});return (await manage('generate',{campaignId:c.id,quantity:1}))[0].code;}
 function order(n,promo){const rid='05c76413-1afc-4bc8-82ec-'+String(n).padStart(12,'0');return {...buildOrder([{code:'CANDLE',name:'CANDLE',qty:2,price:10,cost:3,costBreakdownSnapshotV1769:{materials:2,labor:.5,fixed:.2,other:.3,total:3,estimated:false},readyStockTracked:true}],'Dinheiro',{id:'VD-TEST-'+n,rid},'2026-11-29','2026-11-29T12:00:00Z','PAY-'+rid+'-SALE'),promoCode:promo};}
 const quote=async(o)=>(await pg.query('select artessencia_promo_pos_quote_v1($1,$2) as r',[o.promoCode,o])).rows[0].r;
 const commit=async(o,revision)=>(await pg.query('select artessencia_commit_promo_ready_sale_v1($1,$2,$3) as r',[revision,o,'test'])).rows[0].r;
 const o=order(101,await code());const q=await quote(o);assert.equal(q.application.total,18);o.promoExpectedTotal=18;
 const result=await commit(o,1);assert.equal(result.orders[0].data.paid,18);assert.equal(result.state.data.cash[0].value,18);assert.equal(result.orders[0].total,18);
 assert.equal((await commit(o,1)).replayed,true);assert.equal((await pg.query("select state from ae_promo_codes_v1 where code=$1",[o.promoCode])).rows[0].state,'used');
 assert.equal(Number((await pg.query("select artessencia_ready_balance_v1($1,'CANDLE') as n",[result.state.data])).rows[0].n),8);assert.deepEqual(result.state.data.stock,state.stock);
 const giftOrder=order(102,await code('product',{productCode:'GIFT',units:2,costCents:600,costSnapshot:{materials:2,labor:.5,fixed:.2,other:.3,total:3,estimated:false}}));const giftQuote=await quote(giftOrder);giftOrder.promoExpectedTotal=giftQuote.application.total;
 const gifted=await commit(giftOrder,result.state.revision);assert.equal(gifted.orders[0].data.items.length,2);assert.equal(gifted.orders[0].data.items[1].readyStockTracked,true);assert.equal(Number((await pg.query("select artessencia_ready_balance_v1($1,'GIFT') as n",[gifted.state.data])).rows[0].n),1);assert.deepEqual(gifted.state.data.stock,state.stock);
 const insufficient=order(103,await code('product',{productCode:'GIFT',units:2,costCents:600,costSnapshot:{materials:2,labor:.5,fixed:.2,other:.3,total:3,estimated:false}}));await assert.rejects(quote(insufficient),/INSUFFICIENT_READY_GIFT_STOCK/);
 const refunded={...refundOrder(gifted.orders[0].data,'2026-11-29T13:00:00Z','PAY-'+giftOrder._rid+'-REFUND','2026-11-29'),readyRestocked:true};
 const refund=(await pg.query('select artessencia_commit_ready_sale_v1($1,$2,$3) as r',[gifted.state.revision,refunded,'test'])).rows[0].r;
 assert.equal(refund.state.data.cash.at(-1).value,20);assert.equal(refund.state.data.cash.at(-1).type,'Saída');assert.equal(Number((await pg.query("select artessencia_ready_balance_v1($1,'GIFT') as n",[refund.state.data])).rows[0].n),3);assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[giftOrder.promoCode])).rows[0].state,'used');
 const stale=order(104,await code());stale.promoExpectedTotal=1;await assert.rejects(commit(stale,refund.state.revision),/PROMOTION_QUOTE_CHANGED/);assert.equal((await pg.query('select count(*)::int as n from artessencia_v1_orders where id=$1',[stale._rid])).rows[0].n,0);

 const custom=order(105,await code('custom',{instructions:'Saco personalizado',costCents:50}));custom.promoExpectedTotal=20;
 await assert.rejects(commit(custom,refund.state.revision),/CUSTOM_BENEFIT_NOT_PREPARED/);
 assert.equal((await pg.query('select count(*)::int as n from artessencia_v1_orders where id=$1',[custom._rid])).rows[0].n,0);
 custom.promoCustomPrepared=true;const prepared=await commit(custom,refund.state.revision);assert.equal(prepared.orders[0].data.promoCustomBenefit.status,'prepared');
 const free=order(106,await code('percent',{value:10000}));free.promoExpectedTotal=0;const freeSale=await commit(free,prepared.state.revision);assert.equal(freeSale.orders[0].data.paid,0);assert.equal(freeSale.state.data.cash.at(-1).value,0);
 const freeRefund={...refundOrder(freeSale.orders[0].data,'2026-11-29T13:00:00Z','PAY-'+free._rid+'-REFUND','2026-11-29'),readyRestocked:true};
 const returnedFree=(await pg.query('select artessencia_commit_ready_sale_v1($1,$2,$3) as r',[freeSale.state.revision,freeRefund,'test'])).rows[0].r;assert.equal(returnedFree.orders[0].status,'Cancelado');assert.equal(returnedFree.state.data.cash.at(-1).value,0);assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[free.promoCode])).rows[0].state,'used');
 console.log('PASS: custom preparation failure rolls back sale/stock, explicit acknowledgement succeeds; 100% promotion and zero-value refund remain atomic and code stays used.');

 const vm=require('node:vm'),funds=fs.readFileSync('funds-ledger-v1.js','utf8');const from=funds.indexOf("const HISTORY_KEY="),until=funds.indexOf('function movements(){',from);
 const financialContext={db:{orders:[gifted.orders[0].data],products:[],costMeta:{}},calcOrder:o=>({total:o.total,cost:o.items.reduce((n,l)=>n+l.qty*l.cost,0)}),cents:n=>Math.round(Number(n)*100)};vm.createContext(financialContext);vm.runInContext(funds.slice(from,until),financialContext);
 const allocation=financialContext.paymentBreakdown({orderId:gifted.orders[0].data.id,paymentId:gifted.orders[0].data.paymentHistory[0].id,type:'Entrada',value:20}).amounts;
 assert.equal(allocation.unclassified,undefined);assert.equal(Object.values(allocation).reduce((a,b)=>a+b,0),2000);assert.equal(allocation.materials,800);assert.equal(allocation.profit,800);
 console.log('PASS funds ledger: gift and paid items use frozen cost breakdowns; a 20 EUR receipt distributes exactly 20 EUR and reports 8 EUR profit without duplicate gift expense.');

 const readyManualId='05c76413-1afc-4bc8-82ec-000000000200';await pg.query('insert into artessencia_v1_orders(id,user_id,status,total,data) values($1,$2,$3,$4,$5)',[readyManualId,actor,'Pronta',20,{id:'AS-READY-TEST',source:'manual',status:'Pronta',items:[{code:'CANDLE',qty:2,price:10,cost:3}],total:20,subtotal:20,discountTotal:0,paid:0}]);
 const impossibleGift=await code('product',{productCode:'GIFT',units:1,costCents:300});await assert.rejects(pg.query('select artessencia_promo_checkout_v1($1,$2,$3)',[impossibleGift,readyManualId,'reserve']),/OFFER_REQUIRES_UNPRODUCED_ORDER/);assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[impossibleGift])).rows[0].state,'generated');
 await pg.query("update artessencia_v1_orders set status='Entregue' where id=$1",[readyManualId]);await assert.rejects(pg.query('select artessencia_promo_checkout_v1($1,$2,$3)',[impossibleGift,readyManualId,'reserve']),/ORDER_PROMOTION_CONFLICT/);
 console.log('PASS: ready/delivered manual orders cannot receive a gift retroactively after production; refusal leaves code unreserved.');
 console.log('PASS POS PostgreSQL: quote, net payment/Caixa, stock, replay, gifts, insufficient gift stock, refund with restocking, code remains used, stale quote rollback.');
}finally{await pg.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
