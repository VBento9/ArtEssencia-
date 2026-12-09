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
  const orderPromoPermitted = ['fix/order-promo-controls-20261206','feature/backoffice-image-egress-20261207','fix/backoffice-card-thumbnails-20261209','feat/order-pickup-notice-20261208'].includes(env.VERCEL_GIT_COMMIT_REF)
    && env.UIUX_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  const commercialPermitted = env.VERCEL_GIT_COMMIT_REF === 'feature/catalog-commercial-safe-writes-20261207'
    && env.COMMERCIAL_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.COMMERCIAL_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  const permitted = promoPermitted || orderPromoPermitted || commercialPermitted;
  const config = permitted
    ? {url: isolatedProjectUrl, key: commercialPermitted ? env.COMMERCIAL_ISOLATED_SUPABASE_PUBLISHABLE_KEY : orderPromoPermitted ? env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY : env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY}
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
fs.writeFileSync('public/index.html', html);

