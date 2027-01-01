'use strict';
// Gera uma página autónoma. Apenas a apresentação de Hoje é partilhada com o Backoffice.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = file => fs.readFileSync(file, 'utf8');
const here = file => read(path.join(__dirname, file));

function between(text, start, end) {
  const i = text.indexOf(start);
  const j = end ? text.indexOf(end, i + start.length) : text.length;
  assert(i >= 0 && j > i, 'Secção de Hoje em falta em ' + start);
  return text.slice(i, j);
}

function styles(source) {
  const allowed = new Set(['dashboard-compact-ui.css', 'order-profitability-v1.css',
    'layout-refinement.css', 'backoffice-visual.css', 'tablet-navigation.css', 'module-search-shortcut.css']);
  const chunks = [];
  for (const section of [source.slice(0,source.indexOf('</head>')), between(source,'<style id="artessencia-v1-overrides"')]) {
    const markup = section.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    for (const match of markup.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|<link[^>]*?href="([^"]+\.css)(?:\?[^"]*)?"[^>]*>/gi)) {
      if (match[1]) chunks.push(match[1].split('/* Login Cloud obrigatório')[0]);
      const name = match[2]?.replace(/^\.\//,'');
      if (allowed.has(name)) chunks.push(read(name));
    }
  }
  chunks.push(read('task-manager-v2.css'), read('dashboard-delivery-focus-v19165.css'), read('dashboard-week-v1.css'), read('dashboard-board-v1.css'), read('dashboard-workshop-v1.css'), read('dashboard-supplies-v1.css'), read('dashboard-finance-v1.css'), read('dashboard-products-v1.css'), read('dashboard-clients-v1.css'), read('dashboard-quotes-v1.css'), read('dashboard-sales-v1.css'), read('dashboard-cash-v1.css'), read('dashboard-funds-v1.css'), read('dashboard-pricing-v1.css'), read('dashboard-navigation-v1.css'));
  chunks.push(read('backoffice-typography.css'));
  assert(chunks.some(css => css.includes('--hoje-ink')));
  return chunks.map(css => '<style>' + css.replace(/url\((?!data:)[^)]*\)/gi,'none') + '</style>').join('');
}

function agenda() {
  const pickup = read('order-pickup-notice-v1.js');
  const ui = read('order-pickup-notice-ui-v1.js');
  // Apenas a consulta da agenda. Sem criação de mensagens, contactos ou registos.
  return [
    'window.ArtEssenciaOrderPickupNotice = (function(){' +
      between(pickup,'  function eligible(', '  function prepare(') +
      between(pickup,'  function tracking(', '  function record(') +
      between(pickup,'  function agenda(', '  return Object.freeze(') +
      'return {eligible, appointment, tracking, agenda};})();',
    '(function(root){' + between(ui,' function renderAgenda').replace('{mount,renderAgenda}','{renderAgenda}')
  ];
}

function scripts(source) {
  const part = (start,end) => between(source,start,end);
  const line = start => part(start, '\n');
  const block = name => part('function '+name+'(', '\n}')+'\n}';
  const dashboard = [
    here('exemplos.js'), block('reportOrderFinanceV20261202'),
    part('function moduleTermV1(s)', 'function updateTopDateTimeV1906()'),
    line('function normalizeOrderSearchV1928('), line('function euro(v){'), line('function pct(v){'), line('function escapeHtml(s){'),
    part('function completed(o){','function normalizePhone(v){'),
    line('function renderTrend(){'), block('dashboardKpiGo'),block('dashboardUniqueOrderV1'),block('orderDeliverySortKeyV1940'),
    part('function renderPickupAgendaV1(){','function saleProductFilterOptionsV1754()'),
    part('function renderReceivables(){','function parseMixBoxCaps('),
    part('function productBelowMarginV1(p){','function smartAlertProductsFilterV1811('),
    part('function renderSmartAlertsV1810(){','// O rascunho é só uma cópia temporária'),
    block('globalSearchKeyV142'),
    part('function dashboardProductionPendingV1(', 'function renderPickupAgendaV1('),
    line('function orderAlreadyProducedIds('), line('function stockByName('),
    part('function materialUnitCost(', 'function productEditionExtraLaborCost('),
    part('function productNullableNumberV110(', 'function productLaborCostV110('),
    block('normalizeProductAvailabilityV1244'),block('recipeLinesForCodeV1805'),
    line('let editingProductCodeV147=null;'),line('let newProductRecipeDraftV1805='),
    ...['productCostBreakdownV110','calculatedProductCost','artessenciaPricingRoundStepV1251',
     'artessenciaPriceHealthV1251','productTechSheetStateV146','productUsableV1803',
     'productPublicDescriptionV1762','productCompletenessV1762','publicationExpectedPublicV1812',
     'productEditionIdsV138','visualProductImageV192'].map(n=>line('function '+n+'(')),
    part('function normalizePhone(v){','function customerWhatsAppPhone(v)'),
    part('function quoteCalc(q){','function quoteStatusOptions(cur)'),
    line('function stockTargetValueV135('),line('function purchaseStatusV135('),line('function purchaseIsTestVoidedV1770('),
    line('function productArchivedV1803('), line('function productionProductForLineV130('), line('function productManufacturedV130('),
    ...['orderSnapshotLineV1757','productionRecipeForOrderLineV1757','productionOrderNeedsV12632',
      'productionOtherCommitmentsV20261021','productionActiveCommitmentOrdersV136','catalogReservedBagsV1',
      'productionMissingRecipesV1757','productionUnresolvedLinesV148','directOrderLineInstructionsV19158',
      'receivablesPositionV19223','productionLisbonTodayV1','productionReadyOnlyV1',
      'productionLineIgnoredV148','orderPackagingStockNeedV1757','catalogBagNeedsV1'].map(block)
  ].join('\n').replace('const lb=localStorage.getItem(LAST);','const lb=null;');
  const runtime = [
    ...agenda(), dashboard,
    read('funds-ledger-v1.js').split('function renderCoverage(')[0]+
      between(read('funds-ledger-v1.js'),'window.aeFundsSnapshotV1=', 'window.aeFundsCalculateV1929=')+'})();',
    '(function(){'+between(read('ready-stock.js'),' function inventory(runs,orders){',' // FIFO is a valuation view only.')+
      'window.readyStockInventory=()=>inventory(db.productionRuns,db.orders);})();',
    read('product-inventory-v1.js'),read('product-cost-review-v1.js'),read('dashboard-products-v1.js'),
    read('client-links-v1.js'), read('client-history-v1.js'), read('dashboard-clients-v1.js'),
    read('quote-tracking-v1.js'), here('simular-orcamentos.js'), read('dashboard-quotes-v1.js'),
    read('dashboard-board-v1.js'), read('dashboard-workshop-v1.js'), read('dashboard-supplies-v1.js'), read('dashboard-finance-v1.js'), read('quick-sale-v1.js'), read('dashboard-sales-v1.js'), read('daily-cash-v1.js'), read('dashboard-cash-v1.js'), read('monthly-funds-v1.js'), read('dashboard-funds-v1.js'), read('pricing-simulation-v1.js'), read('dashboard-pricing-v1.js'), read('dashboard-navigation-v1.js'), read('dashboard-week-v1.js'), read('dashboard-compact-ui.js').split('/* Planeamento Cloud:')[0],
    read('dashboard-delivery-focus-v19165.js'), read('tablet-navigation.js'),
    '(function(){' + between(read('module-search-shortcut.js'),' function init(){').replace('initCommercialHub();',''),
    "document.addEventListener('DOMContentLoaded',installSample,{once:true});"
  ];
  return runtime.map(code => {
    assert(!/<\/script/i.test(code));
    new vm.Script(code);
    return '<script>'+code+'</script>';
  }).join('');
}

module.exports = function build() {
  const env = process.env;
  assert(env.VERCEL_ENV === 'preview' && env.VERCEL_TARGET_ENV !== 'production' &&
    ['ensaio/hoje-fase1-20261229','ensaio/backoffice-modulos-19331','ensaio/backoffice-modulos-19332','ensaio/backoffice-modulos-19333','ensaio/backoffice-modulos-19334','ensaio/backoffice-modulos-19335','ensaio/backoffice-modulos-19336','ensaio/backoffice-modulos-19337','ensaio/backoffice-modulos-19338','ensaio/backoffice-modulos-19339','ensaio/backoffice-modulos-19340','ensaio/backoffice-modulos-19341','ensaio/backoffice-modulos-19342','ensaio/backoffice-foco-legibilidade-19343','ensaio/backoffice-modulos-19344','ensaio/backoffice-modulos-19345','ensaio/backoffice-modulos-19346','ensaio/backoffice-modulos-19347','ensaio/backoffice-modulos-19348','ensaio/backoffice-modulos-19349','ensaio/backoffice-modulos-19350','ensaio/backoffice-modulos-19351','ensaio/backoffice-modulos-19352','ensaio/backoffice-modulos-19353','ensaio/backoffice-modulos-19354','ensaio/backoffice-modulos-19355','ensaio/backoffice-modulos-19356','ensaio/backoffice-modulos-19357','ensaio/backoffice-modulos-19358','ensaio/backoffice-modulos-19359','ensaio/backoffice-modulos-19360','ensaio/backoffice-modulos-19361','ensaio/backoffice-modulos-19362','ensaio/backoffice-modulos-19363','ensaio/backoffice-modulos-19364','ensaio/backoffice-modulos-19365','ensaio/backoffice-modulos-19366','ensaio/backoffice-modulos-19367','ensaio/backoffice-modulos-19368','ensaio/backoffice-modulos-19369','ensaio/backoffice-modulos-19370','ensaio/backoffice-modulos-19371','ensaio/backoffice-modulos-19372','ensaio/backoffice-modulos-19373','ensaio/backoffice-modulos-19374','ensaio/backoffice-modulos-19375','ensaio/backoffice-modulos-19376','ensaio/backoffice-modulos-19377','ensaio/backoffice-modulos-19378','ensaio/backoffice-modulos-19379','ensaio/backoffice-modulos-19380','ensaio/backoffice-modulos-19381','ensaio/backoffice-modulos-19382','ensaio/backoffice-modulos-19383','ensaio/backoffice-modulos-19384','ensaio/backoffice-modulos-19385','ensaio/backoffice-modulos-19386','ensaio/backoffice-modulos-19387','ensaio/backoffice-modulos-19388'].includes(env.VERCEL_GIT_COMMIT_REF), 'Demonstração reservada ao ensaio do painel');
  // Ler a origem antes dos ajustes de autenticação. Nunca incluir a página de entrada.
  const source = read('index.html');
  const logo = 'data:image/svg+xml;base64,' + fs.readFileSync('brand-artessencia-transparente.svg').toString('base64');
  const app = between(source, '<div class="app">\n<aside class="sidebar">', '  <section id="sale" class="screen">')
    .replace('brand-artessencia-transparente.svg',logo) + '</main></div>';
  const frame = `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>ArtEssencia · Painel · Pré-visualização</title>${styles(source)}
<style>
#readOnly{border:1px solid #d5c9b9;border-radius:20px;max-width:min(420px,92vw);width:100%;padding:22px;color:#433528;background:#fffcf6;overflow-wrap:anywhere}
#readOnly::backdrop{background:#33231773}#readOnly h2{font:normal 25px Georgia}#readOnly small{color:#88442f;font-size:11px;letter-spacing:1px}
#readRows p{padding:10px 0;margin:0;border-top:1px solid #eadfd4}#readClose{margin-top:12px;min-height:44px;background:#783b29;color:white}
#demoSteps{padding:10px 0 0;border-top:1px solid #e4d8c8}#demoSteps p{margin:0 0 8px;line-height:1.45;color:#6b513d;font-size:13px}#demoSteps button{border:1px solid #ddccbd;border-radius:11px;background:#fffcf6;color:#633f2c;padding:9px 13px;font:600 13px system-ui;min-height:44px;cursor:pointer;margin:0 3px 4px 0}#demoSteps #demoAdvance{background:#436043;color:white;border:0}
#demoSteps[hidden],#demoSteps button[hidden]{display:none!important}
</style></head><body>${app}
<dialog id="readOnly" aria-labelledby="readTitle"><small>ARTESSENCIA · EXEMPLO SEM GRAVAÇÃO</small>
<h2 id="readTitle"></h2><p id="readDesc"></p><div id="readRows"></div>
<div id="demoSteps" hidden><p id="demoStatus" role="status"></p><button id="demoAdvance" type="button"></button>
<button id="demoUndo" type="button">Desfazer</button></div>
<button id="readClose" class="btn" type="button">Voltar</button></dialog>
${scripts(source)}</body></html>`;
  const shell = here('moldura.html');
  assert(shell.includes('sandbox="allow-scripts" srcdoc="<!--frame-->"'));
  assert(shell.includes("connect-src 'none'") && !shell.includes('allow-same-origin'));
  const check = shell + frame.replace(logo,'');
  assert(!/:\/\/|@import|<script[^>]+src=|<input[^>]*password|sb_(publishable|secret)_|eyJ[A-Za-z0-9_-]{18,}\./i.test(check),
    'Referência externa ou configuração inesperada na demonstração');
  assert(!/\b(fetch|setItem|localStorage|sessionStorage|indexedDB|sendBeacon|XMLHttpRequest|supabase|sendEmail|eval|WebSocket|serviceWorker)\b|document\.cookie/i.test(check),
    'A demonstração não pode utilizar rede nem armazenamento');
  const escaped = frame.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  fs.writeFileSync('public/hoje.html',shell.replace('<!--frame-->', () => escaped));
};
