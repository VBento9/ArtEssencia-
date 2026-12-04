const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../catalog-capacity.js');
function capacityTests(engine){
 const base={date:"2026-12-04",items:[{product:"FICT-A",qty:6}]};
 const rule=(id,fields={})=>({id,scope:"general",enabled:true,...fields});
 const results=[];
 function check(name,opts,expected){try{const out=engine.estimate({...base,...opts});for(const [k,v] of Object.entries(expected))if(out[k]!==v)throw Error(k+": "+JSON.stringify(out[k])+" != "+JSON.stringify(v));results.push({name,ok:true})}catch(e){results.push({name,ok:false,error:String(e)})}}
 function rejects(name,opts){try{engine.estimate({...base,...opts});results.push({name,ok:false,error:"Aceitou configuração inválida"})}catch(e){results.push({name,ok:true})}}
 check("Ausência de regras",{},{configured:false,additionalDays:0,estimatedDate:null});
 check("Regra desativada",{rules:[rule("x",{enabled:false,days:20})]},{configured:false});
 check("Período futuro não aplicável",{rules:[rule("x",{scope:"period",start:"2027-01-01",end:"2027-01-31",closed:true})]},{configured:false});
 check("Dezembro, 6 unidades",{rules:[rule("g",{days:2}),rule("d",{scope:"monthly",month:12,minQty:6,maxQty:10,days:7})]},{additionalDays:7,estimatedDate:"2026-12-11"});
 check("Janeiro",{date:"2027-01-01",rules:[rule("g",{days:2}),rule("d",{scope:"monthly",month:12,days:7}),rule("j",{scope:"monthly",month:1,days:0})]},{additionalDays:0,estimatedDate:"2027-01-01"});
 check("Período sobre mês",{rules:[rule("m",{scope:"monthly",month:12,days:7}),rule("p",{scope:"period",start:"2026-12-01",end:"2026-12-10",days:9})]},{additionalDays:9});
 check("Conflito de prioridade igual",{rules:[rule("x",{days:3}),rule("y",{days:8})]},{additionalDays:8});
 check("Exceção não reduz proteção",{rules:[rule("g",{days:7}),rule("p",{product:"FICT-A",days:1})]},{additionalDays:7});
 check("Exceção acumula variantes",{items:[{product:"FICT-A",qty:3},{product:"FICT-A",qty:3},{product:"FICT-B",qty:2}],rules:[rule("p",{product:"FICT-A",minQty:6,days:10})]},{additionalDays:10});
 check("Vários artigos escalão global",{items:[{product:"FICT-A",qty:3},{product:"FICT-B",qty:3}],rules:[rule("x",{minQty:6,days:7})]},{additionalDays:7});
 check("Escalão sob consulta",{rules:[rule("x",{minQty:6,quote:true})]},{quote:true,estimatedDate:null});
 check("Stock acabado não reduz carga",{rules:[rule("x",{daily:6})],stock:{"FICT-A":6}},{pendingUnits:6,estimatedDate:"2026-12-04"});
 check("Stock comprometido não altera carga",{rules:[rule("x",{daily:6})],stock:{"FICT-A":6},committedStock:{"FICT-A":4}},{pendingUnits:6,estimatedDate:"2026-12-04"});
 check("Encomenda excede capacidade diária: sob consulta",{rules:[rule("x",{daily:2})]},{pendingUnits:6,quote:true,estimatedDate:null});
 check("Carga atribuída impede data",{rules:[rule("x",{daily:6})],loadByDate:{"2026-12-04":3}},{estimatedDate:"2026-12-05"});
 check("Carga não atribuída prioritária",{rules:[rule("x",{daily:6})],unallocated:4},{estimatedDate:"2026-12-05"});
 check("Limite semanal e mudança de semana",{rules:[rule("x",{daily:10,weekly:10})],loadByDate:{"2026-12-03":5}},{estimatedDate:"2026-12-07"});
 check("Dias de produção",{rules:[rule("x",{daily:6,weekdays:[1,2,3,4,5]})],loadByDate:{"2026-12-04":6}},{estimatedDate:"2026-12-07"});
 check("Encerramento",{rules:[rule("x",{scope:"period",start:"2026-12-04",end:"2026-12-06",closed:true}),rule("y",{daily:6})]},{estimatedDate:"2026-12-07"});
 check("Mudança de ano",{date:"2026-12-31",rules:[rule("x",{daily:6})],loadByDate:{"2026-12-31":6}},{estimatedDate:"2027-01-01"});
 check("Sem capacidade no horizonte",{rules:[rule("x",{closed:true})],horizon:10},{quote:true,estimatedDate:null});
 check("Carrinho vazio",{items:[],rules:[rule("x",{daily:2})]},{configured:false});
 check("Código especial de produto",{items:[{product:"constructor",qty:1}],rules:[rule("x",{daily:2})]},{pendingUnits:1});
 check("Antecedência e capacidade combinadas",{items:[{product:"FICT-A",qty:10}],rules:[rule("cap",{daily:20}),rule("prazo",{scope:"monthly",month:12,minQty:6,maxQty:10,days:7})],loadByDate:{"2026-12-11":16,"2026-12-12":8}},{additionalDays:7,estimatedDate:"2026-12-12",pendingUnits:10});
 check("Data mínima fechada",{rules:[rule("x",{days:2,weekdays:[1,2,3,4,5]})]},{estimatedDate:"2026-12-07"});
 check("Data com capacidade exata",{rules:[rule("x",{daily:10})],loadByDate:{"2026-12-04":4}},{estimatedDate:"2026-12-04"});
 rejects("Data inválida",{date:"2026-02-30"});
 rejects("Quantidade negativa",{items:[{product:"FICT-A",qty:-1}]});
 rejects("Escalão invertido",{rules:[rule("x",{minQty:10,maxQty:5})]});
 rejects("Capacidade zero",{rules:[rule("x",{daily:0})]});
 rejects("ID repetido",{rules:[rule("x"),rule("x")]});
 return results;
}
for (const r of capacityTests(engine)) test(r.name,()=>assert.ok(r.ok,r.error));
