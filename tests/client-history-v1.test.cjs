'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const html=source('index.html');
const helpers=['calcOrder','catalogReplacesBoxV1','knownLineCostV20261202','receivablesPositionV19223'].map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const context=vm.createContext({module:{exports:{}}});
context.window=context;
vm.runInContext(helpers,context);
vm.runInContext(source('client-history-v1.js'),context);
const line=(qty=1,fragrance='',options={})=>({name:'Vela',price:8.55,qty,fragrance,...options});
const order=(id,change={})=>({id,delivery:'2026-12-02',status:'Entregue',items:[line()],paid:0,...change});
function read(orders){
 const before=structuredClone(orders);
 assert.equal(context.aeClientHistoryV1,context.module.exports.aeClientHistoryV1);
 const result=context.aeClientHistoryV1(orders);
 assert.deepEqual(orders,before);
 return structuredClone(result);
}

test('Clientes · perfil sem encomendas não inventa datas, aromas ou recorrência',()=>{
 assert.deepEqual(read([]),{delivered:0,spent:0,paid:0,due:0,active:0,recurring:false,last:'',items:[],scents:[],issues:[]});
});

test('Clientes · separa entregas, pagamentos e saldos das encomendas confirmadas',()=>{
 const r=read([
  order('A',{paid:5,items:[line(2,'Lavanda')],paymentHistory:[{amount:5}],sourceQuoteId:'O-1'}),
  order('B',{status:'Pronta',paid:3,items:[line(1,'Coco')]}),
  order('C',{status:'Confirmada',paid:8.55}),order('D',{status:'Em produção',paid:2})
 ]);
 assert.deepEqual([r.delivered,r.active,r.recurring,r.spent,r.paid,r.due],[1,3,false,1710,1855,2420]);
 assert.deepEqual(r.scents,[{name:'Lavanda',qty:2,orders:1}]);
 assert.equal(r.items.find(i=>i.order.id==='A').due,1210);
 assert.equal(r.items.find(i=>i.order.id==='C').due,0);
 assert.deepEqual(r.issues,[]);
});

test('Clientes · pedidos, anulações e cancelamentos conservam o histórico sem aumentar os totais',()=>{
 const orders=['Pedido','Cancelado','Cancelada'].map(status=>order(status,{status,paid:5,items:[line(1,'Coco')]}));
 orders.push(order('D',{voidedAt:'2026-12-05',paid:3,items:[line(1,'Lavanda')]}));
 const r=read(orders);
 assert.deepEqual([r.delivered,r.active,r.spent,r.paid,r.due,r.recurring,r.items.length],[0,0,0,0,0,false,4]);
 assert.ok(r.items.every(i=>i.total===null&&i.paid===null&&i.due===null));
 assert.deepEqual(r.scents,[]);
});

test('Clientes · entregas em Lisboa, última compra, mudança de dia e ordenação cronológica',()=>{
 const r=read([order('A',{delivery:'2026-07-12',deliveredAt:'2026-07-31T23:15:00Z'}),
  order('B',{delivery:'2026-07-31'}),order('C',{status:'Pronta',delivery:'2026-08-03'}),
  order('D',{delivery:'2026-08-04',status:'Cancelado'})]);
 assert.deepEqual([r.last,r.recurring,r.delivered,r.spent],['2026-08-01',true,2,1710]);
 assert.deepEqual(r.items.map(i=>i.order.id),['D','C','A','B']);
 const d=read([order('X',{created:'2026-01-03',delivery:'2026-02-31'})]);
 assert.equal(d.last,'');assert.equal(d.items[0].date,'2026-01-03');assert.ok(d.issues.length);
});

test('Clientes · total do Catálogo inclui os extras e o desconto de uma venda direta só entra uma vez',()=>{
 const r=read([
  order('A',{source:'online_store',total:11.35,paid:2,catalogExtrasV1:{items:[],total_cents:135}}),
  order('B',{source:'direct_sale',items:[line(2)],discountTotal:1.55,paid:15.55})
 ]);
 assert.deepEqual([r.spent,r.paid,r.due],[2690,1755,935]);
});

test('Clientes · um pagamento em falta não equivale a zero nem transforma o total em dívida',()=>{
 const r=read([order('A',{paid:null}),order('B',{paid:2}),order('C',{paid:10}),
  order('D',{items:[{name:'Teste',qty:1,price:''}]}),order('E',{status:'Por rever'})]);
 assert.deepEqual([r.spent,r.paid,r.due],[2565,1055,655]);
 assert.equal(r.items.find(i=>i.order.id==='A').due,null);
 assert.equal(r.items.find(i=>i.order.id==='D').total,null);
 assert.ok(r.issues.length>=2);
});

test('Clientes · fragrâncias por unidades sem duplicar opções, linhas da mesma entrega ou nomes livres',()=>{
 const parts=[{id:'lv',name:'Lavanda',qty:2},{id:'cb',name:'Coco & Baunilha',qty:1}];
 const r=read([
  order('A',{items:[line(3,'Lavanda / Coco & Baunilha',{fragranceSelectionV1:parts}),
   line(1,'Lavanda'),line(1,'Sem fragrância'),line(2,'Figo',{type:'quote_extra'})]}),
  order('B',{items:[line(2,'',{directSaleOptionsV19158:{fragrance:'  lavanda '}}),line(1,'Coco & Baunilha')]}),
  order('C',{items:[line(2,'',{name:'Vela de rosas'})]})
 ]);
 assert.deepEqual(r.scents,[{name:'Lavanda',qty:5,orders:2},{name:'Coco & Baunilha',qty:2,orders:2}]);
 assert.deepEqual(r.issues,[]);
});

test('Clientes · ignora alocações imprecisas ou incompletas e mantém as fragrâncias certas',()=>{
 const bad=[{id:'lv',name:'Lavanda',qty:1}];
 const r=read([order('A',{items:[line(1,'Figo'),line(2,'Lavanda',{fragranceSelectionV1:bad}),
  line(2,'',{fragranceSelectionV1:bad.concat(bad)}),line(2,'Coco / Figo'),line(1,'Por definir')]})]);
 assert.deepEqual(r.scents,[{name:'Figo',qty:1,orders:1}]);
 assert.ok(r.issues.some(x=>x.includes('fragrâncias')));
});
