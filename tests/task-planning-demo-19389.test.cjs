'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM,ResourceLoader,VirtualConsole}=require('jsdom');
const build=require('../scripts/planeamento-ensaio/build.cjs');
const tick=()=>new Promise(r=>setImmediate(r));
test('Ensaio autónomo executa o gestor real, com tarefas fictícias apenas em memória e sem rede',async t=>{
 const errors=[],cssWarnings=[],network=[];
 class NoNetwork extends ResourceLoader{fetch(url){network.push(url);return null}}
 const console=new VirtualConsole();console.on('jsdomError',e=>{
  // JSDOM 26 não suporta CSS nesting / container queries do Backoffice.
  // Esta verificação é exclusivamente funcional, não visual.
  if(e.type==='css parsing' && String(e.detail).includes('container:agenda / inline-size') && String(e.detail).includes('@container agenda'))cssWarnings.push(e.message);
  else errors.push(e.message);
 });
 const html=build();
 assert.match(html,/connect-src 'none'/);
 assert.match(html,/form-action 'none'/);
 assert.doesNotMatch(html,/<script[^>]+src=|<link[^>]+href=|supabase\.co|<input[^>]*password/i);
 const start=async()=>{
  const dom=new JSDOM(html,{runScripts:'dangerously',resources:new NoNetwork(),virtualConsole:console,url:'https://demo.invalid'});
  t.after(()=>dom.window.close());dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
  await tick();await tick();return dom;
 };
 const dom=await start(),d=dom.window.document;
 const group=k=>d.querySelector('[data-task-origin="'+k+'"]');
 assert.match(group('request').textContent,/· 8/);
 assert.match(group('manual').textContent,/· 2/);
 assert.match(group('automatic').textContent,/· 3/);
 const click=(label,host=d)=>{const b=[...host.querySelectorAll('button')].find(x=>x.textContent.trim()===label);assert.ok(b,label);b.click()};
 click('Seguinte',group('request'));assert.equal(group('request').querySelectorAll('article').length,2);
 click('+ Nova tarefa');
 const field=label=>[...d.querySelectorAll('form label')].find(x=>x.querySelector('span').textContent===label)?.querySelector('input,select');
 field('O que fazer?').value='Tarefa nova fictícia';
 field('Tipo de trabalho').value='manual-request';
 field('Tipo de trabalho').dispatchEvent(new dom.window.Event('change'));
 d.querySelector('form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));
 await tick();await tick();
 assert.match(group('request').textContent,/· 9/);
 assert.match(d.body.textContent,/Alteração simulada em memória/);
 click('Capacidade');
 assert.match(d.body.textContent,/Capacidade e distribuição do trabalho/);
 click('Edições');
 assert.match(d.body.textContent,/São Valentim/);
 click('Hoje');
 click('Iniciar',group('request'));
 await tick();await tick();
 assert.match(group('request').textContent,/Concluir/);
 const second=await start();
 assert.match(second.window.document.querySelector('[data-task-origin=request]').textContent,/· 8/);
 assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
});

test('Compilação do ramo de Planeamento restringe o ensaio à pré-visualização e recusa outros ficheiros de saída',t=>{
 const fs=require('node:fs'),path=require('node:path');
 const {spawnSync}=require('node:child_process');
 const cwd=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ae-ensaio-'));
 t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 const root=path.resolve(__dirname,'..');
 fs.copyFileSync(path.join(root,'version.json'),path.join(cwd,'version.json'));
 const run=(mode,target=mode)=>spawnSync(process.execPath,[path.join(root,'scripts/build_backoffice_preview.cjs')],{
  cwd,encoding:'utf8',env:{VERCEL_ENV:mode,VERCEL_TARGET_ENV:target,VERCEL_GIT_COMMIT_REF:'ensaio/planeamento-pedidos-19389'}
 });
 for(const result of [run('production'),run('preview','production'),run('development')]){
  assert.notEqual(result.status,0);assert.match(result.stderr,/só pode ser compilado em pré-visualização/);
 }
 const dir=path.join(cwd,'public');assert.equal(fs.existsSync(dir),false);
 const preview=run('preview');assert.equal(preview.status,0,preview.stderr);
 assert.deepEqual(fs.readdirSync(dir).sort(),['index.html','version.json']);
 assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),build());
 fs.writeFileSync(path.join(dir,'anterior.html'),'ficheiro de teste');
 assert.match(run('preview').stderr,/pasta de saída limpa/);
});
