'use strict';
// node tests/ofertas-ensaio.cjs [--browser] · só dados fictícios e pedidos intercetados.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const os = require('node:os');
const {createHash} = require('node:crypto');
const build = require.resolve('../scripts/ofertas-ensaio/build.cjs');
const sample = require('../scripts/ofertas-ensaio/amostra.json');
const envBase = {
  VERCEL_ENV:'preview', VERCEL_TARGET_ENV:'preview',
  VERCEL_GIT_COMMIT_REF:'feature/ofertas-e-ocasioes-20261221'
};
const api = 'https://thqhyetvxledlgjdtmzp.supabase.co';
const envOnline = {UIUX_ISOLATED_SUPABASE_URL:api, UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_'+'ficticia'};
const target = 'https://art-essencia-catalogo-' + 'x'.repeat(9) + '-vascobento9-4541.vercel.app/';
function compile(options = {}) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-preview-'));
  try {
    execFileSync(process.execPath,['-e','require(process.argv[1])()',build],{
      env:{...envBase,...options},cwd,stdio:'pipe'
    });
    const output = path.join(cwd,'public');
    assert.deepEqual(fs.readdirSync(output),['index.html']);
    const html = fs.readFileSync(path.join(output,'index.html'),'utf8');
    assert(!/storage\.|supabase-js|<script src=|serviceWorker|artessenciatlier\.pt/i.test(html));
    for (const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      const hash = createHash('sha256').update(script).digest('base64');
      assert(html.includes("'sha256-" + hash + "'"));
    }
    return html;
  } finally { fs.rmSync(cwd,{recursive:true,force:true}); }
}
for (const options of [{VERCEL_ENV:'production'},{VERCEL_TARGET_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'}]) {
  assert.throws(() => compile(options), /ramo de ensaio/);
}
const local = compile();
assert(local.includes("connect-src 'none'") && local.includes('Ensaio local'));
assert(!/supabase\.co|<form\b|\bfetch\(|sb_publishable_/i.test(local));
for (const options of [
  {...envOnline,UIUX_ISOLATED_SUPABASE_URL:'https://outra.invalid'},
  {...envOnline,UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY:'outra'},
  {...envOnline,UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY:''},
  {AE_OFFERS_PREVIEW_URL:target}
]) assert(compile(options) === local);
const noLink = compile(envOnline);
for (const url of [target+'?teste=1','https://outra.invalid/',target.slice(0,-1)+'.invalid/']) {
  assert(compile({...envOnline,AE_OFFERS_PREVIEW_URL:url}) === noLink);
}
const online = compile({...envOnline,AE_OFFERS_PREVIEW_URL:target});
assert(online.includes(target) && online.includes('<form id="trialAuth"'));
assert(online.includes('connect-src '+api+'/auth/v1/token '));
console.log('OK · Compilação restrita ao ramo, sem rede por omissão e com validação dos dois destinos.');

async function verify(browser, width, linked) {
  const mobile = width < 800, origin = 'https://editor.invalid';
  const context = await browser.newContext({locale:'pt-PT', offline:true, isMobile:mobile, hasTouch:mobile,
    viewport:{width,height:width===320 ? 690 : 890}, reducedMotion:'reduce', serviceWorkers:'block'});
  const p = await context.newPage();
  const faults = [], audit = [];
  p.setDefaultTimeout(4800);
  p.on('pageerror',err => faults.push(err.message));
  p.on('console',message => { if (/content security policy/i.test(message.text())) faults.push(message.text().slice(0,120)); });
  const db = structuredClone(sample.initial);
  let expire = false, lose = false;
  const exposed = codes => codes.filter(code => !sample.reasons[code]);
  const publicView = () => ({
    revision:db.revision, plaster:exposed(db.plaster),
    groups:Object.fromEntries(Object.entries(db.groups).map(([id,codes])=>[id,exposed(codes)]))
  });
  await context.route('**/*',async r => {
    const req = r.request(), url = req.url(), h = req.headers();
    const headers = {'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS',
      'access-control-allow-headers':'apikey,authorization,content-type,cache-control,pragma'};
    const reply = (json,status=200) => r.fulfill({headers,status,json});
    try {
      if (url === origin + '/' && req.method() === 'GET') return r.fulfill({
        contentType:'text/html; charset=utf-8', body:linked ? online : local
      });
      assert(linked && url.startsWith(api+'/') && !h.referer && !h.cookie);
      if (req.method() === 'OPTIONS') return r.fulfill({headers,status:204});
      assert.equal(req.method(),'POST');
      assert.equal(h.apikey,envOnline.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY);
      const route = url.slice(api.length);
      const body = req.postDataJSON();
      audit.push(route);
      if (route === '/auth/v1/token?grant_type=password') {
        assert(!h.authorization);
        return reply({access_token:'ficticio',user:{id:'ensaio'},expires_in:3600});
      }
      if (route === '/rest/v1/rpc/ae_ofertas_ensaio_catalogo_v1') {
        assert(!h.authorization);
        assert.deepEqual(body,{});
        return reply(publicView());
      }
      assert.equal(h.authorization,'Bearer ficticio');
      if (route === '/rest/v1/rpc/ae_ofertas_ensaio_editor_v1') {
        if (expire) { expire = false; return reply({code:'PGRST301'},401); }
        return reply(db);
      }
      if (route === '/rest/v1/rpc/ae_ofertas_ensaio_guardar_v1') {
        if (db.revision !== body.p_revision) return reply({code:'40001'},409);
        db.groups = body.p_groups; db.plaster = body.p_plaster; db.revision++;
        if (lose) { lose = false; return reply({code:'temporario'},503); }
        return reply(db);
      }
      throw Error('Pedido imprevisto.');
    } catch (e) { faults.push(e.message); return r.abort(); }
  });
  const click = selector => mobile ? p.tap(selector) : p.click(selector);
  const login = async () => {
    await p.fill('#trialAccount','editor@example.invalid');
    await p.fill('#trialKey','ficticia');
    await click('#trialEnter'); await p.waitForSelector('#oe-card');
    assert.equal(await p.inputValue('#trialKey'),'');
  };
  const writes = () => audit.filter(route => route.endsWith('_guardar_v1')).length;
  const list = () => p.locator('#catalogGiftRows li:not(.oe-blocked)').evaluateAll(rows => rows.map(row=>row.dataset.code));
  const links = async id => {
    if (linked) assert.equal(await p.getAttribute('#oe-saved','href'),target+'?ocasiao='+id);
    else assert(await p.isHidden('#oe-saved'));
  };
  try {
    await p.goto(origin);
    if (linked) {
      assert(await p.isHidden('#trialPanel')); await login();
    } else assert.equal(await p.locator('form').count(),0);
    await p.waitForSelector('#oe-card');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    await links('obrigado');
    assert.equal((await list()).length,8);
    assert.equal(await p.locator('#catalogGiftRows li.oe-blocked').count(),2);
    // O ensaio oferece um exemplo interno, sem seletor de ficheiros.
    assert.equal(await p.locator('input[type=file]').count(),0);
    await click('#oe-import');
    await p.waitForSelector('#oe-import-review[open]');
    assert.equal(await p.locator('#oe-import-review fieldset').count(),8);
    assert.match(await p.innerText('#oe-import-review'),/27 sugestões/);
    await click('#oe-import-apply'); await p.waitForSelector('#oe-import-undo');
    assert.deepEqual(await list(),['SIM-001','SIM-003','SIM-004','SIM-005']);
    await click('#oe-import-undo');
    assert.equal((await list()).length,8);
    assert.equal(await p.locator('#catalogGiftRows li.oe-blocked').count(),2);
    assert(await p.isDisabled('#catalogGiftSave'));
    assert.equal(writes(),0);
    await click('#oe-preview'); await p.waitForSelector('#oe-draft');
    assert.equal(await p.locator('#oe-draft li:visible').count(),4);
    await click('#oe-draft>button');
    assert.equal(await p.locator('#oe-draft li:visible').count(),8);
    await click('#oe-return');
    await p.selectOption('#oe-card','lembrancinhas');
    await p.selectOption('#oe-occasion','empresas'); await links('empresas');
    await click('#oe-preview'); await p.waitForSelector('#oe-draft');
    assert((await p.innerText('#oe-draft')).includes('Pedir orçamento'));
    await click('#oe-return');
    assert(await p.isHidden('#oe-plaster-open'));
    await p.selectOption('#oe-occasion','batizado');
    await click('#oe-preview'); await p.waitForSelector('#oe-draft');
    assert((await p.innerText('#oe-draft')).includes('Pedir orçamento'));
    await click('#oe-return');
    assert.equal(await p.locator('#oe-editor [data-code="SIM-007"],#oe-editor [data-code="SIM-010"],#oe-editor [data-code="SIM-013"]').count(),0);
    await p.selectOption('#oe-card','casa'); await links('casa');
    await p.fill('#oe-search','SIM-001'); await click('#oe-results [data-code=SIM-001] button');
    await click('#catalogGiftRows [data-code=SIM-001] [data-action=up]');
    assert.deepEqual(await list(),['SIM-001','SIM-006']);
    assert.equal(writes(),0);
    if (linked) {
      expire = true;
      await click('#refresh'); await p.waitForSelector('#signLayer');
      assert(await p.isHidden('#trialPanel')); await login();
      assert.deepEqual(await list(),['SIM-001','SIM-006']);
      lose = true; await click('#catalogGiftSave');
      await p.waitForSelector('#catalogGiftStatus[data-state=error]');
    }
    await click('#catalogGiftSave'); await p.waitForSelector('#catalogGiftStatus[data-state=ok]');
    assert.equal(await p.innerText('#editorVersion'),'Versão 3');
    if (linked) {
      assert.equal(writes(),1);
      assert.deepEqual(db.groups.casa,['SIM-001','SIM-006']);
      assert.deepEqual(db.groups.obrigado,sample.initial.groups.obrigado);
      assert.deepEqual(db.groups.batizado,sample.initial.groups.batizado);
      assert.deepEqual(db.plaster,sample.initial.plaster);
      db.revision++; db.groups.casa = ['SIM-004'];
      await click('#catalogGiftRows [data-code=SIM-006] [data-action=remove]');
      await click('#catalogGiftSave'); await p.waitForSelector('#oe-compare');
      await click('#oe-compare'); await click('#oe-review input[value=saved]'); await click('#oe-use');
      await p.waitForSelector('#oe-review',{state:'detached'});
      assert.deepEqual(await list(),['SIM-004']); assert.equal(writes(),2);
    } else {
      await p.reload(); await p.waitForSelector('#oe-card');
      assert.equal(await p.innerText('#editorVersion'),'Versão 2');
      assert.deepEqual(audit,[]);
    }
    assert(await p.evaluate(()=>!localStorage.length && !sessionStorage.length));
    assert.deepEqual(faults,[]);
    console.log('OK ·',width,'px ·',linked?'sessão simulada, expiração, releitura e conflito':'gravação em memória sem tráfego');
  } finally { await context.close(); }
}

if (process.argv.includes('--browser')) (async () => {
  const {chromium} = require('playwright');
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    for (const width of [320,390,760,1366]) for (const linked of [false,true]) await verify(browser,width,linked);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err.message.slice(0,200),err.stack.split('\n').filter(l=>l.includes('ofertas-ensaio.cjs')).slice(-3));process.exitCode=1;});
