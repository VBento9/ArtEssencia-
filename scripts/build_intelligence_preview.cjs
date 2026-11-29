'use strict';
const fs = require('node:fs');
const {isolatedProjectUrl} = require('../intelligence/worker-transport.cjs');

// The static preview receives only the public client configuration. Unknown
// previews get an empty configuration, including on a custom-domain alias.
let html = fs.readFileSync('index.html', 'utf8');
if (process.env.VERCEL_ENV === 'preview') {
  const env = process.env;
  const intelligencePermitted = env.VERCEL_GIT_COMMIT_REF === 'feature/intelligence-hybrid-foundation-20261126'
    && ['simulation','trial'].includes(env.INTELLIGENCE_EXECUTION_MODE)
    && env.INTELLIGENCE_SUPABASE_URL === isolatedProjectUrl
    && env.INTELLIGENCE_ISOLATED_PROJECT_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.INTELLIGENCE_SUPABASE_PUBLISHABLE_KEY || '');
  const promoPermitted = env.VERCEL_GIT_COMMIT_REF === 'feature/promo-campaigns-20261129'
    && env.PROMO_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  const permitted = intelligencePermitted || promoPermitted;
  const config = promoPermitted
    ? {url: isolatedProjectUrl, key: env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY}
    : intelligencePermitted
      ? {url: isolatedProjectUrl, key: env.INTELLIGENCE_SUPABASE_PUBLISHABLE_KEY}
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
for (const directory of ['.', 'security', 'intelligence', 'promotions']) {
  if (!fs.existsSync(directory)) continue;
  const out = path.join('public', directory);
  fs.mkdirSync(out, {recursive:true});
  for (const entry of fs.readdirSync(directory, {withFileTypes:true})) {
    if (!entry.isFile()) continue;
    if (!/\.(?:html|js|css|svg|png|webmanifest)$/.test(entry.name) && entry.name !== 'version.json' && !(directory === 'intelligence' && entry.name.endsWith('.json'))) continue;
    if (directory === '.' && entry.name === 'index.html') continue;
    fs.copyFileSync(path.join(directory, entry.name), path.join(out, entry.name));
  }
}
fs.writeFileSync('public/index.html', html);

// A released service configuration must prove its credentials and disabled gates
// before this controlled production rollout can replace the recovery deployment.
require('../intelligence/deployment-auth-check.cjs').check().then(result=>{
  if(result.status==='verified')console.log('INTELLIGENCE_AUTH_VERIFIED: identity confirmed, non-owner, execution blocked, temporary session closed.');
}).catch(()=>{
  console.error('INTELLIGENCE_AUTH_NOT_CONFIRMED: production deployment stopped; no AI calls made.');
  process.exitCode=1;
});
