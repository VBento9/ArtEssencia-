const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const cash=(source,value,type='Entrada')=>({source,value,type,date:'2026-01-02',method:'Cartão'});
const order={id:'Demo',_rid:'demo',status:'Entregue',created:'2026-01-02',promoCode:'TEST',discountTotal:7,items:[{name:'Peça',qty:1,price:50,cost:10},{type:'quote_discount',qty:1,price:-3}]};
const db={orders:[order,{...order,status:'Confirmada'}],purchases:[],cash:[cash('order_payment',40),cash('quote_payment',5),cash('manual',8),cash('order_payment_correction',2,'Saída'),cash('purchase',10,'Saída'),cash('gateway_fee',1,'Saída'),cash('manual',3,'Saída')]};
const elements={reportFinancial:{},reportKpis:{}};
const ctx=vm.createContext({db,Blob,document:{getElementById:id=>elements[id]},completed:o=>o.status!=='Cancelado'&&!o.voidedAt,knownLineCostV20261202:()=>true,dashboardOrderCostComponentsV1769:()=>({total:10,materialVariance:null}),euro:v=>v.toFixed(2)+' €',pct:v=>String(v*100)+'%',initCloudClient:()=>({from(){return this},select(){return this},in(k,v){if(k==='state'){assert.equal(v.join(','),'used,reserved');return this}return {data:[{state:'used',code:'OPEN',redemption_order_id:'pending',kind:'percent',amount:'2.25'},{state:'reserved',code:'V',redemption_order_id:'pending2',kind:'voucher',amount:'4'},{state:'used',code:'TEST',redemption_order_id:'demo',kind:'voucher',amount:'5'}]}}})});
vm.runInContext(part('function dashboardOrderPeriodDateV1831(','\n}')+'\n}\n'+part('function buildReportPeriodV1927(','function readReportPeriodFieldsV1927('),ctx);
ctx.reportPeriodV1927=()=>ctx.buildReportPeriodV1927('month','2026-01');
vm.runInContext(part('function calcOrder(o){','\n}')+'\n}\n'+part('function reportOrderFinanceV20261202','async function exportManagementPDF')+part('function renderReports(','function ensureQuotePaymentModel'),ctx);
require('node:test')('cash, stacked voucher, quote, open orders, offline and refund-only period',async()=>{
 const data=ctx.reportPeriodData;
 assert.equal(data().discounts.unknown,7);
 await ctx.loadReportPromos(data().orders);
 const r=data();
 assert.deepEqual([r.customerIn,r.receivedPeriod,r.cashIn,r.cashOut,r.cashNet],[45,43,53,16,37]);
 assert.deepEqual([r.discounts.vouchers,r.discounts.other,r.discounts.total,r.discounts.unknown,r.d.total],[5,5,10,0,40]);
 ctx.renderReports();
 assert.match(elements.reportFinancial.innerHTML,/Vouchers utilizados.*5.00/);
 const pdf=Buffer.from(await ctx.makeManagementPDF().arrayBuffer());
 assert.match(pdf.toString(),/VOUCHERS UTILIZADOS/);
 if(process.env.REPORT_SAMPLE)fs.writeFileSync(process.env.REPORT_SAMPLE,pdf);
 db.cash=[cash('order_payment_correction',9,'Saída')];
 assert.equal(data().receivedPeriod,-9);
 assert.equal(data().cashNet,-9);
 assert.equal(data().byMethod.Cartão,-9);
});

require('node:test')('manual withdrawals reduce the selected fund and cash once',async()=>{
 ctx.window={};ctx.document.readyState='loading';ctx.document.addEventListener=()=>{};
 vm.runInContext(fs.readFileSync('funds-ledger-v1.js','utf8'),ctx);
 db.cash=[{...cash('manual',80),date:'2025-12-30',fundsDepartmentV1929:'materials'},
 {...cash('manual',16,'Despesa'),fundsDepartmentV1929:'materials'},
 {...cash('manual',4,'Saída'),fundsDepartmentV1929:'profit'},
 {...cash('order_payment',12),orderId:'Demo'}];
 db.orders=db.orders.slice(0,1);
 const r=ctx.reportPeriodData();
 assert.deepEqual([r.cashIn,r.cashOut,r.cashNet,r.manualOut,r.purchaseCashTotal],[12,20,-8,20,0]);
 assert.equal(r.funds[0][1],80);assert.equal(r.funds[0][3],16);assert.equal(r.funds[4][3],4);
 assert.equal(r.paymentGroups[0][0],'Entregues no período (1)');
 const pdf=Buffer.from(await ctx.makeManagementPDF().arrayBuffer());
 assert.match(pdf.toString(),/-16.00/);
 if(process.env.REPORT_SAMPLE)fs.writeFileSync('funds-sample.pdf',pdf);
});

require('node:test')('reservations are separate from redeemed vouchers across screen, PDF and CSV',async()=>{
 const pending={...order,id:'A',_rid:'pending',items:order.items.slice(0,1),status:'Confirmada',promoCode:'OPEN',discountTotal:2.25};
 db.orders=[order,pending,{...pending,id:'B',_rid:'pending2',promoCode:'V',discountTotal:4},{...pending,id:'C',status:'Cancelado'}];
 await ctx.loadReportPromos(db.orders.filter(ctx.completed));
 const r=ctx.reportPeriodData();
 assert.deepEqual([r.discounts.total,r.openDiscounts.total,r.openDiscounts.vouchers,r.openDiscounts.other,r.d.total],[10,6.25,4,2.25,40]);
 ctx.renderReports();assert.match(elements.reportFinancial.innerHTML,/Vouchers reservados.*4.00/);
 const pdf=Buffer.from(await ctx.makeManagementPDF().arrayBuffer());
 assert.match(pdf.toString(),/VOUCHERS RESERVADOS/);
 if(process.env.REPORT_SAMPLE)fs.writeFileSync('open-sample.pdf',pdf);
 const period=ctx.reportPeriodV1927();ctx.reportPeriodV1927=()=>({...period,pref:'Demo'});
 let csv;ctx.downloadCSV=(name,headers,rows)=>{csv=rows;assert.equal(headers.length,rows[0].length)};
 vm.runInContext(part('async function exportReportCSVV1927','\n}')+'\n}',ctx);
 await ctx.exportReportCSVV1927('orders');
 assert.deepEqual(Array.from(csv,row=>Array.from(row.slice(-5))),[[5,0,5,0,10],[0,0,2.25,0,2.25],[0,4,0,0,4],[0,0,0,0,0]]);
});
