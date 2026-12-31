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
  // Incluir a mesma normalização de pesquisa que o menu usa na aplicação.
  const termStart=source.indexOf('function moduleTermV1(');
  const termEnd=source.indexOf('const pages=',termStart);
  assert.ok(termStart>=0&&termEnd>termStart);
  await page.addScriptTag({content:source.slice(termStart,termEnd)});
  // A janela móvel lê os módulos do menu quando abre, tal como na aplicação.
  const start=source.indexOf('function mobileModulesV1(');
  const init=source.indexOf('(function initUXQuickNav20261019()',start);
  const end=source.indexOf('function updateTopDateTimeV1906',init);
  assert.ok(start>termEnd&&init>start&&end>init,'Não foi possível isolar a navegação móvel');
  await page.addScriptTag({content:source.slice(start,end)});
  assert.ok(await page.evaluate(()=>typeof mobileModulesV1==='function'),'Falta a função que lista os módulos');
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
  // BO-05: enforce the previously reported overflow instead of only logging it.
  const tablet=summary.filter(r=>r.largura===800&&r.id==='dashboard');
  assert.equal(tablet.length,2);
  for(const row of tablet){
   assert.ok(row.documento<=row.viewport+1,'BO-05: documento excede a largura: '+JSON.stringify(row));
   assert.ok(row.conteudo<=row.modulo+1,'BO-05: conteúdo excede o módulo: '+JSON.stringify(row));
  }
  // Also exercise populated chart and table with long synthetic labels and amounts.
  await page.evaluate(()=>{
   for(const module of document.querySelectorAll('.main .screen[id]'))module.classList.toggle('active',module.id==='dashboard');
   const trend=document.getElementById('trendChart');
   trend.replaceChildren();
   for(let i=0;i<12;i++){
    const col=document.createElement('div');col.className='trend-col';
    const value=document.createElement('span');value.className='trend-value';value.textContent='12 345,67 €';
    const bars=document.createElement('div');bars.className='trend-bars';
    for(const profit of [false,true]){const bar=document.createElement('div');bar.className='trend-bar'+(profit?' profit':'');bar.style.height='60%';bars.append(bar)}
    const label=document.createElement('span');label.className='trend-label';label.textContent='Mês '+(i+1);
    col.append(value,bars,label);trend.append(col);
   }
   const tr=document.createElement('tr');
   for(const text of ['TESTE-0001','Cliente sintético com designação longa','2030-01-02','12 345,67 €','1 234,56 €','Confirmada']){const td=document.createElement('td');td.textContent=text;tr.append(td)}
   document.getElementById('pendingOrders').replaceChildren(tr);
  });
  const populated=[];
  for(const [w,h,folded] of [[320,680,false],[800,1280,false],[800,1280,true],[1200,800,false],[1200,800,true]]){
   await page.setViewportSize({width:w,height:h});
   await page.evaluate(v=>document.body.classList.toggle('ae-tablet-menu-collapsed',v),folded);
   const result=await page.evaluate(()=>{
    const d=document.getElementById('dashboard'),chart=document.getElementById('trendChart'),table=document.getElementById('pendingOrders').closest('.tablewrap');
    const period=d.querySelector('.dashboard-period'),r=d.getBoundingClientRect();
    const controls=[...period.querySelectorAll('input,select,button')].map(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&b.left>=r.left-1&&b.right<=r.right+1});
    return {viewport:document.documentElement.clientWidth,documento:document.documentElement.scrollWidth,modulo:d.clientWidth,conteudo:d.scrollWidth,chartWidth:chart.clientWidth,chartContent:chart.scrollWidth,chartOverflow:getComputedStyle(chart).overflowX,tableWidth:table.clientWidth,tableContent:table.scrollWidth,controls};
   });
   populated.push({w,h,folded,...result});
   assert.ok(result.documento<=result.viewport+1&&result.conteudo<=result.modulo+1,'BO-05: '+JSON.stringify(result));
   assert.ok(result.controls.every(Boolean),'BO-05: filtros fora do módulo');
   assert.match(result.chartOverflow,/auto|scroll/);
   await page.screenshot({path:evidence+'/dashboard-preenchido-'+w+'-'+(folded?'recolhido':'aberto')+'.png'});
  }
  fs.writeFileSync(evidence+'/bo-05-preenchido.json',JSON.stringify(populated,null,2));
  console.log('BO-05: Dashboard validado em cinco perfis com dados sintéticos');
  await page.setViewportSize({width:390,height:844});
  const opener=page.getByRole('button',{name:'Módulos',exact:true});await opener.click();
  const panel=page.getByRole('dialog',{name:'Escolher módulo'});
  await panel.getByRole('searchbox').fill('stock');
  await panel.getByRole('button',{name:'stock',exact:true}).waitFor({state:'visible'});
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
