'use strict';
// Executar na pasta da revisão, sem rede, credenciais ou dados persistentes.
// Cada chamada à função de conversão usa o SQL do repositório em PostgreSQL em memória.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),{test,before,after}=require('node:test');
const {PGlite}=require(require.resolve('@electric-sql/pglite',{paths:[process.cwd()]}));
const read=file=>fs.readFileSync(path.resolve(file),'utf8');
const api=require(path.resolve('daily-cash-v1.js')),html=read('index.html');
const part=(first,next)=>{
 const i=html.indexOf(first),j=html.indexOf(next,i+1);assert.ok(i>=0&&j>i,first);
 return html.slice(i,j);
};
const code=[
 part('function quoteCalc(','function quoteStatusOptions('),
 part('function quoteFinancialState(','function renderQuotePipeline('),
 part('function registerQuotePayment(','function quoteMessage('),
 part('function directSaleCashRecordV19190(','function settleOrderAndDeliver('),
 part('function productionLisbonTodayV1(','function validProductionActualDateV1('),
 part('async function convertQuoteToOrder(','function showQuoteHistory('),
 part('function calcOrder(','function catalogReplacesBoxV1(')
].join('\n');
const uuid=n=>'74000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=uuid(101);
let pg;
before(async()=>{
 pg=new PGlite();
 await pg.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;
  create table public.artessencia_v1_quotes(id uuid primary key,user_id uuid not null,client_id uuid,status text,total numeric,data jsonb,updated_at timestamptz);
  create table public.artessencia_v1_orders(id uuid primary key,user_id uuid not null,client_id uuid,status text,order_date date,due_at timestamptz,subtotal numeric,total numeric,notes text,data jsonb);
  grant select,insert,update on public.artessencia_v1_quotes,public.artessencia_v1_orders to authenticated;
  alter table public.artessencia_v1_quotes enable row level security;
  alter table public.artessencia_v1_orders enable row level security;
  create policy own_quote on public.artessencia_v1_quotes to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
  create policy own_order on public.artessencia_v1_orders to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 `);
 await pg.exec(read('sql/quote_conversion_once_v1.sql'));
 await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
 await pg.exec('set role authenticated');
});
after(async()=>{await pg?.close()});
const invoke=async({p_account,p_quote,p_order})=>(await pg.query(
 'select public.artessencia_convert_quote_once_v1($1,$2,$3) as result',
 [p_account,JSON.stringify(p_quote),JSON.stringify(p_order)])).rows[0].result;
function scenario(n,price=10.01){
 const q={id:'Q-'+n,_rid:uuid(n),status:'Aceite',paymentTerms:'100_upfront',paymentMethod:'MB Way',eventDate:'2027-07-12',
  items:[{type:'free',name:'Ensaio',qty:1,price,cost:2}],depositPaid:0,paymentHistory:[],discountType:'percent',discountValue:10};
 const db={quotes:[q],orders:[],cash:[]},calls=[],messages=[];let serial=0,saves=0;
 const ctx=vm.createContext({db,aeDailyCashV1:api,uid:()=>String(++serial),todayISO:()=> '2027-07-01',
  knownLineCostV20261202:()=>true,euro:n=>n.toFixed(2),toast:m=>messages.push(m),
  confirm:()=>true,navigator:{onLine:true},cloudUser:{id:owner},nextManualOrderId:()=> 'E-'+n,
  cloudClient:{rpc:async(name,params)=>{
   calls.push({name,params:structuredClone(params)});
   assert.equal(name,'artessencia_convert_quote_once_v1');
   const data=await invoke(params);
   return {data};
  }},
  captureOrderTechnicalSnapshotV1757(){},save(){saves++;return true},showOrder(){},go(){}
 });
 vm.runInContext(code,ctx);
 const pay=raw=>{ctx.prompt=()=>raw;ctx.registerQuotePayment(q.id)};
 const convert=async()=>{
  await pg.query('insert into public.artessencia_v1_quotes(id,user_id,status,total,data) values($1,$2,$3,$4,$5)',
    [q._rid,owner,q.status,ctx.quoteCalc(q).total,JSON.stringify(q)]);
  await ctx.convertQuoteToOrder(q.id);return db.orders[0];
 };
 return {ctx,db,q,calls,messages,pay,convert,saves:()=>saves};
}
test('Orçamentos · o sinal não pode gravar frações de cêntimo',()=>{
 const s=scenario(1),before=structuredClone(s.db);
 s.pay('3,001');
 assert.deepEqual([s.saves(),s.q.depositPaid,s.q.paymentHistory.length,s.db.cash.length],[0,0,0,0]);
 assert.deepEqual(s.db,before);
});
test('Orçamentos · o pagamento em duas parcelas é acumulado ao cêntimo',()=>{
 const s=scenario(2);
 s.pay('0,10');s.pay('0,20');
 assert.equal(api.money(s.q.depositPaid),30);
 assert.equal(s.db.cash.length,2);
});
for(const [n,price,total] of [[3,10,9],[4,10.01,9.01],[6,10.02,9.02],[7,10.09,9.08]]){
 test('Orçamentos · pagamento integral de '+total+' com desconto e conversão no SQL local',async()=>{
  const s=scenario(n,price);
  s.pay(total.toFixed(2).replace('.',','));
  assert.equal(s.q.depositPaid,total,s.messages.join(' · '));
  assert.equal(s.ctx.quoteFinancialState(s.q),'Pago');
  const original=structuredClone(s.q),o=await s.convert();
  assert.ok(o,s.messages.join(' · '));
  assert.equal(s.calls.length,1);
  const params=s.calls[0].params;
  assert.deepEqual(params.p_quote,original);
  assert.equal(s.db.cash.length,1);
  assert.equal(s.db.cash[0].orderId,o.id);
  assert.equal(s.db.cash[0].paymentId,o.paymentHistory[0].id);
  assert.equal(s.db.cash[0].value,total);
  const repeated=await invoke(params);
  assert.equal(repeated.reused,true);
  assert.equal(repeated.order._rid,o._rid);
  assert.equal(repeated.order.paid,o.paid);
  assert.deepEqual([params.p_order.paid,o.paid,o.paymentHistory[0].amount,s.q.depositPaid],[total,total,total,total]);
 });
}
test('Orçamentos · a conversão não envia uma quantia ilegível à função SQL',async()=>{
 const s=scenario(5,10);
 s.q.paymentTerms='50_50';s.q.depositPaid=5.001;
 s.q.paymentHistory=[{id:'P',amount:5.001,method:'MB Way',date:'2027-07-01',type:'payment'}];
 assert.equal(s.ctx.quoteFinancialState(s.q),'Por confirmar');
 await s.convert();
 assert.deepEqual([s.calls.length,s.db.orders.length,s.db.cash.length],[0,0,0]);
});
test('Orçamentos · não aceitar formatos ambíguos, excesso ou tentativa repetida de pagamento integral',()=>{
 const s=scenario(8),original=structuredClone(s.db);
 for(const raw of [null,'','0','-1','1e0','+1','1,0.2','2,001','9.02','NaN'])s.pay(raw);
 assert.deepEqual(s.db,original);
 s.pay('9,01');s.pay('9,01');
 assert.deepEqual([s.q.depositPaid,s.db.cash.length,s.saves()],[9.01,1,1]);
});
test('Orçamentos · arredondar a meio cêntimo mantém a soma do desconto e do preço final',()=>{
 const s=scenario(9,10.05);
 const c=s.ctx.quoteCalc(s.q);
 assert.deepEqual([c.disc,c.total],[1,9.05]);
 assert.equal(api.money(c.disc)+api.money(c.total),api.money(c.sub));
});
test('Orçamentos · um histórico incoerente impede novo recebimento e conversão',async()=>{
 for(const [i,history] of [[10,[{id:'A',amount:3.001}]],[11,[{id:'A',amount:4},{id:'A',amount:1}]],[12,[{id:'A',amount:5.01}]],[13,{}]]){
  const s=scenario(i,10);
  Object.assign(s.q,{paymentTerms:'50_50',depositPaid:5,paymentHistory:history});
  const original=structuredClone(s.db);
  s.pay('1');await s.convert();
  assert.equal(s.calls.length,0);assert.deepEqual(s.db,original);
 }
});
test('Orçamentos · não anunciar sucesso nem repetir se houver uma gravação pendente',()=>{
 const s=scenario(14,10);
 s.ctx.save=()=>{s.ctx.localSaveFailedV1926=true;return false};
 s.pay('1');s.pay('1');
 assert.equal(s.db.cash.length,1);
 assert.equal(s.q.depositPaid,1);
 assert.doesNotMatch(s.messages.join(' '),/registado no orçamento/);
});
for(const [n,price,pct,total] of [[15,10,64.15,3.59],[16,1.25,64.4,0.45]]){
 test('Orçamentos · um desconto de '+pct+'% respeita o meio cêntimo até à encomenda',async()=>{
  const s=scenario(n,price);
  s.q.discountValue=pct;
  const c=s.ctx.quoteCalc(s.q);
  assert.equal(c.total,total);
  assert.equal(api.money(c.disc)+api.money(c.total),api.money(price));
  s.pay(total.toFixed(2).replace('.',','));
  const order=await s.convert();
  assert.ok(order,s.messages.join(' · '));
  assert.equal(order.paid,total);
  assert.equal(api.money(s.ctx.calcOrder(order).total),api.money(total));
  assert.deepEqual(s.db.cash.map(row=>row.value),[total]);
 });
}
test('Orçamentos · a conversão aguarda a gravação local do pagamento',async()=>{
 const s=scenario(17,10);
 s.ctx.save=()=>{s.ctx.localSaveFailedV1926=true;return false};
 s.pay('9');await s.convert();
 assert.deepEqual([s.db.cash.length,s.calls.length,s.db.orders.length],[1,0,0]);
});
function legacyQuote(n,historyAmount){
 const s=scenario(n,10);
 const history=historyAmount?[{id:'P',date:'2027-01-02',type:'payment',method:'MB Way',amount:historyAmount}]:[];
 Object.assign(s.q,{paymentTerms:'50_50',depositPaid:5,paymentHistory:history});
 s.db.cash.push({id:'M',source:'quote_payment',quoteId:s.q.id,paymentId:'P',value:5,type:'Entrada',method:'MB Way',date:'2027-01-02'});
 return s;
}
test('Orçamentos · um sinal já na Caixa sem histórico correspondente não pode entrar duas vezes',async()=>{
 for(const [n,amount] of [[20,0],[21,3],[24,5],[25,5],[26,5],[27,5],[28,5],[29,5]]){
  const s=legacyQuote(n,amount),row=s.db.cash[0];
  if(n===24)s.db.cash.push({...row,id:'M2'});
  if(n===25)row.quoteId='OUTRO';
  if(n===26)row.orderId='OUTRA';
  if(n===27)row.type='Saída';
  if(n===28)row.paymentId='';
  if(n===29)s.db.orders.push({id:'Outra',sourceQuoteId:s.q.id});
  const before=structuredClone(s.db);
  s.pay('1');await s.convert();
  assert.equal(s.calls.length,0);
  assert.equal(s.saves(),0);
  assert.deepEqual(s.db,before);
 }
});
test('Orçamentos · um movimento correto é associado uma única vez e conserva a data',async()=>{
 const s=legacyQuote(22,5),o=await s.convert();
 assert.ok(o,s.messages.join(' · '));
 s.ctx.ensureOrderPaymentCashLedger(s.db);
 assert.equal(s.db.cash.length,1);
 const row=s.db.cash[0];
 assert.deepEqual([o.paid,row.id,row.value,row.date,row.orderId],[5,'M',5,'2027-01-02',o.id]);
});
test('Orçamentos · preservar um sinal antigo sem movimento e um complemento sem os duplicar',async()=>{
 const s=scenario(23,10);Object.assign(s.q,{paymentTerms:'50_50',depositPaid:5,paymentHistory:[]});
 s.pay('4,00');s.pay('0,01');
 const order=await s.convert();assert.equal(order.paid,9);
 s.ctx.ensureOrderPaymentCashLedger(s.db);s.ctx.ensureOrderPaymentCashLedger(s.db);
 assert.deepEqual(s.db.cash.map(row=>api.amountCents(row)).sort(),[400,500]);
});
test('Orçamentos · voltar a conferir a Caixa se o movimento mudar enquanto se obtém a referência',async()=>{
 const s=legacyQuote(30,5);
 s.ctx.nextManualOrderId=async()=>{s.db.cash[0].value=3;return 'E-30'};
 await s.convert();
 assert.equal(s.calls.length,0);
 assert.equal(s.db.orders.length,0);
 assert.equal(s.db.cash.length,1);
 assert.equal(s.db.cash[0].value,3);
});
const packName='Caixa de ensaio';
async function convertBoxes(n,fields){
 const s=scenario(n,10);
 s.db.packaging=[{name:packName,cost:.75,capacity:5}];
 s.ctx.stockByName=name=>name===packName?{name,qty:3,unit:'un'}:null;
 vm.runInContext(part('function orderPackagingStockNeedV1757(','function productionNeedsSnapshotV148('),s.ctx);
 Object.assign(s.q,{box:packName,boxes:1,boxCostSnapshot:.75,depositPaid:9,paymentHistory:[{id:'P-'+n,amount:9,method:'MB Way',type:'payment',date:'2027-07-12'}]},fields);
 const o=await s.convert();
 if(o){
  const stored=(await pg.query('select data from public.artessencia_v1_orders where user_id=$1 and data->>\'id\'=$2',[owner,o.id])).rows[0].data;
  const result={boxes:stored.boxes,cost:s.ctx.calcOrder(o).boxCost,stockNeed:s.ctx.orderPackagingStockNeedV1757(o)?.qty||0};
  return {s,result};
 }
 return {s};
}
for(const [n,boxes] of [[61,1.5],[62,0],[63,-1],[64,''],[65,9007199254740992]]){
 test('Orçamentos · travar quantidade antiga inválida antes da conversão SQL '+JSON.stringify(boxes),async()=>{
  const {s}=await convertBoxes(n,{boxes});
  assert.equal(s.calls.length,0);
  assert.equal(s.db.orders.length,0);
 });
}
test('Orçamentos · converter duas caixas com o custo histórico em vez do atual',async()=>{
 const {result}=await convertBoxes(66,{boxes:2,boxCostSnapshot:.59});
 assert.deepEqual(result,{boxes:2,cost:1.18,stockNeed:2});
});
test('Orçamentos · converter sem embalagem extra',async()=>{
 const {result}=await convertBoxes(67,{box:'',boxes:0,boxCostSnapshot:0});
 assert.deepEqual(result,{boxes:0,cost:0,stockNeed:0});
});
test('Orçamentos · validar o custo vazio em vez de tratar a caixa como gratuita',async()=>{
 const {s}=await convertBoxes(68,{boxCostSnapshot:''});
 assert.equal(s.calls.length,0);assert.equal(s.db.orders.length,0);
});

function conversionActions(s){
 const noop=()=>{};
 Object.assign(s.ctx,{renderQuotes:noop,destructiveDeleteAllowedV1420:()=>true,ensureCloudSession:async()=>null,cloudLogMsg:noop,cloudErrText:e=>e.message});
 vm.runInContext(part('function setQuoteStatus(','function registerQuotePayment(')+part('async function deleteQuote(','function quoteConversion('),s.ctx);
}
test('Conversão · enquanto a Cloud responde só o orçamento em causa fica bloqueado',async()=>{
 const s=scenario(71,10);s.pay('9');conversionActions(s);
 const other={id:'OUTRO',status:'Rascunho'};s.db.quotes.push(other);
 let answer,started;
 const waiting=new Promise(resolve=>started=resolve),finish=new Promise(resolve=>answer=resolve);
 const send=s.ctx.cloudClient.rpc;
 s.ctx.cloudClient.rpc=async(...args)=>{started();await finish;return send(...args)};
 const result=s.convert();await waiting;
 let confirmations=0;s.ctx.confirm=()=>{confirmations++;return false};
 try{
  s.ctx.setQuoteStatus(s.q.id,'Enviado');s.ctx.setQuoteStatus(other.id,'Enviado');
  await s.ctx.deleteQuote(s.q.id);await s.ctx.convertQuoteToOrder(s.q.id);
  assert.equal(s.q.status,'Aceite');assert.equal(other.status,'Enviado');
  assert.equal(confirmations,0);
 }finally{answer();await result}
 assert.equal(s.db.orders.length,1);assert.equal(s.calls.length,1);
 assert.equal(s.q.status,'Convertido');assert.equal(s.q.statusHistory.at(-1).source,'conversion');
});
test('Conversão · impedir envio após troca de conta ou de sessão durante a atribuição do número',async()=>{
 for(const n of [72,73]){
  const s=scenario(n,10);s.pay('9');
  s.ctx.nextManualOrderId=async()=>{
   if(n===72)s.ctx.cloudUser={id:'different'};
   else s.ctx.cloudClient={...s.ctx.cloudClient};
   return 'E-'+n;
  };
  await s.convert();assert.equal(s.calls.length,0);assert.equal(s.db.orders.length,0);assert.equal(s.q.status,'Aceite');
  assert.match(s.messages.at(-1),/sessão|conta/i);
 }
});
test('Conversão · não anunciar estado guardado se a escrita local falhar',()=>{
 const s=scenario(74,10);conversionActions(s);
 s.ctx.save=()=>false;s.ctx.setQuoteStatus(s.q.id,'Enviado');
 assert.doesNotMatch(s.messages.join(' '),/Estado atualizado/);
});
for(const key of ['app','pending'])test('Conversão · repetir só a gravação local depois de falhar '+key,async()=>{
 const s=scenario(key==='app'?75:76,10);s.pay('9');
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<body></body>');
 const doc=dom.window.document,store=new Map(),noop=()=>{};
 let fail=true,opened=0;
 Object.assign(s.ctx,{document:doc,KEY:'app',CLOUD_META:'meta',REL_DIRTY:'pending',
  localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>{if(k===key&&fail)throw Error('Ensaio');store.set(k,v)},removeItem:k=>store.delete(k)},
  localSaveFailedV1926:false,cloudApplying:false,historyCopyV1:noop,relDetectChangedOrders:noop,
  cloudMeta:()=>JSON.parse(store.get('meta')||'{}'),setCloudMeta:v=>store.set('meta',JSON.stringify(v)),planProductSaveV1:()=>s.db,
  stableStringify:JSON.stringify,renderAfterSaveV1800:noop,scheduleCloudPushV1860:noop,showOrder:()=>opened++});
 vm.runInContext(part('function save(scope=', 'function saveFromCloud(')+part('function showLocalSaveRecoveryV1926(', "window.addEventListener('beforeunload'"),s.ctx);
 const order=await s.convert();
 assert.equal(s.q.orderId,order.id);assert.equal(s.calls.length,1);assert.equal(opened,0);
 assert.equal(s.db.cash.length,1);assert.equal(s.ctx.localSaveFailedV1926,true);
 assert.doesNotMatch(s.messages.at(-1),/Orçamento convertido em|Conversão por confirmar/);
 const dialog=doc.querySelector('#localSaveRecoveryV1926');
 assert.match(dialog.textContent,/Cloud/);assert.ok(dialog.textContent.includes(order.id));
 if(key==='pending')assert.equal(s.ctx.cloudMeta().dirty,true);
 fail=false;dialog.querySelector('button:last-child').click();
 assert.equal(s.ctx.localSaveFailedV1926,false);assert.equal(dialog.isConnected,false);
 const persisted=JSON.parse(store.get('app'));
 assert.equal(persisted.orders.length,1);assert.equal(persisted.quotes[0].orderId,order.id);
 assert.equal(persisted.cash.length,1);assert.equal(s.calls.length,1);
 await s.ctx.convertQuoteToOrder(s.q.id);assert.equal(s.calls.length,1);
});
test('Conversão · após troca de sessão a resposta não entra na cópia local de outra sessão',async()=>{
 const s=scenario(77,10);s.pay('9');
 const send=s.ctx.cloudClient.rpc,before=structuredClone(s.db),writes=s.saves();
 s.ctx.cloudClient.rpc=async(...args)=>{
  const result=await send(...args);
  s.ctx.cloudClient={...s.ctx.cloudClient};
  return result;
 };
 await s.convert();
 assert.equal(s.calls.length,1);assert.equal(s.saves(),writes);assert.deepEqual(structuredClone(s.db),before);
 s.ctx.cloudClient.rpc=send;
 await s.ctx.convertQuoteToOrder(s.q.id);
 assert.equal(s.db.orders.length,1);assert.equal(s.db.cash.length,1);
 assert.equal(s.db.orders[0].id,s.q.orderId);assert.match(s.messages.at(-1),/já existente/);
});
test('Conversão · uma eliminação pendente impede a conversão e liberta o orçamento se for recusada',async()=>{
 const s=scenario(78,10);s.pay('9');conversionActions(s);
 let release;const result=new Promise(resolve=>release=resolve);
 s.ctx.destructiveDeleteAllowedV1420=()=>true;
 s.ctx.REL_TABLES={quotes:'quotes'};
 s.ctx.cloudClient.from=()=>({select:()=>({eq:()=>({eq:()=>result})})});
 const attempt=s.ctx.deleteQuote(s.q.id);
 await s.ctx.convertQuoteToOrder(s.q.id);
 assert.equal(s.calls.length,0);assert.equal(s.q.status,'Aceite');
 release({error:new Error('Ensaio de recusa')});await attempt;
 await s.convert();assert.equal(s.calls.length,1);assert.equal(s.q.status,'Convertido');
});
