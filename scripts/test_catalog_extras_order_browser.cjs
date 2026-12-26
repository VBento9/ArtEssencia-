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
  for(const mode of ['ready','readyLost','standard','promo','quote','invalid','insufficient','reference','badMode','differentMode','review','joint','individual','bagMismatch']){
   const page=await browser.newPage({viewport:{width:mode==='standard'?800:360,height:825}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(4000);
   await page.route('**/*',r=>r.abort());
   await page.setContent('<section id="orders" class="active"></section><section id="quotes"><div id="catalogDirectInboxV1"></div><p id="catalogDirectInboxStateV1"></p><span id="catalogDirectInboxCountV1"></span><button id="catalogDirectInboxRefreshV1">Atualizar</button></section>');
   await page.addStyleTag({content:read('backoffice-visual.css')});
   await page.evaluate(mode=>{
    const standard=mode==='standard'||mode==='review'||mode.startsWith('ready'),promo=mode==='promo',quote=mode==='quote';
    const extra={revision:1,standard:{name:'Embalagem habitual',description:''},
      items:standard?[]:[{id:'a',name:'Saco <kraft>',qty:2,price_cents:50,cost_cents:15,stock_ref:'Saco'},
        {id:'b',name:'Saco especial',qty:1,price_cents:150,cost_cents:51,stock_ref:'Saco'}],
      total_cents:standard?0:250,cost_cents:standard?0:81};
    if(mode==='review')extra.bag_choice={mode:'review'};
    if(['individual','bagMismatch','joint'].includes(mode)){
     extra.bag_choice={mode:mode==='joint'?'joint':'individual',style:'Kraft natural'};
     extra.items[mode==='joint'?1:0].bag_size=mode==='joint'?'M':'S';
    }
    if(quote)extra.items[1].stock_ref='';
    if(promo||mode==='differentMode')extra.items[0].replaces_box=true;
    if(mode==='badMode')extra.items[0].replaces_box='false';
    const row={request_id:'ENS-1',user_id:'owner',customer_name:'Cliente fictício',phone:'',status:'new',event_date:'2099-12-10',products:['TEST – Vela'],
     personalization:{intent:'order',catalogExtrasV1:extra,requested_order:{version:2,items:[{version:1,product_ref:'TEST',quantity:2,price_mode:quote?'quote':'fixed',unit_price:quote?null:12.50}]}}};
    if(mode.startsWith('ready'))Object.assign(row.personalization.requested_order.items[0],
     {fulfillment:'ready',colors:[],fragrance:'Lavanda',fragrance_id:'lav'});
    if(promo)row.personalization.catalogPromotion={code:'TEST',state:'reserved',subtotal:25,discount:5,total:20};
    window.cloudUser={id:'owner'};window.calls=[];
    window.cloudClient={auth:{getUser:async()=>({data:{user:cloudUser}})},
     from:()=>({select(){return this},eq(){return this},order(){return this},in(){return this},async limit(){return {data:[row]}},async range(){return {data:[row]}}}),
     rpc:async(name,args)=>{
      if(name==='artessencia_catalog_communication_history_v3')return {data:[]};
      window.calls.push({name,args});
      if(mode==='readyLost')return {error:{message:'READY_STOCK_UNAVAILABLE'}};
      if(mode==='insufficient')return {error:{code:'P0001',message:'EXTRAS_STOCK_INSUFFICIENT'}};
      if(mode==='reference')return {error:{code:'P0001',message:'EXTRAS_STOCK_REFERENCE'}};
      const actual=structuredClone(extra);
      if(mode==='bagMismatch')actual.items[0].bag_size='L';
      if(mode==='differentMode')actual.items[0].replaces_box=false;
      return {data:{order:{...args.p_order,client:row.customer_name,sourceCatalogRequestId:row.request_id,catalogExtrasV1:actual,
        discountTotal:promo?5:0,campaignPromo:promo?{code:'TEST'}:null,total:mode==='invalid'?25:25-(promo?5:0)+extra.total_cents/100}}};
     }};
    window.db={products:[{code:'TEST',name:'Vela'}],orders:[],settings:{},stock:[{name:'Saco',qty:12,unit:'un'}]};
    if(mode.startsWith('ready')){
     db.productRecipes={TEST:[{item:'Fragrância',qty:5,unit:'ml'}]};
     db.settings.manualFragranceLibraryV1=[{id:'lav',name:'Lavanda',movements:[]}];
    }
    if(mode==='reference')db.stock.push({name:'Saco',qty:2,unit:'cm'});
    // O pedido com promoção deve poder ser confirmado pela Cloud mesmo com saldo local desatualizado.
    window.catalogReservedBagsV1=()=>({Saco:promo||mode==='insufficient'?11:2});
    window.todayISO=()=> '2099-12-01';window.productArchivedV1803=()=>false;
    window.nextManualOrderId=async()=> 'AS-TEST';window.ensureLineDetailedCostSnapshotV1769=x=>x;
    window.ensureLineCostSnapshotV134=x=>({...x,cost:5});window.captureOrderTechnicalSnapshotV1757=()=>{};
    window.save=()=>true;window.ensureClientsFromOrders=()=>{};window.go=()=>{};window.showOrder=()=>{};window.toast=()=>{};
    window.euro=n=>n.toFixed(2)+' €';window.mbWayInstructionsForOrderV1800=()=>'';
   },mode);
   await page.addScriptTag({content:read('fragrance-ledger.js')});
   await page.addScriptTag({content:source});
   const card=page.locator('#catalogOrderInboxV1');
   if(mode==='badMode'){
    await card.getByText(/Embalagens e extras por verificar/).waitFor();
    await page.locator('#catalogNewOrderNoticeV1').getByRole('button',{name:'Rever encomenda',exact:true}).click();
    assert.equal(await page.locator('#catalogOrderReviewV1').count(),0);
    assert.equal(await page.evaluate(()=>calls.length),0);
    assert.deepEqual(errors,[]);await page.close();console.log('OK',mode);continue;
   }
   await card.getByText('Embalagens e extras',{exact:true}).waitFor();
   const standard=mode==='standard'||mode==='review'||mode.startsWith('ready'),amount=standard?'25.00':mode==='promo'?'22.50':'27.50';
   assert.ok((await card.innerText()).includes(standard?'Embalagem habitual':'2 × Saco <kraft>'));
   assert.ok((await card.innerText()).includes(mode==='quote'?'A confirmar':standard?'Incluída':amount+' €'));
   await page.locator('#catalogNewOrderNoticeV1').getByRole('button',{name:'Rever encomenda',exact:true}).click();
   const dialog=page.locator('#catalogOrderReviewV1');
   if(mode==='quote'){
    assert.match(await dialog.innerText(),/Total: —/);
    await dialog.getByLabel('Preço unitário (€)').fill('12.50');
   }
   const detail=await dialog.innerText();
   if(mode==='review')assert.match(detail,/Nenhum saco cobrado ou reservado/);
   if(mode==='individual')assert.match(detail,/Sacos individuais[\s\S]*tamanho S/);
   if(mode==='joint')assert.match(detail,/Saco conjunto[\s\S]*tamanho M/);
   if(!standard)assert.match(detail,/reserva as unidades.*concluir a produção/);
   if(mode==='quote'){
    assert.match(detail,/2 un. necessárias · 12 em stock · 10 livres · 2 reservadas/);
    assert.match(detail,/Sem ligação ao stock · sem desconto automático/);
   }else if(mode==='promo'||mode==='insufficient'){
    assert.match(detail,/3 un. necessárias · 12 em stock · 1 livre · 11 reservadas · quantidade insuficiente/);
    if(mode==='promo')assert.match(detail,/Substitui a embalagem da encomenda/);
   }else if(mode==='reference')assert.match(detail,/confirma a referência em Stock/);
   else if(!standard)assert.match(detail,/3 un. necessárias · 12 em stock · 10 livres · 2 reservadas/);
   assert.ok((await dialog.innerText()).includes(amount+' €'));
   assert.doesNotMatch(await dialog.innerText(),/RESERVADO|0\.81 €/);
   await dialog.getByLabel('Meio de pagamento acordado').selectOption('MB Way');
   await dialog.getByRole('checkbox').check();
   await dialog.getByRole('button',{name:'Confirmar encomenda',exact:true}).click();
   const rejected=['readyLost','invalid','differentMode','bagMismatch','reference','insufficient'].includes(mode);
   if(mode==='readyLost')await dialog.getByText(/peça pronta.*continua pendente/).waitFor();
   else if(mode==='insufficient')await dialog.getByText(/Stock insuficiente para reservar.*continua pendente/).waitFor();
   else if(mode==='reference')await dialog.getByText(/ligação de uma embalagem ou extra ao stock é inválida.*continua pendente/).waitFor();
   else if(rejected)await dialog.getByText(/Embalagens ou total da encomenda por verificar/).waitFor();
   else await dialog.waitFor({state:'detached'});
   if(rejected){
    assert.doesNotMatch(await dialog.innerText(),/EXTRAS_STOCK_/);
    assert.ok(await dialog.getByRole('button',{name:'Confirmar encomenda',exact:true}).isEnabled());
   }
   const info=await page.evaluate(()=>({calls,stock:db.stock[0].qty,count:db.orders.length}));
   assert.equal(info.calls.length,1);assert.equal(info.calls[0].name,'artessencia_confirm_catalog_extras_v1');
   assert.equal(info.calls[0].args.p_order.items.length,1);assert.equal(info.calls[0].args.p_order.catalogExtrasV1,undefined);
   if(mode.startsWith('ready')){
    assert.match(detail,/Peça pronta/);
    const line=info.calls[0].args.p_order.items[0];
    assert.equal(line.fulfillment,'ready');
    assert.equal(line.fragranceLibraryPolicyV1,'already_accounted');
    assert.deepEqual(line.fragranceSelectionV1,[{id:'lav',name:'Lavanda',qty:2}]);
   }
   assert.equal(info.stock,12);assert.equal(info.count,rejected?0:1);
   if(!rejected){
    const pdf=read('order-detail-compact-ui.js');
    await page.addScriptTag({content:['catalogBagChoiceTextV1','catalogPromoLineLockV1','calcOrder','catalogReplacesBoxV1','knownLineCostV20261202','directOrderLineInstructionsV19158','loadCanvasImage','createCatalogPrintCanvas','drawArtEssenciaHeader','wrapCanvasText','jpegBlobToPDF','jpegBlobsToPDF'].map(extract).join('\n')+'\n'+pdf.slice(pdf.indexOf('async function customerOrderPdf('),pdf.indexOf('function materialPreview('))});
    const result=await page.evaluate(async()=>{
     const drawn=[],original=CanvasRenderingContext2D.prototype.fillText;
     CanvasRenderingContext2D.prototype.fillText=function(s,...args){drawn.push(String(s));return original.call(this,s,...args)};
     const blob=await customerOrderPdf(db.orders[0]);
     return {drawn,locked:!!catalogPromoLineLockV1(db.orders[0]),header:new TextDecoder().decode((await blob.arrayBuffer()).slice(0,8))};
    });
    assert.equal(result.header,'%PDF-1.4');assert.ok(result.drawn.includes(amount+' €'));
    assert.ok(result.drawn.includes(standard?'Embalagem habitual':'Extra · Saco <kraft>'));
    assert.equal(result.locked,['joint','individual','promo','ready'].includes(mode));
    if(mode==='review')assert.match(result.drawn.join(' '),/Sem cobrança de saco/);
    if(mode==='individual')assert.match(result.drawn.join(' '),/Sacos individuais · Kraft natural.*Tamanho S/);
    if(mode==='joint')assert.match(result.drawn.join(' '),/Saco conjunto · Kraft natural.*Tamanho M/);
    assert.doesNotMatch(result.drawn.join(' '),/RESERVADO|0\.81 €/);
   }
   assert.deepEqual(errors,[]);await page.close();console.log('OK',mode);
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
