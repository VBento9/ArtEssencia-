'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {candidates,readWeights,weightsForSave,minWeight,affected,stockNote}=require('../catalog-packaging-profiles-v2.js');
function sample(){
 const box={id:'a',stock_ref:'Caixa média',refs:['A','B'],g:'120',weights:{B:'210'}};
 const materials=[{name:box.stock_ref,unit:'un',qty:5,min:2}];
 return {box,materials,config:{bag_boxes:[box],options:[{id:'m',name:'Kraft médio',active:true,bag:{boxes:['a']}}]}};
}
test('Associa apenas se a ficha for inequívoca, sem usar nomes aproximados ou mudar os dados',()=>{
 const {box,materials}=sample();
 const products=['A','B','C','D','E','F','G','g','H','I','J'].map(code=>({code,name:'Produto '+code}));
 products[9].active=false;
 products[10].archivedV1803=true;
 const recipes=Object.fromEntries(products.map(p=>[p.code,[{item:box.stock_ref,qty:1}]]));
 recipes.D[0].qty=2;
 recipes.E.push({item:'Caixa exterior',qty:1});
 recipes.H[0].item='Caixa média com janela';
 const boxes=[box,{refs:['F']}],old=JSON.stringify({products,recipes,boxes});
 const result=candidates(box,boxes,products,recipes,materials);
 assert.deepEqual(result.matches.map(p=>p.ref),['C']);
 assert.deepEqual(result.review.map(p=>p.ref),['D','E','F','G','g']);
 assert.equal(JSON.stringify({products,recipes,boxes}),old);
 assert.equal(candidates(box,boxes,products,recipes,[]).matches.length,0);
});
test('Perfis antigos, pesos por produto e remoção de referências',()=>{
 const {box}=sample();
 assert.deepEqual(readWeights({}),{});
 assert.equal(minWeight(box),120);
 assert.deepEqual(weightsForSave(box),{B:210});
 assert.deepEqual(readWeights({...box,weights:{B:210}}),box.weights);
 box.refs=['B'];assert.equal(minWeight(box),210);
 box.refs=['A'];assert.deepEqual(weightsForSave(box),{});
 for(const value of [0,1.3,100001,-1,'abc']){
  assert.throws(()=>weightsForSave({...box,weights:{A:String(value)}}));
  assert.throws(()=>readWeights({...box,weights:{A:value}}));
 }
 assert.throws(()=>readWeights({...box,weights:{B:10}}));
});
test('Alterar peso ou ativar saco requer confirmação. Não altera opções antigas',()=>{
 const {config}=sample(),draft=structuredClone(config);
 assert.equal(affected(config,draft).length,0);
 draft.bag_boxes[0].weights.B='349';assert.equal(affected(config,draft).length,1);
 draft.options[0].active=false;assert.equal(affected(config,draft).length,0);
 assert.equal(affected(draft,config).length,1);
});
test('Stock livre respeita as reservas e o mínimo existente',()=>{
 const {materials:[m]}=sample();
 assert.equal(stockNote(m,2).warning,false);
 assert.equal(stockNote(m,3).warning,true);
 assert.match(stockNote(m,5).text,/Sem stock livre/);
 assert.equal(stockNote(null,0).warning,true);
 assert.equal(stockNote(m,NaN).warning,true);
});
test('Versão e recursos instaláveis consistentes, módulos carregados na ordem prevista',()=>{
 const read=file=>fs.readFileSync(file,'utf8');
 const html=read('index.html'),sw=read('sw.js'),version=JSON.parse(read('version.json')).app;
 assert.ok(html.includes('name="artessencia-version" content="'+version+'"')&&html.includes("APP_VERSION='"+version+"'")&&sw.includes('backoffice-'+version));
 for(const asset of ['catalog-packaging-profiles-v2.js','packaging-simulator-v1.js','packaging-simulator-v1.css','preparation-pack-v1.js','preparation-pack-v1.css']){
  assert.ok(html.includes(asset)&&sw.includes('/'+asset)&&fs.existsSync(asset),asset);
 }
 assert.ok(html.indexOf('catalog-packaging-profiles-v2.js')<html.indexOf('catalog-extras-admin-v1.js'));
 assert.ok(html.indexOf('production-compact-ui.js')<html.indexOf('preparation-pack-v1.js'));
});
