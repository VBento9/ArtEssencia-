// Local disposable PostgreSQL/WASM: no production or remote database access.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
(async()=>{const pg=new PGlite();try{
await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create table public.artessencia_v1_orders(user_id uuid,id uuid,status text,total numeric,data jsonb,primary key(user_id,id));create table public.artessencia_v1_products(user_id uuid,id uuid,data jsonb,updated_at timestamptz);`);
await pg.exec(fs.readFileSync('sql/promotional-campaigns-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-redemptions-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-report-v1.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-campaign-management-v2.sql','utf8'));
await pg.exec(fs.readFileSync('sql/promotional-campaign-hardening-v1.sql','utf8'));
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
const blocked={...campaign,quantity:1,budgetCents:100,prizes:[{kind:'fixed',label:'3 EUROS',value:300,quantity:1,costCents:0}]};
const b=await call('create',{data:blocked}),bc=await call('generate',{campaignId:b.id,quantity:1});
const bid='05c76413-1afc-4bc8-82ec-000000000010';await pg.query('insert into public.artessencia_v1_orders values($1,$2,$3,$4,$5)',[uid,bid,'Pedido',20,base]);
await assert.rejects(checkout(bc[0].code,bid),/CAMPAIGN_BUDGET_EXCEEDED/);
assert.equal((await pg.query('select state from public.ae_promo_codes_v1 where code=$1',[bc[0].code])).rows[0].state,'generated');
await pg.query("select set_config('request.jwt.claim.sub','',false)");await assert.rejects(checkout(bc[0].code,bid),/AUTH_REQUIRED/);
console.log('PASS: fixed and voucher discounts, gift quantities/cost snapshots, budget rollback and anonymous rejection.');
console.log('PASS local PostgreSQL: reservation, 10% discount, idempotency, reuse rejected, totals protected, payment consumption, cancellation releases reservation.');
}finally{await pg.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
