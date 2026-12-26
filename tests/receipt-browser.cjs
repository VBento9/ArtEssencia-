'use strict';
// Compra e movimento fictícios. Não abrir a aplicação nem estabelecer uma sessão.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.resolve(__dirname,'..',f),'utf8');
const html=read('index.html');
const start=html.indexOf('function purchaseStatusV135(rec)'),end=html.indexOf('function updatePurchasePreview()',start);
assert.ok(start>0&&end>start,'Código de receção de compras ausente');
const purchases=html.slice(start,end);
const sheets=source=>[...source.matchAll(/<style(?: [^>]*)?>([\s\S]*?)<\/style>/g)].map(m=>m[1]);
const css=[...sheets(html.slice(0,html.indexOf('<body'))),read('backoffice-visual.css'),
 ...sheets(html.slice(html.indexOf('<style id="artessencia-v1-overrides">'))),read('tablet-navigation.css')];
const markup='<!doctype html><html lang="pt-PT"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div class="app"><main class="main"><section id="purchases" class="screen active"></section></main></div></body></html>';
const fixture=`
const KEY='test',cloudUser={id:'a'},lockRevisionV1=0,cloudApplying=false;
let editingPurchaseId=null,editingCashId=null,number=0,saves=0;
const db={
 purchases:[{id:'P1',item:'Caixas de ensaio',supplier:'Fornecedor de teste',status:'ordered',date:'2099-01-02',
 qty:10,total:20,unitCost:2,purchaseQtyEntered:10,purchaseUnit:'un',baseUnit:'un',method:'MB Way',cashId:null}],
 stock:[{name:'Caixas de ensaio',unit:'un',qty:2,unitCost:1}],costMeta:{},stockMoves:[],
 cash:[{id:'C1',type:'Despesa',value:20,date:'2099-01-02',desc:'Fatura de teste',source:'manual',method:'MB Way'}]
};
localStorage.setItem(KEY,JSON.stringify(db));
const uid=prefix=>prefix+'-'+(++number),stockByName=name=>db.stock.find(x=>x.name===name),
 todayISO=()=>'2099-01-03',relClone=x=>JSON.parse(JSON.stringify(x)),
 euro=x=>x.toFixed(2)+' €',displayQuantityV1=(x,u)=>x+' '+u,
 orderEditorAvailableV2=()=>true,localAccountMismatchV1=()=>false,productionBlockedV1926=()=>false;
const messages=[];
function toast(message){messages.push(message)}
function persistManualMovementV1(changes){
 saves++;Object.assign(db,changes);localStorage.setItem(KEY,JSON.stringify(db));return true;
}
`;
module.exports={fixture,purchases,markup,css};
if(require.main===module)(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  for(const width of [320,390,800,1280]){
   const page=await browser.newPage({viewport:{width,height:width===320?640:816},locale:'pt-PT',
    hasTouch:width<1000,isMobile:width<=650,serviceWorkers:'block'});
   const errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   page.on('dialog',dialog=>dialog.accept());
   page.setDefaultTimeout(3000);
   await page.route('**/*',r=>r.request().url()==='https://ensaio.invalid/'?r.fulfill({contentType:'text/html',body:markup}):r.abort());
   await page.goto('https://ensaio.invalid/');
   await page.evaluate(styles=>{for(const text of styles){const tag=document.createElement('style');tag.textContent=text;document.head.append(tag)}},css);
   await page.addScriptTag({content:fixture+purchases});
   assert.deepEqual(errors,[]);
   const dialog=page.locator('#purchaseReceiptV1');
   const pending=()=>page.evaluate(()=>db.purchases.filter(p=>p.status==='ordered').map(p=>[p.qty,p.total]));
   for(const count of [4,6]){
    await page.evaluate(()=>receivePurchaseV135(db.purchases.find(p=>p.status==='ordered').id));
    await dialog.waitFor({state:'visible'});
    await dialog.locator('#receiptQtyV1').fill(String(count));
    if(count===4)await dialog.locator('#receiptMoneyV1').selectOption('C1');
    assert.ok(await dialog.evaluate(el=>{
     const box=el.getBoundingClientRect();
     return box.left>=-1&&box.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
    }),'Janela de receção sem deslocação horizontal a '+width+' px');
    await dialog.locator('button[type=submit]').click();
    assert.deepEqual(errors,[]);
    await dialog.waitFor({state:'detached'});
    const result=await page.evaluate(()=>({
     saves,cash:db.cash.map(c=>[c.id,c.type,c.date,c.value,c.method]),stock:db.stock[0],
     received:db.purchases.filter(p=>p.status==='received').map(p=>[p.qty,p.total]).sort()
    }));
    assert.equal(result.saves,count===4?1:2);
    assert.deepEqual(result.cash,[['C1','Despesa','2099-01-02',20,'MB Way']]);
    assert.deepEqual(await pending(),count===4?[[6,12]]:[]);
    assert.deepEqual(result.received,count===4?[[4,8]]:[[4,8],[6,12]]);
    assert.equal(result.stock.qty,count===4?6:12);
    assert.ok(Math.abs(result.stock.unitCost-(count===4?10/6:22/12))<1e-8);
   }
   await page.close();
   console.log('PASS',width,'px · 4 + 6 unidades e uma única saída anterior de 20 €');
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
