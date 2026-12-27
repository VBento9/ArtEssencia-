'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('funds-ledger-v1.js','utf8');
const ctx={};
vm.createContext(ctx);
vm.runInContext(source.slice(source.indexOf('const DEPTS='),source.indexOf('function renderCoverage(')),ctx);
const settings={pricingFixedCosts:[{name:'Renda',value:22.15},{name:'Telefone',value:12.85}],pricingLaborMode:'salary',pricingSalaryMonthly:80};
const receipt={c:{source:'order_payment'},amounts:{materials:2500,fixed:1500,labor:3000,expenses:500,profit:2500},signed:10000};
const run=(rows,config={},months=1)=>ctx.coverage({rows,period:{firstMonth:1,lastMonth:months}},{...settings,...config});
test('Cobertura de fixos tem prioridade e não redistribui os fundos existentes',()=>{
 const rows=[receipt,{c:{source:'manual'},amounts:{fixed:12500},signed:12500},
  {c:{source:'quote_payment'},amounts:{unclassified:5500},signed:5500}];
 const previous=JSON.stringify([rows,settings]);
 const a=run(rows);
 assert.equal(a.fixed.covered,3500);assert.equal(a.fixed.missing,0);
 assert.equal(a.labor.covered,1000);assert.equal(a.labor.missing,7000);
 assert.equal(a.missing,7000);assert.equal(a.pending,1);
 assert.equal(JSON.stringify([rows,settings]),previous);
});
test('Cobertura parcial, completa, períodos e saldo sem vendas',()=>{
 const a=run([receipt],{},3);
 assert.equal(a.fixed.missing,6000);assert.equal(a.labor.covered,0);assert.equal(a.missing,30000);
 const b=run([receipt,receipt,receipt]);assert.equal(b.missing,0);assert.equal(b.labor.covered,8000);
 assert.equal(run([],{},6).missing,69000);assert.equal(run([],{},12).missing,138000);
});
test('Referência horária usa só a remuneração e ignora um salário antigo',()=>{
 const a=run([receipt],{pricingLaborMode:'hourly',pricingHourlyRate:8.25,pricingProductiveHoursMonthly:10});
 assert.equal(a.labor.goal,8250);assert.equal(a.missing,7250);
});
test('Não inventa metas nem apresenta zero em falta sem configuração',()=>{
 const a=run([receipt],{pricingFixedCosts:[]});
 assert.equal(a.fixed.goal,null);assert.equal(a.labor.covered,null);assert.equal(a.missing,null);
 assert.equal(run([],{pricingLaborMode:'hourly'}).missing,null);
 assert.equal(run([],{pricingSalaryMonthly:0}).missing,null);
 assert.equal(run([],{pricingFixedCosts:[{name:'Sem renda',value:0}]}).fixed.goal,0);
});
test('Desconta correções, protege materiais numa venda com prejuízo e reverte a devolução',()=>{
 const loss={c:{source:'order_payment'},signed:5000,amounts:{materials:2500,fixed:1500,labor:3000,expenses:500,profit:-2500}};
 const refund={c:{source:'order_payment_correction'},signed:-5000,amounts:{materials:-2500,fixed:-1500,labor:-3000,expenses:-500,profit:2500}};
 assert.equal(run([loss]).pool,2000);assert.equal(run([loss,refund]).pool,0);
 assert.equal(run([receipt,refund]).pool,2500);assert.equal(run([refund]).pool,0);
 const deepLossRefund={...refund,amounts:{materials:-6000,fixed:-1500,labor:-3000,expenses:-500,profit:6000}};
 assert.equal(run([deepLossRefund]).pool,0);
});
