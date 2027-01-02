'use strict';
const fs=require('node:fs'),vm=require('node:vm'),test=require('node:test'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(require.resolve('../'+f),'utf8');
const html=read('index.html');
const match=vm.runInNewContext(html.slice(html.indexOf('function materialQueryV1('),html.indexOf('function dash(){'))+'\nmaterialQueryV1');
test('Stock e Compras · pesquisa por material, fornecedor, nota ou referência sem distinguir acentos',()=>{
 const rows=Object.freeze([Object.freeze(['Cera de soja','Armazém do Norte','kg']),Object.freeze(['Cera de colza','Óleos','kg'])]);
 assert.deepEqual(rows.filter(r=>match('  kg ARMAZEM  soja ')(...r)),[rows[0]]);
 assert.equal(match('pavío cmp-02')('Loja','Pavio','amostra','CMP-02','un'),true);
 assert.equal(match('')(''),true);
 assert.equal(match('norte colza')(...rows[0]),false);
 assert.equal(match('cafe')('café'),true);
});
test('Stock e Compras · medidas, décimas e caracteres literais',()=>{
 assert.ok(match('kraft 10x10x6.4')('Caixa 10 × 10 × 6,4 cm','Kraft'));
 assert.ok(match('8 × 8')('8x8x8'));
 assert.equal(match('.*')('Cera'),false);
 assert.equal(match('[*]')('Cera [*]'),true);
 assert.ok(match('10x10')('Caixa 10X10'));
 assert.ok(!match('4x9')('Caixa 4x8'));
});
test('A pesquisa conserva filtros de saldo, estado e meio de pagamento e os índices de edição',()=>{
 assert.ok(html.includes('all.map((x,i)=>({x,i})).filter(({x})=>'));
 assert.ok(html.includes('matchMaterial(x.name,x.preferredSupplier,x.unit,stockSupplierReferenceV1(x),stockSupplierDimensionsV1(x))&&stockMatchesLevelV1(x,state)'));
 assert.ok(html.includes('matchMaterial(x.supplier,x.item,x.note,x.id,x.baseUnit,x.purchaseUnit)'));
 assert.ok(html.includes('return matchQ&&matchM&&matchState'));
 assert.ok(read('dashboard-supplies-v1.js').includes('matches(r,filter)&&matchMaterial(r.name,r.supplier,r.unit,r.supplierReference,r.supplierDimensions)'));
});
test('Stock · referência, medidas e saldo preservam a ficha e o índice original',t=>{
 const {JSDOM}=require('jsdom');
 const {window:w}=new JSDOM('<input id="stockSearch"><input id="stockStateFilter"><span id="stockResultCount"></span><table><tbody id="stockBody"></tbody></table>',{runScripts:'outside-only'});
 t.after(()=>w.close());
 const stock=[
  {name:'Caixa antiga',reference:'ANT-007',qty:0,unit:'un'},
  {name:'Caixa kraft',preferredSupplier:'Armazém do Norte',supplierReference:'KRF-0012 <i>prova</i>',supplierDimensions:'10 × 10 × 6,4 cm',qty:2,min:3,unit:'un'},
  {name:'Caixa lisa',preferredSupplier:'Armazém do Norte',supplierReference:'KRF-0012',supplierDimensions:'10 × 10 × 8 cm',qty:0,unit:'un'}
 ];
 const original=JSON.stringify(stock);
 Object.assign(w,{db:{stock,orders:[]},materialQueryV1:match,ensureBaseUnitsV120(){},refreshStockSelectors(){},euro:String,displayQuantityV1:String,displayUnitV1:String});
 const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
 w.eval([part('function stockSupplierReferenceV1(','let stockEditSourceV1='),part('function stockMatchesLevelV1(','function openStockLevelV1('),part('function formatUnitCostV145(','function stockGoPurchase('),html.match(/^function escapeHtml\(.*$/m)[0]].join('\n'));
 w.stockSearch.value='10x10x6.4 norte 0012';
 w.stockStateFilter.value='low';
 w.renderStock();
 assert.equal(w.stockResultCount.textContent,'1 artigo');
 assert.equal(w.stockBody.querySelector('.stock-actions button').getAttribute('onclick'),'loadStock(1)');
 assert.match(w.stockBody.textContent,/Ref\. KRF-0012 <i>prova<\/i> · 10 × 10 × 6,4 cm/);
 assert.equal(w.stockBody.querySelector('i'),null);
 w.stockStateFilter.value='out';
 w.renderStock();
 assert.equal(w.stockResultCount.textContent,'0 artigos');
 w.stockSearch.value='ant-007';
 w.renderStock();
 assert.equal(w.stockResultCount.textContent,'1 artigo');
 assert.match(w.stockBody.textContent,/Caixa antiga/);
 assert.equal(JSON.stringify(stock),original);
});
