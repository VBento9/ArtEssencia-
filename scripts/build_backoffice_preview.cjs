'use strict';
const fs = require('node:fs');
const isolatedProjectUrl = 'https://thqhyetvxledlgjdtmzp.supabase.co';

// The static preview receives only the public client configuration. Unknown
// previews get an empty configuration, including on a custom-domain alias.
let html = fs.readFileSync('index.html', 'utf8');
if (process.env.VERCEL_ENV === 'preview') {
  const env = process.env;
  const promoPermitted = env.VERCEL_GIT_COMMIT_REF === 'feature/promo-campaigns-20261129'
    && env.PROMO_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  const orderPromoPermitted = ['fix/order-promo-controls-20261206','feature/backoffice-image-egress-20261207','fix/backoffice-card-thumbnails-20261209','feat/order-pickup-notice-20261208','fix/production-cloud-comparison-20261211','fix/promo-decimal-conflict-20261212','fix/promo-explicit-budget-mode-20261212','feat/instrucoes-fabrico','feat/venda-direta-custo-ficha','feat/relatorio-gestao-completo','feat/extrato-cliente','fix/cloud-egress-foreground-20261208'].includes(env.VERCEL_GIT_COMMIT_REF)
    && env.UIUX_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  const permitted = promoPermitted || orderPromoPermitted;
  const config = permitted
    ? {url: isolatedProjectUrl, key: orderPromoPermitted ? env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY : env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY}
    : {url: '', key: ''};
  const marker = 'const isolatedPreviewConfig=null;';
  if (html.split(marker).length !== 2) throw Error('Missing unique preview configuration marker');
  html = html.replace(marker, 'const isolatedPreviewConfig=' + JSON.stringify(config) + ';');
  // Change only the preview artefact. Do not change the production login flow.
  const replaceOnce = (source, replacement) => {
    if (html.split(source).length !== 2) throw Error('Missing unique preview login marker');
    html = html.replace(source, replacement);
  };
  replaceOnce('<h1>Iniciar sessão</h1>','<h1>Ambiente de ensaio</h1>');
  replaceOnce('<p>Autentica-te com a conta ArtEssencia para aceder ao Backoffice.</p>', permitted
    ? '<p>Utiliza a conta de teste ArtEssencia, independente da aplicação instalada. A palavra-passe de produção não é aceite automaticamente neste ambiente.</p>'
    : '<p>Configuração de ensaio indisponível. Não introduzas credenciais da aplicação instalada.</p>');
  replaceOnce("cloudUser=null;authGateShowV1880('Não foi possível iniciar sessão. Verifica as credenciais e a ligação.');",
    "cloudUser=null;authGateShowV1880(error?.code==='invalid_credentials'?'Credenciais da conta de ensaio recusadas. Confirma a conta de teste.':navigator.onLine===false?'Sem ligação à internet.':error?.status===429?'Demasiadas tentativas. Tenta novamente mais tarde.':'Não foi possível validar a conta de ensaio. Confirma a ligação e a configuração.');");
}

// Only ship browser assets. Vercel packages the API functions separately.
const path = require('node:path');
for (const directory of ['.', 'security', 'promotions']) {
  if (!fs.existsSync(directory)) continue;
  const out = path.join('public', directory);
  fs.mkdirSync(out, {recursive:true});
  for (const entry of fs.readdirSync(directory, {withFileTypes:true})) {
    if (!entry.isFile()) continue;
    if (!/\.(?:html|js|css|svg|png|webmanifest)$/.test(entry.name) && entry.name !== 'version.json') continue;
    if (directory === '.' && entry.name === 'index.html') continue;
    fs.copyFileSync(path.join(directory, entry.name), path.join(out, entry.name));
  }
}
// For the authorised isolated promotion preview, serve the pinned browser SDK
// from the same origin. npm verifies the package integrity during npm pack.
// Keep the official production artifact and other previews unchanged.
if (process.env.VERCEL_ENV === 'preview' && ['fix/promo-decimal-conflict-20261212','fix/promo-explicit-budget-mode-20261212','feat/instrucoes-fabrico','feat/venda-direta-custo-ficha','feat/relatorio-gestao-completo','feat/extrato-cliente','fix/cloud-egress-foreground-20261208'].includes(process.env.VERCEL_GIT_COMMIT_REF)) {
  const {execFileSync} = require('node:child_process');
  const os = require('node:os');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-preview-sdk-'));
  try {
    const packed = JSON.parse(execFileSync('npm', ['pack','@supabase/supabase-js@2.105.0','--json','--ignore-scripts','--pack-destination',temp], {encoding:'utf8',timeout:120000}));
    if (packed.length !== 1 || packed[0].name !== '@supabase/supabase-js' || packed[0].version !== '2.105.0') throw Error('Unexpected SDK package');
    execFileSync('tar',['-xzf',path.join(temp,packed[0].filename),'-C',temp],{timeout:30000});
    const manifest = JSON.parse(fs.readFileSync(path.join(temp,'package','package.json'),'utf8'));
    const entry = manifest.jsdelivr || manifest.unpkg;
    if (typeof entry !== 'string' || path.posix.dirname(entry) !== 'dist/umd' && path.posix.dirname(entry) !== './dist/umd' || !/^[a-zA-Z0-9._-]+[.]js$/.test(path.posix.basename(entry))) throw Error('Unexpected SDK browser entry');
    const sdk = fs.readFileSync(path.join(temp,'package',entry),'utf8');
    if (sdk.length < 10000 || !sdk.includes('createClient')) throw Error('Invalid browser SDK');
    fs.writeFileSync('public/supabase-preview-2.105.0.js',sdk);
    const external = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.105.0';
    if (html.split(external).length !== 2) throw Error('Missing SDK script');
    html = html.replace(external,'/supabase-preview-2.105.0.js');
    const worker = fs.readFileSync('public/sw.js','utf8');
    fs.writeFileSync('public/sw.js',worker.replace('const SUPABASE_SDK="'+external+'";','const SUPABASE_SDK=self.location.origin+"/supabase-preview-2.105.0.js";'));
    html = html.replace("authGateShowV1880('A configuração Cloud não está disponível neste dispositivo.');","authGateShowV1880(!isolatedPreviewConfig?.url||!isolatedPreviewConfig?.key?'Configuração de ensaio indisponível.':!window.supabase?.createClient?'Biblioteca de autenticação não carregada.':'Não foi possível inicializar o cliente Cloud.');");
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}
if(process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='fix/cloud-egress-foreground-20261208'&&process.env.UIUX_ISOLATED_SUPABASE_URL===isolatedProjectUrl){
 function measure329(){
  if(!location.search.includes('medir329'))return;
  const host='thqhyetvxledlgjdtmzp.supabase.co',native=window.fetch,stats=()=>({n:0,write:0,rt:0,bytes:0,err:0,pending:0,groups:{}});let m=stats();
  window.event329=()=>m.rt++;
  window.fetch=async function(input,init){
   const u=new URL(input.url||input,location.href);
   if(u.hostname!==host||!/^\/(rest|storage)\//.test(u.pathname))return native.call(this,input,init);
   const v=m,group=u.pathname.split('/')[1]==='storage'?'storage':u.pathname.split('/')[3].replace('artessencia_v1_','');
   v.n++;v.pending++;if(!['GET','HEAD'].includes(init?.method||input.method||'GET'))v.write++;
   try{const r=await native.call(this,input,init);if(!r.ok)v.err++;
    const b=(await r.clone().arrayBuffer()).byteLength;
    v.bytes+=b;const g=v.groups[group]??=[0,0];g[0]++;g[1]+=b;return r;
   }catch(e){v.err++;throw e}finally{v.pending--}
  };
  window.addEventListener('load',()=>{
   const pane=document.createElement('details');pane.style='position:fixed;bottom:0;left:0;z-index:2147483647;background:white;color:black;max-width:470px;padding:4px';
   pane.innerHTML='<summary>Medição 329</summary><button>Zerar</button><button>Comparar leituras</button><button>Consultar contagem</button><div style="overflow-wrap:anywhere"></div>';
   document.body.append(pane);const [z,a,c,out]=pane.querySelectorAll('button,div');
   z.onclick=()=>{m=stats();out.textContent='Início '+new Date().toISOString()};
   c.onclick=()=>out.textContent=new Date().toISOString()+' '+JSON.stringify(m);
   a.onclick=async()=>{
    if(!cloudUser||cloudCfg().url!=='https://'+host||cloudMeta().dirty||!cloudStartupDone)return;
    a.disabled=true;const u=cloudUser;
    try{
     out.textContent='A medir';await readProductRowsV19231(u.id,{force:true});
     const results=[];
     for(const foreground of [false,true]){
      m=stats();
      const p=await readProductRowsV19231(u.id,{force:!foreground});
      if(!foreground)await relFetchAll(REL_TABLES.products);
      const s=await fetchCloudRowAuthoritative(u,{foreground});
      results.push({rows:p.length,revision:s.revision,...m});
     }
     out.textContent=JSON.stringify(results);
    }catch{out.textContent='Medição interrompida'}finally{a.disabled=false}
   };
  });
 }
 html=html.replace('<head>','<head><script>('+measure329.toString()+')()</script>').replaceAll("},payload=>{\n   if(cloudApplying","},payload=>{\n   window.event329?.();if(cloudApplying").replaceAll("},payload=>{\n     if(cloudApplying","},payload=>{\n     window.event329?.();if(cloudApplying");
}
fs.writeFileSync('public/index.html', html);

