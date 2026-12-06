const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('function launchEngineCompatibilityV20261206(');
const end = html.indexOf('let launchEngineV20261206=', start);
assert.ok(start >= 0 && end > start, 'Launch compatibility function missing');
const validate = vm.runInNewContext(html.slice(start, end) + '\nlaunchEngineCompatibilityV20261206;');
const now = new Date('2026-12-06T12:00:00Z');
const base = {state:'active',distribution:'manual',stackable:false,perCustomer:1,budgetCents:3000,quantity:10,start:'2026-12-01',end:'2027-03-01',minimumCents:2500,prizes:[{kind:'fixed',value:300,costCents:0,quantity:10}]};
const cfg = {discount_type:'FIXED',discount_value:3,min_order:25,validity_days:60,max_discount:null};
const percent = [{...base.prizes[0],kind:'percent',value:1000}];
const cases = [
 ['valid fixed',{}, {},true],
 ['inactive',{state:'draft'},{},false],
 ['random',{distribution:'random'},{},false],
 ['stackable',{stackable:true},{},false],
 ['wrong customer limit',{perCustomer:2},{},false],
 ['zero budget',{budgetCents:0},{},false],
 ['insufficient budget',{budgetCents:299},{},false],
 ['zero quantity',{quantity:0},{},false],
 ['missing prize',{prizes:[]},{},false],
 ['different prize',{prizes:[{...base.prizes[0],value:500}]},{},false],
 ['different minimum',{minimumCents:2000},{},false],
 ['outside period',{start:'2027-01-01'},{},false],
 ['short expiry',{end:'2027-01-01'},{},false],
 ['invalid validity days',{},{validity_days:366},false],
 ['percent missing cap',{prizes:percent},{discount_type:'PERCENT',discount_value:10},false],
 ['valid percent',{prizes:percent},{discount_type:'PERCENT',discount_value:10,max_discount:5},true],
 ['percent above 100',{},{discount_type:'PERCENT',discount_value:101,max_discount:5},false],
 ['zero prize quantity',{prizes:[{...base.prizes[0],quantity:0}]},{},false]
];
for (const [name, data, config, expected] of cases) {
 test('launch compatibility: '+name, () => {
  const result = validate({data:{...base,...data}}, {...cfg,...config}, now);
  assert.equal(typeof result, 'string');
  assert.equal(result === '', expected, result);
 });
}
