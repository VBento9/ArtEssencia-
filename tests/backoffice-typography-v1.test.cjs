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
