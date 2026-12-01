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
 const buttons=pages.filter(id=>!missing||id!=='legal').map(id=>'<button data-page="'+id+'"><span class="nav-label">'+id+'</span></button>').join('');
 const dom=new JSDOM('<div class="sidebar"><nav class="nav" id="nav"><details><summary>Original</summary>'+buttons+'</details></nav><div class="ae-ux-quickbar"><button>Início</button><button>Voltar</button><button>Módulos</button></div></div><div class="page-heading"></div><div id="pageContext"></div><div class="ae-ux-module-panel" hidden><input><button data-close>Fechar</button><div class="ae-ux-module-list"></div></div>'+pages.map(id=>'<section class="screen" id="'+id+'"><input value="preservar"></section>').join(''),{virtualConsole,runScripts:'outside-only',url:'https://example.test/'+(account?'conta':'')});
 const w=dom.window,d=w.document;
 w.pages=pages.map(id=>[id,id]);
 w.matchMedia=()=>({matches:false});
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
test('centraliza oito módulos e preserva os botões e formulários originais',async()=>{
 const {dom,d,original,w,errors}=await setup();
 try{
  const group=d.querySelector('#nav button[data-page="commercialHub"]').closest('details');
  assert.equal(group.querySelectorAll('button[data-page]').length,9);
  for(const [i,id] of ids.entries()){
   assert.equal(group.querySelector('button[data-page="'+id+'"]'),original[i]);
   original[i].click();
   assert.equal(d.querySelector('.screen.active').id,id);
   assert.equal(d.querySelector('#'+id+' input').value,'preservar');
   d.querySelector('#'+id+' .btnrow button').click();
   assert.equal(d.querySelector('.screen.active').id,'commercialHub');
  }
  assert.equal(w.pages.filter(p=>p[0]==='commercialHub').length,1);
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[],'Não devem ocorrer erros de execução no DOM');
 }
});
test('abre o centro pela pesquisa de módulos do telemóvel',async()=>{
 const {dom,d,w,panel,list,errors}=await setup();
 try{
  d.querySelector('.ae-ux-quickbar').lastElementChild.click();
  const search=panel.querySelector('input');
  search.value='loja';search.dispatchEvent(new w.Event('input'));
  assert.equal(list.querySelectorAll('[data-commercial-hub-link]').length,1);
  search.value='stock';search.dispatchEvent(new w.Event('input'));
  assert.equal(list.querySelector('[data-commercial-hub-link]'),null);
  search.value='';search.dispatchEvent(new w.Event('input'));
  list.querySelector('[data-commercial-hub-link]').click();
  assert.equal(panel.hidden,true);
  assert.equal(d.querySelector('.screen.active').id,'commercialHub');
  await Promise.resolve();
  assert.equal(d.getElementById('pageContext').textContent,'CATÁLOGO & LOJA');
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[],'Não devem ocorrer erros de execução no DOM');
 }
});
test('pesquisa global encontra Catálogo & Loja',async()=>{
 const {dom,d,w,errors}=await setup();
 try{
  d.getElementById('aeJumpModule').click();
  const search=d.getElementById('aeModulePaletteInput');
  search.value='catálogo & loja';search.dispatchEvent(new w.Event('input'));
  const row=d.querySelector('.ae-palette-result');
  assert.equal(row.textContent,'Catálogo & Loja');
  row.click();assert.equal(d.querySelector('.screen.active').id,'commercialHub');
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[],'Não devem ocorrer erros de execução no DOM');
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

test('consulta estados independentes sem gravar dados ou modificar formulários',async()=>{
 const {dom,w,d,errors}=await setup();
 try{
  const calls=[];
  w.cloudUser={id:'isolated-test-user'};
  w.initCloudClient=()=>({rpc:async(name,args)=>{
   calls.push({name,args});
   return {data:{mode:args.p_channel==='catalog'?'open':'closed'}};
  }});
  const refresh=[...d.querySelectorAll('#commercialHub button')].find(b=>b.textContent==='Consultar estados na Cloud');
  refresh.click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(d.querySelector('[data-channel-status="catalog"]').textContent,'Aberto · confirmado pela Cloud');
  assert.equal(d.querySelector('[data-channel-status="store"]').textContent,'Fechado · confirmado pela Cloud');
  assert.deepEqual(calls.map(c=>c.name),['artessencia_public_channel_status_admin_v1','artessencia_public_channel_status_admin_v1']);
  assert.equal(d.querySelector('#catalogDigital input').value,'preservar');
  assert.equal(d.querySelector('#delivery input').value,'preservar');
  w.initCloudClient=()=>({rpc:async()=>({error:new Error('offline')})});
  refresh.click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(d.querySelector('[data-channel-status="store"]').textContent,'Estado não confirmado');
  assert.equal(refresh.disabled,false);
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[],'Não devem ocorrer erros de execução no DOM');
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
  const review=[...host.querySelectorAll('button')].find(b=>b.textContent==='Rever produtos');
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
 const start=html.indexOf("const pages=[['dashboard','Dashboard']");
 const end=html.indexOf('function updateTopDateTimeV1906()',start);
 const goStart=html.indexOf('function go(id){');
 const goEnd=html.indexOf('// Owner RPCs already used by the delivery module',goStart);
 assert.ok(start>=0&&end>start&&goStart>=0&&goEnd>goStart);
 const errors=[],virtualConsole=new VirtualConsole();
 virtualConsole.on('jsdomError',error=>errors.push(error));
 const all=['dashboard','products','orders','commercialCalendar',...ids];
 const dom=new JSDOM('<div class="sidebar"><nav class="nav" id="nav"></nav></div><div class="page-heading"><span id="pageTitle"></span><span id="pageContext"></span></div>'+all.map(id=>'<section class="screen" id="'+id+'"></section>').join(''),{virtualConsole,runScripts:'dangerously',url:'https://example.test/'});
 const w=dom.window,d=w.document;
 w.matchMedia=()=>({matches:false});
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
  const hubButton=nav.querySelector('[data-page="commercialHub"]');
  assert.ok(hubButton);
  hubButton.click();
  await Promise.resolve();
  assert.equal(d.getElementById('pageTitle').textContent,'Catálogo & Loja');
  assert.equal(d.getElementById('pageContext').textContent,'CATÁLOGO & LOJA');
  assert.ok(hubButton.closest('details').open);
  nav.querySelector('[data-page="publication"]').click();
  assert.equal(d.querySelector('.screen.active').id,'publication');
  const quick=d.querySelector('.ae-ux-quickbar');
  quick.lastElementChild.click();
  const panel=d.querySelector('.ae-ux-module-panel');
  const input=panel.querySelector('input');input.value='loja';input.dispatchEvent(new w.Event('input'));
  panel.querySelector('[data-commercial-hub-link]').click();
  assert.equal(d.querySelector('.screen.active').id,'commercialHub');
  assert.equal(panel.hidden,true);
  quick.children[1].click();
  assert.equal(d.querySelector('.screen.active').id,'publication');
 }finally{
  await new Promise(resolve=>setImmediate(resolve));
  dom.window.close();
  assert.deepEqual(errors,[]);
 }
});
