'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync('pwa-update.js','utf8');
const start=src.indexOf(' function pwaDurableSnapshotV19187(){');
const end=src.indexOf(' function reloadFresh(){',start);
assert.ok(start>0&&end>start,'O fluxo de recuperação deve existir');
const definitions=src.slice(start,end);
function makeFixture({initial,live,saveResult=true,backupAvailable=true,busy=false}={}){
 const storage=new Map([['data',JSON.stringify(initial??{})]]);
 const messages=[];
 const downloads=[];
 let saves=0,reloads=0,confirmed=0;
 const context={
   KEY:'data',db:live??{}, localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
   backupBlob:backupAvailable?()=>({size:42}):undefined,
   backupFileName:()=> 'recuperacao.json',
   downloadBlob:(blob,name)=>downloads.push(name),
   confirm:()=>{confirmed++;return true},
   save:()=>{saves++;if(saveResult)storage.set('data',JSON.stringify(context.db));return saveResult},
   cloudBusy:busy,cloudPushRunning:false,productSyncBusyV19104:false,cloudHydrating:false,
   hasRestorePendingV12645:()=>false,
   bannerMessage:msg=>messages.push(msg),
   reloadFresh:()=>{reloads++}
 };
 const names=Object.keys(context),values=Object.values(context);
 const get=new Function(...names,definitions+'\nreturn {durable:pwaDurableSnapshotV19187,backup:pwaExportBeforeUpdateV19187,persist:pwaPersistBeforeUpdateV19187};')(...values);
 return {get,live:context.db,storage,messages,downloads,stats:()=>({saves,reloads,confirmed})};
}
test('estado diferente exige backup antes de guardar',()=>{
 const f=makeFixture({initial:{a:1},live:{a:2}});
 assert.equal(f.get.durable(),false);
 assert.equal(f.get.persist(),false);
 assert.equal(f.stats().saves,0);
});
test('backup e gravação local permitem atualizar sem limpar o armazenamento',()=>{
 const f=makeFixture({initial:{a:1},live:{a:2}});
 assert.equal(f.get.backup(),true);
 assert.equal(f.downloads.length,1);
 assert.equal(f.get.persist(),true);
 assert.equal(f.get.durable(),true);
 assert.equal(f.stats().reloads,1);
});
test('mudança posterior ao backup exige novo ficheiro de recuperação',()=>{ 
 const f=makeFixture({initial:{a:1},live:{a:2}});
 assert.equal(f.get.backup(),true);
 f.get.durable();
 // Mutação de memória após o download torna a cópia anterior obsoleta.
 f.live.a=3;
 assert.equal(f.get.persist(),false);
 assert.equal(f.stats().saves,0);
 assert.equal(f.stats().reloads,0);
 assert.match(f.messages.at(-1),/mudaram depois do backup/);
});
test('falha de gravação não permite atualizar',()=>{
 const f=makeFixture({initial:{a:1},live:{a:2},saveResult:false});
 assert.equal(f.get.backup(),true);
 assert.equal(f.get.persist(),false);
 assert.equal(f.stats().reloads,0);
});
test('operação Cloud em curso bloqueia recuperação',()=>{
 const f=makeFixture({initial:{a:1},live:{a:2},busy:true});
 assert.equal(f.get.backup(),true);
 assert.equal(f.get.persist(),false);
 assert.equal(f.stats().saves,0);
});
test('backup indisponível impede recuperação',()=>{
 const f=makeFixture({initial:{a:1},live:{a:2},backupAvailable:false});
 assert.equal(f.get.backup(),false);
 assert.equal(f.get.persist(),false);
 assert.equal(f.stats().reloads,0);
});

const vm=require('node:vm');
async function openUpdate(){
 const elements=new Map(),events={},session=new Map(),timers=[];
 const stats={downloads:0,saves:0,navigations:0};
 function el(){
  return {style:{},dataset:{},children:[],disabled:false,setAttribute(k,v){this[k]=v},
   append(...children){for(const x of children){x.parent=this;this.children.push(x)}},
   remove(){if(this.id)elements.delete(this.id);if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)},
   querySelector(selector){
    return this.children.find(x=>selector==='button'?!!x.onclick:selector==='[data-ae-update-recovery]'?x[selector.slice(1,-1)]:x.dataset.aeUpdateStatus);
   }};
 }
 const body=el();body.append=x=>elements.set(x.id,x);
 const c={URL,APP_VERSION:'1.9.260',KEY:'demo',db:{note:'Verde'},cloudUser:{id:'A'},
  stored:'{"note":"Verde"}',localStorage:{getItem:k=>k==='demo'?c.stored:null},
  sessionStorage:{getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},
  navigator:{onLine:true},cloudBusy:false,cloudMeta:()=>({}),hasRestorePendingV12645:()=>false,
  orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false,
  backupBlob:()=>({size:12}),backupFileName:()=> 'ensaio.json',downloadBlob(){stats.downloads++},
  save(){stats.saves++;c.stored=JSON.stringify(c.db);return true},confirm:()=>true,
  location:{protocol:'https:',href:'https://local.invalid/?origem=teste#orders',replace(){stats.navigations++}},
  window:{addEventListener:(name,fn)=>{(events[name]??=[]).push(fn)}},
  document:{querySelector:()=>null,getElementById:id=>elements.get(id),visibilityState:'visible',body,createElement:el,addEventListener(){}},
  fetch:async()=>({ok:true,json:async()=>({app:'1.9.261',channel:'artessencia-backoffice-stable'})}),
  setInterval(){},setTimeout(fn){timers.push(fn)},console:{warn(){}}};
 vm.runInNewContext(src,c);
 await new Promise(resolve=>setImmediate(resolve));
 const box=elements.get('ae-update-available');
 const fire=async(name,event={})=>{for(const handler of events[name]||[])await handler(event)};
 return {c,stats,fire,box,button:box.querySelector('button'),recovery:()=>box.querySelector('[data-ae-update-recovery]'),
  message:()=>box.querySelector('[data-ae-update-status]').textContent,
  tick:()=>timers.splice(0).forEach(fn=>fn())};
}
test('a atualização aguarda pela capa, mesmo depois de preparar uma cópia local',async()=>{
 const f=await openUpdate();
 let dirty=true,busy=false;
 f.c.catalogCoverEditorV1={dirty:()=>dirty,saving:()=>busy};
 f.button.onclick();
 assert.match(f.message(),/Guarda a capa/);
 assert.equal(f.stats.navigations,0);
 f.c.db.note='Nova edição';f.button.onclick();
 const [backup,persist]=f.recovery().children;
 backup.onclick();persist.onclick();
 assert.equal(f.stats.saves,0);
 dirty=false;busy=true;persist.onclick();
 assert.match(f.message(),/a ser guardada/);
 assert.equal(f.stats.navigations,0);
 busy=false;f.c.homepageWritesV1=1;persist.onclick();
 assert.equal(f.stats.saves,0);
 f.c.homepageWritesV1=0;persist.onclick();
 assert.equal(f.stats.navigations,1);
});
test('Cloud ocupada bloqueia a atualização mesmo com cópia local idêntica',async()=>{
 const f=await openUpdate();
 f.c.cloudBusy=true;f.button.onclick();assert.equal(f.stats.navigations,0);
 assert.match(f.message(),/em curso/);
 f.c.cloudBusy=false;f.button.onclick();assert.equal(f.stats.navigations,1);
});
test('se o utilizador cancelar a saída, pode voltar a tentar sem perder o rascunho',async()=>{
 const f=await openUpdate();
 f.button.onclick();assert.equal(f.stats.navigations,1);assert.equal(f.button.disabled,true);
 await f.fire('beforeunload',{defaultPrevented:true});f.tick();await f.fire('focus');
 assert.equal(f.button.disabled,false);assert.equal(f.button.textContent,'Tentar novamente');
 assert.equal(f.stats.navigations,1);assert.equal(f.c.db.note,'Verde');
 f.button.onclick();assert.equal(f.stats.navigations,2);
});
test('a falha de navegação permite repetir mesmo sem ligação e sem sessionStorage',async()=>{
 const f=await openUpdate();
 f.c.sessionStorage.setItem=()=>{throw Error('sem espaço')};
 f.c.location.replace=()=>{throw Error('saída recusada')};
 f.button.onclick();f.c.navigator.onLine=false;f.tick();
 assert.equal(f.button.disabled,false);assert.equal(f.button.textContent,'Tentar novamente');
 assert.equal(f.stats.saves,0);
});
test('a recuperação aparece uma única vez se a edição mudar depois do aviso',async()=>{
 const f=await openUpdate();
 assert.ok(!f.recovery());f.c.db.note='Nova fita';f.button.onclick();
 assert.equal(f.stats.navigations,0);assert.equal(f.stats.saves,0);
 const tools=f.recovery();assert.ok(tools);assert.equal(tools.children.length,2);
 await f.fire('focus');f.button.onclick();assert.equal(f.recovery(),tools);
 assert.equal(f.box.children.filter(node=>node['data-ae-update-recovery']).length,1);
 const [backup,persist]=tools.children;
 persist.onclick();assert.equal(f.stats.saves,0);backup.onclick();assert.equal(f.stats.downloads,1);
 f.c.db.note='Outra cor';persist.onclick();assert.equal(f.stats.saves,0);
 backup.onclick();persist.onclick();assert.equal(f.stats.saves,1);assert.equal(f.stats.navigations,1);
 assert.equal(JSON.parse(f.c.stored).note,'Outra cor');assert.ok(!f.recovery());
});
test('uma sessão bloqueada ou de outra conta não pode exportar nem guardar a edição',async()=>{
 const f=await openUpdate();
 f.c.db.note='Nota privada';f.button.onclick();
 const tools=f.recovery();assert.ok(tools);
 const [backup,persist]=tools.children;
 f.c.orderEditorAvailableV2=()=>false;backup.onclick();assert.equal(f.stats.downloads,0);
 f.c.orderEditorAvailableV2=()=>true;backup.onclick();assert.equal(f.stats.downloads,1);
 f.c.localAccountMismatchV1=()=>true;persist.onclick();backup.onclick();
 assert.equal(f.stats.downloads,1);assert.equal(f.stats.saves,0);assert.equal(f.stats.navigations,0);
});
test('mudar de conta invalida a cópia mesmo com dados locais iguais nas duas contas',async()=>{
 const f=await openUpdate();
 f.c.db.note='Rosa';f.button.onclick();
 const [backup,persist]=f.recovery().children;
 backup.onclick();f.c.cloudUser={id:'B'};persist.onclick();
 assert.equal(f.stats.saves,0);assert.equal(f.stats.navigations,0);
 f.c.cloudUser={id:'A'};persist.onclick();assert.equal(f.stats.saves,0);
 backup.onclick();persist.onclick();assert.equal(f.stats.saves,1);
});
test('produção, aplicação de dados e restauro impedem sair mesmo sem fila de sincronização',async()=>{
 const f=await openUpdate();
 f.c.productionBusyV1926=true;f.button.onclick();f.c.productionBusyV1926=false;
 f.c.cloudApplying=true;f.button.onclick();f.c.cloudApplying=false;
 f.c.hasRestorePendingV12645=()=>true;f.button.onclick();
 assert.equal(f.stats.navigations,0);assert.equal(f.button.disabled,false);
 f.c.hasRestorePendingV12645=()=>false;f.button.onclick();f.button.onclick();
 assert.equal(f.stats.navigations,1);
});
test('recusar atualizar com dados em fila mantém o pedido e não inicia gravações',async()=>{
 const f=await openUpdate();
 f.c.cloudMeta=()=>({dirty:true});f.c.confirm=()=>false;
 f.button.onclick();assert.equal(f.button.disabled,false);assert.equal(f.stats.navigations,0);
 assert.equal(f.stats.saves,0);assert.equal(f.c.db.note,'Verde');
 f.c.confirm=()=>true;f.button.onclick();assert.equal(f.stats.navigations,1);
});
test('o aviso espera pela criação e pelo envio individual antes de atualizar ou guardar a cópia',async()=>{
 for(const [key,value] of [['savingManualOrderV19244',true],['orderWritesV1',1]]){
  const f=await openUpdate();
  f.c[key]=value;
  f.button.onclick();
  assert.equal(f.stats.navigations,0,key);
  assert.match(f.message(),/em curso/);
  f.c.db.note='Nova encomenda';f.button.onclick();
  const [backup,persist]=f.recovery().children;
  backup.onclick();persist.onclick();
  assert.equal(f.stats.saves,0,key);
  assert.equal(f.stats.navigations,0,key);
  f.c[key]=key==='orderWritesV1'?0:false;
  persist.onclick();
  assert.equal(f.stats.saves,1,key);
  assert.equal(f.stats.navigations,1,key);
  assert.equal(JSON.parse(f.c.stored).note,'Nova encomenda');
 }
});
