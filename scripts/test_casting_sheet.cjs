// Serve the repository on 127.0.0.1:8765. No Cloud or printer access.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
(async()=>{
 const browser=await chromium.launch();
 try{
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  const origin='http://127.0.0.1:8765';
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>console.error(e.message));
  await page.goto(origin);
  await page.waitForFunction(()=>typeof saveProduct==='function');
  await page.evaluate(()=>{
   document.getElementById('authGateV1880')?.remove();
   finishAppUnlockV19135();
   scheduleCloudPushV1860=()=>{};
   db.products=[];db.productRecipes={};
   db.stock=['Raysin','Resina epóxi','Gesso'].map(name=>({name,qty:500,unit:'g',unitCost:0.01}));
   go('products');
   const openPrint=window.open.bind(window);
   window.open=(...args)=>{const w=openPrint(...args);w.print=()=>{w.printRequested=true};return w};
  });
  const ledger=()=>page.evaluate(()=>JSON.stringify([db.stock,db.stockMoves,db.cash]));
  const before=await ledger();
  async function print(code,size){
   await page.evaluate(code=>openProductTechnicalSheetV1936(code),code);
   const opened=context.waitForEvent('page');
   await page.locator('#ae-product-sheet button').filter({hasText:size}).click();
   const popup=await opened;
   await popup.waitForFunction(()=>window.printRequested);
   const pdf=await popup.pdf({preferCSSPageSize:true,printBackground:true});
   const content=execFileSync('pdftotext',['-','-'],{input:pdf,encoding:'utf8'}).replace(/\s+/g,' ');
   await popup.close();
   await page.locator('#ae-product-sheet button').filter({hasText:'Fechar'}).click();
   return content;
  }
  for(const wet of [true,false]){
   const code=wet?'TEST-W':'TEST-D';
   await page.evaluate(({wet,code})=>{
    resetProductEditorAfterSaveV1749();
    prodName.value='Amostra '+code;prodCode.value=code;
    prodCat.value='Resina e Jesmonite';syncProductionTypeFromCategoryV130();
    prodProductionTypeV130.value='resin';refreshProductTechSheetBridgeV1250();
    prodDraftRecipeMaterialV1805.value=wet?'Raysin':'Resina epóxi';
    prodDraftRecipeQtyV1805.value=140;addNewProductRecipeLineV1805();
    prodPublicWeightV1820.value='151 g';
    saveProduct();
   },{wet,code});
   assert.equal(await page.evaluate(code=>!!findProductByCodeV147(code),code),false);
   await page.selectOption('#prodMixInstructionsUses',wet?'yes':'no',{force:true});
   if(wet){
    for(const n of ['','0','-1']){
     assert.equal(await page.evaluate(n=>{prodMixInstructionsGrams.value=n;saveProduct();return db.products.length},n),0);
    }
   }
   const stored=await page.evaluate(({wet,code})=>{
    if(wet)prodMixInstructionsGrams.value=40;
    prodMixInstructionsNotes.value='Interno <teste> '+code;
    saveProduct();
    const saved=JSON.parse(localStorage.getItem(KEY));
    db.products=saved.products;db.productRecipes=saved.productRecipes;
    editProduct(code);
    const p=findProductByCodeV147(code);
    return [prodMixInstructionsUses.value,prodMixInstructionsGrams.value,prodMixInstructionsNotes.value,
     db.productRecipes[code],productCostBreakdownV110(p).materials,JSON.stringify(p.publicCharacteristics)];
   },{wet,code});
   assert.deepEqual(stored.slice(0,5),[wet?'yes':'no',wet?'40':'','Interno <teste> '+code,[{item:wet?'Raysin':'Resina epóxi',qty:140}],140*0.01]);
   assert.doesNotMatch(stored[5],/Interno|waterGrams/);
   for(const size of ['A4','A5']){
    const text=await print(code,size);
    assert.ok(text.includes('Interno <teste> '+code)&&text.includes('151 g'),text);
    if(wet)assert.match(text,/Raysin · 140 g Água por peça \(g\) · 40 g Total da mistura fresca · 180 g/);
    else {assert.match(text,/Não se aplica/);assert.doesNotMatch(text,/mistura fresca|Água por peça/)}
    console.log(code,size,'OK');
   }
  }
  assert.equal(await ledger(),before);
  // Capture the real public serializer's output without a network client.
  const rows=await page.evaluate(async()=>{
   const initial=cloudClient,rows=[];
   try{
    cloudClient={from:table=>({
      select(){return {data:[],eq(){return this}}},
      upsert(row){
       if(table==='store_products')rows.push(row);
       return {select:()=>({maybeSingle:()=>({data:{id:'fixture'}})})};
      }
    })};
    await syncStoreCatalogV1421({id:'test'},null,db.products.map(p=>({...p,shopVisible:true})));
    return rows;
   }finally{cloudClient=initial}
  });
  assert.equal(rows.length,2);
  assert.doesNotMatch(JSON.stringify(rows),/Interno|manufacturingInstructions|waterGrams|usesWater/);
  console.log('Public catalog payload OK');
  await page.evaluate(()=>{
   db.productRecipes['TEST-W'].push({item:'Gesso',qty:10});
  });
  assert.doesNotMatch(await print('TEST-W','A4'),/mistura fresca/);
  await page.evaluate(()=>{
   delete findProductByCodeV147('TEST-W').manufacturingInstructions;
   go('costs');costProduct.value='TEST-W';renderProductRecipeEditor();
   updateRecipeLineQtyV181('TEST-W','Raysin',150);
  });
  assert.equal(await page.evaluate(()=>db.productRecipes['TEST-W'][0].qty),140);
  assert.match(await print('TEST-W','A4'),/Por confirmar/);
  assert.equal(await page.evaluate(()=>{
   recipeMixUses.value='yes';toggleMixWater(recipeMix);recipeMixGrams.value=42;
   updateRecipeLineQtyV181('TEST-W','Raysin',150);
   return JSON.parse(localStorage.getItem(KEY)).products.find(p=>p.code==='TEST-W').manufacturingInstructions.waterGrams;
  }),42);
  console.log('Legacy, costs and multiple powders OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
