'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {select,term,card,history,payments,scents}=require('../dashboard-clients-v1.js');
global.escapeHtml=v=>String(v??'').replace(/[<>"'&]/g,'_');
global.euro=v=>v.toFixed(2)+'€';
const rows=[
 {search:'ines matos cli-01 demo-301 lavanda',client:{id:'CLI-01',name:'Inês Matos'},recurring:true,active:1,due:2400,last:'2026-12-19'},
 {search:'ines matos cli-02 demo-304',client:{id:'CLI-02',name:'Inês Matos'},recurring:false,active:1,due:2800,last:''},
 {search:'ana vale cli-03',client:{id:'CLI-03',name:'Ana Vale'},recurring:false,active:0,due:0,last:'2026-12-24'}
];
test('Pesquisa combinada respeita o filtro e ignora acentos e espaços',()=>{
 assert.equal(term('  INÊS    mAtOs '),'ines matos');
 assert.deepEqual(select(rows,'all','Matos  INÊS'),rows.slice(0,2));
 assert.deepEqual(select(rows,'recurring','ines'),rows.slice(0,1));
 assert.equal(select(rows,'active','lavanda DEMO-301')[0].client.id,'CLI-01');
 assert.equal(select(rows,'due','CLI-02').length,1);
 assert.equal(select(rows,'due','ana').length,0);
});
test('Três ordenações mantêm a sequência original e separam homónimos',()=>{
 const ids=sort=>select(rows,'all','',sort).map(v=>v.client.id).join(' ');
 assert.equal(ids('name'),'CLI-03 CLI-01 CLI-02');
 assert.equal(ids('last'),'CLI-03 CLI-01 CLI-02');
 assert.equal(ids('due'),'CLI-02 CLI-01 CLI-03');
 assert.equal(ids(''),'CLI-01 CLI-02 CLI-03');
});
const value='<svg onload="bad()">';
const sample={client:{id:value,name:value},delivered:1,spent:1230,due:0,paid:0,partial:true,
 items:[{order:{id:value,status:'Entregue',items:[{name:value}]},date:'2026-12-01',total:1230,due:null,paid:null}],
 scents:[{name:value,qty:3,orders:1}]};
test('Identificadores, nomes, artigos e fragrâncias não injetam marcação',()=>{
 for(const markup of [card(sample,0),history(sample),payments(sample),scents(sample)])assert.ok(!markup.includes(value));
});
test('Dados incompletos não aparentam liquidação e os dados em cêntimos mantêm a escala',()=>{
 assert.match(card(sample,0),/A confirmar/);
 assert.match(history(sample),/12\.30€/);
 assert.match(payments(sample),/Por confirmar/);
 assert.doesNotMatch(payments(sample),/>Pago</);
});
test('Recursos, atalho, sinalização de bloqueio e integração PWA',()=>{
 const index=fs.readFileSync('index.html','utf8'),sw=fs.readFileSync('sw.js','utf8');
 for(const name of ['client-links-v1.js','client-history-v1.js','dashboard-clients-v1.js','dashboard-clients-v1.css']){
  assert.ok(index.includes('./'+name)&&sw.includes('/'+name));
  assert.doesNotMatch(fs.readFileSync(name,'utf8'),/fetch\(|localStorage|sessionStorage|\.save\(|window\.open\(/);
 }
 assert.equal(index.split('window.aeClearClientsV1?.()').length,3);
 assert.ok(index.includes('id="aeOpenClientList" hidden'));
});
