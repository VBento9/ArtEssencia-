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
   const row={request_id:request,user_id:owner,customer_name:'Cliente sintético',phone:'912345679',products:['TEST — Vela'],personalization:{intent:'order',product_ref:'TEST',requested_order:{version:1,quantity:2,colors:['Bege'],fragrance:'Baunilha',fragrance_id:'F1',price_mode:'fixed',unit_price:8.5}},status:'new',event_date:null,notes:'Duas velas de ensaio.'};
   const original={...row.personalization.requested_order,product_ref:'TEST'};
   row.personalization.catalogCapacityV1={configured:true,quote:false,estimatedDate:'2026-12-07'};
   row.event_date='2026-12-09';row.personalization.requested_delivery_date=row.event_date;
   row.personalization.requested_order={version:2,items:[original,{...original,quantity:1,fragrance:'Lavanda',fragrance_id:''},{version:1,product_ref:'QUOTE',quantity:1,colors:[],fragrance:'',price_mode:'quote',unit_price:null}]};
   row.products=['TEST — Vela','TEST — Vela','QUOTE — Base sob consulta'];
   const info={...row,request_id:'info',customer_name:'Informação sintética',personalization:{intent:'information'}};
   const refused={...row,request_id:'refused',customer_name:'Recusada sintética',status:'dismissed',event_date:null,personalization:{...row.personalization,requested_delivery_date:null}};
   await page.exposeFunction('testRead',()=>[canonical?{...row,status:'converted',personalization:{...row.personalization,linked_order_id:canonical.id}}:row,info,refused]);
   await page.exposeFunction('testRpc',(name,args)=>{
    assert.equal(name,'artessencia_confirm_catalog_order_v1');assert.equal(args.p_request,request);
    assert.equal(args.p_order.delivery,'2026-12-10');assert.equal(args.p_order.items[0].qty,2);assert.equal(args.p_order.items[0].price,8.5);assert.equal(args.p_order.items[0].color,'Bege');assert.equal(args.p_order.items[0].fragrance,'Baunilha');
    assert.equal(args.p_order.items.length,3);
    assert.equal(args.p_order.items[2].code,'QUOTE');assert.equal(args.p_order.items[2].qty,1);assert.equal(args.p_order.items[2].price,12.5);assert.equal(args.p_order.items[2].fragranceSelectionV1,undefined);
    assert.equal(args.p_order.items[1].fragrance,'Lavanda');assert.equal(args.p_order.items[1].qty,1);
    assert.deepEqual(args.p_order.items[0].fragranceSelectionV1,[{id:'F1',name:'Baunilha',qty:2,quantityPerUnit:15,unit:'ml'}]);
    assert.deepEqual(args.p_order.items[1].fragranceSelectionV1,[{id:'F2',name:'Lavanda',qty:1,quantityPerUnit:15,unit:'ml'}]);
    calls++;
    const reused=!!canonical;
    if(!canonical)canonical={...args.p_order,_rid:'rid-test',sourceCatalogRequestId:request,status:'Confirmada',paid:0,client:row.customer_name};
    if(calls===1)return {error:{message:'Resposta perdida simulada'}};
    return {data:{order:canonical,reused}};
   });
   await page.setContent('<section id="orders"><div class="orders-toolbar"></div></section><section id="quotes"><div id="catalogDirectInboxV1"></div><p id="catalogDirectInboxStateV1"></p><span id="catalogDirectInboxCountV1"></span><button id="catalogDirectInboxRefreshV1">Atualizar contactos</button></section>');
   await page.evaluate(({owner,width})=>{
    window.db={products:[{code:'TEST',name:'Vela',price:8.5},{code:'QUOTE',name:'Base sob consulta',price:0}],orders:[],stock:[{name:'Fragrância',qty:200,unit:'ml'}],productRecipes:{TEST:[{item:'Fragrância',qty:15}]},settings:{manualFragranceLibraryV1:[{id:'F1',name:'Baunilha',movements:[{type:'refill',delta:100000}]},{id:'F2',name:'Lavanda',movements:[{type:'refill',delta:100000}]}]}};
    window.cloudUser={id:owner};
    window.cloudClient={auth:{getUser:async()=>({data:{user:{id:owner}}})},from:()=>({select(){return this},eq(){return this},in(){return this},order(){return this},limit:async()=>({data:await testRead()}),range:async(start,end)=>({data:(await testRead()).filter(r=>r.personalization.intent==='order'&&['new','reviewing','converted'].includes(r.status)).slice(start,end+1)})}),rpc:testRpc};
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
   await page.addScriptTag({content:fs.readFileSync('fragrance-ledger.js','utf8')});
   await page.addStyleTag({content:fs.readFileSync('backoffice-visual.css','utf8')});
   await page.addScriptTag({content:source});
   await page.getByRole('button',{name:/Pendentes \(/}).waitFor();
   assert.doesNotMatch(await page.locator('#catalogOrderInboxV1').innerText(),/Recusada sintética/);
   assert.match(await page.locator('#catalogDirectInboxV1').innerText(),/Informação sintética/);
   assert.doesNotMatch(await page.locator('#catalogDirectInboxV1').innerText(),/Cliente sintético/);
   assert.doesNotMatch(await page.locator('#catalogDirectInboxV1').innerText(),/Data pretendida de entrega/);
   // Measure the real generated groups, without accessing any production service.
   const verifyActions=async group=>{
    const layout=await group.evaluate(el=>{
     const outer=el.getBoundingClientRect();
     const children=[...el.querySelectorAll(':scope > .btn')].filter(b=>b.getClientRects().length).map(b=>{const r=b.getBoundingClientRect();return {text:b.textContent,x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,main:b.classList.contains('ae-catalog-action-main'),danger:b.classList.contains('ae-catalog-action-danger')}});
     return {display:getComputedStyle(el).display,left:outer.left,right:outer.right,width:outer.width,children};
    });
    assert.equal(layout.display,'grid');
    assert.ok(layout.children.length>0);
    for(const b of layout.children){
     assert.ok(b.height>=43.9,JSON.stringify(b));
     assert.ok(b.x>=layout.left-1&&b.right<=layout.right+1,JSON.stringify(layout));
     if(b.main||b.danger)assert.ok(Math.abs(b.width-layout.width)<=1,JSON.stringify(layout));
    }
    for(let i=0;i<layout.children.length;i++)for(let j=i+1;j<layout.children.length;j++){
     const a=layout.children[i],b=layout.children[j];
     assert.ok(a.right<=b.x+1||b.right<=a.x+1||a.bottom<=b.y+1||b.bottom<=a.y+1,'Ações sobrepostas');
    }
   };
   await verifyActions(page.locator('#catalogDirectInboxV1 .ae-catalog-action-group').first());
   if(width===390){
    // The following two contexts deliberately reuse the converted canonical order.
    // Measure the pending card before confirmation, including the tablet and desktop widths.
    for(const actionWidth of [320,390,800,1280]){
     await page.setViewportSize({width:actionWidth,height:900});
     await verifyActions(page.locator('#catalogOrderInboxV1 .ae-catalog-action-group').first());
    }
    await page.setViewportSize({width,height:900});
    const notice=page.locator('#catalogNewOrderNoticeV1');await notice.waitFor();
    for(const surface of [notice,page.locator('#catalogOrderInboxV1')]){
     assert.match(await surface.innerText(),/Data pretendida de entrega:\s*09\/12\/2026/);
     assert.match(await surface.innerText(),/Conclusão estimada:\s*07\/12\/2026/);
    }
    await notice.getByRole('button',{name:'Rever encomenda',exact:true}).click();
    const d=page.locator('#catalogOrderReviewV1');
    await verifyActions(d.locator('.ae-catalog-action-group'));
    assert.equal(await d.getAttribute('aria-labelledby'),'catalogOrderReviewTitleV1');

    for(const [label,value] of [['Quantidade confirmada','2'],['Preço unitário (€)','8.5'],['Cor(es) acordada(s)','Bege'],['Fragrância acordada','Baunilha']]){
     const input=d.getByLabel(label).first();assert.equal(await input.inputValue(),value);assert.equal(await input.getAttribute('readonly'),'');
    }
    assert.equal(await d.getByLabel('Fragrância acordada').nth(1).inputValue(),'Lavanda');
    assert.equal(await d.getByLabel('Referência da Biblioteca de Fragrâncias').first().inputValue(),'F1');
    assert.equal(await d.getByLabel('Referência da Biblioteca de Fragrâncias').first().isDisabled(),true,'Referência enviada deve ficar bloqueada');
    const legacy=d.getByLabel('Referência da Biblioteca de Fragrâncias').nth(1);
    assert.equal(await legacy.inputValue(),'','Pedido antigo exige seleção explícita');
    assert.equal(await legacy.isDisabled(),false);
    await legacy.selectOption('F2');
    assert.equal(await legacy.inputValue(),'F2');
    assert.equal(await d.getByLabel('Data de entrega acordada').inputValue(),'2026-12-09','Sugestão inicial do cliente');
    await d.getByLabel('Data de entrega acordada').fill('2026-12-10');
    assert.match(await d.innerText(),/Data pretendida de entrega:\s*09\/12\/2026/);
    await d.getByLabel('Meio de pagamento acordado').selectOption('MB Way');
    const submit=d.getByRole('button',{name:'Confirmar encomenda',exact:true});
    await submit.click();assert.equal(calls,0);
    await d.getByRole('checkbox').check();
    const pendingPrice=d.getByLabel('Preço unitário (€)').nth(2);
    assert.equal(await pendingPrice.inputValue(),'');assert.equal(await pendingPrice.getAttribute('readonly'),null);
    await submit.click();assert.equal(calls,0,'Preço sob consulta não pode ser confirmado sem valor');
    await pendingPrice.fill('12.50');
    assert.match(await d.innerText(),/Total: 38\.00 €/);
    await submit.click();await d.getByRole('status').filter({hasText:'Resposta perdida simulada'}).waitFor();
    await submit.click();await d.getByRole('status').filter({hasText:'falta concluir a gravação local'}).waitFor();
    await submit.click();await d.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(()=>[db.orders.length,saveCalls,opened,db.orders[0].items[0].fragrance]),[1,2,'AS-2026-9001','Baunilha']);
    assert.equal(calls,3);
    // Exercise the real PDF generator in Chromium with the order just confirmed.
    const html=fs.readFileSync('index.html','utf8');
    const pdfSource=fs.readFileSync('order-detail-compact-ui.js','utf8');
    const extract=name=>{
     const start=html.search(new RegExp('^(?:async )?function '+name+'\\(','m'));
     assert.ok(start>=0,name);
     const next=html.slice(start+1).search(/^(?:async )?function \w+\(/m);
     assert.ok(next>=0,name);
     return html.slice(start,start+next+1);
    };
    // A ficha e os cartões passaram a partilhar o resumo criado em index.html.
    await page.addScriptTag({content:['escapeHtml','orderPaymentPositionV19164','orderDeliveryStateV2','orderOverviewV1','orderDatesV1','orderDatesBlockV1','orderSummaryHtmlV1'].map(extract).join('\n')});
    await page.evaluate(()=>{
     window.isOrderProduced=()=>false;
     const panel=document.createElement('div');panel.id='orderDetail';panel.dataset.orderId=db.orders[0].id;
     window.calcOrder=()=>({total:38,qty:4});
     panel.innerHTML=orderSummaryHtmlV1(db.orders[0],calcOrder(db.orders[0]),true);
     const day=document.createElement('input');day.id='detailDelivery';day.value=db.orders[0].delivery;panel.append(day);document.body.append(panel);
    });
    await page.addScriptTag({content:pdfSource});
    const summary=page.locator('#orderDetail .ae-order-detail-customer');
    assert.match(await summary.innerText(),/Pedida pelo cliente: 09\/12\/2026/);
    assert.match(await summary.innerText(),/Combinada: 10\/12\/2026/);
    const start=pdfSource.indexOf('async function customerOrderPdf('),end=pdfSource.indexOf('function materialPreview(');
    assert.ok(start>=0&&end>start);
    await page.addScriptTag({content:['directOrderLineInstructionsV19158','loadCanvasImage','createCatalogPrintCanvas','drawArtEssenciaHeader','wrapCanvasText','jpegBlobToPDF','jpegBlobsToPDF'].map(extract).join('\n')+'\n'+pdfSource.slice(start,end)});
    const rendered=await page.evaluate(async()=>{
     window.calcOrder=()=>({total:38});
     window.onlineRequestedPaymentLabel=()=> 'MB Way';
     window.mbWayInstructionsForOrderV1800=()=> '';
     const original=CanvasRenderingContext2D.prototype.fillText,drawn=[];
     CanvasRenderingContext2D.prototype.fillText=function(value,...args){drawn.push(String(value));return original.call(this,value,...args)};
     try{
      const blob=await customerOrderPdf(db.orders[0]);
      const bytes=await blob.arrayBuffer(),header=new TextDecoder().decode(bytes.slice(0,8));
      return {drawn,type:blob.type,size:blob.size,header};
     }finally{CanvasRenderingContext2D.prototype.fillText=original}
    });
    assert.equal(rendered.type,'application/pdf');
    assert.equal(rendered.header,'%PDF-1.4');
    assert.ok(rendered.size>1000);
    for(const text of ['Cor: Bege','Fragrância: Baunilha','Fragrância: Lavanda'])assert.ok(rendered.drawn.includes(text),text);
    assert.ok(!rendered.drawn.some(text=>/^(?:Cores?|Fragrância): (?:por|a) definir/i.test(text)));

    assert.deepEqual(await page.evaluate(()=>db.settings.manualFragranceLibraryV1.map(r=>r.movements.length)),[1,1],'Confirmar encomenda não pode consumir fragrâncias');
    assert.doesNotMatch(await page.locator('#catalogOrderInboxV1').innerText(),/Cliente sintético/);
   }else{
    await page.getByRole('button',{name:/Confirmadas \(/}).click();
    await page.getByRole('button',{name:'Ver encomenda AS-2026-9001'}).waitFor();
    assert.match(await page.locator('#catalogOrderInboxV1').innerText(),/Data pretendida de entrega:\s*09\/12\/2026/);
    await verifyActions(page.locator('#catalogOrderInboxV1 .ae-catalog-action-group').first());
    assert.equal(await page.getByRole('button',{name:'Rever e confirmar encomenda'}).count(),0);
   }
   await page.getByRole('button',{name:/Recusadas \/ arquivadas/}).click();
   assert.match(await page.locator('#catalogOrderInboxV1').innerText(),/Recusada sintética/);
   assert.match(await page.locator('#catalogOrderInboxV1').innerText(),/Data pretendida de entrega:\s*Não registada/);
   await verifyActions(page.locator('#catalogOrderInboxV1 .ae-catalog-action-group').first());
   assert.equal(await page.locator('#catalogOrderInboxV1').getByRole('button',{name:'Rever e confirmar encomenda'}).count(),0);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log('PASS: formulário Chromium, separação, consentimento, resposta perdida, falha local, repetição e apresentação em três larguras');
  await require('./test_catalog_notification_browser.cjs')(browser);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
