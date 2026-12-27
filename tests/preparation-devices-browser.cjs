'use strict';
// CHROMIUM_PATH=/caminho/para/chromium node tests/preparation-devices-browser.cjs
// Duas janelas isoladas usam a função SQL do projeto numa única base PostgreSQL em memória.
const {PGlite}=require('@electric-sql/pglite');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const owner='20000000-0000-4000-8000-000000000311';
const order={id:'ENS-279',_rid:'20000000-0000-4000-8000-000000000312',status:'Pronta',
 delivery:'2090-10-25',box:'Caixa de oferta',boxes:1,
 items:[{code:'V',name:'Vela de ensaio',qty:2,fragrance:'Lavanda'}]};
const html=read('index.html');
const section=html.slice(html.indexOf('<section id="production"'),html.indexOf('<section id="costs"',html.indexOf('<section id="production"')));
const pageSource='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
 '<style>body{margin:12px;font-family:Arial}.production-section-v1729[hidden]{display:none}</style>'+
 '<div id="authGateV1880" class="hidden"></div>'+section;
async function device(browser,db,width){
 const ctx=await browser.newContext({locale:'pt-PT',offline:true,serviceWorkers:'block',
   viewport:{width,height:900},isMobile:width<600,hasTouch:width<600});
 await ctx.route('**/*',r=>r.request().url()==='https://ensaio.invalid/'?
   r.fulfill({contentType:'text/html; charset=utf-8',body:pageSource}):r.abort());
 const page=await ctx.newPage(),errors=[];
 page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(e.message));
 await page.exposeFunction('callLocal',async(name,args)=>{
  assert.equal(name,'artessencia_preparation_v1');
  const data=await db.query('select public.artessencia_preparation_v1($1::uuid,$2::jsonb,$3::jsonb) result',
   [args.p_user,JSON.stringify(args.p_orders),args.p_change===null?null:JSON.stringify(args.p_change)]);
  return {data:data.rows[0].result};
 });
 await page.goto('https://ensaio.invalid/');
 await page.evaluate(({owner,order})=>{
  document.getElementById('production').classList.add('active');
  document.getElementById('prodDate').value=order.delivery;
  Object.assign(window,{db:{orders:[order]},cloudUser:{id:owner},cloudClient:{rpc:window.callLocal},
   orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false,relIsOrderPending:()=>false,
   productionDayOrdersV12653:()=>[order],orderAlreadyProducedIds:()=>new Set(),productionLineIgnoredV148:()=>false,
   productionProductForLineV130:()=>({code:'V',productionType:'wax_mold'}),orderSnapshotLineV1757:()=>null,
   productManufacturedV130:()=>true,productionRecipeForOrderLineV1757:()=>[],catalogReplacesBoxV1:()=>false,
   productionOrderBoxesV12653:()=>1,directOrderLineInstructionsV19158:l=>[l.fragrance]});
 },{owner,order});
 await page.addStyleTag({content:read('preparation-pack-v1.css')});
 for(const name of ['production-compact-ui.js','preparation-pack-v1.js'])await page.addScriptTag({content:read(name)});
 await page.locator('#ppOpenV1').click();
 const panel=page.locator('#preparationPackV1'),ticks=panel.locator('.pp-line input');
 const wait=()=>panel.locator('.pp-line input:enabled').first().waitFor();
 const values=async()=>{await wait();return ticks.evaluateAll(xs=>xs.map(x=>x.checked))};
 const change=async n=>{await ticks.nth(n).click();await wait()};
 await wait();
 assert.equal(await ticks.count(),2);
 assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
 return {page,ctx,panel,values,change,errors};
}
(async()=>{
 const db=new PGlite();
 let browser;
 try{
  await db.exec(`create role anon; create role authenticated;
   create schema auth; create function auth.uid() returns uuid language sql stable as $$select '${owner}'::uuid$$;
   grant usage on schema auth to authenticated;
   create table public.artessencia_v1_orders (id uuid primary key,user_id uuid,data jsonb,status text,due_at timestamptz);
   grant select,update on public.artessencia_v1_orders to authenticated;`);
  await db.exec('begin;\n'+read('supabase/sql/preparation_checks_v1.sql')+'\ncommit;');
  await db.query('insert into public.artessencia_v1_orders(id,user_id,data,status) values($1,$2,$3::jsonb,$4)',
   [order._rid,owner,JSON.stringify(order),order.status]);
  await db.exec('set role authenticated');
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-background-networking','--disable-dev-shm-usage']});
  const tablet=await device(browser,db,820),phone=await device(browser,db,390);
  await tablet.change(0);
  await phone.change(1);
  assert.match(await phone.panel.innerText(),/Outro dispositivo/);
  assert.deepEqual(await phone.values(),[true,false]);
  await phone.change(1);
  await tablet.panel.locator('.pp-refresh').click();
  assert.deepEqual(await tablet.values(),[true,true]);
  await phone.ctx.close();
  const resumed=await device(browser,db,390);
  assert.deepEqual(await resumed.values(),[true,true]);
  await resumed.change(0);
  assert.deepEqual(await resumed.values(),[false,true]);
  assert.deepEqual((await db.query('select data from public.artessencia_v1_orders')).rows[0].data,order);
  assert.deepEqual([...tablet.errors,...phone.errors,...resumed.errors],[]);
  console.log('OK · tablet 820 px e telemóvel 390 px, concorrência, retoma, desmarcação e encomenda intacta');
 }finally{await browser?.close();await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
