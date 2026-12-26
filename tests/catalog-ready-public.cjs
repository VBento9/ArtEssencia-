'use strict';
// Fixture local sem acesso à rede. AE_BASELINE_SQL aponta às cinco definições
// de leitura da revisão de referência e não contém registos.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const test=require('node:test');
// Para repetir o ensaio, exportar apenas o texto de pg_get_functiondef (sem dados)
// das funções artessencia_catalog_fragrance_usable_v1, artessencia_catalog_fragrance_dose_v1,
// catalog_fragrance_balances_v1, catalog_fragrance_projection_v2 e store_public_catalog_v1.
// Concatenar na ordem acima com ponto e vírgula e usar o caminho da exportação local.
const sql=name=>fs.readFileSync(path.resolve(__dirname,'../supabase/sql/'+name+'.sql'),'utf8');
test('Catálogo público, venda de unidade pronta e compatibilidade',{skip:!process.env.AE_BASELINE_SQL&&'Faltam definições SQL de referência'},async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await db.exec(`
 create role anon;
 create role authenticated;
 create schema ae_promo_private;
 create table store_owner(user_id text,active boolean,created_at date);
 create table artessencia_v1_state(user_id text,data jsonb);
 create table artessencia_v1_orders(user_id text,data jsonb,status text);
 create table artessencia_shop_special_editions(user_id text,active boolean,starts_at date,ends_at date,data jsonb);
 create table artessencia_v1_products(user_id text,id text,price numeric,data jsonb);
 create table store_products(id text,backoffice_product_id text,code text,slug text,name text,description text,category_id text,price_online numeric,image_url text,customizable boolean,personalization jsonb,active boolean,available boolean,sort_order int);
 create table store_categories(id text,name text,slug text,sort_order int,active boolean);
 insert into store_owner values ('atelier',true,current_date);
 insert into store_categories values ('cat','Velas','velas',1,true);
 `);
 await db.exec(fs.readFileSync(process.env.AE_BASELINE_SQL,'utf8'));
 const ready={id:'a',name:'Lavanda & Camomila'},make={id:'b',name:'Frutos Vermelhos'};
 const opts={fragrance:{enabled:true,required:true,referenceIdsV1:['a','b']}};
 const bp={code:'VEL',personalizationV1773:opts,publicCharacteristics:{publicStatus:'available'}};
 const entry={id:'lot1',kind:'ready_stock',mode:'already',total:1,products:[{code:'VEL',qty:1}],fragranceSelectionV1:[{...ready,qty:1,unit:'ml',quantityPerUnit:5}],fragranceLibraryPolicyV1:'already_accounted'};
 const state={productionRuns:[entry],stock:[{name:'Fragrância',qty:50,unit:'ml'}],productRecipes:{VEL:[{item:'Fragrância',qty:5,unit:'ml'}]},settings:{manualFragranceLibraryV1:[ready,make].map((x,i)=>({...x,catalogMinimumUnitsV1:30000,movements:[{type:'refill',delta:i*50000}]}))}};
 await db.query("insert into artessencia_v1_state values ('atelier',$1)",[state]);
 await db.query("insert into artessencia_v1_products values ('atelier','bp', 9,$1)",[bp]);
 await db.query("insert into store_products values ('1','bp','VEL','vela','Vela','Vela em lata','cat',9,null,true,$1,true,true,1)",[opts]);
 const live=async()=>{await db.exec('set role anon');try{return (await db.query('select public.store_public_catalog_v1() as d')).rows[0].d}finally{await db.exec('reset role')}};
 // A publicação X001 oculta ligações quebradas. A revisão anterior também
 // é suportada e não pode passar a divulgar stock por associação apenas ao código.
 const linked=await live();
 await db.exec("update store_products set backoffice_product_id='inexistente'");
 const brokenBefore=await live();
 await db.exec("update store_products set backoffice_product_id='bp'");
 const old=await live();assert.deepEqual(old,linked);
 await db.exec('begin;'+sql('catalog_ready_fragrances_v1')+'\n'+sql('catalog_ready_public_v1')+'\ncommit;');
 const output=await live(),product=output.products[0];
 assert.deepEqual(product.readyFragrancesV1,[ready]);
 assert.deepEqual(product.personalization.fragrance.referencesV1,[make]);
 delete product.readyFragrancesV1;assert.deepEqual(output,old);
 assert.equal(JSON.stringify(output).includes('lot1'),false);
 await db.exec("update store_products set backoffice_product_id='inexistente'");
 const brokenAfter=await live();
 assert.equal(brokenAfter.products.length,brokenBefore.products.length);
 for(const row of brokenAfter.products)assert.equal(row.readyFragrancesV1,null);
 await db.exec("update store_products set backoffice_product_id='bp'");
 const sale={id:'sale',source:'direct_sale',items:[{code:'VEL',qty:1,readyStockTracked:true}]};
 await db.query("insert into artessencia_v1_orders values ('outro',$1,'Entregue')",[sale]);
 assert.deepEqual((await live()).products[0].readyFragrancesV1,[ready]);
 await db.query("insert into artessencia_v1_orders values ('atelier',$1,'Entregue')",[sale]);
 assert.deepEqual((await live()).products[0].readyFragrancesV1,[]);
 await db.exec("delete from artessencia_v1_orders where user_id='atelier'");
 for(const status of ['temporarily_sold_out','prelaunch','']){
  await db.query("update artessencia_v1_products set data=$1",[{...bp,publicCharacteristics:{publicStatus:status}}]);
  assert.equal((await live()).products[0].readyFragrancesV1,null);
 }
 await db.query('update artessencia_v1_products set data=$1',[bp]);
 await db.exec("update store_products set available=false");
 assert.equal((await live()).products.length,0);
 await db.exec("update store_products set available=true");
 await db.query("insert into artessencia_shop_special_editions values ('atelier',false,null,null,$1)",[{products:[{id:'bp',exclusive:true}]}]);
 assert.equal((await live()).products.length,0);
 await db.exec("update artessencia_shop_special_editions set active=true");
 assert.deepEqual((await live()).products[0].readyFragrancesV1,[ready]);
 await db.query('update store_products set personalization=$1',[{fragrance:{...opts.fragrance,referenceIdsV1:['b']}}]);
 assert.equal((await live()).products[0].readyFragrancesV1,null);
 await assert.rejects(db.exec(sql('catalog_ready_public_v1')),/REVIEW_CURRENT_CATALOG/);
});
