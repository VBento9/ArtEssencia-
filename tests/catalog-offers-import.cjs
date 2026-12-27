'use strict';
// BO_ROOT=... CHROMIUM=... node tests/catalog-offers-import.cjs
// Testa apenas o editor e uma sessão simulada. Não carrega clientes nem serviços.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=process.env.BO_ROOT||path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const html='<!doctype html><html lang="pt-PT"><head><meta name="viewport" content="width=device-width, initial-scale=1">'+
 '<style>body{margin:0}'+read('catalog-offers-v1.css')+'</style></head><body>'+
 read('scripts/ofertas-editor.html')+'<script>'+read('catalog-offers-v1.js')+'</script></body></html>';
const cards=[
 ['obrigado','Para agradecer'],['aniversario','Aniversário'],['casa','Casa nova'],
 ['casamento','Casamento'],['batizado','Batizado'],['comunhao','Comunhão e profissão de fé'],
 ['lembranca-aniversario','Aniversário'],['empresas','Empresas']
].map(([id,label],i)=>({id,label,group:i<3?'Ofertas e ocasiões':'Lembrancinhas',name:(i<3?'':'Lembrancinhas · ')+label}));
const ref=i=>'TST-'+String(i).padStart(4,'0');
const lists=[[1,2,3,4],[5,6,7,8],[9,10,11,12],[13,14,15],[15,16,17],[14,1,13],[16,17,18],[18,2,3]].map(g=>g.map(ref));
const groups=Object.fromEntries(cards.map((c,i)=>[c.id,lists[i]]));
const file={titulo:'ArtEssencia · Ofertas e ocasiões',estado:'proposta privada',data_catalogo:'2026-12-21',
 p_groups:Object.fromEntries(cards.map((c,i)=>[c.name,lists[i]]).reverse())};
const initial={revision:'sessao-1',groups:Object.fromEntries(cards.map(c=>[c.id,[]])),plaster:[ref(20),ref(24)]};
const products=Array.from({length:25},(_,i)=>({
 code:ref(i+1),name:i===24?'Base em gesso':'Amostra de ensaio '+(i+1),photo:'',material:i===19||i===21?'Gesso':'Cera',
 materialAlt:i===22?'Gesso':null,category:i===19||i===23?'gesso':null,confirmed:false
}));
async function exercise(browser,width){
 const mobile=width<=768;
 const ctx=await browser.newContext({locale:'pt-PT',offline:true,serviceWorkers:'block',reducedMotion:'reduce',
  isMobile:mobile,hasTouch:mobile,viewport:{width,height:width===360?760:960}});
 const faults=[];
 await ctx.route('**/*',r=>{faults.push('Pedido externo inesperado');return r.abort()});
 const p=await ctx.newPage();
 p.setDefaultTimeout(4000);
 p.on('pageerror',e=>faults.push(e.message));
 const boot=async()=>{
  await p.setContent(html);
  await p.evaluate(({cards,products,initial})=>{
   const state=window.qa={saved:initial,previews:[],writes:[],current:structuredClone(initial),matches:false};
   const copy=structuredClone;
   state.editor=window.createOffersEditorV1({
    cards,products,live:true,cloud:true,loading:()=>false,pending:()=>false,active:()=>true,
    approved:async()=>state.matches,
    reason:code=>code==='TST-0019'?'Indisponível.':products.some(p=>p.code===code)?'':'Ficha indisponível.',
    load:()=>copy(state.current),review:async()=>copy(state.saved),adopt:async s=>copy(s),
    preview:async(d,id)=>state.previews.push({d,id}),
    save:async d=>{state.writes.push(copy(d));throw Error('O ensaio não permite gravação.')}
   });
   state.editor.setMode(false);
  },{cards,products,initial});
 };
 const rows=()=>p.locator('#catalogGiftRows [data-code]').evaluateAll(nodes=>nodes.map(el=>el.dataset.code));
 const clean=async()=>{
  assert.deepEqual(await p.evaluate(()=>qa.writes),[]);
  assert.deepEqual(await p.evaluate(()=>qa.saved),initial);
  assert.deepEqual(faults,[]);
 };
 const layout=async()=>{
  const sizes=await p.evaluate(()=>[document.documentElement, ...document.querySelectorAll('dialog[open]')]
    .map(el=>[el.id||'página',el.scrollWidth,el.clientWidth]));
  for(const [id,w,v] of sizes) assert(w<=v+1,id+' excede a largura '+w+'/'+v);
 };
 const send=async f=>{
  const [dialog]=await Promise.all([p.waitForEvent('filechooser'),p.click('#oe-import')]);
  assert.equal(await dialog.element().getAttribute('id'),'oe-import-file');
  await dialog.setFiles({name:'Sugestoes-simuladas.json',mimeType:'application/json',
    buffer:Buffer.from(typeof f==='string'?f:JSON.stringify(f))});
 };
 const open=async()=>{
  await send(file);
  await p.waitForSelector('#oe-import-review[open] #oe-import-apply:enabled');
  await layout();await clean();
  assert.equal(await p.evaluate(()=>qa.editor.dirty()),false);
 };
 const preview=async()=>{
  await p.click('#oe-preview');
  return p.evaluate(()=>qa.previews.at(-1));
 };
 try{
  await boot();await layout();
  await open();await p.click('#oe-import-cancel');
  assert.deepEqual((await preview()).d,initial);
  assert(await p.isDisabled('#catalogGiftSave'));
  await clean();
  const invalid=[
   ['aprovação sem confirmação',a=>a.estado='seleção aprovada'],
   ['incompleto',a=>delete a.p_groups['Lembrancinhas · Empresas']],
   ['repetido',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(18))],
   ['desconhecido',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(9999))],
   ['indisponível',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(19))],
   ['gesso no nome',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(25))],
   ['gesso alternativo',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(23))],
   ['categoria de gesso',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(24))],
   ['gesso sem categoria',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(22))],
   ['gesso',a=>a.p_groups['Lembrancinhas · Empresas'].push(ref(20))],
   ['alteração de categorias',a=>a.p_plaster=[]],
   ['formato',a=>a.p_groups['Lembrancinhas · Empresas']={}],
   ['chave repetida',null,JSON.stringify(file).replace('"p_groups":{','"p_groups":{"Aniversário":[],')],
   ['inválido',null,'{']
  ];
  for(const [label,mutate,raw] of invalid){
   const f=structuredClone(file);
   if(mutate)mutate(f);
   await p.evaluate(()=>{const s=document.querySelector('#catalogGiftStatus');s.textContent='';s.dataset.state='';});
   await send(mutate?f:raw);
   await p.waitForFunction(()=>document.querySelector('#catalogGiftStatus').dataset.state==='error'||
     document.querySelector('#oe-import-review[open] #oe-import-apply'));
   if(await p.isVisible('#oe-import-review[open]')){
    assert(await p.isDisabled('#oe-import-apply'),label);
    await p.click('#oe-import-cancel');
   }
   assert.deepEqual((await preview()).d,initial,label);
   assert.equal(await p.evaluate(()=>qa.editor.dirty()),false,label);
   await clean();
  }
  await p.click('#oe-results [data-code="TST-0001"] [data-action=add]');
  assert(await p.isHidden('#oe-import')||await p.isDisabled('#oe-import'));
  assert.deepEqual(await rows(),[ref(1)]);
  await p.click('#catalogGiftRows [data-action=remove]');
  assert.deepEqual((await preview()).d,initial);
  await clean();
  await open();
  await p.evaluate(()=>qa.saved.revision='sessao-2');
  await p.click('#oe-import-apply');
  await p.waitForSelector('#oe-import-review[open] #oe-import-apply:disabled');
  assert.match(await p.innerText('#oe-import-review'),/mudou|alterad|alteraç|versão|atualiza|conflito|confirmar/i);
  await p.click('#oe-import-cancel');
  assert.deepEqual((await preview()).d,initial);
  await p.evaluate(()=>qa.saved.revision='sessao-1');
  await clean();
  await boot();
  await p.evaluate(()=>qa.matches=true);
  await send({...file,estado:'seleção aprovada'});
  await p.waitForSelector('#oe-import-review[open] #oe-import-apply:enabled');
  assert.match(await p.innerText('#oe-import-review'),/Seleção aprovada/);
  await p.click('#oe-import-cancel');
  assert.deepEqual((await preview()).d,initial);
  await clean();
  await open();await p.click('#oe-import-apply');
  await p.waitForSelector('#oe-import-undo:enabled');
  assert.deepEqual((await preview()).d.groups,groups);
  assert(await p.isHidden('#oe-import')||await p.isDisabled('#oe-import'));
  await p.click('#oe-import-undo');
  assert.deepEqual((await preview()).d,initial);
  assert.equal(await p.evaluate(()=>qa.editor.dirty()),false);
  assert(await p.isDisabled('#catalogGiftSave'));
  await clean();
  await open();await p.click('#oe-import-apply');
  await p.waitForSelector('#catalogGiftSave:enabled');
  assert(await p.evaluate(()=>qa.editor.dirty()));
  const expected={...initial,groups:structuredClone(groups)};
  for(const c of cards){
   const nested=c.group==='Lembrancinhas';
   await p.selectOption('#oe-card',nested?'lembrancinhas':c.id);
   if(nested)await p.selectOption('#oe-occasion',c.id);
   assert.deepEqual(await rows(),groups[c.id],c.name);
   assert.deepEqual(await preview(),{id:c.id,d:expected});
   await layout();
  }
  await p.click('#catalogGiftRows [data-action=down]:enabled');
  expected.groups.empresas=[ref(2),ref(18),ref(3)];
  assert(await p.isHidden('#oe-import')||await p.isDisabled('#oe-import'));
  assert.deepEqual((await preview()).d,expected);
  await p.click('#catalogGiftRows [data-action=remove]');
  expected.groups.empresas.shift();
  assert.deepEqual((await preview()).d,expected);
  await clean();
  await p.evaluate(()=>{
   qa.current.revision='sessao-2';qa.current.groups.casa=['TST-0021'];qa.editor.applyLatest();
  });
  assert(await p.isVisible('#oe-compare'));
  assert(await p.isDisabled('#catalogGiftSave'));
  assert.deepEqual((await preview()).d,expected);
  await clean();
  console.log('OK · '+width+' px · 8 ocasiões e 27 posições, cancelamento, anulação, recusas, alteração de ordem, remoção, conflito, sem rede e sem gravações');
 } finally {await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage']});
 try {for(const width of [360,768,1366])await exercise(browser,width)}finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
