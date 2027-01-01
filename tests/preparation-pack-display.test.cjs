'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const pack=require('../preparation-pack-v1.js');
const api={
 done:new Set(),product:line=>({code:line.code}),snapshot:()=>null,candle:()=>true,
 instructions:()=>['Peça pronta'],themes:()=>[],replaces:()=>false
};
function order(id,fragrance='Lavanda',qty=1){
 return {id,status:'Confirmada',items:[{name:'Vela',code:'V',fulfillment:'ready',qty,fragrance}]};
}

test('Preparação · respeita as quantidades dos conjuntos sem multiplicar artigos e etiquetas',()=>{
 const o=order('ENS-1','Rosa',4);
 o.box='Embalagem global';
 o.thematicBoxes=[{box:'Caixa de ensaio',qty:3,unidades:[{name:'Vela',qty:1}]},{name:'Caixa antiga'}];
 const before=structuredClone(o),row=pack.prepareOrder(o,api);
 assert.deepEqual(row.packs.map(x=>[x.name,x.qty]),[['Caixa de ensaio',3],['Caixa antiga',1]]);
 assert.deepEqual(pack.checklist(row).map(x=>x.title),['4 × Vela','3 × Caixa de ensaio','1 × Caixa antiga']);
 assert.deepEqual(pack.totals([row]),{orders:1,make:0,pick:4,pack:0,labels:4,wicks:4});
 assert.deepEqual(o,before);
});

test('Preparação · sem fragrância identificada mantém apenas as etiquetas internas',()=>{
 for(const placeholder of ['A definir',' Sem   aroma ','Sem perfume','Não aplicável','Não se aplica','Sem fragrância'.normalize('NFD')]){
  const o=order('ENS-2',placeholder,2),row=pack.prepareOrder(o,api);
  assert.deepEqual(row.wicks,[],placeholder);
  assert.equal(pack.totals([row]).labels,2);
  assert.equal(row.labels[0].aroma,'');
  assert.match(row.warnings.join(' '),/Confirma as fragrâncias/);
 }
 assert.deepEqual(pack.fragrances({directSaleOptionsV19158:{fragrance:'A definir'}},1),[]);
 assert.deepEqual(pack.fragrances({fragranceSelectionV1:[{name:'Lavanda',qty:1},{name:'Sem aroma',qty:1}]},2),[]);
 assert.deepEqual(pack.fragrances({fragrance:'Aroma de limão'},2),[{name:'Aroma de limão',qty:2}]);
});

test('Preparação · o aviso de texto longo identifica a encomenda afetada na folha partilhada',()=>{
 const ctx={fillRect(){},strokeRect(){},fillText(){},arc(){},beginPath(){},stroke(){},moveTo(){},lineTo(){},
  measureText:t=>({width:t.length*9})};
 const rows=pack.prepare([order('ENS-3'),order('ENS-4','X'.repeat(60))],api);
 for(const kind of ['labels','wicks']){
  const [page]=pack.pages(rows,kind);
  assert.deepEqual(page.map(x=>x.id),['ENS-3','ENS-4']);
  for(const format of ['50','52'])assert.throws(()=>pack.labelPage(ctx,page,kind,format,1),/encomenda ENS-4\.$/);
 }
});

test('Preparação · as frações da ficha não desaparecem nem alteram as quantidades',()=>{
 const o=order('ENS-5','Rosa',2);
 delete o.items[0].fulfillment;
 const recipe=[{item:'Fita',qty:0.00002},{item:'Papel',qty:0.00000002},{item:'Cordão',qty:0.05},
  {item:'Cordão',qty:0.1},{item:'Fita fina',qty:0.0000000005},{item:'Papel fino',qty:0.0000000001},
  {item:'Fita azul',qty:0.75e-9}];
 const row=pack.prepareOrder(o,{...api,ignored:()=>false,manufactured:()=>true,recipe:()=>recipe,
  unit:name=>name.startsWith('Papel')?'g':'m'});
 const before=structuredClone(row);
 assert.deepEqual(pack.checklist(row).map(x=>x.title),['2 × Vela','0,00004 m · Fita','0,00000004 g · Papel',
  '0,3 m · Cordão','0,000000001 m · Fita fina','menos de 0,000000001 g · Papel fino','0,000000001 m · Fita azul']);
 assert.deepEqual(row,before);
 assert.equal(pack.totals([row]).labels,2);
});
