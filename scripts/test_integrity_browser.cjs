const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:800,height:1100}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await context.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());
  await page.goto('http://127.0.0.1:8765');await page.waitForFunction(()=>typeof consumeProduction==='function');await page.locator('#authGateV1880').waitFor({state:'visible'});
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>{
   document.getElementById('authGateV1880')?.remove();if(!finishAppUnlockV19135())throw Error('O ensaio local não conseguiu abrir o painel.'); // authenticated synthetic fixture; remote requests remain blocked
 // fixture only: all remote requests are blocked
   scheduleCloudPushV1860=()=>{};ensureCloudSession=async()=>({id:'fixture-owner'});cloudUser={id:'fixture-owner'};cloudStartupDone=true;cloudHydrating=false;cloudBusy=false;cloudPushRunning=false;
   cloudMeta=()=>({});relOrderPendingSet=()=>new Set();relDetectChangedOrders=()=>{};localStorage.removeItem(REL_DIRTY);
   db.stock=[{name:'Fixture wax',qty:100,unit:'g',unitCost:.01}];db.products=[{code:'FIXTURE',_rid:'fixture-product',name:'Fixture',manufactured:true,price:10,cost:1}];
   db.orders=[{id:'FIXTURE-ORDER',_rid:'fixture-order',status:'Em produção',delivery:'2026-10-25',items:[{code:'FIXTURE',name:'Fixture',qty:1}],box:'',boxes:0}];db.productionRuns=[];db.stockMoves=[];db.productRecipes={FIXTURE:[{item:'Fixture wax',qty:20}]};
   prodDate.value='2026-10-25';fetchCloudRowAuthoritative=async()=>({user_id:'fixture-owner',revision:7,data:operationalCloudSnapshotV139()});
   relFetchAll=async table=>table===REL_TABLES.orders?db.orders.map(o=>({id:o._rid,data:relClone(o)})):db.products.map(p=>({id:p._rid,data:relClone(p)}));
   window.rpcCalls=[];window.failRPC=true;
   cloudClient={rpc:async(name,args)=>{rpcCalls.push({name,args:relClone(args)});if(failRPC)throw new Error('Simulated lost connection');const data=operationalCloudSnapshotV139();data.stock[0].qty=80;data.productionRuns.push(args.p_run);data.stockMoves.push({item:'Fixture wax',type:'production',qty:20,productionRunId:args.p_run.id});return {data:{state:{user_id:'fixture-owner',revision:8,data},orders:[{id:'fixture-order',status:'Pronta',data:{...db.orders[0],status:'Pronta'}}]}}}};
   go('production');
  });
  await page.locator('#production button[onclick="consumeProduction()"]').click();
  const confirmation=page.getByRole('dialog',{name:'Confirmar produção realizada'});
  assert.equal(await confirmation.locator('[data-delivery]').innerText(),'25/10/2026');
  await confirmation.getByLabel('Data real de produção').fill('2026-10-24');
  assert.equal(await page.evaluate(()=>rpcCalls.length),0);
  await confirmation.getByRole('button',{name:'Confirmar produção',exact:true}).click();
  await page.waitForFunction(()=>rpcCalls.length>0);
  const dates=await page.evaluate(()=>{
   const run=rpcCalls[0].args.p_run;
   return [run.date,run.actualProductionDateV1,run.deliveryDateV1,db.orders[0].delivery];
  });
  assert.deepEqual(dates,['2026-10-24','2026-10-24','2026-10-25','2026-10-25']);
  assert.equal(await page.evaluate(()=>rpcCalls.length),1);
  assert.deepEqual(await page.evaluate(()=>[db.stock[0].qty,db.orders[0].status]),[100,'Em produção']);
  await page.locator('#productionTransactionV1926 button').waitFor();
  await page.evaluate(()=>failRPC=false);await page.locator('#productionTransactionV1926 button').click();
  await page.waitForFunction(()=>!productionPendingV1926());
  assert.deepEqual(await page.evaluate(()=>[db.stock[0].qty,db.orders[0].status,rpcCalls[0].args.p_run.id===rpcCalls[1].args.p_run.id]),[80,'Pronta',true]);
  // Execute a hostile note through the actual DOM renderer, not only a string assertion.
  await page.evaluate(()=>{window.noteExecuted=false;db.stockMoves=[{item:'Fixture wax',qty:1,type:'in',note:'<img src=x onerror="window.noteExecuted=true">'}];showStockHistory(0)});
  assert.equal(await page.locator('#stockHistoryDetail img').count(),0);assert.equal(await page.evaluate(()=>noteExecuted),false);await page.evaluate(()=>stockDialog.close());
  await page.evaluate(()=>{window.realSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===KEY)throw new DOMException('Test quota','QuotaExceededError');return realSetItem.call(this,k,v)};db.stock[0].qty=81;save()});
  await page.locator('#localSaveRecoveryV1926').waitFor();assert.equal(await page.evaluate(()=>db.stock[0].qty),81);
  await page.evaluate(()=>Storage.prototype.setItem=realSetItem);await page.locator('#localSaveRecoveryV1926 button').last().click();await page.waitForFunction(()=>!document.getElementById('localSaveRecoveryV1926'));
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem(KEY)).stock[0].qty),81);
  await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  // Actual offline reload: local JS/CSS must be served by the current worker.
  await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>typeof consumeProduction==='function');
  const offline=await page.evaluate(async()=>Promise.all(['/stock-compact-ui.js','/stock-compact-ui.css','/pwa-update.js'].map(async url=>{const r=await fetch(url);return r.ok&&(await r.text()).length>20})));
  assert.deepEqual(offline,[true,true,true]);assert.deepEqual(errors,[]);
  console.log('PASS Chromium: real production button flow, lost-response retry with same id, hostile notes, quota recovery and offline code/CSS reload.');await context.close();
  await verifyCloudStorage(browser);
  await verifyRebaseQuota(browser);
  await verifyShopInventory(browser);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

async function verifyCloudStorage(browser){
 const ctx=await browser.newContext({serviceWorkers:'block'}),p=await ctx.newPage();
 await ctx.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
 const html=require('node:fs').readFileSync('index.html','utf8');
 const boot=async()=>{
  await p.goto('http://127.0.0.1:8765/');
  await p.addScriptTag({content:"const CLOUD_SHADOW='shadow',parseLocal=k=>JSON.parse(localStorage.getItem(k)),dataFingerprint=()=>1;"+html.slice(html.indexOf('let shadowCacheV19245'),html.indexOf('function sec(){'))});
 };
 try{
  await boot();
  const result=await p.evaluate(async()=>{
   const snapshot={revision:10,data:{items:'x'.repeat(1800000),description:'Cera 🌿'}};
   localStorage.shadow=JSON.stringify(snapshot);
   localStorage.pending='pendente';localStorage.backup='preservar';
   localStorage.db='A'.repeat(3000000);
   let code;try{localStorage.db='B'.repeat(3600000)}catch(e){code=e.code}
   await archiveShadowV19245();
   const matches=JSON.stringify(readShadowV19245())===JSON.stringify(snapshot);
   localStorage.db='B'.repeat(3600000);
   return [code,matches,localStorage.shadow.length<150,localStorage.db.length]
  });
  assert.deepEqual(result,[22,true,true,3600000]);
  await boot();
  assert.deepEqual(await p.evaluate(async()=>{
   await archiveShadowV19245();
   const n=readShadowV19245().data.items.length;
   await Promise.all([saveConfirmedShadow({data:{x:1},revision:11}),saveConfirmedShadow({data:{x:2},revision:12})]);
   const rev=readShadowV19245().revision;
   const migrating=saveConfirmedShadow({data:{x:3},revision:13});
   localStorage.shadow=JSON.stringify({data:{x:4},revision:14});
   await migrating;
   const other=readShadowV19245().revision;
   snapshotStoreV19245=async()=>{throw new Error('unavailable')};
   await archiveShadowV19245();
   return [n,rev,other,readShadowV19245().revision,localStorage.pending,localStorage.backup]
  }),[1800000,12,14,14,'pendente','preservar']);
  console.log('PASS Chromium: quota 22, verified IndexedDB migration, reload, competing writes and unavailable IndexedDB.');
 }finally{await ctx.close()}
}

async function verifyRebaseQuota(browser){
 const ctx=await browser.newContext({serviceWorkers:'block'}),p=await ctx.newPage();
 try{
  await ctx.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<body></body>'}));
  await p.goto('http://127.0.0.1:8765/');
  const html=require('node:fs').readFileSync('index.html','utf8');
  await p.addScriptTag({content:[
   html.slice(html.indexOf('let shadowCacheV19245'),html.indexOf('function sec(){')),
   html.slice(html.indexOf('function normalizeBaseUnitV120('),html.indexOf('function ensureBaseUnitsV120(')),
   html.slice(html.indexOf('function normalizeBaseStockV120('),html.indexOf('function normalizeImportedDb(')),
   html.match(/^function relClone\(.*$/m)[0],
   html.slice(html.indexOf('const CLOUD_OPERATIONAL_KEYS_V139='),html.indexOf('/* V1.9.103:'))
  ].join('\n')});
  const result=await p.evaluate(async()=>{
   const ops={stock:[{name:'Caixa de ensaio',unit:'un',qty:7,unitCost:.36,supplierReference:'CX-07',
    supplierDimensions:'10 × 10 × 6,4 cm',imageUrl:'data:image/png;base64,'+'X'.repeat(2100000)}],settings:{v:1}};
   const expectedStock=JSON.stringify(ops.stock);
   const original={...ops,orders:['A'.repeat(1300000)]};
   const remote={revision:2529,data:{...ops,settings:{v:2}}};
   Object.assign(window,{db:original,KEY:'work',REL_DIRTY:'dirty',CLOUD_SHADOW:'shadow',cloudUser:{id:'demo'},cloudConflict:null,
    stableStringify:JSON.stringify,parseLocal:()=>({revision:2301,data:ops}),cloudMeta:()=>({baseRevision:2301}),setCloudMeta:()=>{},
    hasRestorePendingV12645:()=>false,productionBlockedV1926:()=>false,assertManualFragranceHistoryV1:()=>{},
    cloudLogMsg:()=>{},cloudErrText:String,dataFingerprint:()=>1});
   localStorage.work=JSON.stringify(original);
   let code;try{localStorage.duplicate=JSON.stringify(ops)}catch(e){code=e.code}
   const ok=await trySafeOperationalRebaseV19102(remote,2301);
   if(!ok)throw Error('A reconciliação não recuperou da falta de espaço.');
   const id=JSON.parse(localStorage.artessencia_v9_pre_operational_rebase_v19186).indexedSnapshot;
   const copy=JSON.parse(await snapshotStoreV19245('get',id));
   const work=JSON.parse(localStorage.work);
   const preserved=[copy.operations.stock,work.stock,db.stock].every(stock=>JSON.stringify(stock)===expectedStock);
   return [code,ok,copy.baseRevision,copy.remoteRevision,copy.operations.settings.v,work.settings.v,db.orders[0].length,preserved]
  });
  assert.deepEqual(result,[22,true,2301,2529,1,2,1300000,true]);
  console.log('PASS Chromium: rebase after quota 22 with verified prior state, stock and order.');
 }finally{await ctx.close()}
}

async function verifyShopInventory(browser){
 const ctx=await browser.newContext({viewport:{width:375,height:820},serviceWorkers:'block'}),p=await ctx.newPage(),errors=[];
 try{
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7000);
  await ctx.route('**/*',r=>new URL(r.request().url()).origin==='http://127.0.0.1:8765'?r.continue():r.abort());
  await p.goto('http://127.0.0.1:8765');await p.waitForFunction(()=>typeof openReadyStock==='function');
  await p.locator('#authGateV1880').waitFor({state:'visible'});
  await p.evaluate(()=>{
   document.getElementById('authGateV1880')?.remove();if(!finishAppUnlockV19135())throw Error('O ensaio local não conseguiu abrir o painel.');
   scheduleCloudPushV1860=()=>{};cloudHydrating=false;cloudConflict=null;cloudValidationFailureV19131='';
   db.settings=db.settings||{};db.settings.readyShopsV1=[];
   db.products=[{name:'Peça teste',code:'DEMO',price:9.2}];db.orders=[];
   db.productionRuns=[{kind:'ready_stock',mode:'already',date:'2026-12-16',products:[{code:'DEMO',qty:10}]}];
   localStorage.setItem(KEY,JSON.stringify(db));
   openReadyStock(true);
  });
  await p.click('#rsTab');
  for(const [name,n] of [['Estúdio',4],['Loja B',3]]){
   await p.click('#rsNew');await p.fill('#rsName',name);await p.check('#rsConsign');
   await p.fill('#rsRows input',String(n));await p.click('#rsSave');
   assert.match(await p.innerText('#rsMessage'),/guardada/);
  }
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem(KEY)).settings.readyShopsV1.length),2);
  assert.ok(await p.evaluate(()=>{const d=document.querySelector('#readyStockDialog');return d.scrollWidth<=d.clientWidth+1}));
  await p.selectOption('#rsLocation','free');assert.match(await p.innerText('#rsTotal'),/3 unidades/);
  await p.selectOption('#rsLocation',{label:'Estúdio'});assert.match(await p.innerText('#rsTotal'),/4 unidades/);
  for(const prices of [true,false]){
   await p.setChecked('#rsPrices',prices);
   const [file]=await Promise.all([p.waitForEvent('download'),p.click('#rsPdf')]);
   assert.match(file.suggestedFilename(),/Estudio/);
   const text=require('node:fs').readFileSync(await file.path(),'ascii');
   assert.ok(text.includes('DEMO'));assert.ok(!text.includes('Loja B'));assert.equal(text.includes('36,80'),prices);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium: two shops on mobile, saved allocations, remaining pieces, PDF with and without prices.');
 }finally{await ctx.close()}
}
