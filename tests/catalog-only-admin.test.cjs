'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const html=read('index.html');
function extract(s,a,b){
 const pos=s.indexOf(a),end=s.indexOf(b,pos);
 assert.ok(pos>=0 && end>pos,a);
 return s.slice(pos,end);
}
function ui(t,body){
 const dom=new JSDOM(body,{runScripts:'outside-only',url:'https://demo.invalid/'});
 t.after(()=>dom.window.close());
 const w=dom.window;
 Object.assign(w,{$:id=>w.document.getElementById(id),escapeHtml:String,toast(){},cloudUser:{id:'ensaios'},cloudLogMsg(){},
 fetch(){throw Error('Rede desativada')},initCloudClient(){return w.cloudClient}});
 return {w,run:s=>vm.runInContext(s,dom.getInternalVMContext())};
}
test('Estatísticas e comparação usam o Catálogo, incluindo atualização e período personalizado',async t=>{
 const {w,run}=ui(t,extract(html,'<section id="digitalStats"','<section id="reports"'));
 const calls=[];
 w.cloudClient={async rpc(fn,args){
  calls.push([fn,args.p_source]);
  return {data:{totals:{sessions:40,visitors:29,contact_clicks:3,product_views:25,add_to_cart:888},
   top_products:[{name:'Peça',views:25,contacts:3}],daily:[{day:'2026-01-02',visitors:8,product_views:9}]}}}};
 run(extract(html,'let digitalStatsStateV1795=','function renderReports('));
 for(const f of ['digital-stats-decisions-v1966.js','digital-stats-compare-v1967.js'])run(read(f));
 await new Promise(resolve=>setImmediate(resolve));
 await w.loadDigitalStatsV1795();
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(calls,Array(2).fill(['artessencia_analytics_summary_v1','catalog']));
 assert.match(w.$('digitalCompareResultV1967').textContent,/Favoritos/);
 assert.match(w.$('dsExecutiveV1966').textContent,/Catálogo Digital/);
 assert.match(w.$('digitalStatsProductsV1795').textContent,/3 contactos/);
 assert.doesNotMatch(w.$('digitalStats').textContent,/Loja Online|Carrinhos|888/);
 assert.ok(w.$('launchCampaignCardV1813'));
 w.$('digitalStatsPeriodV1795').value='custom';
 w.$('digitalStatsFromV1795').value='2026-01-03';
 w.$('digitalStatsToV1795').value='2026-01-01';
 await w.loadDigitalStatsV1795();
 assert.equal(calls.length,2);
 w.$('digitalStatsToV1795').value='2026-01-05';
 await w.loadDigitalStatsV1795();
 assert.deepEqual(calls,Array(4).fill(['artessencia_analytics_summary_v1','catalog']));
});
test('Estado do Catálogo continua editável e apenas esse canal chega à Cloud', async t=>{
 const {w,run}=ui(t,'<select id="catalogPublicModeV1785"><option>closed</option><option>open</option><option>updating</option></select><textarea id="catalogPublicMessageV1785"></textarea>');
 const calls=[];
 w.cloudClient={async rpc(fn,args){
  calls.push([fn,args.p_channel,args.p_mode]);
  return {data:{mode:args.p_mode||'open',public_message:args.p_message||''}};
 }};
 run(extract(html,'let publicChannelStatusV1785=', 'let catalogAppearanceV1864='));
 await w.loadPublicChannelStatusV1785('store');await w.savePublicChannelStatusV1785('store');
 assert.equal(calls.length,0);
 await w.loadPublicChannelStatusV1785('catalog');
 assert.equal(w.$('catalogPublicModeV1785').value,'open');
 for(const mode of ['closed','updating','open']){
  w.$('catalogPublicModeV1785').value=mode;
  await w.savePublicChannelStatusV1785('catalog');
  assert.deepEqual(calls.at(-1),['artessencia_save_public_channel_status_admin_v1','catalog',mode]);
 }
 assert.equal(calls.length,4);
 assert.equal(w.$('catalogPublicMessageV1785').value,'');
});
test('Uma Box só pode ser publicada, atualizada e retirada no Catálogo',async t=>{
 const src=read('boxes-atelier-ui-v1.js');
 const {w,run}=ui(t,'<div id="themedBoxesGrid"><div class="catalog-pro-card"><div class="body"></div></div></div>');
 const box={id:'ficticia',active:true,name:'Teste',price:12,items:[{code:'DEMO',qty:1}],image:'https://demo.invalid/foto.webp'};
 const changes=[];let row={id:'ficticia',active:true,visible_catalog:false,visible_shop:true};
 w.KEY="db";w.localAccountMismatchV1=()=>false;
 w.db={themedBoxes:[box]};w.localStorage.setItem(w.KEY,JSON.stringify(w.db));w.text=String;w.safe=String;w.confirm=()=>true;w.match=()=>({name:'Ensaio'});
 w.cloudClient={from(table){
  assert.equal(table,'artessencia_boxes_public_v1');
  return {select(fields){
   assert.doesNotMatch(fields,/visible_shop|\*/);
   return {data:[row],eq:()=>({maybeSingle:async()=>({data:row})})};
  },update(patch,opts){
   assert.equal(opts.count,'exact');
   assert.deepEqual(Object.keys(patch).sort(),['updated_at','visible_catalog']);
   return {eq(k,v){assert.equal(row[k],v);return this},select(){
    changes.push(patch.visible_catalog);row={...row,...patch};
    return {count:1,data:[{id:row.id,visible_catalog:row.visible_catalog}]};
   }};
  },async upsert(data){assert.equal(Object.hasOwn(data,'visible_shop'),false);changes.push(data.visible_catalog);row={...row,...data};return {}}};
 }};
 run(extract(src,'let publicRows=new Map()', 'window.aeBoxesRenderPublicV1='));
 await w.reloadPublicBoxesV1();
 assert.equal(w.document.querySelector('[data-ae-publish="shop"]'),null);
 assert.equal(w.document.querySelector('[data-ae-publish="refresh"]'),null);
 await assert.rejects(w.aePublishBoxV1(box.id,'shop'),/Canal indisponível/);
 await assert.rejects(w.aePublishBoxV1(box.id,'refresh'),/não tem uma publicação/);
 for(const channel of ['catalog','refresh','catalog'])await w.aePublishBoxV1(box.id,channel);
 assert.deepEqual(changes,[true,true,false]);
 assert.equal(row.visible_shop,true);
 assert.equal(row.visible_catalog,false);
});
