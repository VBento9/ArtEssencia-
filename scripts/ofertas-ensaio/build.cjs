'use strict';
// Apenas a variante de pré-visualização deste ramo importa o adaptador de ensaio.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const read = file => fs.readFileSync(path.resolve(__dirname, file), 'utf8').replace(/\r\n?/g, '\n');
const isolated = 'https://thqhyetvxledlgjdtmzp.supabase.co';
const reader = /^https:\/\/art-essencia-catalogo-[a-z0-9]{9}-vascobento9-4541\.vercel\.app\/$/;
const endpoints = {
  signin: '/auth/v1/token?grant_type=password',
  logout: '/auth/v1/logout?scope=local',
  editor: '/rest/v1/rpc/ae_ofertas_ensaio_editor_v1',
  catalog: '/rest/v1/rpc/ae_ofertas_ensaio_catalogo_v1',
  save: '/rest/v1/rpc/ae_ofertas_ensaio_guardar_v1'
};

module.exports = function build() {
  const env = process.env;
  if (env.VERCEL_ENV !== 'preview' || env.VERCEL_TARGET_ENV === 'production' ||
      env.VERCEL_GIT_COMMIT_REF !== 'feature/ofertas-e-ocasioes-20261221') {
    throw Error('Esta página só pode ser compilada no ramo de ensaio.');
  }
  const key = env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '';
  const online = env.UIUX_ISOLATED_SUPABASE_URL === isolated && /^sb_publishable_[a-zA-Z0-9_-]+$/.test(key);
  const target = online && reader.test(env.AE_OFFERS_PREVIEW_URL) ? env.AE_OFFERS_PREVIEW_URL : '';
  const config = online ? {origin:isolated,key,endpoints,target} : {};
  const connect = online ? Object.values(endpoints).map(s => isolated + s.split('?')[0]).join(' ') : "'none'";
  const demo = JSON.parse(read('amostra.json'));
  demo.images = JSON.parse(read('imagens.json'));
  if (online) delete demo.initial;
  const scripts = [read('../../catalog-offers-v1.js'), read('../../catalog-offers-draft-v1.js'),
    read('editor.js'), online ? read('sessao.js') : 'startPreview(null);'];
  if (scripts.some(s => /<\/script/i.test(s))) throw Error('Texto de script inválido.');
  const hashes = scripts.map(s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'").join(' ');
  const policy = "default-src 'none'; script-src " + hashes +
    "; style-src 'unsafe-inline'; img-src data:; connect-src " + connect +
    "; base-uri 'none'; object-src 'none'; worker-src 'none'; form-action 'none'; frame-src 'none'";
  const notice = online ? 'Conta de ensaio · Dados fictícios' :
    'Ensaio local · Dados fictícios. As alterações ficam neste separador e perdem-se ao recarregar.';
  const data = JSON.stringify({config,demo}).replaceAll('<','\\u003c');
  const html = `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<title>ArtEssencia · Ofertas e ocasiões · Ensaio</title>
<style>${read('../../catalog-offers-v1.css')}
${read('ensaio.css')}</style>
</head>
<body>
${online ? read('entrar.html') : ''}
<main id="trialPanel" hidden>
  <div class="offerHead">
    <div><strong>ArtEssencia · Backoffice</strong><span id="editorVersion"></span></div>
    ${online ? '<button id="refresh" type="button">Atualizar</button><button id="logout" type="button">Sair</button>' : ''}
  </div>
  <p id="trialNotice">${notice}</p>
  ${read('../ofertas-editor.html')}
</main>
<noscript>Ativa o JavaScript para abrir o ensaio.</noscript>
<script type="application/json" id="offerFixture">${data}</script>
${scripts.map(code => '<script>' + code + '</script>').join('\n')}
</body></html>`;
  if (/sb_secret_|eyJhbGciO|<script[^>]+\bsrc\s*=|\.artessenciatlier\.pt/i.test(html) ||
      html.replaceAll(isolated,'').includes('.supabase.co') ||
      (!online && /sb_publishable_|<form\b|\bfetch\(/i.test(html))) throw Error('Ensaio com recursos inesperados.');
  fs.mkdirSync('public', {recursive:true});
  fs.writeFileSync('public/index.html',html);
};
