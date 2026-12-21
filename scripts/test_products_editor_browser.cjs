// Real editor, isolated local fixture. External services are never contacted.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1100,800,390]){
 const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'}),page=await context.newPage();
 await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:8765');await page.waitForFunction(()=>typeof saveProduct==='function');await page.waitForTimeout(400);
 await page.evaluate(()=>{document.getElementById('authGateV1880')?.remove();finishAppUnlockV19135();scheduleCloudPushV1860=()=>{};db.products=[];go('products');window.originalFile=document.getElementById('prodShopImageFile');window.beforeProducts=JSON.stringify(db.products)});
 await page.locator('#aeProductsCompact button').nth(1).click();
 const tab=key=>page.locator('[data-product-panel-btn="'+key+'"]');
 assert.deepEqual(await page.locator('.product-editor-nav-v1762 button').evaluateAll(es=>es.map(e=>e.dataset.productPanelBtn)),['identity','photos','production','pricing','public']);
 await tab('identity').click();await page.locator('#prodName').fill('Fixture editor');await page.locator('#prodCode').fill('FIX-EDITOR');
 await tab('photos').click();await page.locator('#prodShopImageFile').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgAAAAABJRU5ErkJggg==','base64')});
 await page.waitForFunction(()=>document.getElementById('prodShopImagePreview').src.startsWith('data:image/png'));
 await tab('production').click();await page.locator('#prodProductionNotesV130').fill('Rascunho técnico');assert.equal(await page.locator('#prodTechSheetBridge').evaluate(e=>e.closest('[data-product-panel]').dataset.productPanel),'production');
 await tab('pricing').click();await page.locator('#prodPriceQuickV1762').fill('12.5');
 await tab('public').click();await page.locator('#prodShopDescription').fill('Descrição fixture');assert.ok(await page.locator('#productPublicStatusV1850').isVisible());
 await page.locator('#aeProductsCompact button').first().click();await page.locator('#aeProductsCompact button').nth(1).click();await tab('photos').click();
 assert.equal(await page.evaluate(()=>originalFile===document.getElementById('prodShopImageFile')),true);assert.equal(await page.locator('#prodShopImageFile').evaluate(e=>e.files[0].name),'fixture.png');
 assert.equal(await page.locator('#prodName').inputValue(),'Fixture editor');assert.equal(await page.locator('#prodProductionNotesV130').inputValue(),'Rascunho técnico');assert.equal(await page.evaluate(()=>JSON.stringify(db.products)===beforeProducts),true);
 await tab('photos').focus();await page.keyboard.press('ArrowRight');assert.equal(await tab('production').getAttribute('aria-selected'),'true');
 const navigation=page.locator('.product-editor-nav-v1762');
 const bounds=await navigation.boundingBox();assert(bounds.x>=-1&&bounds.x+bounds.width<=width+1,'Tab bar remains inside viewport');
 if(await navigation.evaluate(e=>e.scrollWidth>e.clientWidth+2))assert.equal(await navigation.evaluate(e=>getComputedStyle(e).overflowX),'auto','Intentional horizontal tab scrolling');
 // Every current tab must remain reachable and visible after scrolling, without losing drafts.
 for(const key of ['identity','photos','production','pricing','public']){
  await tab(key).scrollIntoViewIfNeeded();await tab(key).click();
  assert.equal(await tab(key).getAttribute('aria-selected'),'true');
  const rect=await tab(key).boundingBox(),bar=await navigation.boundingBox();
  assert(rect.x>=bar.x-2&&rect.x+rect.width<=bar.x+bar.width+2,'Selected tab is fully visible: '+key);
 }
 assert.equal(await page.locator('#prodName').inputValue(),'Fixture editor');
 assert.equal(await page.locator('#prodProductionNotesV130').inputValue(),'Rascunho técnico');
 // Existing save handler with no pending upload. Stored URL is a local fixture reference.
 await page.locator('#prodShopImageFile').setInputFiles([]);await page.evaluate(()=>{document.getElementById('prodShopImageUrl').value='https://fixture.invalid/saved.png';saveProduct()});
 await page.waitForFunction(()=>db.products.some(p=>p.code==='FIX-EDITOR'));
 const saved=await page.evaluate(()=>db.products.find(p=>p.code==='FIX-EDITOR'));assert.equal(saved.price,12.5);assert.equal(saved.shopImageUrl,'https://fixture.invalid/saved.png');assert.equal(saved.productionNotes,'Rascunho técnico');
 await page.evaluate(()=>editProduct('FIX-EDITOR'));assert.equal(await page.locator('#prodShopImageUrl').inputValue(),'https://fixture.invalid/saved.png');

 // Financial regression: synthetic product and settings, no external traffic.
 await page.evaluate(()=>{
  const p=findProductByCodeV147('FIX-EDITOR');
  Object.assign(p,{manufactured:true,laborMinutes:15,marginPct:45,profitPct:45,otherCost:.4,availabilityType:'regular',editionExclusive:false});
  db.stock=[{name:'Fixture wax',unit:'g',qty:100,unitCost:1}];
  db.productRecipes={'FIX-EDITOR':[{item:'Fixture wax',qty:2}]};
  Object.assign(db.settings,{pricingLaborMode:'hourly',pricingHourlyRate:6,pricingFixedCosts:[{name:'Fixture',value:60}],pricingProductiveHoursMonthly:60,pricingElectricityHourlyV1802:.12,pricingGlobalWastePctV1802:2,pricingSeasonalLaborPctV1802:10,pricingDefaultMarginPct:40,priceRoundStep:.1});
  save('products');editProduct('FIX-EDITOR');
 });
 const checkCosts=async(cost,price)=>{
  await page.waitForFunction(([c,p])=>{
   const value=id=>document.getElementById(id)?.textContent;
   return value('prodTechSheetCost')===euro(c)&&value('pricingQuickCostV1762')===euro(c)&&value('prodTechSheetRecommended')===euro(p)&&value('pricingQuickRecV1762')===euro(p);
  },[cost,price]);
 };
 await checkCosts(4.22,7.70);
 await tab('pricing').click();
 await page.locator('#prodLaborMinutesQuickV1762').fill('7');
 await checkCosts(3.27,6.00);
 assert.equal(await page.locator('#prodPriceQuickV1762').inputValue(),'12.5');
 assert.equal(await page.evaluate(()=>findProductByCodeV147('FIX-EDITOR').laborMinutes),15);
 await tab('production').click();await checkCosts(3.27,6.00);
 await tab('pricing').click();await page.locator('#prodMarginQuickV1762').fill('35');
 await checkCosts(3.27,5.10);
 await page.evaluate(()=>{const e=document.getElementById('prodAvailability');e.value='edition';e.dispatchEvent(new Event('change',{bubbles:true}))});
 await checkCosts(3.34,5.20);
 await page.evaluate(()=>cancelProductEditV145());
 await page.evaluate(()=>editProduct('FIX-EDITOR'));await checkCosts(4.22,7.70);
 await tab('pricing').click();await page.locator('#prodLaborMinutesQuickV1762').fill('7');
 await checkCosts(3.27,6.00);
 await page.evaluate(()=>saveProduct());
 await page.waitForFunction(()=>findProductByCodeV147('FIX-EDITOR').laborMinutes===7);
 assert.deepEqual(await page.evaluate(()=>{const p=JSON.parse(localStorage.getItem(KEY)).products.find(x=>x.code==='FIX-EDITOR');return [p.laborMinutes,p.price,p.marginPct]}),[7,12.5,45]);
 await page.reload({waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>typeof editProduct==='function'&&typeof finishAppUnlockV19135==='function');
 await page.waitForTimeout(400);
 await page.evaluate(()=>{document.getElementById('authGateV1880')?.remove();finishAppUnlockV19135();scheduleCloudPushV1860=()=>{};go('products');editProduct('FIX-EDITOR')});
 await checkCosts(3.27,6.00);
 assert.equal(await page.locator('#prodPrice').inputValue(),'12.5');
 await context.close();
 }
 console.log('PASS: five accessible panels at desktop/tablet/mobile sizes, original photo picker and preview, retained drafts/files, keyboard navigation, unchanged save/edit handlers, photo association, live cost/PVP parity, seasonal cost, cancel and reload persistence.');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
