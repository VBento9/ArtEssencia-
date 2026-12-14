// Isolated local data and blocked external requests, including communication actions.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1000,390]){
 const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block',hasTouch:true}),page=await context.newPage();
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:8765');await page.waitForFunction(()=>typeof renderClients==='function');await page.waitForTimeout(400);
 await page.evaluate(()=>{document.getElementById('authGateV1880')?.remove();finishAppUnlockV19135();scheduleCloudPushV1860=()=>{};db.clients=Array.from({length:25},(_,i)=>({id:'CLI-FIX-'+i,name:'Álvaro '+i,phone:String(912340000+i),email:'fixture'+i+'@example.invalid',note:'Nota fixture'}));db.orders=[];db.quotes=[];go('clients');window.initialClients=JSON.stringify(db.clients)});
 const cards=page.locator('#clientsCards > .client-card:not([hidden])'),pages=page.locator('#clients .ae-clients-pages').first();
 assert.equal(await cards.count(),10);assert.equal(await page.locator('.clients-form-card').isVisible(),false);
 await page.locator('#clientSearch').fill('alvaro');assert.equal(await cards.count(),10);await pages.getByRole('button',{name:'Seguinte',exact:true}).click();assert.match(await pages.locator('span').innerText(),/11–20 de 25/);
 const card=cards.first();assert.equal(await card.getByRole('button',{name:'WhatsApp',exact:true}).isVisible(),false);await card.locator('summary').click();assert.equal(await card.getByRole('button',{name:'WhatsApp',exact:true}).isVisible(),true);await card.locator('summary').click();
 await card.getByRole('button',{name:'Editar',exact:true}).click();assert.equal(await page.locator('#clientName').inputValue(),'Álvaro 10');await page.locator('#clientNote').fill('Rascunho preservado');
 await page.locator('.clients-form-head').getByRole('button',{name:'Voltar à lista',exact:true}).click();await page.locator('#aeClientsToolbar').getByRole('button',{name:'Abrir formulário',exact:true}).click();assert.equal(await page.locator('#clientNote').inputValue(),'Rascunho preservado');assert.equal(await page.evaluate(()=>JSON.stringify(db.clients)===initialClients),true);
 await page.locator('#clientSaveBtn').click();await page.waitForFunction(()=>db.clients[10].note==='Rascunho preservado');await page.locator('.clients-form-head').getByRole('button',{name:'Voltar à lista',exact:true}).click();assert.match(await pages.locator('span').innerText(),/11–20 de 25/);assert.equal(await page.locator('#clientSearch').inputValue(),'alvaro');
 await cards.first().getByRole('button',{name:'Ver ficha',exact:true}).click();await page.locator('#clientDetailDialog[open]').waitFor();assert.match(await page.locator('#clientDetailDialog').innerText(),/Álvaro 10/);await page.keyboard.press('Escape');
 assert.equal(await page.locator('.clients-list-card').evaluate(e=>e.scrollWidth<=e.clientWidth+2),true,'Client list must fit '+width);
 await cards.first().getByRole('button',{name:'Nova encomenda',exact:true}).click();await page.waitForFunction(()=>document.getElementById('saleClient').value==='Álvaro 10');assert.equal(await page.locator('#saleContact').inputValue(),'912340010');await page.evaluate(()=>go('clients'));
 await page.getByLabel('Clientes por página',{exact:true}).selectOption('20');assert.equal(await cards.count(),20);await page.locator('#clientOrderFilter').selectOption('with');await page.waitForFunction(()=>document.querySelectorAll('#clientsCards .client-card').length===0);assert.match(await page.locator('#clientsCards').innerText(),/Sem clientes/);await page.locator('#clientOrderFilter').selectOption('without');assert.equal(await cards.count(),20);
 // Exercise both entry points with local fixtures and all external requests blocked.
 await page.evaluate(()=>{
   db.clients=[{id:'TEST-A',name:'Ana Exemplo',phone:'912340001',email:'ana@example.invalid'},
     {id:'TEST-B',name:'Ana Exemplo',phone:'912340002'}];
   const row=(id,status,price,paid,idx=0)=>({id,status,paid,clientId:db.clients[idx].id,client:db.clients[idx].name,
     contact:db.clients[idx].phone,delivery:'2026-12-10',items:[{name:'Peça',qty:1,price,cost:8}],notes:'Nota privada'});
   db.orders=[row('A-01','Entregue',25,10),row('A-02','Pronta',18,0),row('A-03','Em produção',30,20),row('B-01','Entregue',777,0,1)];
   document.getElementById('clientSearch').value='';
   document.getElementById('clientOrderFilter').value='all';
   go('clients');renderClients();
 });
 const modal=page.locator('#aeStatement');
 await page.locator('[data-statement-client="TEST-A"]').click({timeout:5000});
 assert.match(await modal.innerText(),/Saldo pendente 43,00/);
 assert.doesNotMatch(await modal.innerText(),/B-01|Nota privada/);
 assert.ok(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 await modal.getByText('Só entregues',{exact:true}).click();
 assert.match(await modal.innerText(),/Saldo pendente 15,00/);
 const grab=async count=>{
   const promise=page.waitForEvent('download',{timeout:10000});
   await modal.getByText('Guardar PDF',{exact:true}).click();
   const file=await promise;
   const bytes=require('node:fs').readFileSync(await file.path());
   assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
   assert.equal((bytes.toString('latin1').match(/\/Type \/Page\b/g)||[]).length,count);
 };
 await grab(1);await modal.getByText('Fechar',{exact:true}).click();
 await page.evaluate(()=>{
   for(let i=0;i<16;i++)db.orders.push({...db.orders[0],id:'TEST-'+i});
   go('cash');renderReceivablesOverviewV19223();
 });
 await page.locator('[data-statement-order="A-01"]').click({timeout:5000});
 assert.match(await modal.innerText(),/Saldo pendente 283,00/);
 await grab(2);await modal.getByText('Fechar',{exact:true}).click();
 console.log('PASS: extrato individual em Clientes e Caixa, homónimos, entregues e PDF de 1 e 2 páginas',width);
 // Simulate a single receipt allocated to two orders, then reread the saved state.
 await page.evaluate(()=>{
   db.orders=db.orders.filter(o=>!o.id.startsWith('TEST-'));
   renderReceivablesOverviewV19223();
 });
 await page.locator('[data-statement-order="A-01"]').click({timeout:5000});
 await modal.getByText('Registar pagamento',{exact:true}).click();
 await modal.getByText('Todas',{exact:true}).click();
 await modal.getByText('Metade',{exact:true}).click();
 await modal.locator('#aePaymentMethod').selectOption('MB Way');
 assert.equal(await modal.locator('#aePaymentAmount').inputValue(),'21,50');
 assert.ok(await modal.evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 await modal.getByText('Confirmar pagamento',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#aeStatement [role=status]')?.textContent.includes('movimento(s)'),null,{timeout:5000});
 const payment=await page.evaluate(()=>{
   const copy=JSON.parse(localStorage.getItem(KEY));
   const batches=()=>copy.cash.filter(c=>c.batchId);
   ensureOrderPaymentCashLedger(copy);ensureOrderPaymentCashLedger(copy);
   return {paid:copy.orders.map(o=>o.paid),amounts:batches().map(c=>c.value),ids:new Set(batches().map(c=>c.batchId)).size};
 });
 assert.deepEqual(payment,{paid:[25,6.5,20,0],amounts:[15,6.5],ids:1});
 await modal.getByText('Fechar',{exact:true}).click();
 await page.locator('[data-statement-order="A-02"]').click({timeout:5000});
 assert.match(await modal.innerText(),/Saldo pendente 21,50/);
 console.log('PASS: pagamento conjunto, metade, Caixa, reconciliação e reabertura',width);
 await context.close();
 }
 console.log('PASS: bounded client pagination, accent search, touch tablet/mobile layout, original edit/save/detail/new-order actions, retained drafts/page/filter, secondary actions collapsed, no writes on navigation.');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
