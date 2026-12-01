'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const source=fs.readFileSync('catalog-contact-inbox-v1.js','utf8');
(async()=>{
 const browser=await chromium.launch();
 try{
  const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='22222222-2222-4222-8222-222222222222';
  let canonical=null,calls=0;
  for(const width of [390,800,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>r.abort());
   const row={request_id:request,user_id:owner,customer_name:'Cliente sintético',phone:'912345679',products:['TEST — Vela'],personalization:{intent:'order',product_ref:'TEST',requested_order:{version:1,quantity:2,colors:['Bege'],fragrance:'Baunilha',price_mode:'fixed',unit_price:8.5}},status:'new',event_date:'2026-12-07',notes:'Duas velas de ensaio.'};
   const original={...row.personalization.requested_order,product_ref:'TEST'};
   row.personalization.requested_order={version:2,items:[original,{...original,quantity:1,fragrance:'Lavanda'}]};
   const info={...row,request_id:'info',customer_name:'Informação sintética',personalization:{intent:'information'}};
   const refused={...row,request_id:'refused',customer_name:'Recusada sintética',status:'dismissed'};
   await page.exposeFunction('testRead',()=>[canonical?{...row,status:'converted',personalization:{...row.personalization,linked_order_id:canonical.id}}:row,info,refused]);
   await page.exposeFunction('testRpc',(name,args)=>{
    if(name==='artessencia_list_delivery_zones_v1')return {data:[{locality:'Fundão',active:true,fee_cents:300}]};
    assert.equal(name,'artessencia_confirm_catalog_order_v1');assert.equal(args.p_request,request);
    assert.equal(args.p_order.items[0].qty,2);assert.equal(args.p_order.items[0].price,8.5);assert.equal(args.p_order.items[0].color,'Bege');assert.equal(args.p_order.items[0].fragrance,'Baunilha');
    assert.equal(args.p_order.items.length,2);
    assert.equal(args.p_order.items[1].fragrance,'Lavanda');assert.equal(args.p_order.items[1].qty,1);
    assert.deepEqual(args.p_order.fulfillment,{method:'local_delivery',locality:'Fundão',fee:3,estimated_cost:3.34,accepted:true});
    calls++;
    const reused=!!canonical;
    if(!canonical)canonical={...args.p_order,_rid:'rid-test',sourceCatalogRequestId:request,status:'Confirmada',paid:0,client:row.customer_name};
    if(calls===1)return {error:{message:'Resposta perdida simulada'}};
    return {data:{order:canonical,reused}};
   });
   await page.setContent('<section id="orders"><div class="orders-toolbar"></div></section><section id="quotes"><div id="catalogDirectInboxV1"></div><p id="catalogDirectInboxStateV1"></p><span id="catalogDirectInboxCountV1"></span><button id="catalogDirectInboxRefreshV1">Atualizar contactos</button></section>');
   await page.evaluate(({owner,width})=>{
    window.db={products:[{code:'TEST',name:'Vela',price:8.5}],orders:[],settings:{shopDelivery:{distancePricing:{consumptionWhPerKm:163,electricityCentsPerKwh:20,chargingPermille:1100,wearCentsPerKm:10,hourlyCents:800,serviceSeconds:300,roundingStepCents:1,maxRoundTripMetres:100000,maxFeeCents:10000}}}};
    window.cloudUser={id:owner};
    window.cloudClient={auth:{getUser:async()=>({data:{user:{id:owner}}})},from:()=>({select(){return this},eq(){return this},order(){return this},limit:async()=>({data:await testRead()})}),rpc:testRpc};
    window.productArchivedV1803=()=>false;
    window.todayISO=()=> '2026-11-30';
    window.euro=n=>n.toFixed(2)+' €';
    window.nextManualOrderId=async()=> 'AS-2026-9001';
    window.ensureLineDetailedCostSnapshotV1769=x=>x;
    window.ensureLineCostSnapshotV134=x=>x;
    window.captureOrderTechnicalSnapshotV1757=o=>o.technicalSnapshotV1757={lines:[]};
    window.ensureClientsFromOrders=()=>{};
    window.saveCalls=0;
    window.save=()=>++window.saveCalls>1;
    window.go=()=>{};window.showOrder=id=>window.opened=id;window.toast=()=>{};
   },{owner,width});
   await page.addScriptTag({content:source});
   await page.getByRole('button',{name:/Pendentes \(/}).waitFor();
   assert.doesNotMatch(await page.locator('#catalogOrderInboxV1').innerText(),/Recusada sintética/);
   assert.match(await page.locator('#catalogDirectInboxV1').innerText(),/Informação sintética/);
   assert.doesNotMatch(await page.locator('#catalogDirectInboxV1').innerText(),/Cliente sintético/);
   if(width===390){
    const notice=page.locator('#catalogNewOrderNoticeV1');await notice.waitFor();
    assert.match(await notice.innerText(),/2026-12-07/);
    await notice.getByRole('button',{name:'Rever encomenda',exact:true}).click();
    const d=page.locator('#catalogOrderReviewV1');
    for(const [label,value] of [['Quantidade confirmada','2'],['Preço unitário (€)','8.5'],['Cor(es) acordada(s)','Bege'],['Fragrância acordada','Baunilha']]){
     const input=d.getByLabel(label).first();assert.equal(await input.inputValue(),value);assert.equal(await input.getAttribute('readonly'),'');
    }
    assert.equal(await d.getByLabel('Fragrância acordada').nth(1).inputValue(),'Lavanda');
    assert.equal(await d.getByLabel('Data de entrega acordada').inputValue(),'2026-12-07');
    await d.getByLabel('Meio de pagamento acordado').selectOption('MB Way');
    const submit=d.getByRole('button',{name:'Confirmar encomenda',exact:true});
    await submit.click();assert.equal(calls,0);
    await d.getByLabel('Modalidade acordada').selectOption('pickup');
    assert.match(await d.innerText(),/Total: 25.50/);
    await d.getByLabel('Modalidade acordada').selectOption('local_delivery');
    await d.getByLabel('Localidade da entrega').fill('Fundão');
    await d.getByLabel('Valor a cobrar pela entrega (€)').fill('0');
    assert.match(await d.innerText(),/Total: 25.50/);
    await d.getByRole('button',{name:'Consultar tarifário da localidade'}).click();
    await d.getByText('Tarifa existente sugerida.',{exact:false}).waitFor();
    assert.equal(await d.getByLabel('Valor a cobrar pela entrega (€)').inputValue(),'3.00');
    await d.getByLabel('Distância total de ida e volta (km)').fill('10');
    await d.getByLabel('Tempo total de condução, ida e volta (min)').fill('15');
    await d.getByLabel('Encomendas na mesma deslocação').fill('1');
    await d.getByRole('button',{name:'Calcular custo e sugerir portes'}).click();
    assert.equal(await d.getByLabel('Custo estimado da deslocação (€) — opcional').inputValue(),'4.03');
    await d.getByLabel('Encomendas na mesma deslocação').fill('2');
    await d.getByRole('button',{name:'Calcular custo e sugerir portes'}).click();
    assert.equal(await d.getByLabel('Custo estimado da deslocação (€) — opcional').inputValue(),'2.35');
    await d.getByRole('checkbox').check();
    await d.getByLabel('Valor a cobrar pela entrega (€)').fill('4');
    assert.equal(await d.getByRole('checkbox').isChecked(),false);
    await d.getByLabel('Valor a cobrar pela entrega (€)').fill('3');
    await d.getByLabel('Custo estimado da deslocação (€) — opcional').fill('3.34');
    assert.match(await d.innerText(),/Total: 28.50/);
    await d.getByRole('checkbox').check();
    await submit.click();await d.getByRole('status').filter({hasText:'Resposta perdida simulada'}).waitFor();
    await submit.click();await d.getByRole('status').filter({hasText:'falta concluir a gravação local'}).waitFor();
    await submit.click();await d.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>[db.orders.length,saveCalls,opened,db.orders[0].items[0].fragrance]),[1,2,'AS-2026-9001','Baunilha']);
    assert.equal(calls,3);
    assert.doesNotMatch(await page.locator('#catalogOrderInboxV1').innerText(),/Cliente sintético/);
   }else{
    await page.getByRole('button',{name:/Confirmadas \(/}).click();
    await page.getByRole('button',{name:'Ver encomenda AS-2026-9001'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Rever e confirmar encomenda'}).count(),0);
   }
   await page.getByRole('button',{name:/Recusadas \/ arquivadas/}).click();
   assert.match(await page.locator('#catalogOrderInboxV1').innerText(),/Recusada sintética/);
   assert.equal(await page.locator('#catalogOrderInboxV1').getByRole('button',{name:'Rever e confirmar encomenda'}).count(),0);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PASS: formulário Chromium, separação, consentimento, resposta perdida, falha local, repetição e apresentação em três larguras');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
