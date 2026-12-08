'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {build}=require('../portability/build-static.cjs');
const {generate}=require('../portability/generate-config.cjs');
const env={AE_ENV:'isolated',AE_BACKOFFICE_ORIGIN:'https://admin.example.test',AE_CATALOG_ORIGIN:'https://catalog.example.test',AE_SUPABASE_URL:'https://api.example.test',AE_APPROVED_ISOLATED_API_ORIGIN:'https://api.example.test',AE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_isolated_synthetic_key_123',SERVICE_ROLE_KEY:'never-copy-this'};
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ae-build-'));
 try{
  const a=path.join(root,'backoffice'),b=path.join(root,'catalog');
  fs.mkdirSync(a);fs.mkdirSync(b);
  const old="const url='https://ihtsonqnnlrxvorfrarl.supabase.co',key='sb_publishable_synthetic_old_key_123';";
  const page=(script)=>'<html><head><title>ArtEssencia</title></head><body><script>'+script+'</script></body></html>';
  fs.writeFileSync(path.join(a,'index.html'),page(old+'const isolatedPreviewConfig=null;').replace('</body>','<section id="backup" class="screen"><button onclick="exportBackup()">Criar backup agora</button><button onclick="importBackup()">Restaurar backup verificado</button><div id="backupHistory"></div></section></body>'));
  for(const name of ['index.html','boxes.html','proposta-box.html'])fs.writeFileSync(path.join(b,name),page(old));
  fs.writeFileSync(path.join(a,'sw.js'),'fetch("https://ihtsonqnnlrxvorfrarl.supabase.co");');
  fs.mkdirSync(path.join(a,'api'));fs.writeFileSync(path.join(a,'api','private.js'),'doNotCopy()');
  fn(root,a,b);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
}
test('generates two configurations without overwriting existing output',()=>fixture(root=>{
 const out=path.join(root,'config');generate(env,out);
 const a=JSON.parse(fs.readFileSync(path.join(out,'backoffice/runtime-config.json'))),b=JSON.parse(fs.readFileSync(path.join(out,'catalog/runtime-config.json')));
 assert.equal(a.url,b.url);assert.notEqual(a.origin,b.origin);assert.ok(!JSON.stringify(a).includes('never-copy-this'));
 assert.throws(()=>generate(env,out),/already exists/);
}));
test('offline static package shares configuration and excludes backend handlers',()=>fixture((root,a,b)=>{
 const out=path.join(root,'output');build(env,a,b,out);
 for(const [app,names] of [['backoffice',['index.html']],['catalog',['index.html','boxes.html','proposta-box.html']]])for(const name of names){
  const html=fs.readFileSync(path.join(out,app,name),'utf8');
  assert.match(html,/connect-src 'none'/);assert.match(html,/worker-src 'none'/);
  assert.ok(html.includes(env.AE_SUPABASE_URL));assert.ok(!html.includes('ihtsonqnnlrxvorfrarl'));assert.ok(!html.includes('synthetic_old_key'));
 }
 assert.equal(fs.existsSync(path.join(out,'backoffice/api')),false);
 assert.equal(JSON.parse(fs.readFileSync(path.join(out,'manifest.json'))).deployable,false);
 assert.doesNotMatch(fs.readFileSync(path.join(out,'backoffice/sw.js'),'utf8'),/fetch\(/);
}));
test('missing source page fails before creating output',()=>fixture((root,a,b)=>{
 fs.unlinkSync(path.join(b,'boxes.html'));const out=path.join(root,'output');
 assert.throws(()=>build(env,a,b,out),/Missing catalog\/boxes.html/);assert.equal(fs.existsSync(out),false);
}));

test('only the document head changes when print templates contain additional heads',()=>fixture((root,a,b)=>{
 const p=path.join(a,'index.html');
 const original=fs.readFileSync(p,'utf8');
 const print="<html><head><title>Documento de impressão</title></head><body>Ficha</body></html>";
 fs.writeFileSync(p,original.replace('</script>',()=> 'const print='+JSON.stringify(print)+';</script>'));
 const cp=path.join(b,'index.html');
 fs.writeFileSync(cp,fs.readFileSync(cp,'utf8').replace('</head>','<script defer src="/_vercel/insights/script.js"></script></head>'));
 const out=path.join(root,'output');build(env,a,b,out);
 const html=fs.readFileSync(path.join(out,'backoffice/index.html'),'utf8');
 assert.equal((html.match(/http-equiv="Content-Security-Policy"/g)||[]).length,1);
 assert.ok(html.includes(print));
 assert.doesNotMatch(fs.readFileSync(path.join(out,'catalog/index.html'),'utf8'),/\/_vercel\/insights\/script\.js/);
}));

test('offline diagnostics stays private, preserves backup controls and does not assert live status',()=>fixture((root,a,b)=>{
 const out=path.join(root,'output');build(env,a,b,out);
 const html=fs.readFileSync(path.join(out,'backoffice/index.html'),'utf8');
 assert.equal((html.match(/id="portableSystemStatus"/g)||[]).length,1);
 assert.match(html,/Estado do sistema — ensaio/);
 assert.equal((html.match(/Por verificar/g)||[]).length,8);
 assert.match(html,/Backup do servidor<\/dt><dd[^>]*>Por configurar/);
 assert.match(html,/onclick="exportBackup\(\)"/);
 assert.match(html,/onclick="importBackup\(\)"/);
 assert.match(html,/id="backupHistory"/);
 assert.doesNotMatch(html,/never-copy-this/);
 for(const p of ['index.html','boxes.html','proposta-box.html'])assert.doesNotMatch(fs.readFileSync(path.join(out,'catalog',p),'utf8'),/portableSystemStatus/);
 assert.doesNotMatch(fs.readFileSync(path.join(a,'index.html'),'utf8'),/portableSystemStatus/);
}));
test('missing backup screen fails before generating output',()=>fixture((root,a,b)=>{
 const p=path.join(a,'index.html');
 fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('id="backup"','id="unexpected"'));
 const out=path.join(root,'output');
 assert.throws(()=>build(env,a,b,out),/Missing backup screen/);
 assert.equal(fs.existsSync(out),false);
}));
