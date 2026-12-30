'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
const helpers=html.slice(html.indexOf('function normalizePhone(v){'),html.indexOf('function customerWhatsAppPhone(v){'));
const context=vm.createContext({window:{},module:{exports:{}}});
vm.runInContext(helpers+'\n'+source('client-links-v1.js'),context);
const link=context.window.aeClientLinksV1;
const phone='9'+'0'.repeat(7)+'1',other='9'+'0'.repeat(7)+'2';
const a={id:'CLI-A',name:'Ficha de ensaio',phone,email:'a@example.invalid'};
const b={id:'CLI-B',name:'  FICHA   de ensaio ',phone:other,email:'b@example.invalid'};
const idList=orders=>Array.from(orders,o=>o.id);
function check(clients,orders,initialId){
 const before=structuredClone({clients,orders}),out=link(clients,orders,initialId);
 assert.deepEqual({clients,orders},before);
 const used=out.rows.flatMap(row=>row.orders).concat(out.unlinked.map(item=>item.order));
 assert.equal(used.length,new Set(used).size,'Uma encomenda não pode aparecer em dois históricos');
 assert.ok(out.unlinked.every(x=>typeof x.reason==='string'&&x.reason.trim().length));
 return out;
}
test('Clientes · exporta a mesma consulta para o navegador e para os testes',()=>{
 assert.equal(link,context.module.exports.aeClientLinksV1);
 assert.equal(link(null,undefined).rows.length,0);
 assert.equal(link([null,false,{}],[null,{}]).unlinked.length,1);
});
test('Clientes · homónimos só geram um aviso, nunca uma associação pelo nome',()=>{
 const orders=[{id:'P1',client:a.name,clientId:b.id},{id:'P2',client:a.name},{id:'P3',client:'Nome único'}];
 const {rows,unlinked}=check([a,b,{id:'CLI-C',name:'Nome único'}],orders);
 assert.equal(rows[1].client,b);
 assert.equal(rows[1].orders[0],orders[0]);
 assert.ok(rows[0].issues.some(s=>s.includes('nome')));
 assert.ok(rows[1].issues.some(s=>s.includes('nome')));
 assert.equal(rows[2].issues.length,0);
 assert.deepEqual(idList(unlinked.map(x=>x.order)),['P2','P3']);
 assert.deepEqual(idList(rows[0].orders),[]);
});
test('Clientes · indicativos portugueses e email normalizado só sem telefone',()=>{
 const orders=['+351 ','00351 ','351 ',''].map((prefix,i)=>({id:'T'+i,contact:prefix+phone}));
 orders.push({id:'E',email:'  B@Example.Invalid ',contact:' '},{id:'X',contact:'número inválido',email:a.email},
  {id:'Y',contact:'9'.repeat(9),email:b.email},{id:'Z',contact:'abc'+phone});
 const {rows,unlinked}=check([a,b],orders);
 assert.deepEqual(idList(rows[0].orders),['T0','T1','T2','T3']);
 assert.deepEqual(idList(rows[1].orders),['E']);
 assert.deepEqual(idList(unlinked.map(x=>x.order)),['X','Y','Z']);
});
test('Clientes · referências inválidas ou contactos contraditórios ficam por rever',()=>{
 const orders=[{id:'A',clientId:'desconhecido',contact:a.phone},{id:'B',clientId:a.id,email:b.email},
  {id:'C',clientId:b.id,contact:a.phone},{id:'D',contact:a.phone,email:b.email},
  {id:'E',clientId:a.id,email:'antigo@example.invalid'}];
 const {rows,unlinked}=check([a,b],orders);
 assert.deepEqual(idList(rows[0].orders),['E']);
 assert.deepEqual(idList(rows[1].orders),[]);
 assert.deepEqual(idList(unlinked.map(x=>x.order)),['A','B','C','D']);
});
test('Clientes · contacto comum não basta para escolher uma ficha',()=>{
 const c={...b,phone:'+351 '+phone,email:a.email.toUpperCase()};
 const {rows,unlinked}=check([a,c],[{id:'A',contact:a.phone},{id:'B',email:a.email},{id:'C',clientId:c.id,contact:a.phone}]);
 assert.deepEqual(idList(unlinked.map(x=>x.order)),['A','B']);
 assert.deepEqual(idList(rows[1].orders),['C']);
 assert.ok(rows.every(r=>r.issues.some(v=>v.includes('partilhado'))));
});
test('Clientes · IDs de cliente duplicados ou ausentes bloqueiam a atribuição por contacto',()=>{
 const {rows,unlinked}=check([a,{...b,id:' '+a.id+' '},{email:'c@example.invalid'}],
  [{id:'A',clientId:a.id},{id:'B',contact:b.phone},{id:'C',email:'c@example.invalid'}]);
 assert.equal(unlinked.length,3);
 assert.ok(rows.every(r=>!r.orders.length&&r.issues.length));
});
test('Clientes · a falta de referência de encomenda e as referências repetidas ficam separadas',()=>{
 const {rows,unlinked}=check([a,b],[{id:' ',clientId:a.id},{id:'P1',clientId:a.id},{id:' P1 ',clientId:b.id}]);
 assert.equal(unlinked.length,3);
 assert.ok(rows.every(r=>!r.orders.length));
});
test('Clientes · não recuperar encomendas apagadas nem identificar vendas de balcão pelo nome',()=>{
 const orders=[{id:'A',clientDeleted:true,clientId:a.id,contact:a.phone},{id:'B',source:'direct_sale',client:a.name},
  {id:'C',source:'direct_sale',clientId:a.id},{id:'D',status:'Cancelada',clientId:a.id},
  {id:'E',voidedAt:'2026-12-01',clientId:a.id}];
 const {rows,unlinked}=check([a,{...b,deletedAt:'2026-11-30'}],orders);
 assert.equal(rows.length,1);
 assert.deepEqual(idList(rows[0].orders),['C','D','E']);
 assert.equal(unlinked.length,0);
});
test('Clientes · números internacionais não coincidem com números nacionais de nove algarismos',()=>{
 const foreign={...b,phone:'+'+a.phone};
 const {rows,unlinked}=check([a,foreign],[{id:'TESTE',contact:foreign.phone}]);
 assert.deepEqual(idList(rows[0].orders),[]);
 assert.deepEqual(idList(rows[1].orders),['TESTE']);
 assert.equal(unlinked.length,0);
});
test('Clientes · respeitar a ausência de ID original e ignorar a ligação automática por nome',()=>{
 const orders=[{id:'P1',client:a.name,clientId:a.id},{id:'P2',client:a.name,clientId:a.id},
  {id:'P3',clientId:a.id,contact:b.phone},{id:'P4',clientId:a.id}];
 const original=new WeakMap([[orders[0],undefined],[orders[1],b.id],[orders[2],null]]);
 const {rows,unlinked}=check([a,b],orders,o=>original.has(o)?original.get(o):o.clientId);
 assert.deepEqual(idList(unlinked.map(x=>x.order)),['P1']);
 assert.deepEqual(idList(rows[0].orders),['P4']);
 assert.deepEqual(idList(rows[1].orders),['P2','P3']);
});
