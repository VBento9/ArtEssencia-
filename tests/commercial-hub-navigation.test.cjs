const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'..','module-search-shortcut.js'),'utf8');
const ids=['catalogDigital','publication','specialEditions','homepage','visualCatalogs','catalogs','delivery','legal'];
async function setup(account=false,missing=false){
 const errors=[];
 const virtualConsole=new VirtualConsole();
 virtualConsole.on('jsdomError',error=>errors.push(error));
 const pages=['dashboard','products','orders','commercialCalendar',...ids];
 const buttons=pages.filter(id=>!missing||id!=='homepage').map(id=>'<button data-page="'+id+'"><span class="nav-label">'+(id==='catalogDigital'?'Catálogo Digital':id)+'</span></button>').join('');
 const dom=new JSDOM('<div class="sidebar"><nav class="nav" id="nav"><details><summary>Original</summary>'+buttons+'</details></nav><div class="ae-ux-quickbar"><button>Início</button><button>Voltar</button><button>Módulos</button></div></div><div class="page-heading"></div><div id="pageContext"></div><div class="ae-ux-module-panel" hidden><input><button data-close>Fechar</button><div class="ae-ux-module-list"></div></div>'+pages.map(id=>'<section class="screen" id="'+id+'"><input value="preservar"></section>').join(''),{virtualConsole,runScripts:'outside-only',url:'https://example.test/'+(account?'conta':'')});
 const w=dom.window,d=w.document;
 w.pages=pages.map(id=>[id,id]);
 w.matchMedia=()=>Object.assign(new w.EventTarget(),{matches:false});
 w.go=id=>{d.querySelectorAll('.screen').forEach(el=>el.classList.toggle('active',el.id===id));d.dispatchEvent(new w.CustomEvent('ae-intelligence-navigation',{detail:{page:id}}));d.getElementById('pageContext').textContent='GESTÃO';};
 for(const btn of d.querySelectorAll('#nav button'))btn.addEventListener('click',()=>w.go(btn.dataset.page));
 const panel=d.querySelector('.ae-ux-module-panel'),list=panel.querySelector('.ae-ux-module-list');
 d.querySelector('.ae-ux-quickbar').lastElementChild.addEventListener('click',()=>{panel.hidden=false;list.replaceChildren()});
 panel.querySelector('input').addEventListener('input',()=>list.replaceChildren());
 panel.querySelector('[data-close]').addEventListener('click',()=>{panel.hidden=true});
 const original=ids.map(id=>d.querySelector('#nav button[data-page="'+id+'"]'));
 for(const id of ['catalogFamiliesCardV1823','catalogAppearanceCardV1864']){
  const section=d.createElement('section');section.id=id;
  const input=d.createElement('input');input.value='original';section.append(input);
  d.getElementById('catalogDigital').append(section);
 }
 const pub=d.getElementById('publication');
 for(const id of ['publicationSyncTitleV1812','publicationSyncDetailV1812']){
  const p=d.createElement('p');p.id=id;pub.append(p);
 }
 w.loadPublicationRemoteV1812=async()=>{};
 w.commercialEditionStateV1850=ed=>({key:ed.fixtureState,label:ed.fixtureState,rank:ed.fixtureState==='live'?0:1});
 w.commercialReadinessV1850=ed=>({label:ed.fixtureReadiness});
 w.eval(source);
 // Allow the real DOMContentLoaded event, rather than dispatching a synthetic
 // event and destroying the document while its native events are queued.
 if(d.readyState==='loading')await new Promise(resolve=>d.addEventListener('DOMContentLoaded',resolve,{once:true}));
 return {dom,w,d,original,panel,list,errors};
}
test('mantém os destinos e formulários originais e concentra as verificações no Catálogo Digital',async()=>{
 const {dom,d,original,w,errors}=await setup();
 try{
  assert.equal(d.querySelectorAll('#nav button[data-page="catalogDigital"]').length,1);
  assert.equal(d.querySelectorAll('#nav [data-page="commercialHub"],.screen#commercialHub').length,0);
  assert.equal(w.pages.filter(p=>p[0]==='commercialHub').length,0);
  const checks=d.querySelector('#catalogDigital > details#commercialHub');
  assert.ok(checks);
  assert.doesNotMatch(checks.textContent,/Loja Online|Consultar estados na Cloud/i);
  assert.equal(checks.querySelector('[data-channel-status="store"]'),null);
  for(const [i,id] of ids.entries()){
   assert.equal(d.querySelector('#nav button[data-page="'+id+'"]'),original[i]);
   original[i].click();
   assert.equal(d.querySelector('.screen.active').id,id);
   assert.equal(d.querySelector('#'+id+' input').value,'preservar');
   if(['publication','homepage','specialEditions'].includes(id)){
    d.querySelector('#'+id+' .btnrow button').click();
    assert.equal(d.querySelector('.screen.active').id,'catalogDigital');
   }
  }
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});
test('pesquisa sem acentos encontra uma entrada do Catálogo Digital e exclui a antiga Loja',async()=>{
 const {dom,d,w,errors}=await setup();
 try{
  d.getElementById('aeJumpModule').click();
  const search=d.getElementById('aeModulePaletteInput');
  search.value='loja';search.dispatchEvent(new w.Event('input'));
  assert.equal(d.querySelectorAll('.ae-palette-result').length,0);
  search.value='catalogo digital';search.dispatchEvent(new w.Event('input'));
  const rows=d.querySelectorAll('.ae-palette-result');
  assert.equal(rows.length,1);
  assert.equal(rows[0].textContent,'Catálogo Digital');
  rows[0].click();assert.equal(d.querySelector('.screen.active').id,'catalogDigital');
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});
test('não altera Conta nem configurações incompletas',async()=>{
 for(const args of [[true,false],[false,true]]){
  const {dom,d,errors}=await setup(...args);
  try{assert.equal(d.getElementById('commercialHub'),null)}finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[],'Não devem ocorrer erros de execução no DOM');
 }
 }
});

test('atalhos de famílias e aparência reutilizam os editores existentes',async()=>{
 const {dom,w,d,errors}=await setup();
 try{
  for(const id of ['catalogFamiliesCardV1823','catalogAppearanceCardV1864']){
   const section=d.getElementById(id);let scrolled=false;
   section.scrollIntoView=()=>{scrolled=true};
   w.requestAnimationFrame=callback=>callback();
   const button=d.querySelector('#commercialHub button[aria-controls="'+id+'"]');
   assert.ok(button);
   button.click();
   assert.equal(d.querySelector('.screen.active').id,'catalogDigital');
   assert.equal(d.querySelectorAll('#'+id).length,1);
   assert.equal(section.querySelector('input').value,'original');
   assert.equal(scrolled,true);
  }
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});

test('diagnóstico central reutiliza a verificação de publicação e não publica produtos',async()=>{
 const {dom,w,d,errors}=await setup();
 try{
  const calls=[];
  w.loadPublicationRemoteV1812=async force=>{
   calls.push(force);
   d.getElementById('publicationSyncTitleV1812').textContent='1 divergência de publicação';
   d.getElementById('publicationSyncDetailV1812').textContent='Visíveis hoje: 2';
  };
  const host=d.getElementById('commercialPublicationOverview');
  const verify=[...host.querySelectorAll('button')].find(b=>b.textContent==='Verificar publicação');
  verify.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[true]);
  assert.equal(host.querySelector('[role="status"]').textContent,'1 divergência de publicação');
  assert.match(host.textContent,/Visíveis hoje: 2/);
  w.loadPublicationRemoteV1812=async()=>{throw Error('offline')};
  verify.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(host.querySelector('[role="status"]').textContent,'Estado não confirmado');
  assert.equal(verify.disabled,false);
  const review=[...host.querySelectorAll('button')].find(b=>b.textContent==='Consultar publicação');
  review.click();
  assert.equal(d.querySelector('.screen.active').id,'publication');
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});

test('consulta coleções pela RPC existente e mantém a distinção entre planeamento e visibilidade',async()=>{
 const {dom,w,d,errors}=await setup();
 try{
  const calls=[];
  w.cloudUser={id:'isolated-test-user'};
  w.initCloudClient=()=>({rpc:async(name)=>{
   calls.push(name);
   return {data:[
    {name:'Coleção atual',fixtureState:'live',fixtureReadiness:'sem produtos associados'},
    {name:'Coleção futura',fixtureState:'planned',fixtureReadiness:'Datas e produtos definidos'},
    {name:'Coleção terminada',fixtureState:'ended',fixtureReadiness:'Datas e produtos definidos'},
    {name:'Coleção inativa',fixtureState:'off',fixtureReadiness:'fora do Catálogo'}
   ]};
  }});
  const host=d.getElementById('commercialCollectionsOverview');
  const refresh=[...host.querySelectorAll('button')].find(b=>b.textContent==='Consultar coleções');
  refresh.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['artessencia_list_shop_special_editions_admin_v1']);
  assert.match(host.querySelector('[role="status"]').textContent,/A decorrer: 1 · Agendadas: 1 · Terminadas: 1 · Inativas: 1/);
  assert.match(host.textContent,/Coleção atual/);
  assert.match(host.textContent,/sem produtos associados/);
  assert.match(host.textContent,/Coleção futura/);
  assert.doesNotMatch(host.textContent,/Coleção terminada/);
  assert.doesNotMatch(host.textContent,/Coleção inativa/);
  w.initCloudClient=()=>({rpc:async()=>({error:new Error('offline')})});
  refresh.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(host.querySelector('[role="status"]').textContent,'Coleções não confirmadas');
  assert.doesNotMatch(host.textContent,/Coleção atual/);
  assert.equal(refresh.disabled,false);
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});

test('integra o menu e o seletor móvel reais do index.html',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const start=html.indexOf('function moduleTermV1(');
 const end=html.indexOf('function updateTopDateTimeV1906()',start);
 const goStart=html.indexOf('function go(id){');
 const goEnd=html.indexOf('// Owner RPCs already used by the delivery module',goStart);
 assert.ok(start>=0&&end>start&&goStart>=0&&goEnd>goStart);
 const errors=[],virtualConsole=new VirtualConsole();
 virtualConsole.on('jsdomError',error=>errors.push(error));
 const all=['dashboard','products','orders','commercialCalendar',...ids];
 const dom=new JSDOM('<div class="sidebar"><nav class="nav" id="nav"></nav></div><div class="page-heading"><span id="pageTitle"></span><span id="pageContext"></span></div>'+all.map(id=>'<section class="screen" id="'+id+'"></section>').join(''),{virtualConsole,runScripts:'dangerously',url:'https://example.test/'});
 const w=dom.window,d=w.document;
 w.matchMedia=()=>Object.assign(new w.EventTarget(),{matches:false});
 // jsdom 26 não implementa os métodos nativos de <dialog>.
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 w.scrollTo=()=>{};
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 w.requestAnimationFrame=callback=>callback();
 w.businessAccountMode=false;
 w.renderAll=()=>{};
 w.toast=message=>{throw Error(message)};
 for(const name of ['renderPublicationCenterV1812','loadPublicationRemoteV1812','loadCatalogDigitalCenterV160','renderSpecialEditionProductPicker','loadSpecialEditionsAdmin','loadHomepageAdminV12637','loadLegalAdminV1286','renderShopDeliverySettings','renderShopCapacityAgenda','loadDeliveryZonesV197','renderCommercialCalendarV1850'])w[name]=async()=>{};
 try{
  w.eval(html.slice(goStart,goEnd));
  // Persist the actual lexical pages variable in the same scope as the script.
  const script=d.createElement('script');script.textContent=html.slice(start,end);d.body.append(script);
  const external=d.createElement('script');external.textContent=source;d.body.append(external);
  if(d.readyState==='loading')await new Promise(resolve=>d.addEventListener('DOMContentLoaded',resolve,{once:true}));
  const nav=d.getElementById('nav');
  const hubButton=nav.querySelector('[data-page="catalogDigital"]');
  assert.ok(hubButton);
  hubButton.click();
  await Promise.resolve();
  assert.equal(d.getElementById('pageTitle').textContent,'Catálogo Digital');
  assert.equal(d.getElementById('pageContext').textContent,'GESTÃO');
  assert.ok(hubButton.closest('details').open);
  nav.querySelector('[data-page="publication"]').click();
  assert.equal(d.querySelector('.screen.active').id,'publication');
  const quick=d.querySelector('.ae-ux-quickbar');
  quick.lastElementChild.click();
  const panel=d.querySelector('.ae-ux-module-panel');
  assert.equal(panel.open,true);
  const input=panel.querySelector('input');input.value='loja';input.dispatchEvent(new w.Event('input'));
  assert.equal(panel.querySelectorAll('.ae-ux-module-list button').length,0);
  input.value='catalogo digital';input.dispatchEvent(new w.Event('input'));
  assert.equal(panel.querySelectorAll('.ae-ux-module-list button').length,1);
  panel.querySelector('.ae-ux-module-list button').click();
  assert.equal(d.querySelector('.screen.active').id,'catalogDigital');
  assert.equal(panel.open,false);
  quick.children[1].click();
  assert.equal(d.querySelector('.screen.active').id,'publication');
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});
