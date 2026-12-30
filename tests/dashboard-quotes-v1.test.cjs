'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),test=require('node:test');
const {select,parseAmount,card,summary,payments,history,canAct}=require('../dashboard-quotes-v1.js');
global.escapeHtml=v=>String(v??'').replace(/[<>"'&]/g,'_');
global.euro=v=>v.toFixed(2)+'€';
const rows=[
 {q:{id:'ORC-401',client:'Leonor Pinto',items:[{name:'Flor em cera'}]},stage:'sent',nextDate:'2027-01-02',total:12100},
 {q:{id:'ORC-402',client:'Álvaro Ferreira',items:[{name:'Coração de rosas'}]},stage:'deposit',nextDate:'2026-12-30',total:8000},
 {q:{id:'ORC-403',client:'Inês Reis'},stage:'converted',order:{id:'DEMO-801'},nextDate:'',total:14500}
];
test('Pesquisa combina cliente, artigo, encomenda e estado sem acentos',()=>{
 assert.deepEqual(select(rows,'deposit','alvaro CORACAO'),[rows[1]]);
 assert.deepEqual(select(rows,'sent','FLOR leonor'),[rows[0]]);
 assert.deepEqual(select(rows,'all','ines 801'),[rows[2]]);
 assert.equal(select(rows,'ready','ORC-401').length,0);
});
test('Ordenação independente e sem prazos a seguir aos prazos definidos',()=>{
 assert.deepEqual(select(rows,'all','','date'),[rows[1],rows[0],rows[2]]);
 assert.equal(select(rows,'all','','total')[0],rows[2]);
 assert.equal(select(rows,'all','','name')[0],rows[1]);
 assert.equal(rows[0].q.id,'ORC-401');
});
test('Montante exige um valor exato em cêntimos',()=>{
 for(const bad of ['','0','0,0001','-10','36,411','1e3','1.200,35','5,','1.1.1','9007199254740992'])assert.equal(parseAmount(bad),null);
 assert.equal(parseAmount(' 9,30 '),930);assert.equal(parseAmount('0.01'),1);
 assert.equal(parseAmount('60'),6000);assert.equal(parseAmount('1,5'),150);
});
test('Estados elegíveis não acumulam ações de pagamento e conversão',()=>{
 for(const [stage,intent] of Object.entries({draft:'',sent:'accept',deposit:'pay',ready:'convert',review:'',closed:'',converted:''}))assert.equal(canAct({stage}),intent);
});
test('Descrição, nomes e referências protegidos em todas as vistas',()=>{
 const bad='<input onfocus="bad()">';
 const row={...rows[0],q:{id:bad,client:bad,items:[{qty:10,price:8,name:bad}],statusHistory:[{status:bad}],paymentHistory:[{method:bad,amount:30}]},pct:50,required:4000,missing:1000,paid:3000,quotePaid:3000};
 for(const text of [card(row,0),summary(row),payments(row),history(row)]){
  assert.ok(!text.includes('<input'));assert.doesNotMatch(text,/undefined|NaN|\[object Object\]/);
 }
});
test('O simulador não integra a aplicação nem a cache, o painel de consulta não grava',()=>{
 const index=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
 for(const name of ['quote-tracking-v1.js','dashboard-quotes-v1.css','dashboard-quotes-v1.js']){
  assert.ok(index.includes('./'+name)&&sw.includes('/'+name));
  assert.doesNotMatch(fs.readFileSync(name,'utf8'),/\b(fetch|setQuoteStatus|registerQuotePayment|convertQuoteToOrder|renderQuotes|save|localStorage|sessionStorage)\b/);
 }
 assert.equal(index.split('window.aeClearQuotesV1?.()').length,3);
 assert.doesNotMatch(index+sw,/simular-orcamentos\.js/);
 assert.ok(index.includes('id="aeOpenQuoteList" hidden'));
});
