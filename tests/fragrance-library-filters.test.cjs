'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const FragranceLedger=require('../fragrance-ledger.js');
const source=fs.readFileSync(require.resolve('../fragrance-library.js'),'utf8');

// Exercita a renderização da biblioteca com o próprio inventário, sem gravar fichas.
function element(tag){
 const fields=new Map();
 return {tag,value:'',dataset:{},children:[],textContent:'',
  append(...items){this.children.push(...items)},
  replaceChildren(...items){this.children=items},
  querySelector(key){if(!fields.has(key))fields.set(key,element(key));return fields.get(key)},
  querySelectorAll(){return []},setAttribute(){},addEventListener(){}};
}
function fixture(){
 const rows=[
  {id:'a',name:'Flor de Lótus',originalName:'Lotus Blossom',family:'Cítrica',description:'Chá e limão',
   supplier:'Fábrica Âmbar',reference:'LÓ-731',technicalNotes:'interno',movements:[{type:'refill',delta:30000}],catalogMinimumUnitsV1:1000},
  {id:'b',name:'Íris',reference:'AB-732'},
  {id:'c',name:'Rosa',family:'Por classificar'},
  {id:'d',name:'Pêssego',family:'   '},
  {id:'e',name:'Jasmim',family:null,archived:true},
  {id:'f',name:'Canela',family:'',movements:[{type:'correction',delta:0}]}
 ];
 const db={settings:{manualFragranceLibraryV1:rows},orders:[]};
 const nodes=new Map();
 const get=id=>{if(!nodes.has(id))nodes.set(id,element(id));return nodes.get(id)};
 const family=get('aeFlFamilyV1'),search=get('aeFlSearchV1'),status=get('aeFlStatusV1');
 status.value='active';get('aeFlSort').value='name';
 const pdf=()=>[get('aeFlPdfAvailable').textContent,get('aeFlPdfAll').textContent];
 const window={FragranceLedger},document={createElement:element,getElementById:get};
 vm.runInNewContext(source,{db,window,document,Option:class{constructor(text,value){this.text=text;this.value=value}}});
 const api=window.aeFragrancesV1;
 const shown=()=>{
  api.render();
  return get('aeFlCardsV1').children.filter(c=>c.tag==='article').map(c=>c.children[0].children[1].children[1].textContent);
 };
 return {rows,api,family,search,status,shown,pdf};
}

test('Biblioteca · Por classificar reúne famílias ausentes, vazias e explícitas',()=>{
 const {family,status,search,shown,rows}=fixture(),before=structuredClone(rows);
 assert.equal(family.children.filter(o=>o.value==='Por classificar').length,1);
 assert.ok(family.children.every(o=>!o.value||o.value.trim()));
 family.value='Por classificar';
 assert.deepEqual(shown(),['Canela','Íris','Pêssego','Rosa']);
 status.value='archived';
 assert.deepEqual(shown(),['Jasmim']);
 status.value='all';search.value='CLASSIFICAR iris';
 assert.deepEqual(shown(),['Íris']);
 assert.deepEqual(rows,before);
});

test('Biblioteca · a última ficha muda de família e a seleção caduca logo na mesma atualização',()=>{
 const {rows,family,search,status,shown}=fixture();
 family.value='Cítrica';search.value='lotus';status.value='available';
 assert.deepEqual(shown(),['Flor de Lótus']);
 assert.equal(family.value,'Cítrica');
 rows[0].family='Floral';
 assert.deepEqual(shown(),['Flor de Lótus']);
 assert.equal(family.value,'');
 assert.equal(search.value,'lotus');
 assert.equal(status.value,'available');
});

test('Biblioteca · combina designação, nome original, família, descrição, fornecedor e referência na mesma ficha',()=>{
 const {rows,search,shown}=fixture(),before=structuredClone(rows);
 for(const value of ['731 limao AMBAR citrica Blossom flor','flor   blossom   ciTRICA  CHA  fabrica ló-731','LO-731']){
  search.value=value;
  assert.deepEqual(shown(),['Flor de Lótus']);
 }
 for(const value of ['lotus 732','lotus interno','iris limao']){
  search.value=value;
  assert.deepEqual(shown(),[]);
 }
 assert.deepEqual(rows,before);
});

test('Biblioteca · os filtros mantêm estados, atalhos e universo dos dois PDF',()=>{
 const {api,family,search,status,shown,pdf}=fixture();
 const counts=pdf();
 assert.deepEqual(counts,['1 disponível','5 ativas · 4 sob consulta']);
 family.value='Por classificar';search.value='732';status.value='pending';
 assert.deepEqual(shown(),['Íris']);
 status.value='empty';
 assert.deepEqual(shown(),[]);
 api.quickFilter('empty');
 assert.deepEqual(shown(),['Canela']);
 assert.equal(family.value,'');assert.equal(search.value,'');
 assert.deepEqual(pdf(),counts);
 api.clearFilters();
 assert.equal(status.value,'active');
 assert.equal(shown().length,5);
});
