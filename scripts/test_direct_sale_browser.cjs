const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {stageSale}=require('../direct-sale-pos');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [390,900,1440,391,901]){
   const estimate=width===391||width===901,consume=width===901;
   const ctx=await browser.newContext({viewport:{width,height:920},serviceWorkers:'block'}),page=await ctx.newPage();
   await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());
   await page.goto('http://127.0.0.1:8765');
   await page.waitForFunction(()=>typeof openDirectSalePOS==='function');
   await page.waitForTimeout(350);
   await page.evaluate(()=>{
    document.getElementById('authGateV1880')?.remove();finishAppUnlockV19135();
    scheduleCloudPushV1860=()=>{};queueOrderBusinessSyncV1757=()=>{};
    db.orders=[];db.cash=[];db.clients=[];db.productionRuns=[];db.stock=[{name:'Cera',qty:20000,unit:'g'}];
    db.products=[{code:'POS-TEST',name:'Vela de teste POS',price:7.5,cost:2}];
    db.productRecipes={};localStorage.setItem(KEY,JSON.stringify(db));
    cloudUser={id:'fixture-owner'};go('sale');
   });
   if(estimate)await page.evaluate(()=>{
    db.stock[0].unitCost=.025;
    db.productRecipes={'POS-TEST':[{item:'Cera',qty:100}]};
    db.products[0].laborMinutes=15;db.settings.pricingHourlyRate=8;db.products[0].otherCost=.5;
    db.settings.pricingGlobalWastePctV1802=0;
    localStorage.setItem(KEY,JSON.stringify(db));
   });
   await page.getByRole('button',{name:'Venda direta',exact:true}).click();
   const pos=page.locator('#directSalePOS');await pos.waitFor({state:'visible'});
   const orders=[],cash=[];
   await page.exposeFunction('fixtureSale',order=>{
    const previous=orders.find(o=>o.id===order.id);
    if(previous&&JSON.stringify(previous)===JSON.stringify(order)){
     return {orders:[{id:previous._rid,status:previous.status,data:previous}],cash};
    }
    const staged=stageSale(orders,cash,order,previous,order.created);
    orders.splice(0,orders.length,...staged.orders);cash.splice(0,cash.length,...staged.cash);
    return {orders:[{id:order._rid,status:order.status,data:order}],cash};
   });
   await page.evaluate(()=>{
    const user={id:'fixture-owner'};
    ensureCloudSession=async()=>user;
    fetchCloudRowAuthoritative=async()=>({user_id:user.id,revision:1,data:operationalCloudSnapshotV139()});
    cloudStartupDone=true;cloudBusy=false;cloudPushRunning=false;cloudHydrating=false;
    relDetectChangedOrders=()=>{};localStorage.removeItem(REL_DIRTY);
    setCloudMeta({dirty:false,conflict:false});
    cloudClient={rpc:async(name,args)=>{
      const expected=args.p_order.status==='Cancelado'?'artessencia_commit_ready_sale_v2':args.p_order.saleMaterialNeedsV1?'artessencia_commit_material_sale_v1':'artessencia_commit_fragrance_sale_v1';
      if(name!==expected)throw Error('RPC inesperada: '+name+'; esperada: '+expected);
      if(args.p_order.status!=='Cancelado'&&args.p_order.fragranceContractV1!==true)throw Error('Contrato de fragrâncias em falta');
      if(args.p_order.status!=='Cancelado'){
       window.saleAttempts=(window.saleAttempts||[]).concat(JSON.stringify(args));
       if(saleAttempts.length===1)return {error:{code:'55P03',message:'lock_not_available'}};
      }
      const sale=await window.fixtureSale(args.p_order);
      if(args.p_order.status!=='Cancelado'&&saleAttempts.length===2)throw Error('Resposta perdida');
      return {data:{orders:sale.orders,state:{user_id:user.id,revision:2,data:{...operationalCloudSnapshotV139(),cash:sale.cash},updated_at:new Date().toISOString()}}};
    }};
   });
   await ctx.setOffline(true);
   await pos.locator('#posSearch').fill('POS-TEST');
   await pos.locator('#posProducts').getByRole('button').click();
   await pos.getByRole('button',{name:'Adicionar uma unidade de Vela de teste POS'}).click();
   await pos.locator('#posMethod').selectOption('MB Way');
   await pos.locator('#posFinish').click();
   assert.equal(await page.evaluate(()=>db.orders.length),0);
   if(consume)await pos.getByRole('checkbox',{name:/Descontar agora/}).check();
   await pos.locator('#posStockConfirmed').check();
   await pos.locator('#posFinish').click();
   assert.equal(await page.evaluate(()=>db.orders.length),0);
   assert.equal(await page.evaluate(()=>db.cash.length),0);
   await ctx.setOffline(false);
   if(!estimate)page.once('dialog',async d=>{assert.match(d.message(),/sem custo histórico verificável/);await d.accept()});
   await pos.locator('#posFinish').click();
   if(!await page.evaluate(()=>!!productionPendingV1926()))throw Error('Transação não iniciada: '+await page.locator('#toast').innerText({timeout:1000}));
   const overlay=page.locator('#productionTransactionV1926');
   await overlay.getByRole('heading',{name:'Conclusão da venda direta'}).waitFor();
   await overlay.getByText(/sincronização está a usar/).waitFor();
   await overlay.getByRole('button',{name:'Verificar e concluir'}).click();
   await overlay.getByText(/Resposta perdida/).waitFor();
   await overlay.getByRole('button',{name:'Verificar e concluir'}).click();
   await page.waitForFunction(()=>db.orders.length===1);
   assert.deepEqual(await page.evaluate(()=>[saleAttempts.length,new Set(saleAttempts).size,productionPendingV1926()]),[3,1,null]);
   await page.evaluate(()=>openDirectSalePOS());
   let r=await page.evaluate(()=>({o:db.orders[0],cash:db.cash,clients:db.clients.length,stock:db.stock[0].qty,runs:db.productionRuns.length,stored:JSON.parse(localStorage.getItem(KEY)).orders.length}));
   assert.equal(r.o.paid,15);assert.equal(r.o.items[0].cost,null);assert.equal(r.o.items[0].readyCostStatusV20261202,'unknown');assert.equal(r.o.clientId,null);assert.equal(r.cash.length,1);assert.equal(r.cash[0].value,15);assert.equal(r.clients,0);assert.equal(r.stock,20000);assert.equal(r.runs,0);assert.equal(r.stored,1);
   if(estimate){
    assert.equal(r.o.items[0].saleEstimateV1.total,10);
    assert.deepEqual(r.o.saleMaterialNeedsV1,consume?{Cera:200}:undefined);
    assert.deepEqual(await page.evaluate(()=>{
     db.stock[0].unitCost=99;
     const c=calcOrder(db.orders[0]);
     db.stock[0].unitCost=.025;
     return [c.cost,c.profit,c.missingCost];
    }),[10,5,false]);
   }
   assert.equal(await pos.locator('#posFinish').isDisabled(),true);
   await pos.getByRole('button',{name:'Histórico de vendas diretas'}).click();
   const record=pos.locator('.pos-record');
   assert.equal(await record.getAttribute('data-status'),'Entregue');
   assert.match(await record.locator('strong').first().innerText(),/15,00\s*€ · Paga/);
   if(estimate)assert.match(await pos.innerText(),/Estimativa pela ficha técnica/);
   page.once('dialog',d=>d.accept());await pos.getByRole('button',{name:'Anular e registar devolução'}).click();
   await page.waitForFunction(()=>db.cash.length===2);
   await page.evaluate(()=>openDirectSalePOS(db.orders[0].id));
   r=await page.evaluate(()=>({o:db.orders[0],cash:db.cash,stored:JSON.parse(localStorage.getItem(KEY)).cash}));
   assert.equal(r.o.status,'Cancelado');assert.equal(r.o.paid,0);assert.equal(r.cash.length,2);assert.equal(r.cash[1].type,'Saída');assert.equal(r.cash[1].value,15);assert.equal(r.stored.length,2);
   assert.equal(await pos.getByRole('button',{name:'Anular e registar devolução'}).count(),0);
   assert.equal(await record.getAttribute('data-status'),'Cancelado');
   assert.match(await record.locator('strong').first().innerText(),/· Anulada$/);
   assert.equal(await pos.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   await page.evaluate(()=>lockNow());
   assert.equal(await pos.evaluate(e=>e.open),false);
   await page.evaluate(()=>openDirectSalePOS());
   assert.equal(await pos.evaluate(e=>e.open),false);
   await ctx.close();
  }
  console.log('PASS: POS no browser, bloqueio offline e confirmação Cloud, telemóvel/tablet/desktop, Caixa, devolução e proteção de stock.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
