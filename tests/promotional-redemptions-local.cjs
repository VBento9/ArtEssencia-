// Local disposable PostgreSQL/WASM: no production or remote database access.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
(async()=>{const pg=new PGlite();try{
await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create table public.artessencia_v1_orders(user_id uuid,id uuid,status text,total numeric,data jsonb,primary key(user_id,id));create table public.artessencia_v1_products(user_id uuid,id uuid,data jsonb,updated_at timestamptz);`);
await pg.exec('create table public.artessencia_v1_state(user_id uuid primary key,data jsonb,revision bigint,updated_at timestamptz,device_id text,app_version text)');
await pg.exec(fs.readFileSync('sql/promotional-campaigns-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-redemptions-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-report-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-campaign-management-v2.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-campaign-hardening-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-pos-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-benefits-v2.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-lifecycle-v2.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-stacking-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-cancellation-v2.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-cost-snapshots-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-final-hardening-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-legal-random-batches-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-order-eligibility-v2.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-legal-change-guard-v1.sql','utf8'));
const uid='05c76413-1afc-4bc8-82ec-16afdb1eb6f1',order='05c76413-1afc-4bc8-82ec-16afdb1eb601',order2='05c76413-1afc-4bc8-82ec-16afdb1eb602';
await pg.query('insert into auth.users(id) values($1)',[uid]);await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
const base={id:'TEST-1',items:[{code:'CANDLE',qty:2,price:10,cost:3}],total:20,paid:0,clientId:'SYNTHETIC',discountTotal:0};
for(const id of [order,order2])await pg.query('insert into public.artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,id,'Pedido',20,base]);
const campaign={name:'SYNTHETIC',prefix:'TEST',start:'2020-01-01',end:'2099-01-01',state:'active',budgetCents:10000,minimumCents:0,quantity:2,perCustomer:2,prizes:[{kind:'percent',label:'10% DESCONTO',value:1000,quantity:2,costCents:0}]};
const call=async(action,payload)=>(await pg.query('select public.artessencia_promo_manage_v1($1,$2) as result',[action,payload])).rows[0].result;
const c=await call('create',{data:campaign});const generated=await call('generate',{campaignId:c.id,quantity:2});
const checkout=async(code,id,action='reserve')=>(await pg.query('select public.artessencia_promo_checkout_v1($1,$2,$3) as result',[code,id,action])).rows[0].result;
const result=await checkout(generated[0].code,order);assert.equal(result.application.discount,2);assert.equal(result.application.total,18);
assert.equal((await checkout(generated[0].code,order)).replayed,true);
await assert.rejects(checkout(generated[0].code,order2),/CODE_UNAVAILABLE/);
await assert.rejects(pg.query('update public.artessencia_v1_orders set total=0 where id=$1',[order]),/PROMOTION_FINANCIAL_SNAPSHOT_CHANGED/);
await pg.query(`update public.artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id=$1`,[order]);
assert.equal((await pg.query('select state from public.ae_promo_codes_v1 where code=$1',[generated[0].code])).rows[0].state,'used');
await assert.rejects(checkout(generated[0].code,order2),/CODE_UNAVAILABLE/);
await checkout(generated[1].code,order2);await pg.query("update public.artessencia_v1_orders set status='Cancelado' where id=$1",[order2]);
assert.equal((await pg.query('select state from public.ae_promo_codes_v1 where code=$1',[generated[1].code])).rows[0].state,'generated');
assert.equal(Number((await pg.query('select total from public.artessencia_v1_orders where id=$1',[order2])).rows[0].total),20);
const report=(await pg.query("select public.artessencia_promo_report_v1($1,'2020-01-01','2099-01-01') as r",[c.id])).rows[0].r;assert.equal(report.usedInPeriod,1);assert.equal(report.associatedRevenue,18);assert.equal(report.marginEstimate,12);assert.equal(report.budgetUsed,2);

for(const [index,kind,value,expected] of [[3,'fixed',300,17],[4,'voucher',300,17],[5,'product',0,20]]){
 const oid='05c76413-1afc-4bc8-82ec-'+String(index).padStart(12,'0');
 await pg.query('insert into public.artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,oid,'Pedido',20,base]);
 if(kind==='product')await pg.query('insert into public.artessencia_v1_products values($1,$2,$3,now())',[uid,oid,{code:'GIFT',name:'Synthetic gift',active:true}]);
 const data={...campaign,name:kind,quantity:1,prizes:[{kind,label:'PRIZE '+kind,value,quantity:1,costCents:kind==='product'?600:0,productCode:'GIFT',units:2}]};
 const testCampaign=await call('create',{data}),batch=await call('generate',{campaignId:testCampaign.id,quantity:1});
 const applied=await checkout(batch[0].code,oid);assert.equal(applied.application.total,expected);
 if(kind==='product'){assert.equal(applied.order.items.length,2);assert.equal(applied.order.items[1].qty,2);assert.equal(applied.order.items[1].price,0);assert.equal(applied.order.items[1].cost,3);}
}

for(const [index,kind,source,total] of [[6,'shipping','online_store',23],[7,'custom','manual',20]]){
 const oid='05c76413-1afc-4bc8-82ec-'+String(index).padStart(12,'0');
 const data={...base,source,total,fulfillmentFee:kind==='shipping'?3:0};
 await pg.query('insert into public.artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,oid,'Pedido',total,data]);
 const testCampaign=await call('create',{data:{...campaign,name:kind,quantity:1,prizes:[{kind,label:kind==='custom'?'SACO PERSONALIZADO':'PORTES GRATUITOS',instructions:'Preparar saco com nome',value:0,quantity:1,costCents:100}]}});
 const batch=await call('generate',{campaignId:testCampaign.id,quantity:1});const applied=await checkout(batch[0].code,oid);
 assert.equal(applied.application.total,20);
 if(kind==='shipping'){assert.equal(applied.application.discount,3);await pg.query("update artessencia_v1_orders set status='Cancelado' where id=$1",[oid]);assert.equal(Number((await pg.query('select total from artessencia_v1_orders where id=$1',[oid])).rows[0].total),23);}
 else {assert.equal(applied.order.promoCustomBenefit.status,'pending');await assert.rejects(pg.query("update artessencia_v1_orders set status='Entregue' where id=$1",[oid]),/CUSTOM_BENEFIT_NOT_PREPARED/);await pg.query('select artessencia_promo_prepare_custom_v1($1)',[oid]);await pg.query("update artessencia_v1_orders set status='Entregue' where id=$1",[oid]);assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[batch[0].code])).rows[0].state,'used');}
}
console.log('PASS: free shipping offsets only the fee, cancellation restores it; custom offer requires preparation before delivery.');

const originId='05c76413-1afc-4bc8-82ec-000000000020',returnId='05c76413-1afc-4bc8-82ec-000000000021';
const origin={...base,id:'ORIGIN-UNIQUE',contact:'912345678'};const returning={...base,id:'RETURN-UNIQUE',contact:'+351 912 345 678'};
for(const [oid,data] of [[originId,origin],[returnId,returning]])await pg.query('insert into artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,oid,'Pedido',20,data]);
const rc=await call('create',{data:{...campaign,quantity:1,prizes:[{kind:'fixed',label:'2 EUROS',value:200,quantity:1,costCents:0}]}});const rb=await call('generate',{campaignId:rc.id,quantity:1});
await call('transition',{campaignId:rc.id,state:'delivered',originOrderId:'ORIGIN-UNIQUE',codes:[rb[0].code]});
await assert.rejects(call('transition',{campaignId:rc.id,state:'delivered',originOrderId:'RETURN-UNIQUE',codes:[rb[0].code]}),/ORIGIN_ALREADY_LINKED/);
await checkout(rb[0].code,returnId);await pg.query("update artessencia_v1_orders set data=jsonb_set(data,'{paid}','18') where id=$1",[returnId]);
const returns=(await pg.query("select artessencia_promo_customer_return_v1($1,'2020-01-01','2099-01-01') as r",[rc.id])).rows[0].r;assert.equal(returns.identifiedDeliveredCustomers,1);assert.equal(returns.returningCustomers,1);assert.equal(returns.returnRate,1);
const expiredCampaign=await call('create',{data:{...campaign,start:'2000-01-01',end:'2001-01-01',quantity:1,prizes:[{kind:'fixed',label:'EXPIRED',value:200,quantity:1,costCents:0}]}});const expiredCode=(await call('generate',{campaignId:expiredCampaign.id,quantity:1}))[0].code;
const expiration=(await pg.query('select artessencia_promo_expire_v1() as r')).rows[0].r;assert.equal(expiration.expired,1);assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[expiredCode])).rows[0].state,'expired');assert.equal((await pg.query('select artessencia_promo_expire_v1() as r')).rows[0].r.expired,0);
assert.equal((await pg.query("select count(*)::int as n from ae_promo_events_v1 where code=$1 and action='expired'",[expiredCode])).rows[0].n,1);
console.log('PASS: immutable delivery order, normalized returning customer identity, permanent and idempotent expiry history.');

const stackedId='05c76413-1afc-4bc8-82ec-000000000025';await pg.query('insert into artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,stackedId,'Pedido',18,{...base,id:'STACKED-ORDER',total:18,discountTotal:2,promoCode:'LEGACY10'}]);
const stackCampaign=await call('create',{data:{...campaign,stackable:true,quantity:1,prizes:[{kind:'percent',label:'MAIS 10%',quantity:1,value:1000,costCents:0}]}});const stackCode=(await call('generate',{campaignId:stackCampaign.id,quantity:1}))[0].code;
const stacked=await checkout(stackCode,stackedId);assert.equal(stacked.application.discount,1.8);assert.equal(stacked.application.orderDiscountTotal,3.8);assert.equal(stacked.order.total,16.2);assert.equal(stacked.order.discountTotal,3.8);assert.equal(stacked.order.promoPreviousCode,'LEGACY10');
await pg.query("update artessencia_v1_orders set status='Cancelado' where id=$1",[stackedId]);const restored=(await pg.query('select data from artessencia_v1_orders where id=$1',[stackedId])).rows[0].data;assert.equal(restored.total,18);assert.equal(restored.discountTotal,2);assert.equal(restored.promoCode,'LEGACY10');assert.equal(restored.promoPreviousCode,undefined);
console.log('PASS: sequential stacking calculates only the remaining value, separates campaign discount from total discount and restores previous discount/code on cancellation.');


const randomCampaign=await call('create',{data:{...campaign,name:'RANDOM SYNTHETIC — NO REAL LEGAL APPROVAL',state:'draft',distribution:'random',quantity:100,prizes:[{kind:'percent',label:'10% TEST',value:1000,quantity:70,costCents:0},{kind:'fixed',label:'2 EUR TEST',value:200,quantity:30,costCents:0}]}});
const batchId='05c76413-1afc-4bc8-82ec-000000000031';
await assert.rejects(call('state',{campaignId:randomCampaign.id,state:'active'}),/LEGAL_VALIDATION_REQUIRED/);await assert.rejects(call('generate',{campaignId:randomCampaign.id,quantity:100,batchId}),/LEGAL_VALIDATION_REQUIRED/);
await assert.rejects(pg.query('select artessencia_promo_record_legal_v1($1,$2,$3,$4,$5,$6)',[randomCampaign.id,'SYNTHETIC REFERENCE','SYNTHETIC ENTITY','2099-01-01',true,'']),/EXTERNAL_REVIEW_CONFIRMATION_REQUIRED/);
await pg.query('select artessencia_promo_record_legal_v1($1,$2,$3,$4,$5,$6)',[randomCampaign.id,'SYNTHETIC REFERENCE — NOT REAL','SYNTHETIC ENTITY — NOT REAL','2099-01-01',true,'CONFIRMO_VALIDACAO_EXTERNA']);await pg.query('select artessencia_promo_edit_draft_v1($1,$2)',[randomCampaign.id,{...randomCampaign.data,description:'Changed synthetic specification'}]);await assert.rejects(call('state',{campaignId:randomCampaign.id,state:'active'}),/LEGAL_VALIDATION_REQUIRED/);
await pg.query('select artessencia_promo_record_legal_v1($1,$2,$3,$4,$5,$6)',[randomCampaign.id,'SYNTHETIC REVALIDATION','SYNTHETIC ENTITY','2099-01-01',true,'CONFIRMO_VALIDACAO_EXTERNA']);await call('state',{campaignId:randomCampaign.id,state:'active'});
const randomCodes=await call('generate',{campaignId:randomCampaign.id,quantity:100,batchId});assert.equal(randomCodes.length,100);assert.equal(randomCodes.filter(c=>c.prize.kind==='percent').length,70);assert.equal(randomCodes.filter(c=>c.prize.kind==='fixed').length,30);assert.equal(new Set(randomCodes.map(c=>c.code)).size,100);
const sameBatch=await call('generate',{campaignId:randomCampaign.id,quantity:100,batchId});assert.deepEqual(sameBatch.map(c=>c.code),randomCodes.map(c=>c.code));await assert.rejects(call('generate',{campaignId:randomCampaign.id,quantity:50,batchId}),/BATCH_IDEMPOTENCY_CONFLICT/);
await pg.query('select artessencia_promo_record_legal_v1($1,$2,$3,$4,$5,$6)',[randomCampaign.id,'SYNTHETIC REVOCATION','SYNTHETIC ENTITY','2099-01-01',false,'CONFIRMO_VALIDACAO_EXTERNA']);assert.equal((await pg.query('select data from ae_promo_campaigns_v1 where id=$1',[randomCampaign.id])).rows[0].data.state,'draft');
console.log('PASS: random distribution blocked until explicit external-review attestation; quotas 70/30 preserved; same batch replay creates no extra codes; revocation suspends campaign.');
const producedGift=(await pg.query("select code,campaign_id,redemption_order_id from ae_promo_codes_v1 where prize->>'kind'='product'")).rows[0];
await pg.query('insert into artessencia_v1_state(user_id,data,revision) values($1,$2,1)',[uid,{productionRuns:[{id:'TEST-PRODUCED-GIFT',orders:['TEST-1']}]}]);
await pg.query("update artessencia_v1_orders set status='Cancelado' where id=$1",[producedGift.redemption_order_id]);
assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[producedGift.code])).rows[0].state,'used');
await call('transition',{campaignId:producedGift.campaign_id,state:'printed',codes:[producedGift.code]});
assert.equal((await pg.query('select state from ae_promo_codes_v1 where code=$1',[producedGift.code])).rows[0].state,'used');
assert.equal((await pg.query("select count(*)::int as n from ae_promo_events_v1 where code=$1 and action='reprinted'",[producedGift.code])).rows[0].n,1);
console.log('PASS: cancelling after gift production consumes entitlement; reprinting records history without regressing used state.');
const blocked={...campaign,quantity:1,budgetCents:100,prizes:[{kind:'fixed',label:'3 EUROS',value:300,quantity:1,costCents:0}]};
const b=await call('create',{data:blocked}),bc=await call('generate',{campaignId:b.id,quantity:1});
const bid='05c76413-1afc-4bc8-82ec-000000000010';await pg.query('insert into public.artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,bid,'Pedido',20,base]);
await assert.rejects(checkout(bc[0].code,bid),/CAMPAIGN_BUDGET_EXCEEDED/);
assert.equal((await pg.query('select state from public.ae_promo_codes_v1 where code=$1',[bc[0].code])).rows[0].state,'generated');
await pg.query("select set_config('request.jwt.claim.sub','',false)");await assert.rejects(checkout(bc[0].code,bid),/AUTH_REQUIRED/);
console.log('PASS: fixed and voucher discounts, gift quantities/cost snapshots, budget rollback and anonymous rejection.');
console.log('PASS local PostgreSQL: reservation, 10% discount, idempotency, reuse rejected, totals protected, payment consumption, cancellation releases reservation.');
}finally{await pg.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
