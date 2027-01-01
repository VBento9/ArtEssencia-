'use strict';
// Regressão da auditoria 1.9.347. Dados exclusivamente fictícios, sem rede.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),origin='http://127.0.0.1:8765';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const names=['Vela de soja com pétalas de rosa e fragrância de lavanda','Conjunto de quatro corações artesanais perfumados','Ceras perfumadas para queimador','Vela em lata de demonstração','Arranjo floral em cera de soja personalizado','Peça decorativa em resina de ensaio','Lembrança personalizada com embalagem individual','Vela de edição sazonal de demonstração'];
const materials=['Cera de soja para velas decorativas','Fragrância de lavanda e camomila','Pavio de algodão com base metálica','Caixa kraft com janela e proteção interior','Fragrância de coco e baunilha','Etiqueta artesanal de demonstração','Lata para vela de 150 ml','Resina acrílica de demonstração'];
const products=names.map((name,i)=>({code:'ENSAIO-P'+String(i+1).padStart(2,'0'),name,price:i===7?null:7.5+i*3.2,category:i===1?'Conjuntos':i===2?'Ceras perfumadas':i===5?'Peças em resina':i===3?'Velas em recipiente':'Velas decorativas',manufactured:true,shopVisible:i!==7,shopDescription:'Descrição exclusivamente fictícia para verificar a paginação, os textos compridos e a organização de dados.',laborMinutes:8+i*3,otherCost:.4,availabilityType:i===7?'edition':'regular',publicPriceMode:i===7?'quote':'fixed',seasonalTagsV1761:i===7?['Natal']:[]}));
const stock=materials.map((name,i)=>({name,qty:[4200,18,95,0,180,4,36,2000][i],unit:['g','g','un','un','g','un','un','g'][i],unitCost:[.012,.09,.12,.55,.09,.05,1.25,.01][i],min:[500,30,10,10,30,10,5,500][i],target:[4500,100,100,30,100,30,50,4000][i],preferredSupplier:'Fornecedor fictício de materiais artesanais '+(i%3+1)}));
const clients=Array.from({length:8},(_,i)=>({id:'ENSAIO-C'+(i+1),name:i===0?'Cliente fictício com nome especialmente comprido para ensaio de leitura':'Cliente de ensaio '+(i+1),email:'cliente'+(i+1)+'@example.invalid',created:'2026-10-12'}));
const aromas=['Lavanda e Camomila','Coco e Baunilha','Figo e Lótus','Frutos Vermelhos','Âmbar e Sândalo'];
function line(i,qty){const p=products[i%products.length],price=p.price??20;return {code:p.code,name:p.name,category:p.category,qty,price,cost:price*.42,costBreakdownSnapshotV1769:{materials:price*.2,labor:price*.17,fixed:price*.05,other:0,total:price*.42},fragranceSelectionV1:[{id:'ENSAIO-A'+(i%5),name:aromas[i%5],qty}]} }
const statuses=['Pedido','Confirmada','Em produção','Pronta','Entregue','Cancelado'];
const days=['2026-12-30','2026-12-31','2027-01-02','2027-01-03','2026-12-20','2026-12-28'];
const orders=Array.from({length:16},(_,i)=>{const c=clients[i%8],status=statuses[i%6],delivery=days[i%6],items=[line(i,1+i%4),...(i%3===0?[line(i+2,2)]:[])],total=items.reduce((s,x)=>s+x.price*x.qty,0);return {id:'ENSAIO-E'+String(i+1).padStart(3,'0'),client:c.name,clientId:c.id,email:c.email,status,delivery,created:'2026-12-21',deliveryTime:'16:00',items,paid:status==='Entregue'?total:status==='Pronta'?total/2:0,payment:'MB Way',note:'Nota de ensaio fictícia, sem comunicação externa.',...(status==='Entregue'?{deliveredAt:delivery+'T15:00:00Z'}:{})}});
const quotes=Array.from({length:8},(_,i)=>{const c=clients[i],status=['Rascunho','Enviado','Aceite','Recusado'][i%4];return {id:'ENSAIO-O'+String(i+1).padStart(3,'0'),client:c.name,clientId:c.id,email:c.email,status,created:'2026-12-21',validUntil:'2027-01-05',eventDate:'2027-01-15',items:[line(i,10+i),line(i+1,2)],depositPaid:0,paymentHistory:[],statusHistory:[{status,date:'2026-12-21T12:00:00Z'}],depositPct:50,paymentTerms:'50_50',paymentMethod:'MB Way',balanceDays:3,discountType:'none',discountValue:0}});
const purchases=stock.map((s,i)=>({id:'ENSAIO-COMP'+i,item:s.name,supplier:s.preferredSupplier,date:'2026-12-2'+(i%7),qty:100+i*10,total:50+i*3.5,unitCost:(50+i*3.5)/(100+i*10),baseUnit:s.unit,purchaseUnit:s.unit,status:i%2?'ordered':'received',method:'Transferência',expectedReceiptV1:'2027-01-05',note:'Material fictício para verificar a leitura do histórico de compras.'}));
const cash=orders.filter(o=>o.paid>0).map((o,i)=>({id:'ENSAIO-CX'+i,date:o.status==='Entregue'?o.delivery:'2026-12-29',value:o.paid,type:'Entrada',source:'order_payment',orderId:o.id,method:'MB Way',desc:'Pagamento de ensaio '+o.id})).concat(purchases.filter(p=>p.status==='received').map((p,i)=>({id:'ENSAIO-SA'+i,date:p.date,value:p.total,type:'Despesa',source:'purchase',method:'Transferência',desc:'Compra de ensaio '+p.item})));
const productRecipes=Object.fromEntries(products.slice(0,7).map((p,i)=>[p.code,[{item:materials[0],qty:90+i*10},{item:materials[1],qty:10},{item:materials[2],qty:1},{item:materials[3],qty:1}]]));
const productionRuns=products.slice(0,6).map((p,i)=>({id:'ENSAIO-LOTE'+i,kind:'ready_stock',mode:'already',date:'2026-12-27',orders:[],products:[{code:p.code,name:p.name,qty:4+i}],fragranceSelectionV1:[{id:'ENSAIO-A'+(i%5),name:aromas[i%5],qty:4+i}],fragranceLibraryPolicyV1:'already_accounted'}));
const fixture={products,stock,clients,orders,quotes,purchases,cash,productRecipes,productionRuns};

// All requests are intercepted; no real records, APIs or cloud writes.
const out=process.env.AE_TEST_SCREENSHOTS;
const baseline=process.env.AE_TEST_BASELINE==='1'?new Map(['index.html','backoffice-visual.css','version.json','sw.js'].map(file=>[file,require('node:child_process').execFileSync('git',['show',(process.env.AE_TEST_BASELINE_REF||'HEAD')+':'+file],{cwd:root,maxBuffer:8*1024*1024})])):new Map();
const inspect=async(p,id)=>p.evaluate(id=>{
 const root=document.querySelector(id),vis=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden';
 const selectors='#dashboardReadV1,.ae-delivery-focus-row,.ae-delivery-focus-controls button,.ae-next-open,.dashboard-today-row,.dashboard-daily-card,.dashboard-ops-strip button,.dashboard-today-head,.ae-tm-kpi,.ae-tm-tab,.ae-tm-task,.ae-tm-day,.ae-tm-calendar-top,#aeModulePaletteInput,.ae-palette-result,.ae-ux-nav-search,.nav-label,.ae-ux-quickbar button';
 return {width:innerWidth,screen:root.id,overflow:root.scrollWidth-root.clientWidth,bodyOverflow:document.documentElement.scrollWidth-innerWidth,items:[...root.querySelectorAll(selectors)].filter(vis).map(e=>({name:e.className||e.id,text:e.textContent.trim().slice(0,100),font:getComputedStyle(e).fontSize,height:Math.round(e.getBoundingClientRect().height),width:Math.round(e.getBoundingClientRect().width),overflow:e.scrollWidth-e.clientWidth}))};
},id);
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.AE_TEST_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of (process.env.AE_TEST_WIDTHS?process.env.AE_TEST_WIDTHS.split(',').map(Number):[320,390,800,1440])){
   const context=await browser.newContext({viewport:{width,height:900},locale:'pt-PT',timezoneId:'Europe/Lisbon',serviceWorkers:'block'});
   await context.clock.setFixedTime(new Date('2026-12-31T12:00:00Z'));
   await context.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin||r.request().method()!=='GET'||u.pathname.startsWith('/api/'))return r.abort();
    const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
    return r.fulfill({body:baseline.get(path.relative(root,file))||fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
   });
   const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));
   await p.goto(origin);await p.waitForFunction(()=>typeof finishAppUnlockV19135==='function'&&!!document.querySelector('.ae-ux-quickbar')&&entryReadyV1===null);
   await p.evaluate(f=>{
    document.getElementById('authGateV1880')?.remove();if(!finishAppUnlockV19135())throw Error('Ensaio visual não desbloqueado');scheduleCloudPushV1860=()=>{};
    Object.assign(db,f);
    // Simulated task records: a read-only in-memory stand-in; no live session.
    const demoTasks=[
      {id:'T01',title:'Confirmar materiais para produção de velas',due_date:'2026-12-30',priority:'alta',status:'pendente',category:'Produção',estimate_min:25},
      {id:'T02',title:'Rever prioridades e preparar encomendas de demonstração',due_date:'2026-12-31',priority:'normal',status:'em_curso',category:'Gestão',estimate_min:45},
      {id:'T03',title:'Preparar etiquetas kraft de demonstração',due_date:'2026-12-31',priority:'baixa',status:'pendente',category:'Criação',estimate_min:15},
      {id:'T04',title:'Verificar reposição de fragrâncias',due_date:'2027-01-02',priority:'normal',status:'pendente',category:'Gestão',estimate_min:20},
      {id:'T05',title:'Organizar materiais fictícios',due_date:'2026-12-29',priority:'normal',status:'concluida',category:'Gestão',estimate_min:10},
      ...['ae-routine-daily-comms-v2','ae-routine-daily-priorities-v2'].map(id=>({id,kind:'recurring_rule',active:false,title:'Rotina fictícia inativa'}))
    ].map(t=>({record_id:t.id,data:{kind:'task',...t},client_updated_at:'2026-12-31T12:00:00Z'}));
    cloudClient={auth:{getSession:async()=>({data:{session:{user:{id:'ENSAIO-USER'}}}})},from:()=>{const q={select:()=>q,eq:()=>q,is:()=>q,order:()=>q,range:async()=>({data:demoTasks}),limit:async()=>({data:[]})};return q}};
    db.settings={...db.settings,pricingLaborMode:'salary',pricingSalaryMonthly:1300,pricingProductiveHoursMonthly:130,pricingFixedCosts:[{name:'Espaço fictício',value:125},{name:'Energia fictícia',value:45}],pricingDefaultMarginPct:40};go('dashboard');
   },fixture);
   const screenshot=async(name,scale)=>{
    if(!out)return;
    fs.mkdirSync(out,{recursive:true});
    await p.screenshot({path:path.join(out,name+'-'+width+'-'+scale+'.png'),animations:'disabled'});
   };
   const goScreen=async id=>{await p.evaluate(id=>go(id),id);await p.locator('#'+id+'.active').waitFor();await p.evaluate(()=>{window.scrollTo(0,0);document.querySelector('.main').scrollTop=0;document.scrollingElement.scrollTop=0});await p.waitForTimeout(100);};
   const checkNavigation=async(scale)=>{
    await goScreen('clients');
    if(width<=650){
     await p.getByRole('button',{name:'Módulos',exact:true}).click();
     const panel=p.locator('.ae-ux-module-panel');await panel.waitFor({state:'visible'});
     await panel.getByRole('searchbox').fill('Compras');
     await screenshot('menu',scale);
     await panel.getByRole('button',{name:'Compras',exact:true}).click();
    }else{
     const search=p.locator('#nav .ae-ux-nav-search');
     if(await search.isVisible()){
      await search.fill('Compras');
      await screenshot('menu',scale);
      await p.locator('#nav button[data-page="purchases"]').click();
     }else{
      await p.locator('#aeJumpModule').click();
      await p.locator('#aeModulePaletteInput').fill('compras');
      await p.locator('#aeModulePaletteInput').press('Enter');
     }
    }
    await p.locator('#purchases.active').waitFor();
    await p.keyboard.press('Control+k');await p.locator('#aeModulePaletteInput').waitFor();
    await p.locator('#aeModulePaletteInput').fill('produção');
    await p.locator('#aeModulePaletteInput').press('Escape');assert.equal(await p.locator('.ae-module-palette').isVisible(),false);
    await p.keyboard.press('Control+k');await p.locator('#aeModulePaletteInput').fill('clientes');
    await p.locator('#aeModulePaletteInput').press('Enter');await p.locator('#clients.active').waitFor();
    assert.deepEqual(errors,[]);
   };
   for(const scale of [100,125]){
    const style=await p.addStyleTag({content:'html:root {font-size:'+scale+'% !important;}'});
    if(process.env.AE_TEST_AGENDA_ONLY){
      await goScreen('dashboard');
      await p.locator('#aeWeekSwitch button').filter({hasText:/Agenda/}).click();
      await p.locator('#aeWeek .aw-row').first().waitFor();
      const clipped=await p.locator('#aeWeek .aw-state b').evaluateAll(nodes=>nodes.some(e=>e.scrollWidth>e.clientWidth+2||e.getBoundingClientRect().right>innerWidth+1));
      assert.equal(clipped,false,'Estado de agenda incompleto '+width+' '+scale);
      await screenshot('agenda-painel',scale);console.log('PASS agenda '+width+' '+scale);await style.evaluate(e=>e.remove());continue;
    }
    if(process.env.AE_TEST_NAV_ONLY){await checkNavigation(scale);console.log('PASS navegação '+width+' '+scale);await style.evaluate(e=>e.remove());continue;}
    await goScreen('dashboard');await screenshot('hoje',scale);
    await p.locator('#aeWeekSwitch button').filter({hasText:/Agenda/}).click();await p.waitForTimeout(100);await screenshot('agenda-painel',scale);
    await p.locator('#aeWeekSwitch button').filter({hasText:/Hoje/}).click();
    const dash=await inspect(p,'#dashboard');
    const before=await p.evaluate(()=>JSON.stringify([db.orders,db.clients,db.stock,db.cash]));
    let filter=await p.locator('#aeDeliveryFocusControlsV19165 button').all();
    const labels=[];
    for(const b of filter){labels.push(await b.textContent());await b.click();assert.equal(await b.getAttribute('aria-pressed'),'true');}
    await goScreen('taskPlanning');await p.locator('#aeTaskManagerV2 .ae-tm-tab').filter({hasText:/^Hoje$/}).click();await p.locator('#aeTaskManagerV2 .ae-tm-head-actions button').filter({hasText:'Atualizar'}).click();await p.locator('#aeTaskManagerV2 .ae-tm-task').first().waitFor({timeout:5000});await p.evaluate(()=>{window.scrollTo(0,0);document.querySelector('.main').scrollTop=0;document.scrollingElement.scrollTop=0});await screenshot('tarefas',scale);
    const tasks=await inspect(p,'#taskPlanning');
    assert.deepEqual(await p.locator('#aeTaskManagerV2 .ae-tm-kpi strong').allTextContents(),['1','2','1','1']);
    await p.locator('#aeTaskManagerV2 .ae-tm-head-actions button').filter({hasText:'Nova tarefa'}).click();await p.locator('.ae-tm-form').waitFor();await p.locator('.ae-tm-form').scrollIntoViewIfNeeded();await screenshot('nova-tarefa',scale);await p.locator('.ae-tm-form button').filter({hasText:'Cancelar'}).click();assert.equal(await p.locator('.ae-tm-form').count(),0);
    const tabs=await p.locator('#aeTaskManagerV2 .ae-tm-tab').all();
    const tabLabels=[];
    for(const b of tabs){
     tabLabels.push(await b.textContent());await b.click();assert.equal(await b.getAttribute('aria-selected'),'true');await p.waitForTimeout(30);
     if(/calendário/i.test(await b.textContent())){await p.locator('.ae-tm-calendar-top').scrollIntoViewIfNeeded();await screenshot('agenda',scale);}
    }
    await goScreen('taskPlanning');
    const jump=p.locator('#aeJumpModule');await jump.click();
    const palette=p.locator('.ae-module-palette');await palette.waitFor({state:'visible'});
    await p.locator('#aeModulePaletteInput').fill('clientes');
    await screenshot('pesquisa',scale);
    const result=p.locator('.ae-palette-result').filter({hasText:/Clientes/i}).first();
    await result.click();await p.locator('#clients.active').waitFor();
    await checkNavigation(scale);
    assert.equal(await p.evaluate(()=>JSON.stringify([db.orders,db.clients,db.stock,db.cash])),before);
    const report={width,scale,dash,tasks,labels,tabLabels,errors};
    console.log(JSON.stringify(report));
    if(process.env.AE_ASSERT_LAYOUT){
      assert.ok(dash.overflow<=2&&tasks.overflow<=2&&dash.bodyOverflow<=2&&tasks.bodyOverflow<=2,JSON.stringify({width,scale,dashOverflow:dash.overflow,tasksOverflow:tasks.overflow,body:[dash.bodyOverflow,tasks.bodyOverflow]}));
      assert.ok(dash.items.filter(x=>x.name.includes('dashboard-today-row')).every(x=>x.overflow<=2));
      assert.ok(tasks.items.filter(x=>x.name.includes('ae-tm-tab')).every(x=>x.height>=44&&x.overflow<=2));
      assert.deepEqual(errors,[]);
    }
    await style.evaluate(e=>e.remove());
   }
   await context.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
