'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const source=path.resolve(__dirname,'../scripts/build_backoffice_preview.cjs');
const isolated='https://thqhyetvxledlgjdtmzp.supabase.co';
const promo='feature/promo-campaigns-20261129';
const intelligence='feature/intelligence-hybrid-foundation-20261126';
const key='sb_publishable_SYNTHETIC_TEST_ONLY';
const fundsTag='<script defer src="./funds-ledger-v1.js"></script>';
const fundsSource=fs.readFileSync(path.resolve(__dirname,'../funds-ledger-v1.js'),'utf8');
const html=`<h1>Iniciar sessão</h1><p>Autentica-te com a conta ArtEssencia para aceder ao Backoffice.</p><script>const isolatedPreviewConfig=null;cloudUser=null;authGateShowV1880('Não foi possível iniciar sessão. Verifica as credenciais e a ligação.');</script>${fundsTag}`;
const promoEnv={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:promo,PROMO_ISOLATED_SUPABASE_URL:isolated,PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY:key};
function build(overrides,expected,input=html){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ae-promo-build-'));
 try{
  for(const folder of ['scripts','promotions'])fs.mkdirSync(path.join(dir,folder));
  fs.copyFileSync(source,path.join(dir,'scripts/build_backoffice_preview.cjs'));
  fs.writeFileSync(path.join(dir,'index.html'),input);
  fs.writeFileSync(path.join(dir,'funds-ledger-v1.js'),fundsSource);
  const assets=['core.js','campaigns.js','campaigns.css','order-integration.js'];
  for(const file of [...assets,'core.cjs','internal.sql'])fs.writeFileSync(path.join(dir,'promotions',file),file);
  const result=spawnSync(process.execPath,['scripts/build_backoffice_preview.cjs'],{cwd:dir,env:{...promoEnv,...overrides},encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  const output=fs.readFileSync(path.join(dir,'public/index.html'),'utf8');
  assert.ok(output.includes('const isolatedPreviewConfig='+JSON.stringify(expected)+';'));
  assert.equal(fs.readFileSync(path.join(dir,'index.html'),'utf8'),input);
  for(const file of assets)assert.equal(fs.readFileSync(path.join(dir,'public/promotions',file),'utf8'),file);
  for(const file of ['core.cjs','internal.sql'])assert.equal(fs.existsSync(path.join(dir,'public/promotions',file)),false);
  assert.ok(output.includes(fundsSource));
  assert.ok(!output.includes(fundsTag));
  return output.replace('<script>\n'+fundsSource+'\n</script>',fundsTag);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('promotional preview ships browser assets and only isolated public config',()=>assert.match(build({},{url:isolated,key}),/conta de teste ArtEssencia/));
test('unknown branch fails closed even with valid promotional configuration',()=>assert.match(build({VERCEL_GIT_COMMIT_REF:'other'},{url:'',key:''}),/Configuração de ensaio indisponível/));
test('production URL is rejected in promotional preview',()=>build({PROMO_ISOLATED_SUPABASE_URL:'https://ihtsonqnnlrxvorfrarl.supabase.co'},{url:'',key:''}));
test('missing or secret key is rejected',()=>{build({PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY:''},{url:'',key:''});build({PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY:'sb_secret_FAKE'},{url:'',key:''});});
test('retired intelligence preview always fails closed',()=>{const env={VERCEL_GIT_COMMIT_REF:intelligence,INTELLIGENCE_EXECUTION_MODE:'simulation',INTELLIGENCE_SUPABASE_URL:isolated,INTELLIGENCE_ISOLATED_PROJECT_URL:isolated,INTELLIGENCE_SUPABASE_PUBLISHABLE_KEY:key};build(env,{url:'',key:''});build({...env,INTELLIGENCE_EXECUTION_MODE:'disabled'},{url:'',key:''});});
test('production ships promotional assets without injecting test configuration',()=>assert.equal(build({VERCEL_ENV:'production'},null),html));

test('produção mantém as reservas normais sem ativar pedidos por confirmar antes da migração',()=>{
 const normal=html+'<script src="ready-orders-v1.js" defer></script>';
 const candidate=normal+'<script src="pending-requests-v1.js" defer></script>';
 assert.equal(build({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main'},null,candidate),normal);
});
