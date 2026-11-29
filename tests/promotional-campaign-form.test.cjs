const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const core=require('../promotions/core.js');
const tick=()=>new Promise(r=>setTimeout(r,15));
test('campaign form: templates, simulator, conditional fields and isolated local recovery',async()=>{
 const dom=new JSDOM('<section id="campaigns" class="active"></section>',{url:'https://isolated.example/',runScripts:'outside-only'});
 const w=dom.window;let writes=0;
 w.AEPromoCore=core;
 w.initCloudClient=()=>({auth:{getUser:async()=>({data:{user:{id:'fixture-user'}}})},rpc:async(action)=>{if(action!=='artessencia_promo_expire_v1'){writes++;throw Error('Unexpected mutation');}return {data:null}},from:()=>{const q={select:()=>q,eq:()=>q,order:()=>q,range:async()=>({data:[]})};return q;}});
 try{
 w.eval(fs.readFileSync('promotions/campaigns.js','utf8'));await tick();
 const d=w.document;
 const click=async label=>{const b=[...d.querySelectorAll('button')].find(e=>e.textContent===label);assert.ok(b,label);b.click();await tick();};
 const control=label=>{const n=[...d.querySelectorAll('#aePromoForm label')].find(e=>e.firstChild.textContent===label);assert.ok(n,label);return n.querySelector('input,select,textarea');};
 const set=(n,value)=>{n.value=value;n.dispatchEvent(new w.Event('input',{bubbles:true}));n.dispatchEvent(new w.Event('change',{bubbles:true}));};
 await click('Campanhas');
 set(d.querySelector('[aria-label="Modelos de campanha"]'),'Natal');await click('Usar modelo');
 assert.equal(control('Nome').value,'Natal');
 assert.equal(control('Número de códigos').value,'20');
 assert.match(d.querySelector('#aePromoForm').textContent,/20 de 20 códigos/);
 const normalize=s=>s.replace(/\s/g,'');
 assert.match(normalize(d.querySelector('#aePromoForm').textContent),/Descontossimuladoscomtodososcódigos:50,00€/);
 set(control('Percentagem de códigos utilizados — cenário'),'50');
 assert.match(normalize(d.querySelector('#aePromoForm').textContent),/Impactonocenáriodeutilização:25,00€/);
 assert.equal(control('Produto').disabled,true);
 set(control('Tipo'),'product');
 assert.equal(control('Produto').disabled,false);
 assert.equal(control('Valor do desconto ou vale (€)').disabled,true);
 set(control('Nome'),'Teste isolado');
 assert.ok(w.localStorage.getItem('ae_promo_draft_v1_fixture-user_new'));
 await click('Visão geral');await click('Campanhas');await click('Recuperar rascunho local');
 assert.equal(control('Nome').value,'Teste isolado');
 assert.equal(control('Estado').value,'draft');
 assert.equal(control('Confirmo que escolho e comunico o benefício ao cliente antes da entrega, sem distribuição ao acaso').checked,false);
 assert.equal(writes,0);
 }finally{dom.window.close();}
});
