const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const file=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const src=file('index.html');
const day='2026-12-14';
function order(id,status,price,paid,extra={}){
 return {id,status,clientId:'A',client:'Ana',contact:'912340001',delivery:day,paid,items:[{qty:1,price,cost:7654}],notes:'INTERNO',...extra};
}
function fixture(){
 const dom=new JSDOM('<div id="clientsCards"><button data-statement-client="A"></button></div><div id="receivablesRowsV19223"><button data-statement-order="V1"></button></div>',{runScripts:'outside-only',url:'https://isolated.invalid'});
 const w=dom.window,d=w.document;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 const sent=[];
 Object.assign(w,{db:{clients:[{id:'A',name:'Ana',email:'ana@example.invalid',phone:'912340001'},{id:'B',name:'Ana',phone:'912340002'}],
 orders:[order('V1','Entregue',25,10),order('V2','Pronta',18,0),order('V3','Em produção',30,20),order('V4','Confirmada',5,5),order('V5','Pedido',11,0),order('V6','Cancelado',11,0),order('OUTRA','Entregue',999,0,{clientId:'B',contact:'912340002'})],settings:{businessPhone:'912349999',iban:'IBAN-TESTE'}},
 todayISO:()=>day,toast:t=>w.warning=t,isQuarantinedProductClient:()=>false,confirm:()=>true,
 openWhatsAppBusinessV1801:(...a)=>sent.push(a),sendEmailReplyPayloadV179:async a=>sent.push(a)});
 const one=name=>src.match(new RegExp('function '+name+'\\(.*(?:\\}$|[\\s\\S]*?^\\}$)','m'))[0];
 w.eval(['customerPhoneKey','normalizePhone','customerWhatsAppPhone','validCustomerEmail','validCustomerPhone','knownLineCostV20261202','calcOrder','receivablesPositionV19223'].map(one).join('\n')+'\n'+src.slice(src.indexOf('function euro(v)'),src.indexOf('function pct(v)')));
 w.eval(file('client-statement.js'));
 return {w,d,sent,open:(cash=false)=>d.querySelector(cash?'[data-statement-order]':'[data-statement-client]').click(),content:()=>d.querySelector('dialog')?.textContent,
 button:t=>[...d.querySelectorAll('dialog button')].find(x=>x.textContent===t)};
}
test('Clientes e Caixa isolam o titular, excluem liquidadas, anuladas e pedidos',()=>{
 for(const cash of [true,false]){
 const f=fixture(),before=JSON.stringify(f.w.db);
 f.open(cash);assert.match(f.content(),/Saldo pendente 43,00/);
 assert.doesNotMatch(f.content(),/OUTRA|V4|V5|V6|INTERNO|7654/);
 f.d.querySelector('input').click();assert.match(f.content(),/Saldo pendente 15,00/);
 assert.doesNotMatch(f.content(),/V2|V3/);assert.equal(JSON.stringify(f.w.db),before);assert.equal(f.sent.length,0);
 }
});
test('Envios simulados exigem ação e incluem só dados escolhidos',async()=>{
 const f=fixture();f.open();await f.button('Abrir WhatsApp').onclick();
 assert.equal(f.sent[0][0],'351912340001');assert.doesNotMatch(f.sent[0][1],/IBAN|912349999/);
 f.d.querySelectorAll('input')[2].click();f.w.confirm=()=>false;
 await f.button('Enviar email em texto').onclick();assert.equal(f.sent.length,1);
 f.w.confirm=()=>true;await f.button('Enviar email em texto').onclick();
 assert.equal(f.sent[1].to,'ana@example.invalid');assert.match(f.sent[1].message,/IBAN-TESTE/);
 assert.doesNotMatch(f.sent[1].message,/OUTRA|912349999|INTERNO/);assert.ok(!f.button('Enviar email em texto'));
});
test('Saldo alterado durante a revisão bloqueia envio',async()=>{
 const f=fixture();f.open();f.w.db.orders[0].paid=25;await f.button('Abrir WhatsApp').onclick();
 assert.equal(f.sent.length,0);assert.match(f.content(),/dados mudaram/);
});
test('Sem associação segura não há exportação',()=>{
 const f=fixture();f.w.db.orders[0].clientId=null;f.w.db.orders[0].contact='';f.open(true);
 assert.ok(f.w.warning);f.open();assert.ok(!f.button('Guardar PDF'));
 const g=fixture();g.w.db.clients[1].phone=g.w.db.clients[0].phone;g.open(true);assert.ok(g.w.warning);
});
test('Histórico com telefone único e cêntimos, seleção vazia e sem duplicação',()=>{
 const f=fixture();f.w.db.orders=[order('V1','Pronta',10.15,10.05,{clientId:null,contact:'+351912340001'})];
 f.open(true);assert.match(f.content(),/Saldo pendente 0,10/);
 f.d.querySelector('input').click();assert.match(f.content(),/Sem saldo/);assert.ok(!f.button('Guardar PDF'));
});
function paymentFixture(cash=false){
 const f=fixture(),{w,d}=f;
 let count=0;
 Object.assign(w,{KEY:'test',productionBlockedV1926:()=>false,cloudApplying:false,cloudBusy:false,
 cloudHydrating:false,cloudPushRunning:false,cloudConflict:null,cloudMeta:()=>({}),hasRestorePendingV12645:()=>false,
 uid:()=> 'TEST-'+(++count),save:()=>{w.localStorage.setItem('test',JSON.stringify(w.db));return true},
 renderAfterSaveV1800:()=>{}});
 w.db.cash=[];w.localStorage.setItem('test',JSON.stringify(w.db));
 f.open(cash);f.button('Registar pagamento').click();
 const amount=d.querySelector('#aePaymentAmount'),method=d.querySelector('#aePaymentMethod');
 method.value='MB Way';method.onchange();
 const fill=(el,v)=>{el.value=v;el.oninput()};
 return {...f,amount,fill,parts:[...d.querySelectorAll('[aria-label^="Parcela"]')],submit:f.button('Confirmar pagamento')};
}
test('Pagamento total, um registo por parcela, sem tocar no estado, outro cliente ou vendas pagas',async()=>{
 const f=paymentFixture(true),{w}=f;
 f.button('Todas').click();f.button('Total').click();assert.equal(f.amount.value,'43,00');
 await Promise.all([f.submit.onclick(),f.submit.onclick()]);
 const saved=JSON.parse(w.localStorage.test);
 assert.deepEqual(saved.orders.map(o=>o.paid),[25,18,30,5,0,0,0]);
 assert.deepEqual(saved.orders.slice(0,3).map(o=>o.status),['Entregue','Pronta','Em produção']);
 assert.equal(saved.cash.length,3);assert.equal(new Set(saved.cash.map(c=>c.batchId)).size,1);
 assert.equal(saved.cash.reduce((s,c)=>s+c.value,0),43);
 for(const c of saved.cash)assert.equal(c.paymentId,saved.orders.find(o=>o.id===c.orderId).paymentHistory[0].id);
});
test('Metade, seleção parcial e distribuição manual exata',async()=>{
 const f=paymentFixture();
 f.button('Todas').click();f.button('Metade').click();
 assert.equal(f.amount.value,'21,50');assert.deepEqual(f.parts.map(p=>p.value),['15,00','6,50','0,00']);
 f.fill(f.parts[0],'10');assert.ok(f.submit.disabled);f.fill(f.parts[1],'11,50');assert.ok(!f.submit.disabled);
 await f.submit.onclick();
 assert.deepEqual(JSON.parse(f.w.localStorage.test).cash.map(c=>c.value),[10,11.50]);
 const g=paymentFixture();g.button('Entregues').click();g.fill(g.amount,'5.03');await g.submit.onclick();
 assert.equal(g.w.db.orders[0].paid,15.03);assert.equal(g.w.db.cash.length,1);
});
test('Bloqueia valores inválidos, excesso, parcelas inconsistentes e cancelamento',async()=>{
 const f=paymentFixture();f.button('Todas').click();
 for(const v of ['','0','-1','43.01','2.001','1e1']){f.fill(f.amount,v);assert.ok(f.submit.disabled);await f.submit.onclick()}
 f.fill(f.amount,'17');f.fill(f.parts[0],'16');f.fill(f.parts[1],'1');assert.ok(f.submit.disabled);
 f.button('Total').click();f.w.confirm=()=>false;await f.submit.onclick();assert.equal(f.w.db.cash.length,0);
});
test('Alterações concorrentes, conflito ou falha local não deixam parcelas incompletas',async()=>{
 for(const change of [w=>w.db.orders[1].paid=1,w=>w.cloudConflict={},w=>w.localStorage.test='{}',w=>w.save=()=>false]){
   const f=paymentFixture();f.button('Todas').click();f.button('Total').click();change(f.w);await f.submit.onclick();
   assert.equal(f.w.db.cash.length,0);assert.equal(f.w.db.orders[0].paid,10);
 }
});
test('Selecionar apenas duas, metade sobre saldo ímpar e restante ao cêntimo',async()=>{
 const f=fixture();f.w.db.orders[1].paid=0.01;
 Object.assign(f.w,{KEY:'test'});f.open();f.button('Registar pagamento').click();
 const inputs=f.d.querySelectorAll('#aeBatchPayment input[type=checkbox]');
 inputs[0].click();inputs[1].click();f.button('Metade').click();
 assert.equal(f.d.querySelector('#aePaymentAmount').value,'16,50');
 inputs[1].click();assert.equal(f.d.querySelector('#aePaymentAmount').value,'');
});
