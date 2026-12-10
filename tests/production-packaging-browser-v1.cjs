'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function requestProductionPackagingReversalV1('),end=html.indexOf('async function reverseProductionPackagingV1(',start);
assert.ok(start>=0&&end>start,'reversal dialog source');
const scripts=['production-packaging-alternatives-v1.js','production-packaging-review-v1.js'].map(f=>fs.readFileSync(f,'utf8')).concat(html.slice(start,end));
const test=async()=>{
 const assert=(condition,message)=>{if(!condition)throw Error(message);};
 const source={orders:[{id:'ENS-A',box:'Original',boxes:2}],packaging:[{name:'Original',capacity:6},{name:'Alternative',capacity:6}],stock:[{name:'Original',qty:0,unit:'un',unitCost:1},{name:'Alternative',qty:4,unit:'un',unitCost:2.55},{name:'Wax',qty:100,unit:'g',unitCost:.05}],orderRecipeNeeds:{'ENS-A':{Wax:20}},committed:{}};
 const before=JSON.stringify(source);
 const request=ArtEssenciaProductionPackagingReviewV1.request(source);
 let d=document.getElementById('productionPackagingReviewV1');
 assert(d?.open,'review opens');
 assert(d.querySelector('[type=submit]').disabled,'no confirmation before selection');
 const select=d.querySelector('select');assert(select&&Array.from(select.options).some(o=>o.value==='Alternative'),'alternative available');
 select.value='Alternative';select.dispatchEvent(new Event('change'));
 const check=d.querySelector('[type=checkbox]');
 assert(!check.disabled&&d.querySelector('[type=submit]').disabled,'explicit confirmation required');
 check.click();assert(!d.querySelector('[type=submit]').disabled,'confirmed choice enables submit');
 d.querySelector('[type=submit]').click();
 const selected=await request;
 assert(selected.choices.length===1&&selected.choices[0].actual==='Alternative'&&selected.choices[0].qty===2,'correct selected quantity');
 assert(selected.preview.materials.Alternative===2&&selected.preview.materials.Wax===20&&!selected.preview.materials.Original,'actual consumption snapshot');
 assert(JSON.stringify(source)===before,'review did not mutate source');
 const cancelled=ArtEssenciaProductionPackagingReviewV1.request(source);
 document.querySelector('#productionPackagingReviewV1 [type=button]').click();
 assert(await cancelled===null,'selection cancellation');
 const run={id:'ENS-RUN',orders:['ENS-A']};
 const reversal=requestProductionPackagingReversalV1(run);
 d=document.getElementById('productionPackagingReverseDialogV1');
 assert(d?.open&&d.querySelector('[data-orders]').textContent.includes('ENS-A'),'reversal shows affected orders');
 const f=d.querySelector('form');
 f.elements.reason.value='Registo incorreto';
 f.querySelector('[type=submit]').click();
 assert(d.open,'unconfirmed reversal blocked');
 f.elements.physical.click();
 f.querySelector('[type=submit]').click();
 assert(await reversal==='Registo incorreto','confirmed reversal reason');
 const cancelledReverse=requestProductionPackagingReversalV1(run);
 document.querySelector('#productionPackagingReverseDialogV1 [type=button]').click();
 assert(await cancelledReverse===null,'reversal cancellation');
 assert(!document.querySelector('dialog'),'dialog cleanup');
 document.body.textContent='PACKAGING_BROWSER_DIALOGS_OK';
};
// Use a real browser clock and wait for the asynchronous native dialog close
// events. --dump-dom with virtual time can exit before those events are delivered.
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ae-packaging-browser-'));
 let child,socket;
 try{
  const file=path.join(dir,'test.html');
  fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \x27none\x27; script-src \x27unsafe-inline\x27; style-src \x27unsafe-inline\x27"><body>TEST_PENDING<script>'+scripts.join('\n;\n')+'\n('+test.toString()+')().catch(e=>{document.body.textContent="TEST_FAILED: "+e.message});</script>');
  const profile=path.join(dir,'profile'),portFile=path.join(profile,'DevToolsActivePort');
  child=cp.spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'file://'+file],{stdio:'ignore'});
  let childError;child.on('error',e=>{childError=e});
  let endpoint;
  for(let i=0;i<100&&!endpoint;i++){
   if(childError)throw childError;
   if(child.exitCode!==null)throw Error('Chromium terminated early: '+child.exitCode);
   if(fs.existsSync(portFile)){
    const port=Number(fs.readFileSync(portFile,'utf8').split('\n')[0]);
    if(port>0){
     try{const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json();endpoint=targets.find(t=>t.type==='page'&&t.url.startsWith('file:'))?.webSocketDebuggerUrl;}catch{}
    }
   }
   if(!endpoint)await delay(100);
  }
  assert.ok(endpoint,'Chromium page debugging endpoint unavailable');
  socket=new WebSocket(endpoint);
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('CDP connection timeout')),5000);socket.addEventListener('open',()=>{clearTimeout(timeout);resolve()},{once:true});socket.addEventListener('error',()=>{clearTimeout(timeout);reject(Error('CDP connection failed'))},{once:true})});
  let nextId=0;
  function evaluate(expression){
   const id=++nextId;
   return new Promise((resolve,reject)=>{
    const handler=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;clearTimeout(timeout);socket.removeEventListener('message',handler);if(m.error||m.result?.exceptionDetails)reject(Error('CDP evaluation failed'));else resolve(m.result?.result?.value);};
    const timeout=setTimeout(()=>{socket.removeEventListener('message',handler);reject(Error('CDP response timeout'))},3000);
    socket.addEventListener('message',handler);
    socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
   });
  }
  let status;
  for(let i=0;i<100;i++){
   status=await evaluate("({text:document.body?.childElementCount===0?document.body.textContent:'TEST_PENDING',dialog:document.querySelector('dialog')?.id||null,open:document.querySelector('dialog')?.open??null})");
   if(status?.text==='PACKAGING_BROWSER_DIALOGS_OK'){console.log(status.text);return;}
   if(status?.text?.startsWith('TEST_FAILED:'))throw Error(status.text);
   await delay(100);
  }
  throw Error('Browser test did not complete: '+JSON.stringify(status));
 }finally{
  if(socket)socket.close();
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(2000)]);}
  fs.rmSync(dir,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
