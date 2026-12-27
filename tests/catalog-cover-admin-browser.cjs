'use strict';
// CHROMIUM_PATH=/path/to/chromium node tests/catalog-cover-admin-browser.cjs
// A página, a fotografia e a Cloud são locais. Não é usada uma sessão do Backoffice.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const card = source.match(/<section id="catalogCoverEditor"[^>]*>[\s\S]*?<\/section>/)?.[0];
assert.ok(card && !card.includes('data-ensaio'));
const origin = 'https://editor.invalid', cloud = 'https://storage.invalid';
const user = '11111111-1111-4111-8111-111111111111';
const flowers = './ramo-artessencia.webp', photo = path.join(root, flowers);
const prefix = cloud + '/storage/v1/object/public/artessencia-shop/' + user + '/homepage/';
const key = 'catalogCoverImageV1';
const initial = {theme:'claro', homepage:{heroImage:'fundo',heroForegroundImage:'logótipo',
  publicEditorial:{enabled:true},featuredProductIds:['amostra']}};

function mockCloud({user, cloud, row}) {
  const mock = window.mock = {row, user, attempts:[], writes:0, reads:0};
  window.cloudCfg = () => ({url:cloud});
  window.ensureCloudSession = async () => ({id:mock.user});
  window.homepageAdminV12637 = row?.data.homepage || {};
  window.initCloudClient = () => ({
    storage:{from:bucket => ({
      getPublicUrl:p => ({data:{publicUrl:cloud+'/storage/v1/object/public/'+bucket+'/'+p}}),
      async upload(p, blob, opts) {
        mock.attempts.push({p,type:blob.type,upsert:opts.upsert,size:blob.size});
        return {error:mock.failUpload};
      }
    })},
    from(table) {
      const match = {};
      let payload, insert = false;
      return {
        select(){ return this; },
        eq(name, value){ match[name]=value; return this; },
        is(name, value){ return this.eq(name,value); },
        update(data){ payload=data; return this; },
        insert(data){ insert=true; payload=data; return this; },
        async maybeSingle(){
          if (table !== 'artessencia_shop_settings' || (insert ? payload.user_id : match.user_id) !== user)
            throw Error('Tabela ou utilizador incorretos');
          if (!payload) { mock.reads++; return {data:structuredClone(mock.row)}; }
          if (mock.conflict) { mock.row.updated_at='alterado'; mock.row.data.theme='novo'; }
          if (insert ? mock.row : !mock.row || !('updated_at' in match) || mock.row.updated_at!==match.updated_at)
            return {data:null};
          if (mock.failWrite) return {error:true};
          mock.writes++;
          mock.row=structuredClone(payload);
          return {data:{user_id:user}};
        }
      };
    }
  });
  window.refresh = () => catalogCoverEditorV1.load(catalogCoverEditorV1.begin(),mock.row?.data.homepage,user);
}

async function test(browser) {
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',locale:'pt-PT'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === origin + '/') return route.fulfill({contentType:'text/html',body:
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/catalog-cover-admin.css">'+card+
      '<script src="/catalog-cover-admin.js"></script>'});
    for (const name of ['catalog-cover-admin.js','catalog-cover-admin.css'])
      if (url === origin+'/'+name) return route.fulfill({path:path.join(root,name)});
    if (url === origin + flowers.slice(1) || url.startsWith(prefix)) return route.fulfill({path:photo});
    errors.push(url);
    return route.abort();
  });
  const control = name => page.locator('[data-cover="'+name+'"]');
  const preview = control('preview'), alt = control('alt');
  const src = () => preview.getAttribute('src');
  const state = () => page.evaluate(() => mock);
  const idle = () => page.waitForFunction(() => !catalogCoverEditorV1.saving());
  const choose = async (input = photo) => { await control('file').setInputFiles(input); await idle(); };
  const save = async () => { await control('save').click(); await idle(); };
  const failed = async () => {
    assert.ok(await control('status').evaluate(el => el.classList.contains('has-error')));
    assert.ok(await control('save').isEnabled());
  };
  async function open(row) {
    await page.goto(origin);
    await page.evaluate(mockCloud,{cloud,user,row});
    assert.ok(await control('choose').isDisabled());
    await page.evaluate(() => refresh());
    await preview.evaluate(img => img.decode());
  }

  await open({data:initial,updated_at:'v1'});
  assert.equal(await src(),flowers);
  assert.ok(await control('save').isDisabled());
  await choose({name:'invalida.png',mimeType:'image/png',buffer:Buffer.from('inválida')});
  assert.equal(await src(), flowers);
  assert.ok(await control('save').isDisabled());
  await choose();
  assert.match(await src(),/^blob:/);
  await preview.evaluate(img => img.decode());
  await alt.fill('Uma flor em cera');
  assert.equal(await preview.getAttribute('alt'),'Uma flor em cera');
  await page.evaluate(() => refresh());
  assert.equal(await alt.inputValue(),'Uma flor em cera');
  await control('cancel').click();
  assert.equal(await src(),flowers);
  assert.equal((await state()).reads,0);
  assert.deepEqual((await state()).attempts,[]);

  await choose();
  await alt.fill('  Flores artesanais  ');
  const draft = await src();
  for (const flags of [{user:'outra-conta'},{user,failUpload:true},{failUpload:false,failWrite:true}]) {
    await page.evaluate(flags => Object.assign(mock,flags),flags);
    await save();
    await failed();
    assert.equal(await src(),draft);
    assert.deepEqual((await state()).row.data,initial);
  }
  await page.evaluate(() => {mock.failWrite=false; mock.conflict=true;});
  await save();
  await failed();
  assert.equal((await state()).writes,0);
  await page.evaluate(() => {mock.conflict=false;});
  await save();
  const saved = await state();
  assert.equal(saved.writes,1);
  assert.equal(saved.attempts.length,2,'Não voltar a carregar o ficheiro se falhar apenas a gravação');
  const attempt = saved.attempts[1];
  assert.ok(attempt.size && !attempt.upsert && attempt.type === 'image/webp');
  const url = cloud+'/storage/v1/object/public/artessencia-shop/'+attempt.p;
  assert.ok(url.startsWith(prefix));
  assert.match(url.slice(prefix.length),/^catalog-cover-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.webp$/);
  const others = {...initial,theme:'novo'};
  assert.deepEqual(saved.row.data,{...others,homepage:{...initial.homepage,[key]:{url,alt:'Flores artesanais'}}});

  await open(saved.row);
  assert.equal(await src(),url);
  assert.equal(await alt.inputValue(),'Flores artesanais');
  await alt.fill('Nova descrição');
  await save();
  assert.equal((await state()).row.data.homepage[key].alt,'Nova descrição');
  assert.deepEqual((await state()).attempts,[]);
  await control('reset').click();
  assert.equal(await src(),flowers);
  assert.equal((await state()).writes,1);
  await control('cancel').click();
  assert.equal(await src(),url);
  await control('reset').click();
  await save();
  assert.deepEqual((await state()).row.data,others);
  assert.equal(await src(),flowers);

  await choose();
  await page.evaluate(({key,url}) => {mock.row.data.homepage[key]={url,alt:'Mudou noutro dispositivo'};},{key,url});
  await save();
  await failed();
  assert.equal((await state()).writes,2);
  assert.deepEqual((await state()).attempts,[]);
  await control('cancel').click();
  await page.evaluate(() => {
    const stale = catalogCoverEditorV1.begin();
    refresh();
    catalogCoverEditorV1.load(stale,{},mock.user);
  });
  assert.equal(await src(),url);
  assert.equal(await alt.inputValue(),'Mudou noutro dispositivo');

  for (const invalid of [url.replace(user,'22222222-2222-4222-8222-222222222222'),
                         url.replace(cloud,'https://outro.invalid'),url+'?token=inválido']) {
    await open({data:{homepage:{[key]:{url:invalid,alt:'Imagem fora do projeto'}}}});
    assert.equal(await src(),flowers);
    assert.equal(await alt.inputValue(),'');
  }
  await page.evaluate(() => catalogCoverEditorV1.fail(catalogCoverEditorV1.begin()));
  assert.ok(await control('choose').isDisabled());
  assert.ok(await control('save').isDisabled());

  await open(null);
  await choose();
  await save();
  assert.equal((await state()).row.user_id,user);
  assert.ok((await state()).row.data.homepage[key].url.startsWith(prefix));
  assert.deepEqual(errors,[]);
  console.log('PASS: capa, pré-visualização local, gravação, isolamento, falhas, concorrência, descrição e reposição.');
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try { await test(browser); } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode=1;});
