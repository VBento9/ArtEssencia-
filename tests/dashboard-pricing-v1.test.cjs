const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const {parts,choose,marginText,detailRows,money,status}=require('../dashboard-pricing-v1.js');
test('A lista pesquisa por várias palavras e separa as vendas abaixo da meta',()=>{
 const rows=['good','warn','loss','incomplete','missing'].map((status,i)=>({status,index:i===0?'coracao':'vela em lata '+i}));
 assert.deepEqual(choose(rows,'coração','all'),[rows[0]]);
 assert.deepEqual(choose(rows,'lata vela','below'),rows.slice(1,3));
 assert.deepEqual(choose(rows,'','incomplete'),[rows[3]]);
 assert.deepEqual(choose(rows,'grande','all'),[]);
});
test('Não mostrar que se atingiu a meta por arredondamento',()=>{
 assert.equal(marginText({margin:39.999,target:40,health:'warn'}),'< 40%');
 assert.equal(marginText({margin:40.899,target:40,health:'good'}),'40,9%');
 assert.equal(marginText({margin:99.998,target:95,health:'good'}),'< 100%');
 assert.match(marginText({margin:-2.6,health:'loss'}),/-2,6%/);
 assert.equal(marginText({margin:null}),'—');
 assert.equal(money(null),'Por apurar');
});
test('As rubricas incluem uma vez cada parcela do custo, mesmo nas edições',()=>{
 const r={cost:6.25,lines:[],breakdown:{materials:2,labor:2,fixed:.5,other:.5,editionLabor:.75,energy:.4,waste:.1,wasteRate:.05}};
 const p=parts(r,12);
 assert.equal(p.length,7);
 assert.equal(p.reduce((a,[,n])=>a+n,0),r.cost);
 assert.ok(p.some(([name,n])=>name.includes('sazonal')&&n===.75));
 assert.equal(status(r),'missing');
 assert.equal(status({cost:null}),'incomplete');
 assert.deepEqual(parts({cost:null},5),[]);
});
test('Os nomes e as unidades dos materiais são texto simples',()=>{
 const html=detailRows([{item:'<img> & "Pavio"',qty:.75,unit:'<i>',cost:.18}]);
 assert.doesNotMatch(html,/<img>|<i>/);assert.match(html,/0,75 &lt;i&gt;/);assert.match(html,/0,18/);
});
test('Integração no painel e isolamento de dados',()=>{
 const app=read('index.html');
 for(const f of ['dashboard-pricing-v1.js','dashboard-pricing-v1.css','pricing-simulation-v1.js']){
  for(const s of [app,read('sw.js'),read('scripts/hoje-ensaio/build.cjs')])assert.ok(s.includes(f));
 }
 assert.ok(read('dashboard-week-v1.js').includes('aeMountPricingV1'));
 assert.ok(read('dashboard-products-v1.js').includes('data-pg-pricing'));
 assert.equal(app.split('window.aeClearPricingV1?.();').length,3);
 for(const f of ['dashboard-pricing-v1.js','pricing-simulation-v1.js'])
  assert.doesNotMatch(read(f),/\b(fetch|setItem|localStorage|sessionStorage|sendBeacon|indexedDB|cloudClient|saveProduct|saveDB)\b|db\.\w+\s*=[^=]/);
});
