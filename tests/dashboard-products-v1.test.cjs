'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../dashboard-products-v1.js');
const list=[{index:'demo-1 coracao baunilha',category:'Velas',review:{issues:[],cost:2},stock:{available:4}},
 {index:'demo-2 coracao figo',category:'Velas',review:{issues:['Custo'],cost:null},stock:{available:null}},
 {index:'demo-3 rosas',category:'Conjuntos',review:{issues:['Preço'],cost:4},stock:{available:0}}];
test('Produtos · pesquisa de várias palavras por referência, nome e fragrância sem acentos',()=>{
 assert.deepEqual(api.select(list,'all','BAUNILHA  coração '),[list[0]]);
 assert.deepEqual(api.select(list,'all','demo-2'),[list[1]]);
 assert.deepEqual(api.select(list,'all','','Conjuntos'),[list[2]]);
});
test('Produtos · combinar categoria, stock e preços sem inventar unidades livres',()=>{
 assert.deepEqual(api.select(list,'review','','Velas'),[list[1]]);
 assert.deepEqual(api.select(list,'ready'),[list[0]]);
 assert.deepEqual(api.select(list,'missing'),[list[1]]);
 assert.deepEqual(api.select(list,'ready','figo'),[]);
 assert.equal(api.quantity(null,'g'),'Por confirmar');
});
test('Produtos · fotografias sem scripts, parâmetros ou caminhos de autenticação',()=>{
 for(const src of ['javascript:1','data:text/html,test','data:image/svg+xml,test','relative.jpg','/signin','https:/example.invalid/path?secret=123'])assert.equal(api.safeImage(src),'');
 assert.equal(api.safeImage('data:image/jpeg;base64,DA=='),'data:image/jpeg;base64,DA==');
});
test('Produtos · integração do painel, fichas, inventário e recursos locais',()=>{
 const txt=file=>require('node:fs').readFileSync(require.resolve('../'+file),'utf8');
 for(const name of ['dashboard-products-v1.css','dashboard-products-v1.js','product-cost-review-v1.js','product-inventory-v1.js']){
  assert.ok(txt('index.html').includes('./'+name));
  assert.ok(txt('sw.js').includes('/'+name));
 }
 assert.ok(txt('dashboard-week-v1.js').includes('root.aeMountProductsV1'));
 assert.ok(txt('index.html').includes('id="aeOpenProductGrid"'));
});
