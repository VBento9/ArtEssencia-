'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
async function start(t) {
 const dom=new JSDOM('<div id="lockScreen" hidden></div><section id="catalogExtrasV1"></section>',{url:'https://ensaio.invalid/',runScripts:'outside-only'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 t.after(()=>dom.window.close());
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 const db={
  stock:[{name:'Caixa ensaio',unit:'un',qty:6,unitCost:.3,min:4},{name:'Saco ensaio',unit:'un',qty:4,unitCost:.2,min:1}],
  products:['A','B','C'].map(code=>({name:'Vela '+code,code,price:8})),
  productRecipes:{A:[{item:'Caixa ensaio',qty:1}],B:[{item:'Caixa ensaio',qty:1}],C:[{item:'Caixa ensaio',qty:2}]}
 };
 const user={id:'12345678-2222-4344-8111-111111111111'};
 const calls=[],config={revision:0,standard:{name:'Incluída',description:'',image:''},options:[]};
 const client={auth:{getUser:async()=>({data:{user}})},rpc:async(name,params)=>{
  if(name==='catalog_extras_admin_v1')return {data:structuredClone(config)};
  assert.equal(name,'catalog_extras_save_v1');
  calls.push(structuredClone(params));assert.equal(params.p_expected_revision,config.revision);
  Object.assign(config,structuredClone(params.p_config));delete config.bag_profiles_version;
  config.revision++;return {data:structuredClone(config)};
 }};
 Object.assign(w,{db,structuredClone,cloudUser:user,unlocked:true,cloudCfg:()=>({url:'https://exemplo.invalid'}),
  localAccountMismatchV1:()=>false,initCloudClient:()=>client,confirm:()=>false,catalogReservedBagsV1:()=>({'Saco ensaio':1}),
  calculatedProductCost:()=>2,productionCommittedNeedsV136:()=>({'Caixa ensaio':3})});
 for(const name of ['catalog-packaging-profiles-v2','packaging-simulator-v1','catalog-extras-admin-v1'])
  w.eval(fs.readFileSync(name+'.js','utf8'));
 const click=text=>{
  const b=all('#catalogExtrasV1 button').find(e=>e.textContent.startsWith(text));
  assert.ok(b&&!b.disabled,text);b.click();
 };
 const change=(input,value)=>{
  assert.ok(input,'campo '+value);input.value=value;
  input.dispatchEvent(new w.Event('input',{bubbles:true}));
  input.dispatchEvent(new w.Event('change',{bubbles:true}));
 };
 const fill=(selector,values)=>{for(const [key,value] of Object.entries(values))change(get(selector+' [data-key="'+key+'"]'),value)};
 click('Gerir opções');await settle();
 return {w,get,all,click,change,fill,config,db,calls};
}
test('Ficha → vários pesos → simulação → gravação explícita e proteção contra ativação involuntária',async t=>{
 const {w,get,all,click,change,fill,config,db,calls}=await start(t),before=JSON.stringify(db);
 click('+ Adicionar caixa');
 fill('.ce-profiles',{name:'Caixa quadrada',w:'10',d:'10',h:'10',g:'150',box_stock:'Caixa ensaio'});
 assert.match(get('.ce-recipe').textContent,/Repor stock/);
 click('Procurar produtos pela ficha');
 assert.match(get('.ce-match').textContent,/quantidade/);
 click('Associar selecionados (2)');
 assert.equal(all('.ce-weights input').length,2);
 change(get('.ce-weights [data-ref="B"]'),'320');
 click('+ Adicionar saco');
 const bag='.ce-rows details:last-child';
 fill(bag,{name:'Kraft médio',price:'0,70',cost:'0,20',stock_ref:'Saco ensaio',style:'Kraft',size:'M',w:22,d:11,h:25,g:470});
 assert.equal(get(bag+' [data-key=active]').checked,false);
 get(bag+' [data-key=boxes] input').click();
 click('Simular embalagens');
 const dialog=get('#packagingSimulatorV1');
 assert.ok(dialog?.open,get('.ce-status').textContent);
 dialog.querySelector('.ps-primary').click();
 assert.match(dialog.textContent,/Kraft/);
 w.packagingSimulatorV1.close();assert.equal(calls.length,0);
 click('Guardar alterações');await settle();
 assert.equal(config.revision,1,get('.ce-status').textContent);
 assert.equal(calls[0].p_config.bag_profiles_version,2);
 assert.equal(config.options[0].active,false);
 assert.deepEqual(config.bag_boxes[0].weights,{B:320});
 assert.deepEqual(config.bag_boxes[0].refs,['A','B']);
 assert.equal(config.bag_boxes[0].stock_ref,'Caixa ensaio');
 assert.equal(w.catalogExtrasEditorV1.dirty(),false);
 get(bag+' [data-key=active]').click();click('Guardar alterações');await settle();
 assert.equal(calls.length,1);assert.equal(config.options[0].active,false);
 assert.equal(JSON.stringify(db),before);
 click('Simular embalagens');assert.ok(get('#packagingSimulatorV1'));
 w.unlocked=false;get('#lockScreen').hidden=false;await settle();
 assert.equal(get('#packagingSimulatorV1'),null);
});
test('Converter um extra ativo para saco retira a disponibilidade até confirmação',async t=>{
 const {get,click,fill}=await start(t);
 click('+ Adicionar opção');
 const bag='.ce-rows details:last-child';
 assert.ok(get(bag+' [data-key=active]').checked);
 fill(bag,{type:'bag'});
 assert.equal(get(bag+' [data-key=active]').checked,false);
});
