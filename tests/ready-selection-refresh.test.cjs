'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const FragranceLedger=require('../fragrance-ledger.js');
const {inventory}=require('../ready-stock.js');
const src=fs.readFileSync(require.resolve('../ready-orders-v1.js'),'utf8');

// Só a consulta de opções é permitida. Nenhum cenário envia uma encomenda.
class Option{
 constructor(text,value){this.textContent=text;this.value=value}
 get text(){return this.textContent}
 set selected(on){if(on)this.parent.selectedIndex=this.parent.options.indexOf(this)}
}
function element(tag){
 const fields=new Map();let text="";
 return {tagName:tag.toUpperCase(),children:[],dataset:{},classList:{contains:()=>false},
  options:[],selectedIndex:0,parentElement:{},valueAsNumber:1,
  setAttribute(){},focus(){},showModal(){this.open=true},
  // Como no DOM, o texto inclui os descendentes e é substituído ao limpar o resumo.
  get textContent(){return text+this.children.map(n=>typeof n==='string'?n:n.textContent).join('')},
  set textContent(value){text=String(value??'');this.children=[]},
  append(...nodes){this.children.push(...nodes)},
  add(o){o.parent=this;this.options.push(o)},
  get length(){return this.options.length},
  get value(){return this.options[this.selectedIndex]?.value||''},
  set value(v){this.selectedIndex=this.options.findIndex(o=>o.value===v)},
  get selectedOptions(){return this.options.slice(this.selectedIndex,this.selectedIndex+1)},
  replaceChildren(...items){
   this.textContent='';this.options=[];this.selectedIndex=0;
   for(const n of items)if(n instanceof Option)this.add(n);else this.append(n);
  },
  get childElementCount(){return this.children.length},
  querySelector(k){if(!fields.has(k))fields.set(k,element(k));return fields.get(k)}
 };
}
const ready=(id,name,free)=>({code:'V',id,name,physical:free+1,reserved:1,free});
async function open(){
 const db={products:[{code:'V',name:'Vela',price:8},{code:'F',name:'Peça azul',price:7}],
  settings:{},clients:[],orders:[],productionRuns:[],productRecipes:{F:[{item:'Cera',qty:2}]}};
 const host=element('div'),dialog=element('dialog'),events={},rpc=[];
 const document={querySelector:()=>host,getElementById:()=>null,body:element('body'),
  createElement:tag=>tag==='dialog'?dialog:element(tag)};
 const state={db,rows:[ready('lv','Lavanda',3)],pending:false};
 const owner='conta-ficticia',no=()=>false;
 const context={db,document,Option,FragranceLedger,navigator:{onLine:true},localStorage:{getItem:()=>null},
  unlocked:true,cloudUser:{id:owner},cloudClient:{auth:{getUser:()=>({data:{user:{id:owner}}})},
   rpc:name=>{rpc.push(name);return {data:state.rows}}},
  localAccountMismatchV1:no,cloudStartupDone:true,cloudHydrating:false,cloudBusy:false,cloudApplying:false,
  cloudForegroundRunningV19231:false,cloudValidationFailureV19131:false,orderWritesV1:false,productSyncBusyV19104:false,
  productionBlockedV1926:no,operationalLocalPendingV1949:no,relOrderPendingSet:()=>new Set(),cloudMeta:()=>({verified:true}),
  aeStockReadPendingV1:()=>state.pending,stockReadActiveV1:no,readyStockInventory:()=>inventory(db.productionRuns,db.orders),
  productUsableV1803:p=>!!p&&!p.archivedV1803&&p.active!==false,todayISO:()=>'2026-10-10',euro:n=>n.toFixed(2),
  addEventListener:(k,fn)=>{events[k]=fn}};
 context.window=context;
 vm.runInNewContext(src,context);
 host.children[0].onclick();await new Promise(setImmediate);
 const field=k=>dialog.querySelector('#ro'+k);
 const get=(i,k)=>field('Lines').children[i].querySelector('[data-ro="'+k+'"]');
 const change=(i,k,value)=>{const input=get(i,k);input.value=value;input.onchange?.();dialog.querySelector('form').onchange()};
 const refresh=async()=>{await field('Refresh').onclick();assert.ok(rpc.every(x=>x==='artessencia_ready_options_v1'))};
 assert.equal(field('Lines').children.length,1);
 return {field,get,change,refresh,state,db,events};
}

test('Reservas · atualizar stock atualiza os artigos por fabricar e exige revisão se o nome ou preço mudar',async()=>{
 const {field,get,change,refresh,db}=await open();
 change(0,'code','V');field('Make').onclick();change(1,'code','F');
 assert.match(field('Summary').textContent,/Total 15\.00/);
 assert.match(field('Summary').textContent,/Recebido 0\.00 .*Falta 15\.00/);
 Object.assign(db.products[1],{name:'Peça branca',price:12});
 db.products.push({code:'N',name:'Nova peça',price:4});
 await refresh();
 assert.match(get(1,'price').textContent,/mudou/);
 assert.equal(get(1,'code').selectedOptions[0].text,'Peça branca · F');
 assert.ok(get(1,'code').options.some(o=>o.value==='N'));
 change(1,'code','');change(1,'code','F');
 assert.match(field('Summary').textContent,/Total 20\.00/);
 db.products[1].active=false;
 await refresh();
 assert.ok(!get(1,'code').options.some(o=>o.value==='F'&&!o.disabled));
 assert.doesNotMatch(field('Summary').textContent,/Total/);
});

test('Reservas · stock por confirmar limpa montantes anteriores e conserva o rascunho',async()=>{
 const {field,get,change,refresh,state,events}=await open();
 change(0,'code','V');
 assert.match(field('Summary').textContent,/Total 8\.00/);
 state.pending=true;events['ae-stock-read-change']();
 assert.equal(field('Submit').disabled,true);
 assert.equal(get(0,'price').textContent,'');
 assert.equal(get(0,'balance').textContent,'');
 assert.doesNotMatch(field('Summary').textContent,/Total|Recebido|Falta/);
 state.pending=false;await refresh();
 assert.equal(get(0,'code').value,'V');
 assert.equal(get(0,'aroma').selectedOptions[0].row.id,'lv');
 assert.match(field('Summary').textContent,/Total 8\.00/);
 state.rows=null;await refresh();
 assert.equal(field('Submit').disabled,true);
 assert.doesNotMatch(field('Summary').textContent,/8\.00/);
});

test('Reservas · uma referência duplicada não permite escolher a ficha errada',async()=>{
 const {field,get,change,refresh,db}=await open();
 change(0,'code','V');
 db.products.push({code:'V',name:'Outra vela',price:16});
 await refresh();
 assert.equal(field('Submit').disabled,true);
 assert.ok(!get(0,'code').options.some(o=>o.value==='V'&&!o.disabled));
 assert.doesNotMatch(field('Summary').textContent,/Total/);
});

test('Reservas · mantém a opção pelo identificador e nome, sem substituir uma fragrância que deixou de estar livre',async()=>{
 const {field,get,change,refresh,state}=await open();
 change(0,'code','V');
 state.rows=[ready('am','Âmbar',1),ready('lv','Lavanda',2)];
 await refresh();
 assert.equal(get(0,'aroma').selectedOptions[0].row.id,'lv');
 assert.match(get(0,'balance').textContent,/Livre 2/);
 state.rows=[ready('am','Âmbar',1)];
 await refresh();
 assert.equal(get(0,'aroma').value,'');
 assert.doesNotMatch(field('Summary').textContent,/Total/);
 change(0,'aroma','1');
 assert.match(field('Summary').textContent,/Total 8\.00/);
});
