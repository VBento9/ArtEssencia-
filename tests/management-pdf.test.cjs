const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const range=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const fn=name=>html.match(new RegExp('^function '+name+'\\(.*(?:\\}$|[\\s\\S]*?^\\}$)','m'))[0];
const src=[range('function euro(v)','let toastTimer'),...'completed purchaseStatusV135 purchaseIsTestVoidedV1770 knownLineCostV20261202 calcOrder dashboardLineCostComponentsV1769 dashboardProductionMaterialCostV1769 dashboardOrderCostComponentsV1769 buildReportPeriodV1927 reportPeriodV1927'.split(' ').map(fn),range('function reportOrderFinanceV20261202','function managementReportLines()')].join('\n');
const date='2026-12-01',end='2026-12-31',prev='2026-11-30';
function report(db){
 const ctx=vm.createContext({db,Blob});
 vm.runInContext(src+"\nlet reportSelectionV1927=buildReportPeriodV1927('month','2026-12');",ctx);
 return ctx;
}
test('Caixa, vendas e compras usam as respetivas datas sem duplicar pagamentos',async()=>{
 const db={orders:[{id:'VD-01',source:'direct_sale',client:'Cliente fictício',delivery:date,status:'Entregue',paid:50,items:[{name:'Vela de ensaio',qty:2,price:25,cost:8,costBreakdownSnapshotV1769:{materials:8,total:8}}]}],
 purchases:[{date:prev,receivedDate:date,item:'Cera',supplier:'Fornecedor fictício',total:12,qty:2,method:'Cartão'},
 {date,receivedDate:end,item:'Pavio',total:4,qty:10},{date,status:'ordered',item:'Caixas',total:30},{date,testVoidedV1770:true,item:'Excluir'}],
 cash:[{date,type:'Entrada',value:55,desc:'Venda fictícia',source:'order_payment',method:'MB Way'},
 ...[[prev,4,'purchase','Excluir'],[date,12,'purchase','Cera'],[end,5,'order_payment_correction','Acerto'],[date,1,'gateway_fee','Comissão'],[end,2,'manual','Portes']].map(([date,value,source,desc])=>({date,type:'Despesa',source,value,desc,method:'MB Way'}))]};
 const snapshot=JSON.stringify(db),ctx=report(db),r=ctx.reportPeriodData();
 assert.deepEqual([r.cashIn,r.cashOut,r.cashNet,r.receivedPeriod,r.purchases.length,r.d.profit],[55,20,35,50,2,34]);
 const blob=ctx.makeManagementPDF(),pdf=await blob.text();
 for(const label of ['Caixas','Pavio','Portes','Acerto','VD-01','35,00','16,00','31/12/2026'])assert.ok(pdf.includes(label),label);
 assert.ok(!pdf.includes('Excluir'));
 assert.equal(JSON.stringify(db),snapshot);
 if(process.env.AE_PDF_TEST)fs.writeFileSync(process.env.AE_PDF_TEST,pdf.replaceAll('ATELI\\312 ARTESANAL','DADOS FICTICIOS'.padEnd(19)));
});
test('Inclui todos os movimentos e repete os cabeçalhos',async()=>{
 const cash=Array.from({length:120},(_,i)=>({date,type:'Despesa',value:1,desc:'MOV'+i+' '+'detalhe '.repeat(9)}));
 const pdf=await report({orders:[],purchases:[],cash}).makeManagementPDF().text();
 assert.equal(pdf.match(/MOV\d+/g).length,120);
 assert.ok(pdf.match(/Origem/g).length>3);
 assert.ok(pdf.includes('120,00'));
});
test('Período vazio e custo de venda direta desconhecido',async()=>{
 const ctx=report({orders:[],purchases:[],cash:[]});
 assert.match(await ctx.makeManagementPDF().text(),/Sem registos/);
 assert.equal(ctx.managementProducts({orders:[{source:'direct_sale',items:[{qty:1,cost:0,readyCostStatusV20261202:'unknown'}]}]})[0][1].missing,true);
});
