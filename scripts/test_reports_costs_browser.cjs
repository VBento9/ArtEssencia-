const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{
 const context=await browser.newContext({viewport:{width:800,height:1100},serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());await page.goto('http://127.0.0.1:8765');await page.waitForFunction(()=>typeof applyReportPeriodV1927==='function');await page.waitForTimeout(400);
 await page.evaluate(()=>{document.getElementById('authGateV1880')?.remove();finishAppUnlockV19135(); // authenticated synthetic fixture; remote requests remain blocked
scheduleCloudPushV1860=()=>{};
 const order=(id,delivery,status='Entregue')=>({id,delivery,created:delivery,status,client:'Fixture',paid:100,items:[{name:'Fixture candle',qty:1,price:100,cost:20}]});
 db.orders=[order('LEAP','2024-02-29'),order('END','2024-12-31'),order('NEXT','2025-01-01'),order('OPEN','2024-02-15','Confirmada')];db.purchases=[{date:'2023-12-31',receivedDate:'2024-02-29',status:'received',item:'Fixture',total:12}];db.cash=[{date:'2024-02-29',type:'Entrada',source:'order_payment',value:30}];go('reports');window.reportBaseline=JSON.stringify({orders:db.orders,purchases:db.purchases,cash:db.cash});window.csvResults=[];downloadCSV=(name,headers,rows)=>csvResults.push({name,headers,rows});});
 await page.locator('#reportMonthV1927').fill('2024-02');await page.getByRole('button',{name:'Aplicar período',exact:true}).click();assert.equal(await page.evaluate(()=>reportPeriodData().d.total),100);assert.match(await page.locator('#reportPeriodAppliedV1927').innerText(),/2024-02/);
 await page.getByRole('button',{name:'Encomendas CSV',exact:true}).click();assert.deepEqual(await page.evaluate(()=>csvResults[0].rows.map(r=>r[0])),['LEAP','OPEN']);
 const mode=page.locator('#reportPeriodModeV1927'),applied=page.locator('#reportPeriodAppliedV1927');
 for(const viewport of [{width:390,height:844},{width:800,height:1280},{width:1280,height:800},{width:1440,height:900}]){
  await page.setViewportSize(viewport);
  await mode.selectOption('quarter');
  await page.locator('#reportQuarterV1938').selectOption('2');
  assert.match(await applied.innerText(),/2024-02.*por aplicar/);
  assert.equal(await page.evaluate(()=>reportPeriodData().pref),'2024-02');
  assert.equal(await page.locator('#reportMonthV1927').isVisible(),false);
  assert.equal(await page.locator('#reportYearV1927').isVisible(),true);
  assert.ok(await applied.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await mode.selectOption('month');
  assert.equal(await applied.innerText(),'Período aplicado: 2024-02');
 }
 await page.setViewportSize({width:800,height:1100});
 await page.locator('#reportPeriodModeV1927').selectOption('year');await page.locator('#reportYearV1927').fill('2024');await page.getByRole('button',{name:'Aplicar período',exact:true}).click();assert.equal(await page.evaluate(()=>reportPeriodData().d.total),200);
 assert.ok((await page.evaluate(()=>makeManagementPDF().text())).includes('01/01/2024 a 31/12/2024'));
 await page.locator('#reportPeriodModeV1927').selectOption('custom');await page.locator('#reportStartV1927').fill('2024-12-31');await page.locator('#reportEndV1927').fill('2025-01-01');await page.getByRole('button',{name:'Aplicar período',exact:true}).click();assert.equal(await page.evaluate(()=>reportPeriodData().d.total),200);
 const pdf=await page.evaluate(()=>makeManagementPDF().text());assert.ok(pdf.includes('31/12/2024 a 01/01/2025'));assert.ok(pdf.includes('NEXT'));assert.ok(!pdf.includes('LEAP'));
 // Capture the preview blob before the browser opens its internal PDF viewer.
 await page.evaluate(()=>{
   const original=window.open;
   window.open=(url,target)=>{
     window.open=original;
     if(target!=='_blank'||!url.startsWith('blob:'))throw Error('Invalid PDF preview');
     window.previewText=fetch(url).then(response=>response.text());
     return null;
   };
 });
 await page.locator('#reports button[onclick="previewManagementReport()"]').click();
 assert.equal(await page.evaluate(()=>window.previewText),pdf);
 const downloadPromise=page.waitForEvent('download');
 await page.locator('#reports button[onclick="exportManagementPDF()"]').click();
 const download=await downloadPromise;
 assert.equal(download.suggestedFilename(),'ArtEssencia_Relatorio_2024-12-31 a 2025-01-01.pdf');
 assert.equal(require('node:fs').readFileSync(await download.path(),'utf8'),pdf);
 await page.locator('#reportStartV1927').fill('2025-02-01');await page.getByRole('button',{name:'Aplicar período',exact:true}).click();assert.ok(await page.locator('#reportPeriodErrorV1927').isVisible());assert.equal(await page.evaluate(()=>reportPeriodData().pref),'2024-12-31 a 2025-01-01');
 await page.locator('#reportStartV1927').fill('2024-12-31');
 assert.equal(await page.locator('#reportPeriodErrorV1927').isVisible(),false);
 assert.equal(await applied.innerText(),'Período aplicado: 2024-12-31 a 2025-01-01');
 await page.evaluate(()=>{dashYear.value='2099';dashMonth.value='1';renderReports()});assert.equal(await page.evaluate(()=>reportPeriodData().d.total),200);assert.equal(await page.evaluate(()=>JSON.stringify({orders:db.orders,purchases:db.purchases,cash:db.cash})===reportBaseline),true);
 await page.evaluate(()=>go('funds'));
 const fundsYear=page.locator('#fundsYearV1929'),fundsMode=page.locator('#fundsPeriodV1929'),slot=page.locator('#fundsSlotV1929');
 await fundsYear.fill('2024');await fundsYear.press('Tab');
 await fundsYear.fill('1999');await fundsYear.press('Tab');
 assert.equal(await fundsYear.inputValue(),'2024');
 for(const [modeName,interval,width,height] of [['month','2',390,844],['quarter','1',800,1280],['semester','1',1280,800],['year',null,1440,900]]){
  await page.setViewportSize({width,height});await fundsMode.selectOption(modeName);
  if(interval)await slot.selectOption(interval);
  const label=await page.locator('#fundsAppliedV1929').innerText();
  const expected=await page.locator('#fundsTableBodyV1929').textContent();
  const popupPromise=page.waitForEvent('popup');
  await page.getByRole('button',{name:'Imprimir resumo'}).click();
  const popup=await popupPromise;
  assert.equal(await popup.locator('#period').innerText(),label);
  assert.equal(await popup.locator('#fundsTableBodyV1929').textContent(),expected);
  assert.equal(await popup.locator('#fundsAnnualBreakdownV1930 tbody tr').count(),modeName==='year'?12:0);
  const quality=await popup.locator('#quality').innerText();
  assert.equal(quality,await page.locator('#fundsQualityV1929').innerText());
  assert.doesNotMatch(quality,/\.\.|\(s\)/);
  assert.match(quality,/aguarda conciliação e fica fora do total distribuído/);
  if(modeName==='year'){
   const annual=popup.locator('#fundsAnnualBreakdownV1930');
   assert.match(await annual.locator('tbody tr').nth(1).innerText(),/230,00/);
   assert.match(await annual.locator('tbody tr').last().innerText(),/330,00/);
   assert.match(await annual.locator('p').first().innerText(),/movimentos por conciliar/);
  }
  await popup.evaluate(()=>{window.print=()=>{window.printRequested=true}});
  await popup.getByRole('button',{name:'Imprimir / Guardar PDF'}).click();
  assert.equal(await popup.evaluate(()=>window.printRequested),true);
  await popup.emulateMedia({media:'print'});
  assert.equal(await popup.locator('button').isVisible(),false);
  assert.ok((await popup.pdf({preferCSSPageSize:true})).length>1000);
  await popup.close();
  assert.equal(await page.locator('#fundsAppliedV1929').innerText(),label);
 }
 assert.equal(await page.evaluate(()=>JSON.stringify({orders:db.orders,purchases:db.purchases,cash:db.cash})===reportBaseline),true);
 await page.evaluate(()=>{db.stock=Array.from({length:37},(_,i)=>({name:'Matéria '+String(i).padStart(2,'0'),unit:'g',qty:100,unitCost:.1}));db.products=Array.from({length:37},(_,i)=>({code:'P'+String(i).padStart(3,'0'),name:'Produto '+String(i).padStart(2,'0'),category:'Teste',price:12,cost:2,manufactured:false}));db.packaging=Array.from({length:23},(_,i)=>({name:'Caixa '+i,capacity:2,cost:1}));go('costs');costIngredientQty.value='12.75';costManualReasonV146.value='Rascunho por guardar';window.costBaseline=JSON.stringify(db);});
 assert.equal(await page.locator('#costs [role="tabpanel"]:visible').count(),1);
 assert.equal(await page.locator('#costs #stock').count(),0);
 await page.getByRole('tab',{name:'Produtos',exact:true}).click();assert.equal(await page.locator('#costProductsBody tr').count(),10);assert.equal(await page.locator('#costPanelproducts th:visible').count(),5);
 await page.locator('#costNextproducts').click();assert.match(await page.locator('#costProductsBody tr').first().innerText(),/Produto 10/);
 await page.locator('#costSearchproducts').fill('P036');assert.equal(await page.locator('#costProductsBody tr').count(),1);assert.match(await page.locator('#costProductsBody').innerText(),/Produto 36/);
 await page.getByLabel('Ver composição do custo',{exact:true}).check();assert.equal(await page.locator('#costPanelproducts th:visible').count(),11);
 await page.getByRole('tab',{name:'Matérias-primas',exact:true}).click();await page.locator('#costSearchmaterials').fill('materia 36');assert.match(await page.locator('#costMaterialsBody').innerText(),/Matéria 36/);assert.equal(await page.locator('#costMaterialsBody tr').count(),1);
 await page.locator('#costSearchmaterials').fill('zzzz');assert.match(await page.locator('#costMaterialsBody').innerText(),/Sem resultados/);
 await page.getByRole('tab',{name:'Embalagens',exact:true}).click();await page.locator('#costSizepackaging').selectOption('20');assert.equal(await page.locator('#costPackagingBody tr').count(),20);await page.locator('#costNextpackaging').click();assert.equal(await page.locator('#costPackagingBody tr').count(),3);
 await page.getByRole('tab',{name:'Fichas técnicas',exact:true}).click();assert.equal(await page.locator('#costIngredientQty').inputValue(),'12.75');assert.equal(await page.locator('#costManualReasonV146').inputValue(),'Rascunho por guardar');assert.equal(await page.evaluate(()=>JSON.stringify(db)===costBaseline),true);
 await page.setViewportSize({width:390,height:844});await page.getByRole('tab',{name:'Produtos',exact:true}).click();assert.equal(await page.locator('#costs [role="tabpanel"]:visible').count(),1);assert.ok(await page.locator('#costSearchproducts').isVisible());assert.deepEqual(errors,[]);
 console.log('PASS Chromium: report month/year/range, PDF/CSV agreement, invalid dates, independent Dashboard; costs tabs/search/pagination/details and drafts preserved at tablet/mobile widths.');await context.close();
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
