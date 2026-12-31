const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const sheet = 'backoffice-typography.css';
const css = read(sheet);

test('Tipografia disponível no ecrã, na cache e no painel de ensaio', () => {
  const page = read('index.html');
  assert.equal(page.split('href="' + sheet + '" media="screen"').length, 2);
  assert(page.indexOf(sheet) > page.indexOf('artessencia-v1768-clientes-tablet-breakpoint'));
  const core = JSON.parse(read('sw.js').match(/const CORE=(\[.*?\]);/)[1]);
  assert.equal(core.filter(asset => asset === '/' + sheet).length, 1);
  assert(read('scripts/hoje-ensaio/build.cjs').includes("read('" + sheet + "')"));
});

test('As fontes são locais e a folha fica limitada ao ecrã', () => {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assert.match(clean, /^@media screen\s*\{/);
  let depth = 0;
  for (const [i, token] of clean.split('').entries()) {
    if (token === '{') depth++;
    if (token === '}') {
      depth--;
      if (i !== clean.length - 1) assert(depth > 0);
    }
  }
  assert.equal(depth, 0);
  assert.doesNotMatch(clean, /@import|@font-face|url\(|@media print|\bdisplay\s*:|\bvisibility\s*:/i);
  assert.match(clean, /--ae-ui-font:\s*system-ui/);
  assert.match(clean, /--ae-note-size:\s*0?\.8125rem/);
  assert.match(clean, /--ae-value-size:\s*1rem/);
});

test('Montantes podem quebrar linha e mantêm algarismos alinhados', () => {
  const values = css.split('}').find(rule => rule.includes('.client-metrics strong'));
  for (const selector of ['.ae-order-fact b', '.cash-table td:nth-child(5) strong', '.quotes-history-table-v1730']) {
    assert(values.includes(selector));
  }
  assert.match(values, /font-variant-numeric:\s*tabular-nums/);
  assert.match(values, /overflow-wrap:\s*anywhere/);
  assert.match(values, /white-space:\s*normal/);
  assert.doesNotMatch(css, /word-break:\s*break-all/);
});

test('O formulário manual preserva os critérios de pesquisa e dá espaço aos textos longos', () => {
  const page = read('index.html');
  const search = page.match(/<input\b[^>]*\bid="emailSearchV177"[^>]*>/g);
  assert.equal(search?.length, 1);
  assert.match(search[0], /placeholder="Pesquisar mensagens…"/);
  assert.match(search[0], /aria-label="[^"]*assunto, email, conteúdo, cliente, encomenda ou orçamento"/);
  assert.match(search[0], /oninput="renderEmailModuleV177\(\)"/);
  assert.match(css, /\.legal-doc-v1286 textarea\s*\{[^}]*min-height:\s*11\.25rem;[^}]*resize:\s*vertical/);
});

test('As tarefas podem mudar de linha sem esconder separadores ou o menu de ações', () => {
  const tasks = read('task-manager-v2.js');
  assert(tasks.includes("node('div','ae-tm-tabs')"));
  assert.match(css, /#aeTaskManagerV2 \.ae-tm-tabs\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /\.ae-tm-more > summary\s*\{[^}]*min-width:\s*44px/);
  assert.match(css, /\.ae-tm-tab,\.ae-tm-day,\.ae-tm-week-choice\)\s*\{[^}]*min-height:\s*44px/);
});

test('Os campos da biblioteca e da venda direta preservam os controlos de seleção', () => {
  const inputs = css.split('}').find(rule => rule.includes('.fl-quick-use input'));
  assert(inputs.includes('#directSalePOS'));
  assert(inputs.includes('#readyStockDialog'));
  assert(inputs.includes('input:not([type=checkbox],[type=radio],[type=hidden])'));
  assert.match(inputs, /font-size:\s*var\(--ae-value-size\)/);
  assert.match(inputs, /min-height:\s*44px/);
});

test('O menu móvel acompanha os módulos adicionados depois de a barra arrancar', () => {
  const page = read('index.html');
  const start = page.indexOf('function mobileModulesV1(');
  const end = page.indexOf('(function initUXQuickNav', start);
  assert(start > 0 && end > start);
  const modules = require('node:vm').runInNewContext(page.slice(start, end) + '\nmobileModulesV1');
  const item = (page, name) => ({
    dataset: { page },
    closest: selector => selector === '[hidden]' ? null : { querySelector: () => ({ textContent: 'Visão geral' }) },
    querySelector: () => ({ textContent: name })
  });
  const buttons = [item('dashboard', 'Dashboard')];
  const nav = { querySelectorAll: selector => {
    assert.equal(selector, 'button[data-page]');
    return buttons;
  } };
  assert.equal(modules(nav).length, 1);
  buttons.push(item('taskPlanning', ' Planeamento de Tarefas '));
  const result = modules(nav);
  assert.equal(result.length, 2);
  assert.equal(result[1].id, 'taskPlanning');
  assert.equal(result[1].name, 'Planeamento de Tarefas');
  assert.equal(result[1].group, 'Visão geral');
  buttons[0].disabled = true;
  buttons[1].closest = selector => selector === '[hidden]' ? {} : null;
  assert.equal(modules(nav).length, 0);
  assert.match(page.slice(end), /function render\(\)\s*\{[^}]*mobileModulesV1\(nav\)\.filter/);
});

test('As pesquisas compactas de venda e custos mantêm os critérios e os eventos existentes', () => {
  const page = read('index.html');
  for (const [id, label, handler] of [
    ['saleProductSearchV1754', 'Pesquisar produtos por nome, código, tipo, grupo ou coleção', 'renderPicker()'],
    ['recipeProductSearchInputV1763', 'Pesquisar produto por nome, código ou tipo', 'renderRecipeProductResultsV1763()'],
    ['recipeMaterialSearchInputV1758', 'Pesquisar material por nome, fornecedor ou referência', 'filterRecipeMaterialsV1758()']
  ]) {
    const matches = page.match(new RegExp('<input[^>]* id="' + id + '"[^>]*>', 'g'));
    assert.equal(matches?.length, 1, id);
    assert(matches[0].includes('aria-label="' + label + '"'));
    assert(matches[0].includes('oninput="' + handler + '"'));
  }
  assert.match(page, /id="saleClient" list="clientSuggestions"[^>]+oninput="handleSaleClientInputV1756\(\)/);
});

test('O carrinho dá espaço ao total e as sugestões de cliente mantêm o foco visível', () => {
  assert.match(css, /\.sale-client-match-v1756:focus-visible\s*\{[^}]*outline:/);
  assert.match(css, /#cart\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(css, /#cart \.sale-cart-row-v1754 > \.sale-cart-line-total-v1754\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(css, /\.sale-cart-mini-field-v1754 input\s*\{[^}]*min-height:\s*44px/);
});

test('Os filtros da lista de produtos mantêm a opção universal depois de atualizar os valores', () => {
  const page = read('index.html');
  for (const [id, label, builder] of [
    ['productCatalogGroupFilterV191', 'Todas as categorias', 'updateCatalogFiltersV191'],
    ['productTagFilterV1753', 'Todos os grupos', 'updateProductTagFilterV1753'],
    ['productCollectionFilterV1752', 'Todas as coleções', 'updateProductCollectionFilterV1752']
  ]) {
    const option = '<option value="all">' + label + '</option>';
    assert(page.split('id="' + id + '"')[1].split('</select>')[0].includes(option), id);
    const start = page.indexOf('function ' + builder + '(');
    assert(start >= 0);
    assert(page.slice(start, page.indexOf('\nfunction ', start + 1)).includes(option), id);
  }
  const select = {
    value: 'Grupo B',
    set innerHTML(html) {
      this.options = Array.from(html.matchAll(/<option value="([^"]+)">/g), m => ({value: m[1]}));
      this.value = this.options[0].value;
    }
  };
  const code = page.match(/function updateProductTagFilterV1753\(products\)\{.*\}/)[0];
  const update = require('node:vm').runInNewContext(code + '\nupdateProductTagFilterV1753', {
    document: { getElementById: id => id === 'productTagFilterV1753' ? select : null },
    escapeAttr: String, escapeHtml: String
  });
  update([{ tagsV1753: ['Grupo B', 'Grupo A'] }]);
  assert.equal(select.value, 'Grupo B');
  update([{ tagsV1753: ['Grupo A'] }]);
  assert.equal(select.value, 'all');
});

test('As pesquisas das listas mantêm as instruções completas e os eventos existentes', () => {
  const page = read('index.html');
  for (const [id, detail, action] of [
    ['purchaseSearch', 'referência ou nota', 'renderPurchases()'],
    ['cashSearch', 'meio de pagamento', 'renderCash()'],
    ['receivablesSearchV19223', 'artigo ou fragrância', 'renderReceivablesOverviewV19223()'],
    ['productSearch', 'grupo ou coleção', 'renderProducts()']
  ]) {
    const input = page.match(new RegExp('<input[^>]* id="' + id + '"[^>]*>', 'g'));
    assert.equal(input?.length, 1, id);
    assert(input[0].includes('oninput="' + action + '"'));
    assert.match(input[0], new RegExp('aria-(label|description)="[^"]*' + detail));
  }
  assert.match(read('quote-history-compact-v1965.js'), /aria-description="[^"]*nome, referência, contacto ou data/);
});

test('Publicação mantém os estados e descreve os filtros abreviados', () => {
  const page = read('index.html');
  const filter = page.match(/<select id="publicationFilterV1812"[^>]*>.*?<\/select>/)[0];
  assert.match(filter, /onchange="publicationFilterChangedV1925\(\)"/);
  assert.deepEqual(Array.from(filter.matchAll(/<option value="([^"]+)"/g), m => m[1]), [
    'all', 'inactive', 'published', 'hidden', 'issues', 'divergent', 'visible', 'outside',
    'concealed', 'absent', 'photo', 'price', 'tech', 'pending', 'archived', 'archived-public'
  ]);
  assert.match(filter, /value="divergent"[^>]*aria-label="Divergências locais \(inclui arquivo\)"/);
  assert.match(filter, /value="visible"[^>]*aria-label="Visíveis na consulta \(inclui edições\)"/);
  assert.match(page, /id="publicationSearchV1812"[^>]*aria-description="[^"]*nome, código, categoria ou coleção\."[^>]*oninput="publicationFilterChangedV1925\(\)"/);
  assert.match(page, /id="commercialSearchV1850"[^>]*oninput="renderCommercialCalendarV1850\(\)"/);
});

test('Estatísticas só apresentam os dois campos de data no período personalizado', () => {
  const page = read('index.html');
  const nodes = {digitalStatsPeriodV1795: {value: 'custom'}};
  const dates = ['digitalStatsFromWrapV1795', 'digitalStatsToWrapV1795'];
  for (const id of dates) {
    assert(page.includes('id="' + id + '" style="display:none"'));
    nodes[id] = {style: {display: 'none'}};
  }
  const code = page.match(/function digitalStatsPeriodChangedV1795\(\)\{[\s\S]+?\n\}/)[0];
  const calls = [];
  const change = require('node:vm').runInNewContext(code + '\ndigitalStatsPeriodChangedV1795', {
    document: {getElementById: id => nodes[id]},
    digitalStatsStateV1795: {}, digitalStatsRequestV1938: 0,
    renderDigitalStatsV1795: () => calls.push('seleção'),
    loadDigitalStatsV1795: () => calls.push('consulta')
  });
  change();
  assert(dates.every(id => nodes[id].style.display !== 'none'));
  assert.deepEqual(calls, ['seleção']);
  nodes.digitalStatsPeriodV1795.value = '30';
  change();
  assert(dates.every(id => nodes[id].style.display === 'none'));
  assert.deepEqual(calls, ['seleção', 'consulta']);
});

test('O foco de teclado é visível nos menus e nas janelas de detalhe', () => {
  const focus = css.split('}').find(rule => rule.includes('.app .sidebar #nav :is(button[data-page],summary):focus-visible'));
  assert(focus);
  assert(focus.includes('dialog.ae-ux-module-panel'));
  assert(focus.includes('#clientDetailDialog'));
  assert.match(focus, /outline:\s*2px solid/);
  assert.match(css, /\.ae-palette-result\.is-current:focus-visible,[\s\S]*?outline-color:\s*#ffdcad/);
  assert.match(css, /@media \(forced-colors: active\)\s*\{[^}]*outline-color:\s*Highlight/);
});

test('Os textos técnicos longos quebram linha sem alargar os painéis', () => {
  const rule = css.split('}').find(rule => rule.includes('.app #cloud .cloud-log,') && rule.includes('.app #backup .backup-preview {'));
  assert(rule);
  assert.match(rule, /max-width:\s*100%/);
  assert.match(rule, /white-space:\s*pre-wrap/);
  assert.match(rule, /overflow-wrap:\s*anywhere/);
});

test('Capacidade mantém sete colunas na grelha e não altera as regras de entrega', () => {
  const calendar = css.split('}').find(rule=>rule.includes('#shopCapacityAgenda :is(.capacity-weekdays,.capacity-days)')&&rule.includes('756px'));
  assert(calendar);
  assert.match(css, /\.capacity-day-pro\s*\{\s*min-height:\s*144px/);
  const page=read('index.html');
  for(const id of ['setPickupEnabled','setLocalFee','setPostalPrefixes','setLeadDays']) {
    assert.match(page,new RegExp('<input[^>]*(?:id="'+id+'"[^>]*disabled|disabled[^>]*id="'+id+'")'));
  }
  assert.match(css,/\.field label input\[type=checkbox\]\s*\{[^}]*width:\s*20px/);
});

test('Atalhos operacionais e resumos permanecem ligados aos controlos existentes', () => {
  const page=read('index.html');
  assert.match(page,/id="emailComposeToggleV1715"/);
  assert.match(page,/onclick="toggleEmailComposeV1715\(\)"/);
  for(const id of ['aeOpenClientList','aeOpenProductGrid','cartTotal','quoteSubtotal','quoteSavingView'])assert(page.includes('id="'+id+'"'));
  for(const [file,toolbar] of [['purchases-compact-ui.js','aePurchasesToolbar'],['clients-compact-ui.js','aeClientsToolbar']])assert(read(file).includes(toolbar));
  assert.match(css,/#aePurchasesToolbar[\s\S]*?\.orders-flow-clear,[\s\S]*?#emailComposeToggleV1715\s*\{[^}]*min-height:\s*44px/);
  assert.match(css,/\.sale-totalbox-v1727 \.mini strong,[\s\S]*?\.quotes-totalbox-v1730 \.mini strong\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
});

test('Indicadores e avisos de configuração, edições e catálogos mantêm os controlos originais', () => {
  const page=read('index.html');
  for(const id of ['operatingModeBadgeV1420','aprecoImportBadgeV1753','aprecoImportSummaryV1753','specialEditionsSummary'])assert(page.includes('id="'+id+'"'));
  for(const a of ['importAprecoDataV1753()','organizeAprecoProductsV1761(true)','loadSpecialEditionsAdmin(true)','previewMenuPDF()','previewThemedBoxesPDF()'])assert(page.includes('onclick="'+a+'"'));
  assert.match(css,/\.apreco-import-note-v1753,[\s\S]*?\.catalog-document-card p\)\s*\{[^}]*font-size:\s*var\(--ae-note-size\)/);
  assert.match(css,/\.apreco-import-summary-v1753 strong,[\s\S]*?\.special-kpi strong\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
});

test('Avisos operacionais e calendário de encerramento preservam seleção e ações explícitas', () => {
  const page=read('index.html');
  for(const name of ['toggleDeliveryClosureDate','applyDeliveryClosureSelection','clearDeliveryClosureSelection','calculateDeliveryEstimateV1911'])assert(page.includes(name+'('));
  for(const id of ['deliveryQuickClosureBox','deliveryEstimateRowsV1911','productAdvancedToolsV1854','recipeSaveStateV143','pushStatusV12625'])assert(page.includes(id));
  assert.match(css,/\.delivery-quickclose-week,\.delivery-quickclose-days\)\s*\{[^}]*repeat\(7,minmax\(0,1fr\)\)/);
  assert.match(css,/\.delivery-quickclose-day\s*\{[^}]*min-height:\s*44px/);
  assert.match(css,/\.delivery-quickclose-day\.closed::after\s*\{[^}]*white-space:\s*normal/);
});

test('Auditoria preenchida: ligação Caixa íntegra e legibilidade da rentabilidade sem mudanças de destino', () => {
  const page=read('index.html'), layout=read('cash-compact-ui.css');
  assert.match(page, /<a class="btn business-account-launch" href="\/conta\/">Abrir Conta ArtEssencia<\/a>/);
  assert.match(page,/\.business-account \.business-account-launch\s*\{display:none\}/);
  assert.match(layout,/html:not\(\.business-account\) #cash \.cash-hero > div:first-child > a\.business-account-launch\s*\{[^}]*display:inline-flex/);
  assert.match(css,/\.dashboard-profit-card-v1769 :is\(small,em\)[\s\S]*?\.dashboard-profitability-note-v1769 :is\(strong,span\)[\s\S]*?\{[^}]*font-size:\s*var\(--ae-note-size\)/);
  assert.match(css,/\.prod-notes-v130 strong\s*\{[^}]*font-size:\s*var\(--ae-label-size\)/);
});
