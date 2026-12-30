'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
function part(a,b){
 const i=html.indexOf(a),j=html.indexOf(b,i+1);
 assert.ok(i>=0&&j>i,a);
 return html.slice(i,j);
}
const line=name=>part('function '+name+'(','\n');
const code=[line('escapeHtml'),line('euro'),line('syncQuotePaymentFields'),
 part('function quoteCalc(','function quoteStatusOptions('),
 part('function quoteFinancialState(','function parseMixBoxCaps('),
 part('function editQuoteV1279(','function setQuoteStatus('),
 line('quoteMessage'),line('quotePdfLines')].join('\n');

function setup(){
 const noop=()=>{},messages=[],field={};
 for(const id of ['quoteEditorTitle','quoteClient','quoteContact','quoteEmail','quoteEventDate','quoteValidUntil',
  'quoteNotes','quotePaymentTerms','quoteDepositPct','quoteBalanceDays','quotePaymentMethod','quoteBoxes',
  'quoteBox','quoteDiscountType','quoteDiscount','quoteCart','quoteSubtotal','quoteDiscountView','quoteSavingView',
  'quoteTotal','quoteDepositView','quotePipelineBody']){
  assert.ok(html.includes('id="'+id+'"'),id);
  field[id]={get value(){return this.text||''},set value(v){this.text=String(v)}};
 }
 const db={quotes:[],settings:{},orders:[],packaging:[]};
 const c=vm.createContext({...field,db,messages,document:{getElementById:id=>field[id]},saves:0,clients:0,
  operationWarning:v=>messages.push(v),toast:v=>messages.push(v),go:noop,validCustomerEmail:()=>true,
  validCustomerPhone:()=>true,save:()=>c.saves++,upsertClientFromOrder:()=>{c.clients++;return 'C'},
  syncPackagingSelect:noop,focusQuoteEditor:noop,quoteCountedQtyV1279:()=>1,quoteRequestedQtyV1280:()=>0,
  renderQuoteEventQtyGuardV1279:noop,quoteDiscountSuggestionV1277:()=>0,closeQuoteQtyDifferenceV1282:noop,
  todayISO:()=>'2026-12-30',productionLisbonTodayV1:()=>'2026-12-30'});
 vm.runInContext(code,c);
 c.clearQuoteForm();
 field.quoteClient.value='Exemplo';field.quoteEmail.value='teste@example.invalid';
 field.quoteEventDate.value='2027-01-03';field.quoteValidUntil.value='2027-01-01';
 c.quoteCart=[{name:'Peça de teste',type:'free',price:10.01,cost:5,qty:1}];
 function terms(type,pct,days){
  field.quotePaymentTerms.value=type;c.syncQuotePaymentFields();
  if(pct!=null)field.quoteDepositPct.value=pct;
  if(days!=null)field.quoteBalanceDays.value=days;
  c.renderQuoteCart();
 }
 return {field,db,c,terms};
}
test('Orçamentos · o sinal guardado é o do campo, mesmo quando o nome global identifica a função',()=>{
 const {c,field,terms,db}=setup();
 assert.equal(typeof c.quoteDepositPct,'function');
 terms('custom',25,2);
 assert.match(field.quoteDepositView.textContent,/2,51/);
 c.saveQuote();
 const q=db.quotes[0];
 assert.deepEqual([q.depositPct,q.balanceDays,c.saves,c.clients],[25,2,1,1]);
 assert.equal(field.quoteDepositPct.value,'50');
 assert.equal(c.quoteDepositPct.value,undefined);
 c.editQuoteV1279(q.id);
 assert.equal(field.quoteDepositPct.value,'25');
 assert.equal(field.quoteBalanceDays.value,'2');
 terms('custom',40,4);c.saveQuote();
 assert.deepEqual([q.depositPct,q.balanceDays,db.quotes.length],[40,4,1]);
 assert.match(c.quoteMessage(q.id),/40% de sinal/);
 assert.equal(c.quoteOpenBalanceDateV1(q),'2026-12-30');
});
test('Orçamentos · reabrir condições 50/50 preserva o prazo original, incluindo o próprio dia',()=>{
 for(const days of [0,1,7]){
  const {c,field,terms,db}=setup();terms('50_50',null,days);c.saveQuote();
  const q=db.quotes[0];c.editQuoteV1279(q.id);
  assert.equal(field.quoteBalanceDays.value,String(days));c.saveQuote();
  assert.equal(q.balanceDays,days);
  assert.match(c.quotePaymentLabel(q),days===0?/no dia do evento/:days===1?/1 dia antes/:/7 dias antes/);
  const due=['2027-01-03','2027-01-02',,,,,,'2026-12-27'][days];
  assert.ok(c.quoteMessage(q.id).includes('Saldo restante até: '+due));
  assert.ok(c.quotePdfLines(q).includes('Saldo ate: '+due));
 }
});
test('Orçamentos · sinal em cêntimos respeita o mínimo de conversão no editor, na tabela, no PDF e na mensagem',()=>{
 const {c,field,terms,db}=setup();terms('50_50',null,0);c.saveQuote();
 const q=db.quotes[0];
 q.depositPaid=5;
 assert.equal(c.quoteFinancialState(q),'Pagamento parcial');
 assert.match(c.quoteMessage(q.id),/confirmar\/reservar: 5,01/);
 assert.match(c.quotePdfLines(q).join(' '),/Para confirmar: 5,01/);
 c.renderQuotePipeline();assert.match(field.quotePipelineBody.innerHTML,/5,01.*Pagamento parcial/);
 q.depositPaid=5.01;assert.equal(c.quoteFinancialState(q),'Sinal pago');
 q.depositPaid=4.996;assert.equal(c.quoteFinancialState(q),'Por confirmar');
 for(const pct of [5,15,25,33,50,80,100])for(let n=100;n<220;n++){
  const total=n/100,min=c.quoteInitialAmountV1(total,pct);
  assert.ok(min+.001>=total*pct/100);
  assert.ok(min-.01+.001<total*pct/100);
 }
});
test('Orçamentos · sem saldo fictício num pagamento a 100% nem proposta convertida na lista ativa',()=>{
 const {c,terms,db,field}=setup();terms('100_upfront');c.saveQuote();
 const q=db.quotes[0];
 assert.equal(q.balanceDays,0);assert.equal(q.depositPct,100);
 assert.doesNotMatch(c.quoteMessage(q.id),/Saldo restante/);
 assert.doesNotMatch(c.quotePdfLines(q).join(' '),/Saldo ate/);
 db.orders.push({id:'E-1',sourceQuoteId:q.id});
 c.renderQuotePipeline();assert.doesNotMatch(field.quotePipelineBody.innerHTML,/ORC-/);
});
test('Orçamentos · dados inválidos e edição entretanto convertida não alteram a ficha do cliente',()=>{
 const {c,db,terms}=setup();
 for(const [pct,days] of [[0,0],[101,2],[50,-1],[33,''],[33,1.5]]){
  terms('custom',pct,days);c.saveQuote();assert.equal(c.clients,0);assert.equal(db.quotes.length,0);
 }
 terms('custom',40,1);c.saveQuote();
 const q=db.quotes[0];c.editQuoteV1279(q.id);terms('custom',10,1);
 q.depositPaid=11;c.saveQuote();assert.equal(c.clients,1);
 q.depositPaid=3;q.orderId='E-1';c.saveQuote();
 assert.equal(c.clients,1);assert.equal(c.saves,1);assert.equal(q.depositPct,40);
});
