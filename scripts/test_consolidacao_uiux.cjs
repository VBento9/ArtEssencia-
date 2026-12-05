'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const source=fs.readFileSync('index.html','utf8');
const sizes=[[320,680],[390,844],[430,932],[683,900],[800,1280],[1000,800],[1200,800],[1280,800],[1366,768],[1920,1080],[390,360],...[650,651,1023,1024,1100,1250,1251].map(w=>[w,800])];
const evidence='evidencias-uiux';
fs.mkdirSync(evidence,{recursive:true});
(async()=>{
 const browser=await chromium.launch();
 try {
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  // Documento de ensaio independente: só estrutura e estilos, sem sessão, dados ou serviços.
  const layout=await page.evaluate(html=>{
   const doc=new DOMParser().parseFromString(html,'text/html');
   const root=doc.querySelector('.app').cloneNode(true);
   root.querySelectorAll('script,iframe,link,style').forEach(el=>el.remove());
   root.querySelectorAll('*').forEach(el=>{for(const a of [...el.attributes])if(a.name.startsWith('on')||a.name==='src')el.removeAttribute(a.name)});
   return {markup:root.outerHTML,styles:[...doc.querySelectorAll('style,link[rel=stylesheet]')].map(el=>el.tagName==='STYLE'?{css:el.textContent}:{file:el.getAttribute('href').split('?')[0].replace(/^\.?\//,'')})};
  },source);
  await page.setContent('<!doctype html><html lang="pt-PT"><meta charset="utf-8"><body>'+layout.markup+'</body></html>');
  for(const entry of layout.styles){
   if(entry.file)await page.addStyleTag({path:path.resolve(entry.file)});
   else await page.addStyleTag({content:entry.css});
  }
  const modules=await page.locator('.main .screen[id]').evaluateAll(nodes=>nodes.map(el=>el.id));
  await page.evaluate(ids=>{for(const id of ids){const b=document.createElement('button');b.dataset.page=id;b.textContent=id;document.querySelector('#nav').append(b)}},modules);
  const start=source.indexOf('(function initUXQuickNav20261019()');
  await page.addScriptTag({content:source.slice(start,source.indexOf('function updateTopDateTimeV1906',start))});
  const summary=[];
  for(const [w,h] of sizes){
   await page.setViewportSize({width:w,height:h});
   // Simulação de ampliação de texto no documento de ensaio.
   if(w===683)await page.evaluate(()=>{
    const fields=[...document.querySelectorAll('input,button,select,label,p,small,h1,h2,h3,td,th')];
    const sizes=fields.map(el=>parseFloat(getComputedStyle(el).fontSize)*2);
    fields.forEach((el,i)=>{el.dataset.originalStyle=el.style.cssText;el.style.setProperty('font-size',sizes[i]+'px','important')});
   });
   for(const folded of w>=651&&w<=1250?[false,true]:[false]){
    await page.evaluate(v=>document.body.classList.toggle('ae-tablet-menu-collapsed',v),folded);
    for(const id of modules){
     const result=await page.evaluate(id=>{
      for(const module of document.querySelectorAll('.main .screen[id]'))module.classList.toggle('active',module.id===id);
      const screen=document.getElementById(id);
      const right=document.documentElement.clientWidth;
      const outside=[...screen.querySelectorAll('*')].filter(el=>el.clientWidth&&el.getBoundingClientRect().right>right+1&&!el.closest('.tablewrap')).slice(0,6).map(el=>el.id||el.className||el.tagName);
      return {id,viewport:right,documento:document.documentElement.scrollWidth,modulo:screen.clientWidth,conteudo:screen.scrollWidth,elementos:outside};
     },id);
     summary.push({largura:w,altura:h,recolhido:folded,...result});
     if(w===800&&id==='dashboard')await page.screenshot({path:evidence+'/dashboard-800-'+(folded?'recolhido':'aberto')+'.png'});
    }
   }
   if(w===683)await page.evaluate(()=>document.querySelectorAll('[data-original-style]').forEach(el=>{el.style.cssText=el.dataset.originalStyle;delete el.dataset.originalStyle}));
  }
  fs.writeFileSync(evidence+'/medidas.json',JSON.stringify(summary,null,2));
  console.log('Dashboard a 800 px:',summary.filter(r=>r.largura===800&&r.id==='dashboard'));
  await page.setViewportSize({width:390,height:844});
  const opener=page.getByRole('button',{name:'Módulos',exact:true});await opener.click();
  const panel=page.getByRole('dialog',{name:'Escolher módulo'});
  await panel.getByRole('searchbox').fill('stock');
  for(const key of ['Tab','Tab','Tab','Shift+Tab','Shift+Tab']){
   await page.keyboard.press(key);
   assert.ok(await panel.evaluate(el=>el.contains(document.activeElement)));
  }
  await page.keyboard.press('Escape');
  assert.ok(await opener.evaluate(el=>el===document.activeElement));
  assert.equal(await page.locator('label[for="dashMonth"]').count(),1);
  assert.equal(await page.locator('#costManualReasonV146').getAttribute('aria-describedby'),'costManualReasonV146Ajuda');
  const unnamed=await page.locator('dialog').evaluateAll(nodes=>nodes.filter(el=>!el.getAttribute('aria-label')&&!document.getElementById(el.getAttribute('aria-labelledby'))).map(el=>el.id));
  assert.deepEqual(unnamed,[]);
  console.log('Perfis de estrutura medidos:',sizes.length,'Módulos:',modules.length);
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
