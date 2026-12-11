'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {plan}=require('../production-packaging-alternatives-v1.js');
const fixture=()=>({orderId:'ENS-A',orders:[{id:'ENS-A',box:'Original',boxes:2}],packaging:[{name:'Original',capacity:6},{name:'Alternativa',capacity:6},{name:'Maior',capacity:12},{name:'Pequena',capacity:3}],stock:[{name:'Original',qty:0,unit:'un',unitCost:1},{name:'Alternativa',qty:5,unit:'un',unitCost:2},{name:'Maior',qty:4,unit:'un',unitCost:3},{name:'Pequena',qty:10,unit:'un',unitCost:1}],recipeNeeds:{},committed:{},choices:{}});
test('only registered sufficiently sized in-stock alternatives; no mutation',()=>{const f=fixture(),before=JSON.stringify(f);const r=plan(f);assert.equal(r.status,'alternatives');assert.deepEqual(r.options.map(x=>[x.name,x.qty,x.totalCost]),[['Alternativa',2,4],['Maior',2,6]]);assert.equal(JSON.stringify(f),before)});
test('original available needs no substitution',()=>{const f=fixture();f.stock[0].qty=2;assert.equal(plan(f).status,'original-available')});
test('other commitments and recipe material consumption are reserved',()=>{const f=fixture();f.recipeNeeds.Alternativa=2;f.committed.Alternativa=2;assert.deepEqual(plan(f).options.map(x=>x.name),['Maior'])});
test('other selected orders cannot use the same units twice',()=>{const f=fixture();f.orders.push({id:'ENS-B',box:'Original',boxes:4});f.choices['ENS-B']='Alternativa';assert.deepEqual(plan(f).options.map(x=>x.name),['Maior'])});
test('ambiguous and non-unit stock are excluded',()=>{const f=fixture();f.stock.push({...f.stock[1]});f.stock[2].unit='g';assert.equal(plan(f).status,'unavailable')});
test('thematic boxes require manual review',()=>{const f=fixture();f.orders[0].thematicBoxes=[{id:'ENS-BOX'}];assert.equal(plan(f).status,'manual-review')});
test('missing stock record permits explicit registered alternative only',()=>{const f=fixture();f.stock.shift();assert.equal(plan(f).status,'alternatives');f.packaging.shift();assert.equal(plan(f).status,'manual-review')});
test('reject incompatible other-order allocation',()=>{const f=fixture();f.orders.push({id:'ENS-B',box:'Original',boxes:2});f.choices['ENS-B']='Pequena';assert.equal(plan(f).status,'invalid-allocation')});

test('missing or null unit cost never implies a free package',()=>{const f=fixture();f.stock[1].unitCost=null;delete f.stock[2].unitCost;assert.equal(plan(f).status,'unavailable')});
