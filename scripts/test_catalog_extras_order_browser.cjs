'use strict';
// Ensaios de confirmação sem rede, clientes reais ou movimentos de stock.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync('catalog-contact-inbox-v1.js','utf8');
const read=name=>fs.readFileSync(name,'utf8');
const html=read('index.html');
function extract(name){
 const start=html.search(new RegExp('^(?:async )?function '+name+'\\(','m'));
 const end=html.slice(start+1).search(/^(?:async )?function \w+\(/m);
 assert.ok(start>=0&&end>0,name);
 return html.slice(start,start+end+1);
}
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const mode of ['standard','promo','quote','invalid']){
   const page=await browser.newPage({viewport:{width:mode==='standard'?800:360,height:825}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4000);
   await page.route('**/*',r=>r.abort());
   await page.setContent('<section id="orders" class="active"></section><section id="quotes"><div id="catalogDirectInboxV1"></div><p id="catalogDirectInboxStateV1"></p><span id="catalogDirectInboxCountV1"></span><button id="catalogDirectInboxRefreshV1">Atualizar</button></section>');
   await page.addStyleTag({content:read('backoffice-visual.css')});
   await page.evaluate(mode=>{
    const standard=mode==='standard',promo=mode==='promo',quote=mode==='quote';
    const extra={revision:1,standard:{name:'Embalagem habitual',description:''},
      items:standard?[]:[{id:'a',name:'Saco <kraft>',qty:2,price_cents:50,cost_cents:15,stock_ref:'Saco'},
        {id:'b',name:'Saco especial',qty:1,price_cents:150,cost_cents:51,stock_ref:'Saco'}],
      total_cents:standard?0:250,cost_cents:standard?0:81};
    const row={request_id:'ENS-1',user_id:'owner',customer_name:'Cliente fictício',phone:'',status:'new',event_date:'2099-12-10',products:['TEST – Vela'],
     personalization:{intent:'order',catalogExtrasV1:extra,requested_order:{version:2,items:[{version:1,product_ref:'TEST',quantity:2,price_mode:quote?'quote':'fixed',unit_price:quote?null:12.50}]}}};
    if(promo)row.personalization.catalogPromotion={code:'TEST',state:'reserved',subtotal:25,discount:5,total:20};
    window.cloudUser={id:'owner'};window.calls=[];
    window.cloudClient={auth:{getUser:async()=>({data:{user:cloudUser}})},
     from:()=>({select(){return this},eq(){return this},order(){return this},in(){return this},async limit(){return {data:[row]}},async range(){return {data:[row]}}}),
     rpc:async(name,args)=>{
      if(name==='artessencia_catalog_communication_history_v3')return {data:[]};
      window.calls.push({name,args});
      return {data:{order:{...args.p_order,client:row.customer_name,sourceCatalogRequestId:row.request_id,catalogExtrasV1:extra,
        discountTotal:promo?5:0,campaignPromo:promo?{code:'TEST'}:null,total:mode==='invalid'?25:25-(promo?5:0)+extra.total_cents/100}}};
     }};
    window.db={products:[{code:'TEST',name:'Vela'}],orders:[],settings:{},stock:[{name:'Saco',qty:12,unit:'un'}]};
    window.todayISO=()=> '2099-12-01';window.productArchivedV1803=()=>false;
    window.nextManualOrderId=async()=> 'AS-TEST';window.ensureLineDetailedCostSnapshotV1769=x=>x;
    window.ensureLineCostSnapshotV134=x=>({...x,cost:5});window.captureOrderTechnicalSnapshotV1757=()=>{};
    window.save=()=>true;window.ensureClientsFromOrders=()=>{};window.go=()=>{};window.showOrder=()=>{};window.toast=()=>{};
    window.euro=n=>n.toFixed(2)+' €';window.mbWayInstructionsForOrderV1800=()=>'';
   },mode);
   await page.addScriptTag({content:read('fragrance-ledger.js')});
   await page.addScriptTag({content:source});
   const card=page.locator('#catalogOrderInboxV1');
   await card.getByText('Embalagens e extras',{exact:true}).waitFor();
   const standard=mode==='standard',amount=standard?'25.00':mode==='promo'?'22.50':'27.50';
   assert.ok((await card.innerText()).includes(standard?'Embalagem habitual':'2 × Saco <kraft>'));
   assert.ok((await card.innerText()).includes(mode==='quote'?'A confirmar':standard?'Incluída':amount+' €'));
   await page.locator('#catalogNewOrderNoticeV1').getByRole('button',{name:'Rever encomenda',exact:true}).click();
   const dialog=page.locator('#catalogOrderReviewV1');
   if(mode==='quote'){
    assert.match(await dialog.innerText(),/Total: —/);
    await dialog.getByLabel('Preço unitário (€)').fill('12.50');
   }
   if(!standard)assert.match(await dialog.innerText(),/3 un. necessárias · 12 em stock/);
   assert.ok((await dialog.innerText()).includes(amount+' €'));
   assert.doesNotMatch(await dialog.innerText(),/RESERVADO|0\.81 €/);
   await dialog.getByLabel('Meio de pagamento acordado').selectOption('MB Way');
   await dialog.getByRole('checkbox').check();
   await dialog.getByRole('button',{name:'Confirmar encomenda',exact:true}).click();
   if(mode==='invalid')await dialog.getByText(/Embalagens ou total da encomenda por verificar/).waitFor();
   else await dialog.waitFor({state:'detached'});
   const info=await page.evaluate(()=>({calls,stock:db.stock[0].qty,count:db.orders.length}));
   assert.equal(info.calls.length,1);assert.equal(info.calls[0].name,'artessencia_confirm_catalog_extras_v1');
   assert.equal(info.calls[0].args.p_order.items.length,1);assert.equal(info.calls[0].args.p_order.catalogExtrasV1,undefined);
   assert.equal(info.stock,12);assert.equal(info.count,mode==='invalid'?0:1);
   if(mode!=='invalid'){
    const pdf=read('order-detail-compact-ui.js');
    await page.addScriptTag({content:['calcOrder','knownLineCostV20261202','directOrderLineInstructionsV19158','loadCanvasImage','createCatalogPrintCanvas','drawArtEssenciaHeader','wrapCanvasText','jpegBlobToPDF','jpegBlobsToPDF'].map(extract).join('\n')+'\n'+pdf.slice(pdf.indexOf('async function customerOrderPdf('),pdf.indexOf('function materialPreview('))});
    const result=await page.evaluate(async()=>{
     const drawn=[],original=CanvasRenderingContext2D.prototype.fillText;
     CanvasRenderingContext2D.prototype.fillText=function(s,...args){drawn.push(String(s));return original.call(this,s,...args)};
     const blob=await customerOrderPdf(db.orders[0]);
     return {drawn,header:new TextDecoder().decode((await blob.arrayBuffer()).slice(0,8))};
    });
    assert.equal(result.header,'%PDF-1.4');assert.ok(result.drawn.includes(amount+' €'));
    assert.ok(result.drawn.includes(standard?'Embalagem habitual':'Extra · Saco <kraft>'));
    assert.doesNotMatch(result.drawn.join(' '),/RESERVADO|0\.81 €/);
   }
   assert.deepEqual(errors,[]);await page.close();console.log('OK',mode);
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
