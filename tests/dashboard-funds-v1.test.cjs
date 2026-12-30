const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const {goal,percentage,match,movement,showMonth,money}=require('../dashboard-funds-v1.js');
test('O último cêntimo só conta como coberto quando é recebido',()=>{
 const almost={goal:130000,covered:129999,missing:1};
 assert.equal(percentage(almost),99);assert.match(goal('labor',almost,false),/0,01/);
 assert.equal(percentage({goal:0,covered:0,missing:0}),100);
 assert.equal(percentage({goal:20000,covered:20000,missing:0}),100);
 assert.equal(percentage({goal:130000,covered:56700,missing:73300}),44);
});
test('Uma meta desconhecida não se apresenta como uma meta a zero',()=>{
 const blank={goal:null,covered:null,missing:null};
 assert.equal(percentage(blank),null);
 assert.doesNotMatch(goal('fixed',blank),/progress|0,00|atingido/);
 assert.match(goal('labor',blank,true),/Mão de obra/);
 assert.match(goal('labor',blank,false),/Salário/);
 assert.equal(money(null),'Por apurar');
 assert.match(showMonth('2026-12'),/dezembro 2026/i);
});
const row={id:'M-002',orderId:'E-810',desc:'Espaço do ateliê',day:'2026-12-13',amount:-7200,signed:-8250,why:'Correção'};
test('Pesquisa por palavras, acentos, referência, data e motivo',()=>{
 for(const term of ['','espaco atelie','M-002 13/12','e-81','2026-12 correcao'])assert.deepEqual(match([row],term),[row]);
 assert.deepEqual(match([row],'E-880'),[]);
});
test('A parcela e o pagamento original são distintos e o texto é escapado',()=>{
 const out=movement({...row,desc:'<img>',why:'<script>',orderId:'" & <a>',id:'<svg>'},false);
 assert.doesNotMatch(out,/<img|<script|<a>|<svg>/);assert.match(out,/&lt;img/);
 assert.match(out,/−72,00/);assert.match(out,/−82,50/);
 assert.doesNotMatch(movement(row,true),/Parcela deste fundo/);
});
test('A consulta mensal não dispõe de ações de escrita nem de simulação',()=>{
 for(const f of ['dashboard-funds-v1.js','monthly-funds-v1.js']){
  assert.doesNotMatch(read(f),/\b(fetch|setItem|localStorage|sessionStorage|sendBeacon|indexedDB|cloudClient|saveDB|saveCash|simulate|simulation)\b|db\.\w+\s*=[^=]/);
 }
});
test('Painel · navegação, perda de confirmação, reabertura e limpeza sem dados residuais',()=>{
 const vm=require('node:vm');
 const element=()=>({dataset:{},hidden:false,innerHTML:'',value:'',
  addEventListener(type,fn){this['on'+type]=fn},setAttribute(){},focus(){},contains(){return false},
  replaceChildren(){this.innerHTML=''},showModal(){this.open=true},close(){this.open=false}});
 const nodes=new Map();
 const q=selector=>{if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector)};
 const panel=element();panel.querySelector=q;
 const readFlag=q('dashboardReadV1');readFlag.dataset.confirmed='true';
 const document={createElement:name=>name==='section'?panel:element(),getElementById:q};
 const changes=[],db={orders:[],cash:[]};
 const context={window:null,db,document,go:id=>changes.push(id),scrollTo(){},
  aeOpenFinanceMonthV1:month=>changes.push(month),MutationObserver:class{
   constructor(fn){this.fn=fn}observe(node){node.update=this.fn}
  }};
 context.window=context;
 vm.createContext(context);
 for(const file of ['monthly-funds-v1.js','dashboard-funds-v1.js'])vm.runInContext(read(file),context);
 const zeros=()=>Object.fromEntries(['materials','labor','fixed','expenses','profit','unclassified'].map(k=>[k,0]));
 const target={covered:null,goal:null,missing:null};
 context.aeFundsSnapshotV1=period=>({pending:[],r:{period,opening:zeros(),closing:zeros(),inflow:zeros(),outflow:zeros(),invalid:[],rows:[]},
  coverage:{months:1,hourly:false,pool:0,pending:0,fixed:target,labor:target,missing:null}});
 let tab;
 const view=context.aeMountFundsMonthV1({after(){}},{append(el){tab=el}},()=> '2026-12-10');
 tab.click=()=>{panel.hidden=false;view.refresh()};
 const click=dataset=>panel.onclick({target:{closest:()=>({dataset})}});
 assert.equal(tab.dataset.viewFunds,'');
 context.aeOpenFundsMonthV1('2027-01');
 assert.match(q('.mf-grid').innerHTML,/Saldos por fundo/);
 assert.match(q('.mf-grid').innerHTML,/Total em falta/);
 click({mfFinance:''});click({mfPrev:''});click({mfFinance:''});
 assert.deepEqual(changes,['2027-01','2026-12']);
 click({mfHelp:''});assert.equal(q('dialog').open,true);
 readFlag.dataset.confirmed='false';readFlag.update([{oldValue:'true'}]);
 assert.equal(q('dialog').open,false);assert.equal(q('.mf-body').innerHTML,'');
 assert.equal(q('.mf-grid').innerHTML,'');assert.equal(q('[data-mf-warning]').hidden,false);
 click({mfNative:''});assert.equal(changes.at(-1),'funds');
 readFlag.dataset.confirmed='true';readFlag.update([{oldValue:'false'}]);
 assert.match(q('.mf-grid').innerHTML,/Saldos por fundo/);
 context.aeClearFundsV1();
 assert.equal(q('.mf-grid').innerHTML,'');assert.equal(panel.dataset.month,undefined);
});
