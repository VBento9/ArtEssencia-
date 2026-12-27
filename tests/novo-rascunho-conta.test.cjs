'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const html=fs.readFileSync('index.html','utf8');
function part(first,next){
 const a=html.indexOf(first),b=html.indexOf(next,a);
 assert(a>=0&&b>a);return html.slice(a,b);
}
function draft(){
 const code='TEST-ABCDEF012345',fields={},empty={saleClient:'',saleContact:'',saleEmail:'',saleDate:'2026-12-20',salePaid:'0',salePayment:'Dinheiro',saleNotes:'',salePromoCodeV1813:''};
 for(const [id,value] of Object.entries(empty))fields[id]={value};
 fields.sale={querySelectorAll:()=>[]};
 fields.saleSaveIssueV1={hidden:true,textContent:''};
 const s={
  unlocked:true,cloudUser:{id:'A'},cart:[],document:{getElementById:id=>fields[id]},$:id=>fields[id],todayISO:()=>empty.saleDate,
  renderCart(){},renderPicker(){},orderEditorAvailableV2:()=>s.unlocked,renderSalePromoV1813(){},
  clearSalePromoV1813(clear=true){s.salePromoValidationRequestV20261206++;s.salePromoV1813=null;if(clear)fields.salePromoCodeV1813.value=''},
  salePromoValidationRequestV20261206:0,salePromoContextV1813:()=>fields.saleClient.value,validateSalePromoV1813:()=>null,
  initCloudClient:()=>s.cloudClient,navigator:{onLine:true}
 };
 s.window=s;vm.createContext(s);
 vm.runInContext(part('function aeSaleDraftV1()', 'function persistManualOrderV1('),s);
 vm.runInContext(fs.readFileSync('promotions/order-integration.js','utf8'),s);
 const user=id=>{s.suspendManualOrderV1();s.cloudUser={id};s.resumeManualOrderV1()};
 return {s,user,fields,code};
}
test('nova encomenda conserva duas edições distintas sem reutilizar a validação da campanha',()=>{
 const {s,user,fields:f,code}=draft();
 f.saleClient.value='Lia';f.saleNotes.value='Duas fitas';f.salePromoCodeV1813.value=code;
 f.salePayment.value='MB Way';f.saleDate.value='2027-01-15';
 s.cart.push({code:'V',qty:1,notes:'Laço'});s.salePromoV1813={code};
 f.saleSaveIssueV1.hidden=false;f.saleSaveIssueV1.textContent='Sem espaço';
 user('B');
 assert.equal(s.cart.length,0);assert.equal(f.saleClient.value,'');assert.equal(f.saleDate.value,'2026-12-20');
 assert.equal(f.salePromoCodeV1813.value,'');assert.equal(f.saleSaveIssueV1.hidden,true);
 f.saleClient.value='Rita';user('A');
 assert.equal(f.saleClient.value,'Lia');assert.equal(s.cart[0].notes,'Laço');assert.equal(f.salePayment.value,'MB Way');
 assert.equal(f.salePromoCodeV1813.value,code);assert.equal(s.salePromoV1813,null);assert.equal(f.saleSaveIssueV1.textContent,'Sem espaço');
 user('B');assert.equal(f.saleClient.value,'Rita');
});
test('a validação da primeira conta não consulta a campanha na segunda, mesmo com o mesmo código',async()=>{
 const {s,user,fields:f,code}=draft();
 let resolve;const queries=[];
 f.salePromoCodeV1813.value=code;
 s.cloudClient={from(t){queries.push(t);return {select(){return this},eq(){return this},maybeSingle(){return new Promise(fn=>resolve=fn)}}}};
 const response=s.validateSalePromoV1813();
 user('B');f.salePromoCodeV1813.value=code;s.salePromoV1813={code:'B'};
 resolve({data:{campaign_id:'teste'}});
 assert.equal(await response,null);assert.deepEqual(queries,['ae_promo_codes_v1']);assert.equal(s.salePromoV1813.code,'B');
});
test('a criação pendente fica impedida na conta errada e se a conta mudar durante a leitura',async()=>{
 const calls=[],order={promoReconciliationPending:{ownerId:'A',code:'TEST',newOrder:true}};
 const s={cloudUser:{id:'B'},relOrderFingerprint:JSON.stringify,REL_TABLES:{orders:'orders'},
  cloudClient:{from(){calls.push('ler');return {select(){return this},eq(){return this},single:async()=>{s.cloudUser={id:'B'};return {data:null}}}},
  rpc(){calls.push('criar')}}};
 vm.runInNewContext(part('async function reconcilePromoOrderBeforeWriteV1(', 'async function syncSingleOrderToCloud('),s);
 await assert.rejects(s.reconcilePromoOrderBeforeWriteV1(order,s.cloudUser),/conta de origem/);
 assert.deepEqual(calls,[]);s.cloudUser={id:'A'};
 await assert.rejects(s.reconcilePromoOrderBeforeWriteV1(order,s.cloudUser),/conta mudou/);
 assert.deepEqual(calls,['ler']);assert.equal(order.promoReconciliationPending.ownerId,'A');
});
