'use strict';
// Fixture visual local, sem scripts de negócio, autenticação ou pedidos à Cloud.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const base='<!doctype html><html><head><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:14px Arial}.app{display:grid;grid-template-columns:205px minmax(0,1fr)}.side{background:#eee}.main{min-width:0;padding:20px}.screen{min-width:0;margin-bottom:12px}.card{min-width:0;border:1px solid #ddd;padding:10px}.field{display:grid;gap:4px;min-width:0}.catalog-center-kpis,.delivery-summary,.capacity-month-kpis,.campaign-links-v1856,.commercial-kpis-v1850{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.catalog-center-grid,.campaign-grid,.commercial-list-v1850{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.catalog-center-workflow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.catalog-quick-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.campaign-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.commercial-tools-v1850{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.capacity-calendar-pro{width:100%}.email177-toolbar{display:flex}.email177-tabs{display:flex}.email177-row{display:grid;grid-template-columns:1fr auto}.email1715-compose-body .form-grid{display:grid;grid-template-columns:1fr 1fr}.btn{min-height:44px}.hidden{display:none!important}@media(max-width:650px){.app{grid-template-columns:1fr}.side{display:none}.main{padding:12px}}</style></head><body><div class="app"><aside class="side"></aside><main class="main">';
const repeat=(s,n)=>Array.from({length:n},()=>s).join('');
const catalog='<section id="catalogDigital" class="screen"><div class="catalog-center-hero"><div><h2>Catálogo Digital</h2></div><div class="catalog-center-actions"><button class="btn">Atualizar</button></div></div><div class="catalog-center-kpis">'+repeat('<div class="card catalog-center-kpi"><span>Prontos</span><strong>150</strong></div>',6)+'</div><div class="catalog-center-grid"><div class="card">Gestão</div><div class="card">Pré-visualização</div></div><div class="catalog-center-workflow">'+repeat('<button class="catalog-center-step">Consultar publicação</button>',4)+'</div><div class="catalog-quick-actions">'+repeat('<button class="catalog-quick-action"><b>Abrir módulo</b><small>Visualizar</small></button>',3)+'</div></section>';
const delivery='<section id="delivery" class="screen"><div class="delivery-summary">'+repeat('<div class="card delivery-kpi"><span>Entregas</span><strong>8</strong></div>',4)+'</div><div class="card"><div id="deliveryZonesRowsV197"><p><span>Castelejo · 1,00 €</span><button class="btn">Editar</button></p></div><form id="deliveryZonesFormV197"><div class="field"><label>Localidade</label><input></div><div class="field"><label>Portes</label><input></div><div class="field"><label>Estado</label><select><option>Ativo</option></select></div><div><button class="btn">Guardar</button></div></form></div><div class="card delivery-calendar-pro"><div class="capacity-head-pro"><div class="capacity-nav"><button class="btn">Hoje</button></div></div><div class="capacity-month-kpis">'+repeat('<div class="card capacity-kpi-card"><span>Mês</span><b>2</b></div>',4)+'</div><div id="shopCapacityAgenda"><div class="capacity-calendar-pro"><div class="capacity-weekdays">'+repeat('<b>Seg</b>',7)+'</div></div></div></div></section>';
const campaigns='<section id="campaigns" class="screen"><div class="campaign-links-v1856">'+repeat('<button><b>Calendário</b><small>Planear datas</small></button>',4)+'</div><div class="campaign-kpis">'+repeat('<div class="card campaign-kpi"><b>3</b></div>',3)+'</div><div class="campaign-grid"><div class="card campaign-card"><div class="form-grid"><div class="field span2"><label>Título</label><input></div><div class="field"><label>Tipo</label><select><option>Campanha</option></select></div><div class="field"><label>Público</label><select><option>Catálogo</option></select></div></div></div><div class="card campaign-card"><div class="campaign-preview"><div class="campaign-preview-body">Mensagem de teste para pré-visualizar</div></div></div></div></section>';
const commercial='<section id="commercialCalendar" class="screen"><div class="commercial-v1850"><div class="commercial-kpis-v1850">'+repeat('<div class="card commercial-kpi-v1850"><span>Ocasiões</span><strong>2</strong></div>',4)+'</div><div class="commercial-tools-v1850"><div class="field"><label>Pesquisar</label><input></div><div class="field"><label>Estado</label><select><option>Todas</option></select></div></div><div class="commercial-list-v1850">'+repeat('<article class="card commercial-card-v1850"><div class="commercial-card-head-v1850"><h3>Natal 2026</h3></div></article>',2)+'</div></div></section>';
const email='<section id="email" class="screen"><div class="card"><div class="email177-toolbar"><div class="email177-tabs">'+repeat('<button class="email177-tab">Recebidos</button>',3)+'</div><input class="email177-search" placeholder="Pesquisar mensagens"><button class="email1711-search-clear">Limpar</button><div class="email1711-search-meta">10 resultados</div></div><div class="email1715-compose"><div class="email1715-compose-head">Nova mensagem</div><div class="email1715-compose-body hidden"><div class="form-grid"><div class="field"><input></div></div></div></div><div class="email177-list"><button class="email177-row"><div><b>Mensagem importante com assunto longo para testar a quebra de linha</b><small>Cliente fictício</small></div><time>19/11</time></button></div></div></section>';
const html=base+catalog+delivery+campaigns+commercial+email+'</main></div></body></html>';
const nr=s=>s.trim().split(/\s+/).filter(Boolean).length;
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1440,1024,800,390]){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  await page.setContent(html);
  await page.addStyleTag({path:path.resolve(__dirname,'..','backoffice-visual.css')});
  const v=await page.evaluate(()=>{
   const $=s=>document.querySelector(s),cs=s=>getComputedStyle($(s));
   const grid=s=>cs(s).gridTemplateColumns.split(/\s+/).filter(Boolean).length;
   const w=s=>$(s).clientWidth;
   return {cat:w('#catalogDigital'),catKpis:grid('#catalogDigital .catalog-center-kpis'),catGrid:grid('#catalogDigital .catalog-center-grid'),catWorkflow:grid('#catalogDigital .catalog-center-workflow'),delivery:w('#delivery'),deliveryKpis:grid('#delivery .delivery-summary'),capacityKpis:grid('#delivery .capacity-month-kpis'),capacityScroll:$('#shopCapacityAgenda').scrollWidth-$('#shopCapacityAgenda').clientWidth,campaign:w('#campaigns'),campaignGrid:grid('#campaigns .campaign-grid'),campaignLinks:grid('#campaigns .campaign-links-v1856'),commercial:w('#commercialCalendar'),commercialKpis:grid('#commercialCalendar .commercial-kpis-v1850'),commercialList:grid('#commercialCalendar .commercial-list-v1850'),email:w('#email'),emailToolbar:grid('#email .email177-toolbar'),emailMessageWhiteSpace:cs('#email .email177-row b').whiteSpace,hiddenCompose:cs('#email .email1715-compose-body').display,overflow:document.querySelector('.main').scrollWidth-document.querySelector('.main').clientWidth};
  });
  const catK=v.cat<=475?1:v.cat<=1090?2:3;
  assert.equal(v.catKpis,catK,'Catálogo KPIs: '+JSON.stringify({width,v}));
  assert.equal(v.catGrid,v.cat<=1090?1:2,'Catálogo painéis: '+JSON.stringify({width,v}));
  assert.equal(v.catWorkflow,v.cat<=350?1:v.cat<=1090?2:4,'Catálogo fluxo: '+JSON.stringify({width,v}));
  // Depois de concentrar a navegação, a gestão usa apenas Produtos e Catálogos PDF.
  const pair=await page.locator('#catalogDigital .catalog-center-workflow').evaluate(grid=>{
   grid.replaceChildren(...Array.from(grid.children).slice(0,2));
   return getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length;
  });
  assert.equal(pair,v.cat<=350?1:2,'Gestão com dois atalhos a '+width+' px');
  if(width===390){
   await page.setViewportSize({width:320,height:900});
   const narrow=await page.locator('#catalogDigital .catalog-center-workflow').evaluate(grid=>
    getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length);
   assert.equal(narrow,1,'Os dois atalhos devem ficar empilhados no telemóvel estreito');
  }
  assert.equal(v.deliveryKpis,v.delivery<=475?1:v.delivery<=950?2:4,'Entregas: '+JSON.stringify({width,v}));
  assert.equal(v.capacityKpis,v.delivery<=475?1:v.delivery<=950?2:4,'Capacidade: '+JSON.stringify({width,v}));
  assert.equal(v.campaignGrid,v.campaign<=1090?1:2,'Campanhas: '+JSON.stringify({width,v}));
  assert.equal(v.campaignLinks,v.campaign<=350?1:v.campaign<=1090?2:4,'Campanhas atalhos: '+JSON.stringify({width,v}));
  assert.equal(v.commercialKpis,v.commercial<=475?1:v.commercial<=850?2:4,'Calendário KPIs: '+JSON.stringify({width,v}));
  assert.equal(v.commercialList,v.commercial<=1090?1:2,'Calendário: '+JSON.stringify({width,v}));
  assert.equal(v.emailMessageWhiteSpace,'normal','Assunto truncado: '+JSON.stringify({width,v}));
  assert.equal(v.hiddenCompose,'none','Formulário oculto tornou-se visível');
  assert.ok(v.overflow<=2,'Extravasamento horizontal da página: '+JSON.stringify({width,v}));
  if(v.delivery<650)assert.ok(v.capacityScroll>0,'Vista de sete dias perdeu scroll lateral: '+JSON.stringify({width,v}));
  await page.close();
 }
 // Fase 5: prove the three removed declarations are equivalent to the previous CSS.
 const css=require('node:fs').readFileSync(path.resolve(__dirname,'..','backoffice-visual.css'),'utf8');
 const restorations=[[" @container (max-width: 590px) {\n","  .app #catalogDigital .catalog-center-workflow{grid-template-columns:repeat(2,minmax(0,1fr))}\n"],["  .app #campaigns .campaign-card .form-grid{grid-template-columns:minmax(0,1fr)}\n","  .app #campaigns .campaign-links-v1856{grid-template-columns:repeat(2,minmax(0,1fr))}\n"],["  .app #digitalStats #launchCampaignCardV1813 .form-grid>.field{grid-column:1/-1}\n","  .app #publication .publication-search-card-v1925 .publication-tools-v1812{grid-template-columns:minmax(0,1fr)}\n"]];
 let previous=css;
 for(const [anchor,rule] of restorations){
  assert.equal(previous.split(anchor).length,2,'CSS equivalence anchor changed');
  previous=previous.replace(anchor,()=>anchor+rule);
 }
 const publication='<section id="publication" class="screen"><div class="card publication-search-card-v1925"><div class="publication-tools-v1812"><input aria-label="Pesquisar"><select aria-label="Estado"><option>Todos</option></select></div></div></section>';
 const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
 await page.route('**/*',r=>r.abort());
 await page.setContent(html.replace('</main>',publication+'</main>'));
 const style=await page.addStyleTag({content:css});
 const measure=()=>page.evaluate(()=>{
  const out={};
  for(const s of ['#catalogDigital .catalog-center-workflow','#campaigns .campaign-links-v1856','#publication .publication-tools-v1812']){
   const el=document.querySelector(s),c=getComputedStyle(el),r=el.getBoundingClientRect();
   out[s]={columns:c.gridTemplateColumns,width:r.width,height:r.height,children:[...el.children].map(n=>{const b=n.getBoundingClientRect();return [b.x-r.x,b.y-r.y,b.width,b.height]})};
  }
  return out;
 });
 // Sweep both sides of each affected container threshold, with sidebar and full-width content.
 for(const width of [320,350,351,475,476,520,521,590,591,650,651,760,761,800,1024,1090,1091,1250,1440]){
  await page.setViewportSize({width,height:900});
  for(const sidebar of [true,false]){
   await page.evaluate(v=>{document.querySelector('.app').style.gridTemplateColumns=v?'205px minmax(0,1fr)':'minmax(0,1fr)';document.querySelector('.side').style.display=v?'block':'none'},sidebar);
   await style.evaluate((el,s)=>el.textContent=s,previous);
   const before=await measure();
   await style.evaluate((el,s)=>el.textContent=s,css);
   const after=await measure();
   assert.deepEqual(after,before,'Fase 5: grid changed at '+JSON.stringify({width,sidebar}));
  }
 }
 await page.close();
 console.log('PASS Fase 5: equivalência das três grelhas em 38 combinações sintéticas de largura e menu');
 console.log('PASS: Catálogo Digital, Entregas, Campanhas, Calendário Comercial e Email — 1440/1024/800/390px');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
