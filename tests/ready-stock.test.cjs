const test=require('node:test'),assert=require('node:assert/strict');const {inventory,plan}=require('../ready-stock.js');
const p={code:'P1',name:'Vela'},recipe={P1:[{item:'Cera',qty:50},{item:'Pavio',qty:1}]},stock=[{name:'Cera',qty:1000},{name:'Pavio',qty:10}];
test('produção para stock calcula ficha técnica, sem alterar os dados',()=>{assert.deepEqual({...plan(p,3,'consume',recipe,stock)},{Cera:150,Pavio:3});assert.equal(stock[0].qty,1000);assert.deepEqual(plan(p,3,'already',{},[]),{});assert.throws(()=>plan(p,11,'consume',recipe,stock));assert.throws(()=>plan(p,3,'consume',recipe,stock,{Cera:950}));assert.throws(()=>plan(p,1.5,'consume',recipe,stock));assert.throws(()=>plan(p,1,'consume',{},stock))});
test('só produções para stock, venda rastreada e devolução física afetam disponibilidade',()=>{const runs=[{kind:'ready_stock',products:[{code:'P1',qty:5}]},{orders:['O1'],products:[{code:'P1',qty:10}]}],sale={source:'direct_sale',items:[{code:'P1',qty:2,readyStockTracked:true}]},legacy={source:'direct_sale',items:[{code:'P1',qty:9}]};assert.equal(inventory(runs,[sale,legacy]).get('P1').available,3);assert.equal(inventory(runs,[{...sale,voidedAt:'x',readyRestocked:false}]).get('P1').available,3);assert.equal(inventory(runs,[{...sale,voidedAt:'x',readyRestocked:true}]).get('P1').available,5)});

const {shopRows,editShop,stockReport,inventoryPDF}=require('../ready-stock.js');
const fixture=()=>({products:[{code:'X',name:'Vela',price:9.2},{code:'Y',name:'Rosa',price:4.55}],productionRuns:[{kind:'ready_stock',products:[{code:'X',qty:10},{code:'Y',qty:1}]}],orders:[],cash:[]});
test('stock repartido não cria vendas e cada PDF só inclui a loja escolhida',()=>{
 const db=fixture(),before=JSON.stringify(db);
 let shops=editShop(db,[],'1','Estúdio',new Map([['X',4]]),true);
 shops=editShop(db,shops,'2','Loja B',new Map([['X',3],['Y',1]]));
 assert.equal(stockReport(db,shops,'free',false).units,3);
 assert.equal(stockReport(db,shops,'all',true).units,11);
 assert.equal(stockReport(db,shops,'1',true).total,3680);
 assert.equal(stockReport(db,shops,'2',true).total,3215);
 assert.equal(stockReport(db,shops,'1',true).consignment,true);
 assert.equal(stockReport(db,shops,'1',true).rows.length,1);
 assert.equal(stockReport(db,shops,'2',false).total,undefined);
 assert.ok(stockReport(db,shops,'2',false).rows.every(x=>!('cents' in x)));
 assert.equal(JSON.stringify(db),before);
 assert.throws(()=>editShop(db,shops,'3',' estúdio ',new Map()));
 for(const qty of [-1,1.5,NaN,8])assert.throws(()=>editShop(db,shops,'1','Estúdio',new Map([['X',qty]])));
 shops=editShop(db,shops,'1','Loja A',new Map([['X',0]]));
 assert.equal(stockReport(db,shops,'free',false).units,7);
 assert.throws(()=>stockReport(db,shops,'1',true));
});
test('movimentos posteriores exigem contagem e impedem PDF acima das existências',()=>{
 const db=fixture();let shops=editShop(db,[],'1','A',new Map([['X',9]]));
 db.orders.push({source:'direct_sale',items:[{code:'X',qty:2,readyStockTracked:true}]});
 assert.throws(()=>stockReport(db,shops,'1',true));
 assert.throws(()=>editShop(db,shops,'1','A',new Map([['X',9]])));
 shops=editShop(db,shops,'1','A',new Map([['X',8]]));
 assert.equal(stockReport(db,shops,'1',true).units,8);
 db.orders[0].voidedAt='2026-12-16';db.orders[0].readyRestocked=true;
 assert.throws(()=>stockReport(db,shops,'1',false));
 db.products[0].price=null;
 assert.throws(()=>stockReport(db,shops,'all',true));
 assert.equal(stockReport(db,shops,'all',false).units,11);
});
test('A4 paginado sem preços nem custos, mesmo em páginas seguintes',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync('index.html','utf8');
 const fn=vm.runInNewContext(source.slice(source.indexOf('function pdfAscii('),source.indexOf('function makeManagementPDF('))+';('+inventoryPDF.toString()+')',{Blob});
 const db=fixture();const shops=editShop(db,[],'1','Loja (Norte)',new Map([['X',3]]),true);
 for(const prices of [false,true]){
  const report=stockReport(db,shops,'1',prices);
  report.rows=Array.from({length:80},(_,i)=>({...report.rows[0],name:'Artigo '+i}));
  const pdf=await fn(report,'2026-12-16').text();
  assert.ok(pdf.startsWith('%PDF-1.4'));assert.match(pdf,/Artigo 79/);
  assert.equal(pdf.includes('PVP'),prices);assert.equal(pdf.includes('9,20'),prices);
  assert.doesNotMatch(pdf,/Custo|Margem|Rosa/);assert.ok((pdf.match(/\/Type \/Page /g)||[]).length>2);
 }
});
