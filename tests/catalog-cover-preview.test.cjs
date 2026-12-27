'use strict';
// node --test tests/catalog-cover-preview.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const root = path.join(__dirname,'..');
const ref = 'feature/capa-catalogo-20261220';
const assets = ['catalog-cover-admin.css','catalog-cover-admin.js','ramo-artessencia.webp'];
test('a pré-visualização da capa não inclui credenciais, autenticação ou ligações à Cloud', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ae-capa-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  for (const file of ['index.html', ...assets]) fs.copyFileSync(path.join(root,file),path.join(dir,file));
  const run = env => spawnSync(process.execPath,[path.join(root,'scripts/build_backoffice_preview.cjs')],{
    cwd:dir,encoding:'utf8',env:{VERCEL_ENV:env,VERCEL_GIT_COMMIT_REF:ref}
  });
  const denied=run('production');
  assert.notEqual(denied.status,0);
  assert.match(denied.stderr,/A capa está em ensaio/);
  const preview=run('preview');
  assert.equal(preview.status,0,preview.stderr);
  const output=path.join(dir,'public');
  assert.deepEqual(fs.readdirSync(output).sort(),['index.html', ...assets].sort());
  const html=fs.readFileSync(path.join(output,'index.html'),'utf8');
  assert.match(html,/data-ensaio id="catalogCoverEditor"/);
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html,/supabase|sb_publishable_|<form|type="password"|https?:\/\//i);
  for (const file of assets) assert.deepEqual(fs.readFileSync(path.join(output,file)),fs.readFileSync(path.join(root,file)));
});
test('a versão normal mantém a capa no ecrã da página inicial e na cache do Backoffice',()=>{
  const read = f => fs.readFileSync(path.join(root,f),'utf8');
  const app = read('index.html'), sw=read('sw.js'), version=JSON.parse(read('version.json')).app;
  assert.ok(app.includes("const APP_VERSION='"+version+"'") && sw.includes("artessencia-backoffice-"+version+"'"));
  assert.equal(app.split('id="catalogCoverEditor"').length,2);
  assert.ok(app.includes('cover?.load(token,homepageAdminV12637,u.id)'));
  assert.doesNotMatch(app,/<section [^>]*data-ensaio[^>]*catalogCoverEditor/);
  for (const file of assets) {
    assert.ok(app.includes(file));
    assert.ok(sw.includes('"/'+file+'"'));
  }
});
