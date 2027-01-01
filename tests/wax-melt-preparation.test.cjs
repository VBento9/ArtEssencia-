'use strict';
// Ensaio local. Os pedidos, as fichas e as existências são inteiramente fictícios.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const pack=require('../preparation-pack-v1.js');
const ledger=require('../fragrance-ledger.js');
const {plan}=require('../wax-melt-boxes-v1.js');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function section(first,next){
 const a=html.indexOf('function '+first+'('),b=html.indexOf(next?'function '+next+'(':'\n',a+1);
 assert.ok(a>=0&&b>a,first);
 return html.slice(a,b)+'\n';
}
const production=section('productionLineIgnoredV148','productionUnresolvedLinesV148')
 +section('captureOrderTechnicalSnapshotV1757','productionMissingRecipesV1757')
 +section('catalogReplacesBoxV1','saleProductFilterOptionsV1754')
 +section('catalogBagNeedsV1','productionNeedsSnapshotV148')
 +section('productionOrderNeedsV12632','productionFmtQtyV12632')
 +section('productionActiveCommitmentOrdersV136','productionOrderInstructionsV136')
 +section('productionOrderBoxesV12653','productionDeliveryLabelV12653')
 +section('directOrderLineInstructionsV19158','catalogOrderExtrasHtmlV1')
 +section('productManufacturedV130','castingPiece')
 +section('isCandleProductV1853','candleCareTextV1853')
 +section('inferredProductionTypeV130LegacyV1863','technicalProductionTypeV1863')
 +section('stockByName')+section('orderAlreadyProducedIds');
function fixture(count){
 const product={name:'Wax melts de ensaio',code:'WM-ENSAIO'};
 const box='Caixa ensaio',recipe=[{item:'Fragrância',qty:0.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'}];
 const library=[['a','Aroma A'],['b','Aroma B']].map(([id,name])=>ledger.apply(
  {id,name,movements:[],catalogMinimumUnitsV1:0},
  {id:'inicial-'+id,type:'refill',quantity:'20',date:'2090-01-02',note:''}));
 const boxes=[[2,4],[5,1]].slice(0,count).map(([a,b])=>({box,capacity:6,doses:[{id:'a',qty:a},{id:'b',qty:b}]}));
 const state={orders:[],productionRuns:[],productRecipes:{[product.code]:recipe},
  stock:[{name:box,qty:3,unit:'un'},{name:'Fragrância',qty:40,unit:'ml'},{name:'Cera',qty:100,unit:'g'}]};
 const input={orderId:'FICT-001',product,library,recipe,boxes,totalDoses:6*count,state};
 const before=structuredClone(input);
 const order=plan(input);
 assert.deepEqual(input,before);
 assert.equal(order.id,input.orderId);
 const db={...state,products:[product],orders:[{...order,status:'Confirmada',delivery:'2090-04-15'}]};
 const ctx={db,dynamicPersonalizationLabelsV12658:()=>[]};
 vm.runInNewContext(production,ctx);
 const api={done:ctx.orderAlreadyProducedIds(),ignored:ctx.productionLineIgnoredV148,
  product:ctx.productionProductForLineV130,snapshot:ctx.orderSnapshotLineV1757,manufactured:ctx.productManufacturedV130,
  recipe:ctx.productionRecipeForOrderLineV1757,unit:item=>ctx.stockByName(item)?.unit,
  instructions:ctx.directOrderLineInstructionsV19158,replaces:ctx.catalogReplacesBoxV1,boxes:ctx.productionOrderBoxesV12653,
  themes:b=>ctx.productionOrderPersonalizationV12653({items:[],thematicBoxes:[b]}),candle:ctx.isCandleProductV1853};
 return {db,order:db.orders[0],ctx,api,library,input};
}
for(const [count,a,b] of [[1,2,4],[2,7,5]]){
 test('Preparação e necessidades de produção de wax melts com '+(count===1?'uma caixa de 6 doses':'duas caixas de 6 doses'),()=>{
  const {db,order,ctx,api,library}=fixture(count);
  const n=6*count;
  assert.equal(order.items.length,1);
  assert.equal(order.items[0].qty,n);
  assert.equal(ctx.productionOrderBoxesV12653(order),count);
  assert.deepEqual(order.thematicBoxes.map(x=>x.waxMeltDosesV1.map(d=>[d.id,d.name,d.qty])),
   [[['a','Aroma A',2],['b','Aroma B',4]],[['a','Aroma A',5],['b','Aroma B',1]]].slice(0,count));
  const messages=['Caixa 1 · 2 × Aroma A · 4 × Aroma B','Caixa 2 · 5 × Aroma A · 1 × Aroma B'].slice(0,count);
  for(const status of ['Pedido','Cancelado']){
   order.status=status;
   assert.deepEqual(pack.prepare(db.orders,api),[]);
   assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{});
   assert.equal(ledger.fragranceCommitments(db,db.orders).size,0);
  }
  order.status='Confirmada';
  ctx.captureOrderTechnicalSnapshotV1757(order);
  // As alterações posteriores à ficha não alteram a receita desta encomenda confirmada.
  db.productRecipes[order.items[0].code]=[{item:'Cera',qty:99,unit:'g'}];
  const before=JSON.stringify(db);
  const rows=pack.prepare(db.orders,api);
  assert.deepEqual(pack.totals(rows),{orders:1,make:n,pick:0,pack:0,labels:n,wicks:0});
  assert.deepEqual(rows[0].warnings,[]);
  assert.deepEqual(rows[0].packs.map(p=>[p.name,p.qty]),messages.map(()=>['Caixa ensaio',1]));
  const sets=pack.checklist(rows[0]).filter(p=>p.kind==='Conjunto');
  assert.equal(sets.length,count);
  messages.forEach((m,i)=>assert.ok(sets[i].detail.includes(m),sets[i].detail));
  const labels=[...pack.pages(rows,'labels')].flat();
  assert.equal(labels.length,n);
  assert.deepEqual(['Aroma A','Aroma B'].map(name=>labels.filter(l=>l.aroma===name).length),[a,b]);
  const needs={'Fragrância':n*0.5,'Cera':n*7,'Caixa ensaio':count};
  assert.deepEqual({...ctx.productionOrderNeedsV12632(order)},needs);
  assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},needs);
  assert.deepEqual({...ctx.productionOtherCommitmentsV20261021(order.delivery,[order])},{});
  assert.deepEqual(ledger.fragranceCommitments(db,db.orders),new Map([['a',a*500],['b',b*500]]));
  const event={id:'LOTE-ENSAIO',kind:'production',date:'2090-04-15'};
  const used=ledger.planLinkedConsumption(library,order.items[0].fragranceSelectionV1,event,ledger.apply);
  assert.deepEqual(used.map(ledger.balance),[20000-a*500,20000-b*500]);
  assert.deepEqual(ledger.planLinkedConsumption(used,order.items[0].fragranceSelectionV1,event,ledger.apply),used);
  assert.equal(JSON.stringify(db),before);
  db.productionRuns.push({orders:[order.id]});
  assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{});
  assert.equal(ledger.fragranceCommitments(db,db.orders).size,0);
  const ready=pack.prepare(db.orders,{...api,done:ctx.orderAlreadyProducedIds()});
  assert.equal(pack.totals(ready).pack,n);
  assert.deepEqual(ready[0].packs,rows[0].packs);
 });
}

// Usa o modelo, a identidade das tarefas e a leitura dos vistos da aplicação.
// O registo simulado permanece em memória. Não há cliente remoto nem chamadas RPC.
function preparationChecks(ctx){
 const script=fs.readFileSync(require.resolve('../preparation-pack-v1.js'),'utf8');
 const end=script.indexOf('function init(){');
 assert.ok(end>0);
 Object.assign(ctx,{TextEncoder,crypto:require('node:crypto').webcrypto,window:{},
  document:{querySelectorAll:()=>[]},cloudUser:{id:'ensaio'},cloudClient:null,
  orderEditorAvailableV2:()=>true,localAccountMismatchV1:()=>false});
 return vm.runInContext(script.slice(0,end)+'return {model,snapshot,taskKeys,unchanged,session,marks,receipt};})()',ctx);
}

test('Redistribuir doses conserva o visto da produção e invalida os das duas caixas afetadas',async()=>{
 const {ctx,db,order,input}=fixture(2);
 order._rid='20000000-0000-4000-8000-000000000001';
 ctx.captureOrderTechnicalSnapshotV1757(order);
 const checks=preparationChecks(ctx);
 async function record(){
  const [row]=checks.model(db.orders),snapshot=checks.snapshot(db.orders[0]);
  const rec={row,id:row.id,owner:checks.session(),input:snapshot,stamp:JSON.stringify(snapshot),
   identity:JSON.stringify(row),keys:await checks.taskKeys(row,snapshot.rid)};
  checks.marks.set(row.id,rec);
  return rec;
 }
 const initial=await record();
 assert.equal(initial.keys.length,3);
 assert.equal(checks.unchanged(initial),true);
 const confirmed={rid:order._rid,state:'ok',revision:4,checked:Array.from(initial.keys)};
 checks.receipt(initial,confirmed,false);
 assert.deepEqual([...initial.checked],[0,1,2]);

 // Duas alternativas calculadas sobre os mesmos dados de partida.
 // Não se insere uma segunda encomenda com a mesma referência.
 const boxes=input.boxes.map((box,i)=>({...box,doses:[{id:'a',qty:3+i},{id:'b',qty:3-i}]}));
 const revised=plan({...input,boxes});
 assert.deepEqual(revised.items,order.items);
 db.orders[0]={...order,...revised};
 assert.equal(checks.unchanged(initial),false);
 checks.receipt(initial,confirmed,false);
 assert.equal(initial.ready,false);
 const current=await record();
 assert.equal(current.keys[0],initial.keys[0]);
 for(const key of current.keys.slice(1))assert.ok(!initial.keys.includes(key));
 checks.receipt(current,confirmed,false);
 assert.deepEqual([...current.checked],[0]);
 assert.deepEqual(Array.from(current.row.packs,p=>p.detail),[
  'Caixa ensaio — Mensagem no conjunto: Caixa 1 · 3 × Aroma A · 3 × Aroma B',
  'Caixa ensaio — Mensagem no conjunto: Caixa 2 · 4 × Aroma A · 2 × Aroma B'
 ]);
 assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{'Fragrância':6,Cera:84,'Caixa ensaio':2});
 assert.deepEqual(ledger.fragranceCommitments(db,db.orders),new Map([['a',3500],['b',2500]]));
 const repeated=await record();
 assert.deepEqual([...repeated.keys],[...current.keys]);
 checks.receipt(repeated,{...confirmed,revision:5,checked:[current.keys[0],current.keys[1]]},false);
 assert.deepEqual([...repeated.checked],[0,1]);
});

test('A substituição da simulação, o cancelamento e a repetição preservam os outros compromissos',()=>{
 const {ctx,db,order,input,api}=fixture(2);
 const stock=structuredClone(db.stock),library=structuredClone(input.library);
 const single={...input,boxes:input.boxes.slice(0,1),totalDoses:6};
 const other=plan({...single,orderId:'FICT-002',state:db});
 db.orders.push({...other,status:'Confirmada',delivery:order.delivery});
 function check(n,a,b){
  assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{'Fragrância':n*3,Cera:n*42,'Caixa ensaio':n});
  assert.deepEqual(ledger.fragranceCommitments(db,db.orders),new Map([['a',a*500],['b',b*500]]));
  assert.deepEqual(db.stock,stock);
  assert.deepEqual(input.library,library);
 }
 check(3,9,9);
 assert.throws(()=>plan({...single,state:db}),/referência/);
 for(let i=0;i<2;i++){
  // Troca apenas a versão fictícia em memória. Mantém a outra encomenda no cálculo.
  const next=plan({...single,state:{...db,orders:[db.orders[1]]}});
  db.orders[0]={...order,...next};
  check(2,4,8);
  assert.deepEqual({...ctx.productionOtherCommitmentsV20261021(order.delivery,[db.orders[0]])},
   {'Fragrância':3,Cera:42,'Caixa ensaio':1});
 }
 for(let i=0;i<2;i++){
  db.orders[0].status='Cancelado';
  check(1,2,4);
  assert.deepEqual(pack.prepare(db.orders,api).map(row=>row.id),[other.id]);
 }
 db.orders[0].status='Confirmada';
 check(2,4,8);
 db.productionRuns.push({orders:[order.id]});
 check(1,2,4);
 assert.throws(()=>plan({...single,state:{...db,orders:[db.orders[1]]}}),/produção/);
 check(1,2,4);
});

test('A referência da embalagem e das matérias-primas deve coincidir com a ficha de stock',()=>{
 const {input}=fixture(2);
 for(const box of input.boxes)box.box='CAIXA ENSAIO';
 assert.throws(()=>plan(input),/referência.*embalagem/i);
 for(const box of input.boxes)box.box='Caixa ensaio';
 input.recipe[1].item='CERA';
 assert.throws(()=>plan(input),/referência.*matéria-prima/i);
});
test('Não reservar embalagens em gramas como se fossem unidades',()=>{
 const {input}=fixture(2);
 input.state.stock[0].unit='g';
 assert.throws(()=>plan(input),/embalagem|caixa|unidade/i);
});
test('Uma ficha operacional sem qty não pode originar uma produção sem materiais',()=>{
 const {input}=fixture(2);
 input.state.productRecipes[input.product.code]=input.recipe.map(({qty,...part})=>({...part,qtyPerUnit:qty}));
 assert.throws(()=>plan(input),/ficha|quantidade/i);
 input.state.productRecipes[input.product.code]=input.recipe.map(part=>({...part,qtyPerUnit:part.qty,qty:part.qty*2}));
 assert.throws(()=>plan(input),/ficha|quantidade/i);
});
test('Uma anulação com voidedAt liberta só os aromas anulados para um novo plano',()=>{
 const {input,ctx,db,order}=fixture(2);
 const active=plan({...input,orderId:'FICT-002',state:db});
 db.orders.push({...active,status:'Confirmada',delivery:order.delivery});
 order.voidedAt='2090-04-14T12:00:00Z';
 assert.deepEqual({...ctx.productionCommittedNeedsV136(order.delivery)},{'Fragrância':6,Cera:84,'Caixa ensaio':2});
 const trial={...input,orderId:'FICT-003',state:db};
 // 3,5 ml de A para o pedido ativo e 3,5 ml para o novo pedido.
 trial.library[0].movements[0].delta=7000;
 const before=structuredClone(trial);
 assert.equal(plan(trial).id,trial.orderId);
 assert.deepEqual(trial,before);
 trial.library[0].movements[0].delta=6999;
 assert.throws(()=>plan(trial),/saldo|indisponível/i);
});

for(const mixed of [false,true])test('A troca de referência com o mesmo nome altera apenas os vistos das tarefas que usam a nova fragrância'+(mixed?' em encomenda mista':''),async()=>{
 const {ctx,input,order,db}=fixture(2);
 order._rid='20000000-0000-4000-8000-000000000001';
 const checks=preparationChecks(ctx);
 // A segunda caixa contém apenas B e mantém todos os seus dados.
 input.boxes[1].doses=[{id:'b',qty:6}];
 Object.assign(order,plan(input));
 if(mixed){
  order.waxMeltProductCodeV1=input.product.code;
  order.items.unshift({code:'EXTRA',name:'Outro artigo',qty:1});
 }
 const [first]=checks.model(db.orders);
 const old=await checks.taskKeys(first,order._rid);
 input.library[0].archived=true;
 input.library.push({...input.library[0],id:'c',archived:false,movements:[
  {...input.library[0].movements[0],id:'inicial-c'}
 ]});
 input.boxes[0].doses[0].id='c';
 Object.assign(order,plan(input));
 if(mixed){
  order.waxMeltProductCodeV1=input.product.code;
  order.items.unshift({code:'EXTRA',name:'Outro artigo',qty:1});
 }
 const [current]=checks.model(db.orders);
 assert.deepEqual(pack.checklist(current),pack.checklist(first));
 const changed=await checks.taskKeys(current,order._rid);
 const start=mixed?1:0;
 if(mixed)assert.equal(changed[0],old[0]);
 assert.notEqual(changed[start],old[start]);
 assert.notEqual(changed[start+1],old[start+1]);
 assert.equal(changed[start+2],old[start+2]);
 assert.deepEqual(ledger.fragranceCommitments(db,db.orders),new Map([['c',1000],['b',5000]]));
});

test('Inverter a lista de fragrâncias mantém os vistos e a ordem pedida. Instruções novas obrigam a rever a caixa',async()=>{
 const {ctx,order,input,db}=fixture(2);
 order._rid='20000000-0000-4000-8000-000000000001';
 const checks=preparationChecks(ctx);
 const before=await checks.taskKeys(checks.model(db.orders)[0],order._rid);
 input.boxes[0].doses.reverse();
 Object.assign(order,plan(input));
 const saved=structuredClone(order);
 const [row]=checks.model(db.orders);
 const after=await checks.taskKeys(row,order._rid);
 assert.deepEqual([...after],[...before]);
 assert.match(row.products[0].detail,/5 × Aroma B · 7 × Aroma A/);
 assert.match(row.packs[0].detail,/4 × Aroma B · 2 × Aroma A/);
 assert.deepEqual(Array.from(row.labels,x=>x.aroma),['Aroma B','Aroma A']);
 assert.deepEqual(order,saved);
 assert.deepEqual(checks.snapshot(order).expected.thematicBoxes,saved.thematicBoxes);
 order.thematicBoxes[0].personalization.message+=' · Fita azul';
 const changed=await checks.taskKeys(checks.model(db.orders)[0],order._rid);
 assert.equal(changed[0],before[0]);
 assert.notEqual(changed[1],before[1]);
 assert.equal(changed[2],before[2]);
 // Contrato SQL de valid_tokens. Continua a existir uma chave por tarefa.
 assert.equal(after.length,pack.checklist(row).length);
 assert.ok(after.length<=500&&new Set(after).size===after.length);
 assert.ok(after.every(token=>/^[0-9a-f]{64}$/.test(token)));
});

test('Sem distribuição por caixa, conservam-se as chaves antigas até para dois conjuntos iguais',async()=>{
 const {ctx,db,order}=fixture(2);
 order._rid='20000000-0000-4000-8000-000000000001';
 order.thematicBoxes=Array.from({length:2},()=>({box:'Caixa ensaio',qty:1,personalization:{message:'Mensagem de ensaio'}}));
 const checks=preparationChecks(ctx);
 const [row]=checks.model(db.orders);
 // Chaves obtidas com preparation-pack-v1.js de b22f19f, incluindo o ordinal do segundo conjunto.
 assert.deepEqual(Array.from(await checks.taskKeys(row,order._rid)),[
  '535830a703e8d338012214ab88d58e561559bf83fb6c7c5265fca56c59047934',
  'c23bf3c7bb69fd0fbb9e6ba06acd7cee509c9f8b8b781ff785fd58f71806774b',
  '30539d4b43c11bac3051ea637dde16eb9492962188e90919845d6012c510dc13'
 ]);
});
