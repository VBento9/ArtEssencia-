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
  chunks.push(read('task-manager-v2.css'), read('dashboard-delivery-focus-v19165.css'));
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
      'return {eligible, tracking, agenda};})();',
    '(function(root){' + between(ui,' function renderAgenda').replace('{mount,renderAgenda}','{renderAgenda}')
  ];
}

function scripts(source) {
  const part = (start,end) => between(source,start,end);
  const line = start => part(start, '\n');
  const block = name => part('function '+name+'(', '\n}')+'\n}';
  const dashboard = [
    here('exemplos.js'),
    part('function moduleTermV1(s)', 'function updateTopDateTimeV1906()'),
    line('function euro(v){'), line('function pct(v){'), line('function escapeHtml(s){'),
    part('function completed(o){','function normalizePhone(v){'),
    line('function renderTrend(){'), block('dashboardKpiGo'),
    part('function renderPickupAgendaV1(){','function saleProductFilterOptionsV1754()'),
    part('function renderReceivables(){','function parseMixBoxCaps('),
    part('function productBelowMarginV1(p){','function smartAlertProductsFilterV1811('),
    part('function renderSmartAlertsV1810(){','// O rascunho é só uma cópia temporária'),
    block('globalSearchKeyV142'),
    part('function dashboardProductionPendingV1(', 'function renderPickupAgendaV1('),
    line('function orderAlreadyProducedIds('), line('function stockByName('),
    ...['receivablesPositionV19223','productionLisbonTodayV1','productionReadyOnlyV1',
      'productionLineIgnoredV148','orderPackagingStockNeedV1757','catalogBagNeedsV1'].map(block)
  ].join('\n').replace('const lb=localStorage.getItem(LAST);','const lb=null;');
  const runtime = [
    ...agenda(), dashboard, read('dashboard-compact-ui.js').split('/* Planeamento Cloud:')[0],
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
    env.VERCEL_GIT_COMMIT_REF === 'ensaio/hoje-fase1-20261229', 'Demonstração reservada ao ensaio de Hoje');
  // Ler a origem antes dos ajustes de autenticação. Nunca incluir a página de entrada.
  const source = read('index.html');
  const logo = 'data:image/svg+xml;base64,' + fs.readFileSync('brand-artessencia-transparente.svg').toString('base64');
  const app = between(source, '<div class="app">\n<aside class="sidebar">', '  <section id="sale" class="screen">')
    .replace('brand-artessencia-transparente.svg',logo) + '</main></div>';
  const frame = `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<title>ArtEssencia · Hoje · Pré-visualização</title>${styles(source)}
<style>
#readOnly{border:1px solid #d5c9b9;border-radius:20px;max-width:min(420px,92vw);width:100%;padding:22px;color:#433528;background:#fffcf6;overflow-wrap:anywhere}
#readOnly::backdrop{background:#33231773}#readOnly h2{font:normal 25px Georgia}#readOnly small{color:#88442f;font-size:11px;letter-spacing:1px}
#readRows p{padding:10px 0;margin:0;border-top:1px solid #eadfd4}#readClose{margin-top:12px;min-height:44px;background:#783b29;color:white}
</style></head><body>${app}
<dialog id="readOnly" aria-labelledby="readTitle"><small>ARTESSENCIA · EXEMPLO SEM GRAVAÇÃO</small>
<h2 id="readTitle"></h2><p id="readDesc"></p><div id="readRows"></div>
<button id="readClose" class="btn" type="button">Voltar a Hoje</button></dialog>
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
