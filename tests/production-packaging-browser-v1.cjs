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
// Playwright manages Chromium's private control pipe and native dialog events.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ae-packaging-browser-'));
try{
 const file=path.join(dir,'test.html');
 fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \x27none\x27; script-src \x27unsafe-inline\x27; style-src \x27unsafe-inline\x27"><body>TEST_PENDING<script>'+scripts.join('\n;\n')+'\n('+test.toString()+')().catch(e=>{document.body.textContent="TEST_FAILED: "+e.message});</script>');
 const driver=[
  'import os,sys,shutil',
  'from pathlib import Path',
  'from playwright.sync_api import sync_playwright',
  'chrome=os.environ.get("CHROME_BIN") or shutil.which("google-chrome") or shutil.which("chromium")',
  'assert chrome, "Chromium executable unavailable"',
  'with sync_playwright() as p:',
  '    browser=p.chromium.launch(executable_path=chrome,headless=True,args=["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"])',
  '    context=browser.new_context(offline=True)',
  '    page=context.new_page()',
  '    page.route("**/*",lambda route: route.continue_() if route.request.url.startswith("file:") else route.abort())',
  '    errors=[]',
  '    page.on("pageerror",lambda e: errors.append(str(e)))',
  '    page.goto(Path(sys.argv[1]).as_uri())',
  '    try:',
  '        page.wait_for_function("""() => document.body.childElementCount===0 && (document.body.textContent==="PACKAGING_BROWSER_DIALOGS_OK" || document.body.textContent.startsWith("TEST_FAILED:"))""",timeout=15000)',
  '    except Exception:',
  '        print("Browser incomplete:",page.locator("body").inner_text()[:1000],errors,file=sys.stderr)',
  '        raise',
  '    result=page.locator("body").inner_text()',
  '    assert result=="PACKAGING_BROWSER_DIALOGS_OK",result',
  '    assert not errors,errors',
  '    print(result)',
  '    browser.close()'
 ].join('\n');
 const r=cp.spawnSync('python3',['-c',driver,file],{encoding:'utf8',timeout:45000,maxBuffer:1024*1024});
 if(r.error)throw r.error;
 if(r.status!==0)throw Error((r.stderr||r.stdout||'Browser driver failed').slice(-4000));
 assert.match(r.stdout,/^PACKAGING_BROWSER_DIALOGS_OK\s*$/);
 console.log('PACKAGING_BROWSER_DIALOGS_OK');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
