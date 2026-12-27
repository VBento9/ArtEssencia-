const {test}=require('node:test');
const assert=require('node:assert/strict');
const L=require('../fragrance-ledger.js');
const initial=(id,name,amount=100)=>L.apply({id,name,movements:[]},{id:'init-'+id,type:'refill',quantity:String(amount),date:'2026-12-03',note:''});
const rows=()=>[initial('a','Baunilha'),initial('b','Bergamota')];
const recipe={quantity:15,unit:'ml'};
const groups=[{id:'a',qty:2},{id:'b',qty:1}];
const event={id:'run-1',kind:'production',date:'2026-12-03'};
test('reads the recipe, including legacy Artficium name',()=>{
 assert.deepEqual(L.recipeFragrance([{item:'fragrâncias Artficium',qty:15},{item:'Cera',qty:120}],[{name:'Fragrância Artficium',unit:'ml'}]),recipe);
 assert.equal(L.recipeFragrance([{item:'Cera',qty:120}],[]),null);
 assert.throws(()=>L.recipeFragrance([{item:'Fragrância',qty:15}],[]));
});
test('allocates 3 candles across two fragrances, without mutating input',()=>{
 const original=rows(),before=JSON.stringify(original);
 const selected=L.captureSelection(original,groups,3,recipe);
 const next=L.planLinkedConsumption(original,selected,event,L.apply);
 assert.deepEqual(next.map(L.balance),[70000,85000]);
 assert.equal(JSON.stringify(original),before);
 assert.deepEqual(L.planLinkedConsumption(next,selected,event,L.apply),next);
});
test('already accounted stock never consumes again',()=>{
 const original=rows(),selected=L.captureSelection(original,groups,3,recipe);
 assert.deepEqual(L.planLinkedConsumption(original,selected,{...event,alreadyAccounted:true},L.apply),original);
});
test('rejects missing selections, archived rows, mismatches and invalid groups',()=>{
 const original=rows();
 for(const g of [[],[{id:'missing',qty:3}],[{id:'a',qty:2}],[{id:'a',qty:1},{id:'a',qty:2}],[{id:'a',qty:1.5},{id:'b',qty:1.5}]])assert.throws(()=>L.captureSelection(original,g,3,recipe));
 assert.throws(()=>L.captureSelection([{...original[0],archived:true}], [{id:'a',qty:3}],3,recipe));
});
test('refuses grams without density, unknown balance and insufficient stock',()=>{
 const original=rows(),before=JSON.stringify(original);
 assert.throws(()=>L.planLinkedConsumption(original,L.captureSelection(original,groups,3,{quantity:15,unit:'g'}),event,L.apply));
 assert.throws(()=>L.planLinkedConsumption(original,L.captureSelection(original,[{id:'a',qty:10}],10,recipe),event,L.apply));
 assert.throws(()=>L.planLinkedConsumption([{id:'a',name:'A',movements:[]}],[{id:'a',qty:1,quantityPerUnit:15,unit:'ml'}],event,L.apply));
 assert.equal(JSON.stringify(original),before);
});
test('line captures actual fragrance names, quantity and unit without draft fields',()=>{
 const line={code:'TEST',qty:3,price:8,fragranceGroupsV1:groups};
 const selected=L.lineSelection(line,recipe,rows());
 assert.equal(selected.price,8);assert.equal(selected.fragranceGroupsV1,undefined);
 assert.deepEqual(selected.fragranceSelectionV1.map(x=>[x.name,x.qty,x.quantityPerUnit,x.unit]),[['Baunilha',2,15,'ml'],['Bergamota',1,15,'ml']]);
});

test('production accepts JSONB key order while preserving strict fragrance fields',()=>{
 const original=rows(),selected=L.captureSelection(original,groups,3,recipe);
 const stored=selected.map(x=>({id:x.id,qty:x.qty,name:x.name,unit:x.unit,quantityPerUnit:x.quantityPerUnit}));
 assert.notEqual(JSON.stringify(selected),JSON.stringify(stored));
 assert.equal(L.sameFragranceSelection(selected,stored),true);
 for(const [key,value] of Object.entries({id:'wrong',name:'Wrong',qty:99,quantityPerUnit:12,unit:'g'})){
  assert.equal(L.sameFragranceSelection(selected,[{...stored[0],[key]:value},stored[1]]),false);
 }
 assert.equal(L.sameFragranceSelection(selected,[{...stored[0],qty:'2'},stored[1]]),false);
 assert.equal(L.sameFragranceSelection(selected,[null,stored[1]]),false);
 assert.equal(L.sameFragranceSelection(selected,[]),false);
 assert.equal(L.sameFragranceSelection(selected,undefined),false);
 const next=L.planLinkedConsumption(original,selected,event,L.apply);
 assert.deepEqual(next.map(L.balance),[70000,85000]);
 assert.deepEqual(L.planLinkedConsumption(next,selected,event,L.apply),next);
});
