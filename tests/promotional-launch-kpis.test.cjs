const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('function renderLaunchStatsV1813(){'),end=html.indexOf('async function loadLaunchStatsV1813',start);
assert.ok(start>=0&&end>start);
function render(x){const nodes={launchStatsKpisV1813:{},launchStatsTableV1813:{}};vm.runInNewContext(html.slice(start,end)+'\nrenderLaunchStatsV1813();',{document:{getElementById:id=>nodes[id]},launchStatsV1813:x,escapeHtml:String,promoMoneyV1786:v=>Number(v).toFixed(2)+' EUR'});return nodes.launchStatsKpisV1813.innerHTML;}
test('approved campaign separates reserved, used and free budget',()=>{const h=render({engine_claimed:5,budget_total:100,budget_committed:15,budget_available:85,budget_reserved_discount:5,budget_used_discount:5});for(const [label,value] of [['Descontos reservados',5],['Descontos utilizados',5],['Orçamento disponível',85]])assert.ok(h.includes(label+'</span><strong>'+value.toFixed(2)+' EUR'));});
test('legacy unknown amounts are not shown as verified discounts',()=>{const h=render({discount_total:99});for(const label of ['Descontos reservados','Descontos utilizados'])assert.ok(h.includes(label+'</span><strong>—'));});
