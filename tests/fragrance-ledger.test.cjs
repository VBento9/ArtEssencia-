const {test}=require('node:test');const assert=require('node:assert/strict');const L=require('../fragrance-ledger.js');
const empty=()=>({id:'coco',name:'Coco & Baunilha',movements:[],capacityUnits:null});
let id=0;const op=(type,quantity,note='')=>({id:String(++id),type,quantity,date:'2026-11-10',note});
test('sem quantidade inicial nem percentagem fictícia',()=>{assert.deepEqual(L.tank(empty()),{available:0,capacity:null,percent:null})});
test('100 → 88 → 138 ml; referência e histórico preservados',()=>{let r=empty();r=L.apply(r,op('correction','100','Contagem inicial'));r=L.apply(r,op('capacity','100','Frasco inicial'));r=L.apply(r,op('consumption','12'));assert.deepEqual(L.tank(r),{available:88,capacity:100,percent:88});r=L.apply(r,op('refill','50'));assert.deepEqual(L.tank(r),{available:138,capacity:100,percent:100});r=L.apply(r,op('capacity','200','Novo depósito'));assert.equal(L.tank(r).percent,69);assert.equal(r.movements.length,5);assert.equal(r.movements[2].before,100000);assert.equal(r.movements[2].after,88000);assert.deepEqual(JSON.parse(JSON.stringify(r)),r)});
test('bloqueia saldo insuficiente, negativos, não finitos e entradas inválidas',()=>{for(const q of ['-1','NaN','Infinity','',' ',null,'1x','1.0001'])assert.throws(()=>L.apply(empty(),op('refill',q)));assert.throws(()=>L.apply(empty(),op('consumption','1')));assert.throws(()=>L.apply(empty(),op('refill','0')));assert.throws(()=>L.apply(empty(),op('correction','4')))});
test('repetição idempotente; mesmo ID com payload diferente rejeitado',()=>{const o=op('refill','100'),r=L.apply(empty(),o);assert.deepEqual(L.apply(r,o),r);assert.throws(()=>L.apply(r,{...o,quantity:'50'}))});
test('operações não alteram a ficha anterior nem dados alheios',()=>{const db={stock:[{qty:12}],orders:[{price:20}],products:[{recipe:'inalterada'}],productionRuns:[],fragrance:empty()},before=JSON.stringify(db);L.apply(db.fragrance,op('refill','100'));assert.equal(JSON.stringify(db),before)});
test('decimais exatos, zero capacidade e arquivo',()=>{let r=L.apply(empty(),op('refill','0,3'));r=L.apply(r,op('consumption','0.1'));assert.equal(L.tank(r).available,.2);r=L.apply(r,op('capacity','0','Sem referência'));assert.equal(L.tank(r).percent,null);assert.throws(()=>L.apply({...r,archived:true},op('refill','1')))});

test('Cloud parity: 100 ml physical, 78.8 committed, 21.2 free below 30 ml',()=>{
 const r={...L.apply(empty(),op('refill','100')),catalogMinimumUnitsV1:30000};
 const line={code:'TEST',qty:4,fragranceSelectionV1:[{id:r.id,qty:4,quantityPerUnit:19.7,unit:'ml'}]};
 const order={id:'O1',status:'Confirmada',items:[line]};
 const state={productionRuns:[],productRecipes:{TEST:[{item:'Fragrância',qty:19.7}]}};
 const snapshot=L.fragranceCommitments(state,[order]);
 assert.deepEqual(L.fragranceAvailability(r,[r],snapshot),{physical:100000,committed:78800,free:21200,minimum:30000,eligible:false});
 assert.equal(L.fragranceAvailability({...r,catalogMinimumUnitsV1:20000},[r],snapshot).eligible,true);
 assert.deepEqual(L.fragranceConsumptionWarning(r,L.apply(r,op('consumption','25')),[r],snapshot),{unknown:false,shortfall:3800});
 assert.equal(L.fragranceConsumptionWarning(r,L.apply(r,op('consumption','21.2')),[r],snapshot),null);
 assert.equal(L.fragranceAvailability(r,[r],L.fragranceCommitments({...state,productionRuns:[{orders:['O1']}]},[order])).committed,0);
 assert.equal(L.fragranceAvailability(r,[r],L.fragranceCommitments(state,[{...order,source:'direct_sale'}])).committed,0);
 assert.equal(L.fragranceAvailability(r,[r],L.fragranceCommitments(state,[{...order,items:[{...line,fragranceLibraryPolicyV1:'already_accounted'}]}])).committed,0);
 assert.equal(L.fragranceCommitments(state,[{...order,items:[{code:'TEST',qty:1}]}]),null);
 assert.equal(L.fragranceAvailability(r,[r],null).eligible,false);
 assert.equal(L.fragranceAvailability(r,[r,r],snapshot).eligible,false);
});
test('new reference minimum and unregistered stock; no implicit refill',()=>{
 const r={...empty(),catalogMinimumUnitsV1:L.DEFAULT_CATALOG_MINIMUM_UNITS};
 assert.equal(r.catalogMinimumUnitsV1,30000);
 assert.equal(L.fragranceAvailability(r,[r],new Map()).physical,null);
 assert.equal(L.fragranceAvailability(r,[r],new Map()).eligible,false);
 const stocked=L.apply(r,op('refill','100'));
 assert.equal(L.fragranceAvailability(stocked,[stocked],new Map()).eligible,true);
 assert.equal(L.fragranceAvailability({...stocked,catalogMinimumUnitsV1:120000},[stocked],new Map()).eligible,false);
 assert.equal(L.fragranceAvailability({...stocked,catalogMinimumUnitsV1:null},[stocked],new Map()).eligible,false);
});
