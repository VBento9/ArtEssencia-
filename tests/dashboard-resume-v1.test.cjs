'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=name=>fs.readFileSync(require.resolve('../'+name),'utf8');
const html=read('index.html');

// Montar as listas reais sem conta, armazenamento ou pedidos à rede.
function node(){
 const fields=new Map(),classes=new Set();
 return {dataset:{},children:[],listeners:{},innerHTML:'',value:'',open:false,
  addEventListener(k,f){this.listeners[k]=f},
  querySelector(k){if(!fields.has(k))fields.set(k,node());return fields.get(k)},
  querySelectorAll(){return []},append(child){this.children.push(child)},after(){},setAttribute(){},
  classList:{contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k)},
  replaceChildren(){this.innerHTML=''},showModal(){this.open=true},
  close(){this.open=false;this.listeners.close?.()}
 };
}
function setup(){
 const ids={dashboard:node(),dashboardReadV1:node(),authGateV1880:node(),lockScreen:node(),aeTodayDate:node()};
 ids.dashboard.classList.add('active');
 ids.dashboardReadV1.dataset.confirmed='true';
 ids.authGateV1880.classList.add('hidden');
 ids.aeTodayDate.parentElement=node();
 const app=node();
 const document={createElement:node,getElementById:k=>ids[k],querySelector:()=>app};
 const db={clients:[{id:'CL-01',name:'Cliente A'}],orders:[],quotes:[{id:'OR-01',status:'Rascunho',client:'Cliente A',items:[]}]};
 const ctx=vm.createContext({document,db,unlocked:true,entryReadyV1:null,lockRevisionV1:0,idleTimer:0,
  setTimeout(){},clearTimeout(){},refreshLockMethodsV19135(){},resetIdle(){},canRepeatReadV1:()=>false,
  MutationObserver:class{observe(){}},todayISO:()=> '2027-01-18',escapeHtml:String,euro:String,toast:assert.fail});
 ctx.window=ctx;
 for(const name of ['client-links','client-history','dashboard-clients','quote-tracking','dashboard-quotes','dashboard-week'])
  vm.runInContext(read(name+'-v1.js'),ctx);
 for(const name of ['validCustomerEmail','quoteDepositPct','authGateMessageV1880'])
  vm.runInContext(html.split('\n').find(x=>x.startsWith('function '+name+'(')),ctx);
 for(const name of ['configureLock','finishAppUnlockV19135','authGateShowV1880']){
  const i=html.indexOf('function '+name+'(');
  vm.runInContext(html.slice(i,html.indexOf('\n}',i)+2),ctx);
 }
 let switcher;
 for(const name of ['aeMountClientsV1','aeMountQuotesV1']){
  const mount=ctx[name];
  ctx[name]=(anchor,bar)=>{
   switcher=bar;
   const ui=mount(anchor,bar);
   ids[ui.panel.id]=ui.panel;
   ids[ui.panel.id==='aeClients'?'aeClientDialog':'aeQuoteDialog']=ui.panel.querySelector('dialog');
   return ui;
  };
 }
 ctx.aeMountWeekV1(node(),()=>[],ctx.todayISO);
 function select(view){
  const choice={hasAttribute:key=>key==='data-view-'+view};
  switcher.listeners.click({target:{closest:()=>choice}});
 }
 return {ctx,ids,select};
}

for(const [view,panel,selector,action] of [
 ['clients','aeClients','.cl-list','clOpen'],['quotes','aeQuotes','.qt-list','qtOpen']
])test('Desbloqueio · '+(view==='clients'?'Clientes':'Orçamentos')+' mostra os dados atuais sem reabrir a ficha nem carregar a outra lista',()=>{
 const {ctx,ids,select}=setup();
 select(view);
 const active=ids[panel],box=active.querySelector('dialog'),grid=active.querySelector(selector);
 const other=view==='clients'?ids.aeQuotes.querySelector('.qt-list'):ids.aeClients.querySelector('.cl-list');
 assert.match(grid.innerHTML,/Cliente A/);
 active.listeners.click({target:{closest:()=>({dataset:{[action]:'0'},hasAttribute:k=>k===(view==='clients'?'data-cl-open':'data-qt-open')})}});
 assert.ok(box.open);
 ctx.configureLock();
 assert.equal(box.open,false);assert.equal(grid.innerHTML,'');
 ctx.db.clients[0].name='Cliente B';ctx.db.quotes[0].client='Cliente B';
 ctx.localAccountMismatchV1=()=>true;
 assert.equal(ctx.finishAppUnlockV19135(),false);assert.equal(grid.innerHTML,'');
 ctx.localAccountMismatchV1=()=>false;
 assert.equal(ctx.finishAppUnlockV19135(),true);
 assert.match(grid.innerHTML,/Cliente B/);
 assert.doesNotMatch(grid.innerHTML,/Cliente A/);
 assert.equal(other.innerHTML,'');assert.equal(box.open,false);
 ctx.authGateShowV1880('Sessão terminada.');
 assert.equal(ctx.finishAppUnlockV19135(),false);assert.equal(grid.innerHTML,'');
});

test('Desbloqueio · um painel inativo mantém as listas limpas',()=>{
 const {ctx,ids,select}=setup();
 select('clients');
 ids.dashboard.classList.remove('active');
 ctx.configureLock();
 assert.equal(ctx.finishAppUnlockV19135(),true);
 assert.equal(ids.aeClients.querySelector('.cl-list').innerHTML,'');
});
