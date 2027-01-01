'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const cash=require('../daily-cash-v1.js');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const start=html.indexOf('function correctOrderPaid('),end=html.indexOf('async function deleteProduct(',start);
assert.ok(start>=0&&end>start);
const run=new Function('ctx',`
 const {db,orderDialog,document,globalThis,window,calcOrder,openDirectSalePOS,toast,prompt,
   euro,confirm,uid,todayISO,save,queueOrderBusinessSyncV1757,showOrder}=ctx;
 ${html.slice(start,end)}
 correctOrderPaid('EX');
`);

function attempt(raw,{order={},accept=true,onConfirm,parser=cash}={}){
 const o={id:'EX',paid:4.25,total:20,status:'Pronta',payment:'MB Way',items:[],paymentHistory:[],...order};
 const db={orders:[o],cash:[]},before=structuredClone(db);
 const calls={prompts:[],confirmations:[],ready:[],pos:[],saves:0,sync:0};
 const hint={textContent:'',scrollIntoView(){}};
 run({db,globalThis:{aeDailyCashV1:parser},window:{readyOrderActionV1:(_, ...args)=>calls.ready.push(args)},
  orderDialog:{},document:{getElementById:key=>key==='orderCorrectionError'?hint:null},
  calcOrder:item=>({total:item.total}),openDirectSalePOS:id=>calls.pos.push(id),toast(){},
  prompt:(label,initial)=>{calls.prompts.push(initial);return raw},
  euro:v=>v.toFixed(2).replace('.',',')+' €',
  confirm:msg=>{calls.confirmations.push(msg);onConfirm?.(o);return accept},
  uid:k=>k+'-01',todayISO:()=>'2027-01-01',save:()=>{calls.saves++},
  queueOrderBusinessSyncV1757:()=>calls.sync++,showOrder(){}});
 return {o,db,before,calls,message:hint.textContent};
}
function untouched({db,before,calls},confirmations=0){
 assert.deepEqual(db,before);
 assert.equal(calls.confirmations.length,confirmations);
 assert.deepEqual([calls.ready,calls.saves,calls.sync],[[],0,0]);
}
test('O campo vazio nunca é uma instrução para repor o total a zero',()=>{
 for(const raw of ['','   ','\t','\u00a0']){
  const result=attempt(raw);
  untouched(result);
  assert.match(result.message,/escreve 0/);
 }
});
test('Rejeita sinais, expoentes, frações incompletas, separadores ambíguos e mais de dois decimais',()=>{
 for(const raw of ['7,555','7.555','0,000','4,250','20.001','+1','-0','-1','1e1','0x10','1 0','7,','7.',',5','.5','1,2.3','1..1','7 €','NaN','Infinity','90071992547409.92']){
  const result=attempt(raw);
  untouched(result);
  assert.ok(result.message,raw);
 }
});
test('Um cêntimo acima do total é recusado antes de pedir a confirmação',()=>{
 const result=attempt('20,01');
 untouched(result);
 assert.match(result.message,/20,00/);
});
test('Cancelar, recusar ou repetir o total deixa a Caixa intacta',()=>{
 untouched(attempt(null));
 untouched(attempt('7.56',{accept:false}),1);
 untouched(attempt('4,25'));
 untouched(attempt('0',{order:{paid:0}}));
});
test('A diferença entre 4,25 € e o novo total coincide na pergunta, no histórico e na Caixa',()=>{
 for(const [raw,total,delta] of [['7,56',7.56,3.31],['7.55',7.55,3.3],[' 4,2 ',4.2,-0.05],['4.26',4.26,0.01],['4,24',4.24,-0.01],['0',0,-4.25],['0,00',0,-4.25],['20',20,15.75]]){
  const {db,o,calls}=attempt(raw);
  const direction=delta>0?'Entrada':'Saída',amount=Math.abs(delta);
  const fmt=v=>v.toFixed(2).replace('.',',')+' €';
  assert.deepEqual(calls.prompts,['4,25']);
  assert.deepEqual(calls.confirmations,['Corrigir o total recebido de EX para '+fmt(total)+'?\n'+direction+' na Caixa de '+fmt(amount)+'.']);
  assert.deepEqual([o.paid,o.paymentHistory.length,db.cash.length,calls.saves,calls.sync],[total,1,1,1,1]);
  const [p]=o.paymentHistory,[c]=db.cash;
  assert.deepEqual([p.type,p.amount,p.method],['correction',delta,'MB Way']);
  assert.deepEqual([c.type,c.value,c.method,c.orderId,c.paymentId,c.source],[direction,amount,p.method,o.id,p.id,'order_payment_correction']);
 }
});
test('Tolera resíduos binários em valores anteriores e impede um novo erro de arredondamento',()=>{
 const {o,db}=attempt('0,29',{order:{paid:0.1+0.2,total:0.1+0.2}});
 assert.equal(o.paid,0.29);
 assert.equal(o.paymentHistory[0].amount,-0.01);
 assert.equal(db.cash[0].value,0.01);
 assert.equal(attempt('0,30',{order:{paid:'0.29',total:0.1+0.2}}).db.cash[0].value,0.01);
});
test('Valores anteriores desconhecidos e vouchers pendentes não geram uma proposta',()=>{
 for(const order of [{paid:null},{paid:''},{paid:undefined},{paid:'4,25'},{paid:-1},{paid:7.555},{total:NaN},{total:5.555},{promoReconciliationPending:{newOrder:true}}]){
  const result=attempt('0',{order});
  untouched(result);
  assert.equal(result.calls.prompts.length,0);
  assert.ok(result.message);
 }
 untouched(attempt('0',{parser:null}));
});
test('Se a encomenda mudar durante a confirmação, não acrescenta movimentos',()=>{
 for(const changes of [{paid:6},{total:10},{status:'Entregue'},{payment:'Outro'},{promoReconciliationPending:{newOrder:true}}]){
  const result=attempt('7,56',{onConfirm:o=>Object.assign(o,changes)});
  Object.assign(result.before.orders[0],changes);
  untouched(result,1);
  assert.match(result.message,/mudou/);
 }
});
test('As peças prontas recebem a diferença com sinal apenas pelo percurso próprio',()=>{
 const order={items:[{fulfillment:'ready'}]};
 for(const [raw,delta] of [['7,56',3.31],['4,24',-0.01],['0',-4.25]]){
  const {calls,db,before}=attempt(raw,{order});
  assert.deepEqual(calls.ready,[['correct',delta,'MB Way']]);
  assert.deepEqual(db,before);
  assert.equal(calls.saves+calls.sync,0);
 }
 untouched(attempt('7,555',{order}));
 assert.deepEqual(attempt('0',{order:{...order,status:'Cancelada'}}).calls.ready,[['correct',-4.25,'MB Way']]);
});
test('Mantém a via de venda direta e permite reduzir um excesso anterior',()=>{
 const result=attempt('0',{order:{source:'direct_sale'}});
 untouched(result);
 assert.deepEqual(result.calls.pos,['EX']);
 assert.equal(result.calls.prompts.length,0);
 assert.equal(attempt('20',{order:{paid:21}}).o.paymentHistory[0].amount,-1);
});
