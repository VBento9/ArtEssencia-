'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html');
const wait=()=>new Promise(resolve=>setTimeout(resolve,12));
async function setup(t,cloud){
 const start=html.indexOf('<section id="production"'),end=html.indexOf('<section id="costs"',start);
 assert.ok(start>0&&end>start);
 const dom=new JSDOM('<div id="authGateV1880" class="hidden"></div>'+html.slice(start,end)+
  '<dialog id="orderDialog" open><h2></h2><div id="orderDetail"></div></dialog>',
  {runScripts:'outside-only',pretendToBeVisual:true,url:'https://ensaio.invalid/'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s),all=s=>[...d.querySelectorAll(s)];
 t.after(()=>w.close());
 const day='2090-10-25',outputs=[];
 const order={id:'ENS-1',_rid:'ens-1',delivery:day,status:'Pronta',notes:'<em>Texto fictício</em>',
  items:[{code:'V',name:'Vela',qty:2,fragrance:'Rosa'}],catalogExtrasV1:{items:[{name:'Kraft',bag_size:'M',qty:1}],bag_choice:{mode:'joint'}}};
 const db={orders:[order,{...order,id:'ENS-2',_rid:'ens-2'},{...order,id:'ENS-3',_rid:'ens-3',status:'Cancelado'}]};
 get('#production').classList.add('active');get('#prodDate').value=day;
 w.HTMLElement.prototype.scrollIntoView=function(){};
 Object.assign(w,{db,structuredClone,cloudUser:{id:'ensaio'},localAccountMismatchV1:()=>false,
  orderEditorAvailableV2:()=>get('#authGateV1880').classList.contains('hidden'),orderDraftV2:()=>[],
  productionDayOrdersV12653:date=>db.orders.filter(o=>o.delivery===date),orderAlreadyProducedIds:()=>new Set(),
  productionLineIgnoredV148:()=>false,productionProductForLineV130:()=>({code:'V',productionType:'wax_mold'}),
  orderSnapshotLineV1757:()=>null,productManufacturedV130:()=>true,productionRecipeForOrderLineV1757:()=>[],
  directOrderLineInstructionsV19158:()=>[],catalogReplacesBoxV1:()=>false,productionOrderBoxesV12653:()=>0,
  isOrderProduced:()=>true,createCatalogPrintCanvas:()=>({getContext:()=>({fillRect(){},fillText(){},strokeRect(){},
   arc(){},beginPath(){},stroke(){},moveTo(){},lineTo(){},measureText:t=>({width:t.length*9})}),toBlob:done=>done(new Blob(['test']))}),
  jpegBlobsToPDF:async()=>new Blob(['test'],{type:'application/pdf'}),downloadBlob:(pdf,name)=>outputs.push({pdf,name})});
 if(cloud){
  Object.defineProperty(w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle});
  Object.assign(w,{TextEncoder,cloudClient:cloud.client,cloudUser:{id:cloud.user},lockRevisionV1:0});
  db.orders=[order];
  order._rid=cloud.rid;
 }
 for(const name of ['order-detail-compact-ui.js','production-compact-ui.js','preparation-pack-v1.js'])w.eval(read(name));
 await wait();
 return {w,d,get,all,order,db,outputs,day};
}
test('Os seis separadores são preservados. A listagem diária e os vistos não alteram a base',async t=>{
 const {get,all,db,outputs,w}=await setup(t),before=JSON.stringify(db);
 assert.equal(all('#aeProductionTabs button').length,6);
 assert.equal(all('#ppOpenV1').length,1);
 get('#ppOpenV1').click();await wait();
 assert.equal(get('#aeProductionTabs [aria-pressed=true]').textContent,'Embalagens');
 assert.equal(all('#preparationPackV1 .pp-order').length,2);
 assert.equal(get('#preparationPackV1 .pp-order em'),null);
 assert.match(get('#preparationPackV1').textContent,/Kraft/);
 const first=get('.pp-order');first.open=true;first.querySelector('input').click();
 assert.match(first.querySelector('.pp-progress').textContent,/^1 \/ 2/);
 assert.equal(outputs.length,0);
 first.querySelector('[data-pp-pdf=wicks]').click();await wait();
 assert.equal(outputs[0]?.name,'ArtEssencia_Pavio_ENS-1.pdf');
 assert.equal(JSON.stringify(db),before);
 w.productionListOriginV1915={id:'ENS-1',rid:'ens-1'};get('#orderProductionContextV1915').hidden=false;
 get('#productionPackaging').textContent='Atualização';await wait();
 assert.equal(all('#preparationPackV1 .pp-order').length,1);
 assert.ok(get('#preparationPackV1 .pp-line input').checked);
 get('#prodDate').value='2090-11-02';get('#productionPackaging').textContent='Data nova';await wait();
 assert.equal(all('#preparationPackV1 .pp-order').length,0);
});
test('Na ficha só se gera o PDF da encomenda aberta, com revisão atual e sem edições pendentes',async t=>{
 const {get,all,order,outputs,w}=await setup(t);
 const detail=get('#orderDetail');detail.dataset.orderId=order.id;
 get('#orderDialog').aeOrderEditor={valid:id=>id===order.id};
 detail.innerHTML='<div class="section-title">Produtos</div><div>Artigo de ensaio</div>';
 await wait();assert.equal(all('.pp-detail').length,1);
 get('.pp-detail').open=true;await wait();
 assert.equal(all('.pp-detail .pp-order').length,1);
 const button=get('.pp-detail [data-pp-pdf=labels]');
 assert.ok(button);button.click();await wait();
 assert.equal(outputs.length,1);assert.equal(outputs[0].name,'ArtEssencia_Preparacao_ENS-1.pdf');
 w.orderDraftV2=()=>[{}];button.click();await wait();
 assert.equal(outputs.length,1);assert.match(get('.pp-detail .pp-output [role=status]').textContent,/Guarda primeiro/);
 w.orderDraftV2=()=>[];order.items[0].qty++;button.click();await wait();
 assert.equal(outputs.length,1);assert.match(get('.pp-detail .pp-output [role=status]').textContent,/mudou/);
 w.cloudUser={id:'outra'};button.click();await wait();
 assert.equal(outputs.length,1);assert.match(get('.pp-detail .pp-output [role=status]').textContent,/sessão mudou/);
});

// Duas janelas independentes, a mesma Cloud fictícia. Os testes SQL cobrem as políticas e a revisão no PostgreSQL.
function mockCloud(){
 const log=[],user='20000000-0000-4000-8000-000000000311',rid='20000000-0000-4000-8000-000000000312';
 const state={revision:0,checked:[]};
 const client={async rpc(name,args){
  log.push(structuredClone({name,args}));
  if(client.fail)throw Error('offline');
  if(client.hold)await client.hold;
  const {p_user,p_orders,p_change}=args;
  if(name!=='artessencia_preparation_v1'||p_user!==user||p_orders.length!==1||p_orders[0].rid!==rid)return {error:'test'};
  if(client.stale)return {data:[{rid,state:'stale'}]};
  const conflict=p_change&&state.revision!==p_change.revision;
  if(p_change&&!conflict){state.checked=[...p_change.checked];state.revision++}
  if(client.lostReply&&p_change)throw Error('resposta perdida');
  return {data:[{rid,state:conflict?'conflict':'ok',...structuredClone(state)}]};
 }};
 return {client,rid,user,log,state};
}
const waitUntil=async cond=>{
 for(let i=0;i<120;i++){if(cond())return;await wait()}
 assert.fail('Confirmação não recebida');
};
async function device(t,cloud,edit){
 const view=await setup(t,cloud),{get,all}=view;
 edit?.(view.order);
 view.open=()=>get('#ppOpenV1').click();
 view.status=()=>get('#preparationPackV1 .pp-sync span')?.textContent||'';
 view.boxes=()=>all('#preparationPackV1 .pp-line input');
 view.ready=()=>waitUntil(()=>view.boxes().length&&!view.boxes()[0].disabled);
 view.click=async i=>{view.boxes()[i].click();await view.ready()};
 view.open();await view.ready();
 return view;
}
test('Os vistos passam entre dispositivos, ficha e produção, sem alterar a encomenda. Conflitos não apagam vistos',async t=>{
 const cloud=mockCloud(),a=await device(t,cloud),b=await device(t,cloud);
 const before=JSON.stringify(a.db);
 assert.equal(cloud.state.revision,0);
 await a.click(0);assert.equal(cloud.state.revision,1);
 assert.match(a.status(),/sincronizados/);
 await b.click(1);assert.match(b.status(),/Outro dispositivo/);
 assert.equal(cloud.state.revision,1);assert.deepEqual(b.boxes().map(x=>x.checked),[true,false]);
 await b.click(1);assert.equal(cloud.state.revision,2);
 a.w.document.dispatchEvent(new a.w.Event('visibilitychange'));await a.ready();
 assert.deepEqual(a.boxes().map(x=>x.checked),[true,true]);
 const detail=a.get('#orderDetail');detail.dataset.orderId=a.order.id;
 a.get('#orderDialog').aeOrderEditor={valid:id=>id===a.order.id};
 detail.innerHTML='<div class="section-title">Produtos</div><div>Teste</div>';
 await wait();a.get('.pp-detail').open=true;await wait();
 await waitUntil(()=>a.get('.pp-detail .pp-line input')?.checked===true);
 a.get('.pp-detail .pp-line input').click();await a.ready();
 assert.equal(cloud.state.revision,3);assert.deepEqual(a.boxes().map(x=>x.checked),[false,true]);
 assert.equal(JSON.stringify(a.db),before);
 const restarted=await device(t,cloud);
 assert.deepEqual(restarted.boxes().map(x=>x.checked),[false,true]);
 for(const {args} of cloud.log){
  assert.deepEqual(Object.keys(args.p_orders[0]).sort(),['expected','id','rid']);
  assert.ok(!('client' in args.p_orders[0].expected));
  if(args.p_change)assert.doesNotMatch(JSON.stringify(args.p_change),/Lavanda|Vela|fictício|Rosa|Kraft/);
 }
});
test('Alterar quantidades invalida a tarefa afetada. Uma encomenda desatualizada não recebe novos vistos',async t=>{
 const cloud=mockCloud(),a=await device(t,cloud);
 await a.click(0);await a.click(1);
 const b=await device(t,cloud,o=>{o.items[0].qty++});
 assert.deepEqual(b.boxes().map(x=>x.checked),[false,true]);
 assert.match(b.status(),/lista mudou/);
 cloud.client.stale=true;b.boxes()[0].click();
 await waitUntil(()=>b.status().includes('por confirmar'));
 assert.equal(cloud.state.revision,2);assert.ok(b.boxes()[0].disabled);
 const n=cloud.log.length;
 a.order.items[0].qty++;a.boxes()[0].click();await wait();
 assert.equal(cloud.log.length,n);assert.ok(a.boxes()[0].disabled);
});
test('Falha e resposta perdida exigem confirmação. A atualização não volta a gravar',async t=>{
 const cloud=mockCloud(),d=await device(t,cloud);
 const retry=async()=>{d.get('.pp-refresh').click();await d.ready()};
 cloud.client.fail=true;d.boxes()[0].click();
 await waitUntil(()=>d.status().includes('por confirmar'));
 assert.ok(d.boxes()[0].disabled);cloud.client.fail=false;
 await retry();assert.equal(cloud.state.revision,0);assert.match(d.status(),/por guardar/);
 cloud.client.lostReply=true;d.boxes()[0].click();
 await waitUntil(()=>d.status().includes('por confirmar'));
 await retry();assert.equal(cloud.state.revision,1);
 assert.ok(d.boxes()[0].checked);assert.match(d.status(),/sincronizados/);
});
test('Uma resposta da sessão anterior não pode pintar a lista da nova conta',async t=>{
 const cloud=mockCloud(),a=await device(t,cloud);
 let release;cloud.client.hold=new Promise(r=>release=r);
 const before=cloud.log.length;
 a.boxes()[0].click();await waitUntil(()=>cloud.log.length>before);
 a.w.cloudUser={id:'outra'};a.w.lockRevisionV1++;
 a.get('#authGateV1880').classList.remove('hidden');await wait();
 release();await wait();
 assert.equal(a.boxes().length,0);
 a.get('#authGateV1880').classList.add('hidden');
 await waitUntil(()=>a.status().includes('Não foi possível'));
 assert.ok(a.boxes().every(x=>!x.checked&&x.disabled));
});

test('Preparação · um visto anterior acompanha a fração certa, mesmo quando antes aparecia zero',async t=>{
 const cloud=mockCloud();
 const raw={name:'Fita',qty:0.00004,unit:'m',kind:'Ficha técnica'};
 const line={kind:raw.kind,title:'0 m · Fita',detail:''};
 // Reproduzir a identidade da linha na 1.9.383 apenas com dados de ensaio.
 const value=JSON.stringify([cloud.rid,'ENS-1','<em>Texto fictício</em>','',line,raw]);
 cloud.state.checked=[require('node:crypto').createHash('sha256').update(value+'#0').digest('hex')];
 for(const qty of [0.00004,0.00003]){
  const a=await setup(t,cloud);
  a.w.stockByName=()=>({unit:'m'});
  a.w.productionRecipeForOrderLineV1757=()=>[{item:'Fita',qty:qty/2}];
  a.get('#ppOpenV1').click();
  const inputs=()=>a.all('#preparationPackV1 .pp-line input');
  await waitUntil(()=>inputs().length===3&&!inputs()[2].disabled);
  assert.equal(a.all('#preparationPackV1 .pp-line strong')[2].textContent,qty.toLocaleString('pt-PT',{maximumFractionDigits:9})+' m · Fita');
  assert.deepEqual(inputs().map(x=>x.checked),[false,false,qty===raw.qty]);
 }
 assert.ok(cloud.log.every(x=>!x.args.p_change));
});
