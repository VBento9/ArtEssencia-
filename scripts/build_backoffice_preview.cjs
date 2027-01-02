'use strict';
const fs = require('node:fs');
// Ensaio autónomo da agenda. Sem sessão Cloud, SDK, armazenamento ou pedidos externos.
if(process.env.VERCEL_GIT_COMMIT_REF==='ensaio/planeamento-pedidos-19389'){
  if(process.env.VERCEL_ENV!=='preview'||process.env.VERCEL_TARGET_ENV==='production')
    throw Error('O ensaio do Planeamento só pode ser compilado em pré-visualização.');
  if(process.env.VERCEL==='1'){
    const run=args=>require('node:child_process').execFileSync(process.execPath,args,
      {stdio:'inherit',timeout:85000,env:{PATH:process.env.PATH,TZ:'Europe/Lisbon'}});
    run(['scripts/check_pwa_release_versions.cjs']);
    run(['--test','tests/task-dashboard-19165.test.cjs','tests/task-planning-origins-19389.test.cjs',
      'tests/task-planning-safeguards-19389.test.cjs','tests/task-planning-demo-19389.test.cjs',
      'tests/task-planning-capacity-19389.test.cjs',
      'tests/catalog-classification-tabs.test.cjs','tests/conta-artessencia.test.cjs']);
  }
  const html=require('./planeamento-ensaio/build.cjs')();
  fs.mkdirSync('public',{recursive:true});
  if(fs.readdirSync('public').some(file=>!['index.html','version.json'].includes(file)))
    throw Error('O ensaio requer uma pasta de saída limpa.');
  fs.writeFileSync('public/index.html',html);
  fs.copyFileSync('version.json','public/version.json');
  return;
}
const isolatedProjectUrl = 'https://thqhyetvxledlgjdtmzp.supabase.co';
const checksPreview = process.env.VERCEL_GIT_COMMIT_REF==='ensaio/compras-preparacao-20261224';
const todayPreview = process.env.VERCEL_GIT_COMMIT_REF==='ensaio/hoje-fase1-20261229';
const modulesPreview = ['ensaio/backoffice-modulos-19331','ensaio/backoffice-modulos-19332','ensaio/backoffice-modulos-19333','ensaio/backoffice-modulos-19334','ensaio/backoffice-modulos-19335','ensaio/backoffice-modulos-19336','ensaio/backoffice-modulos-19337','ensaio/backoffice-modulos-19338','ensaio/backoffice-modulos-19339','ensaio/backoffice-modulos-19340','ensaio/backoffice-modulos-19341','ensaio/backoffice-modulos-19342','ensaio/backoffice-foco-legibilidade-19343','ensaio/backoffice-modulos-19344','ensaio/backoffice-modulos-19345','ensaio/backoffice-modulos-19346','ensaio/backoffice-modulos-19347','ensaio/backoffice-modulos-19348','ensaio/backoffice-modulos-19349','ensaio/backoffice-modulos-19350','ensaio/backoffice-modulos-19351','ensaio/backoffice-modulos-19352','ensaio/backoffice-modulos-19353','ensaio/backoffice-modulos-19354','ensaio/backoffice-modulos-19355','ensaio/backoffice-modulos-19356','ensaio/backoffice-modulos-19357','ensaio/backoffice-modulos-19358','ensaio/backoffice-modulos-19359','ensaio/backoffice-modulos-19360','ensaio/backoffice-modulos-19361','ensaio/backoffice-modulos-19362','ensaio/backoffice-modulos-19363','ensaio/backoffice-modulos-19364','ensaio/backoffice-modulos-19365','ensaio/backoffice-modulos-19366','ensaio/backoffice-modulos-19367','ensaio/backoffice-modulos-19368','ensaio/backoffice-modulos-19369','ensaio/backoffice-modulos-19370','ensaio/backoffice-modulos-19371','ensaio/backoffice-modulos-19372','ensaio/backoffice-modulos-19373','ensaio/backoffice-modulos-19374','ensaio/backoffice-modulos-19375','ensaio/backoffice-modulos-19376','ensaio/backoffice-modulos-19377','ensaio/backoffice-modulos-19378','ensaio/backoffice-modulos-19379','ensaio/backoffice-modulos-19380','ensaio/backoffice-modulos-19381','ensaio/backoffice-modulos-19382','ensaio/backoffice-modulos-19383','ensaio/backoffice-modulos-19384','ensaio/backoffice-modulos-19385','ensaio/backoffice-modulos-19386','ensaio/backoffice-modulos-19387','ensaio/backoffice-modulos-19388'].includes(process.env.VERCEL_GIT_COMMIT_REF);
const economatoPreview = process.env.VERCEL_GIT_COMMIT_REF==='ensaio/economato-19390';
const reservationsPreview = ['ensaio/reservas-entrada-19391','ensaio/reservas-caixa-19394','ensaio/caixa-movimentos-19395','ensaio/orcamentos-sinais-19396','ensaio/embalagens-compradas-19397','ensaio/embalagens-orcamentos-19398','ensaio/producao-embalagens-19399','ensaio/orcamentos-conversao-19400','ensaio/margem-embalagens-19401','ensaio/fundos-pagamentos-extras-19402'].includes(process.env.VERCEL_GIT_COMMIT_REF);
const entryPreview = ['ensaio/entrada-retoma-19392','ensaio/entrada-teclado-19393'].includes(process.env.VERCEL_GIT_COMMIT_REF);
const extrasPreview = entryPreview || reservationsPreview || economatoPreview || modulesPreview || todayPreview || checksPreview || ['ensaio/embalagens-extras-20261223','ensaio/stock-sacos-20261223'].includes(process.env.VERCEL_GIT_COMMIT_REF);
if (extrasPreview && (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_TARGET_ENV === 'production'))
  throw Error('Este ensaio exige um ambiente de pré-visualização.');
// Impedir que uma pasta de saída reutilizada retenha a demonstração de outro build.
if (!todayPreview && fs.existsSync('public/hoje.html') &&
    fs.readFileSync('public/hoje.html','utf8').includes('name="artessencia-demo" content="hoje-fase1"'))
  fs.unlinkSync('public/hoje.html');
// Verificar a integração em memória com encomendas fictícias, sem credenciais da aplicação.
if ((todayPreview || modulesPreview) && process.env.VERCEL==='1') {
  const run = (args)=>require('node:child_process').execFileSync(process.execPath,args,
    {stdio:'inherit',timeout:85000,env:{PATH:process.env.PATH,TZ:'Europe/Lisbon'}});
  run(['scripts/check_pwa_release_versions.cjs']);
  const tests=[
    'pending-conversion','quote-pdf-pagination',
    'backoffice-typography-v1','stock-products-orders-responsive-contract','financial-responsive-layout',
    'backoffice-phase5-responsive-contract','backoffice-phase6-responsive-contract',
    'order-deadlines-v1','order-planning-consistency','pickup-consistency-v1','client-balance-consistency',
    'order-detail-compact-contract','order-pickup-notice-v1',
    'production-daily-consistency','workshop-consistency-v1','ready-selection-refresh','finished-inventory-consistency',
    'quote-editor-terms','operational-reports','order-profitability',
    'quote-deadlines-v1','cash-consulta-v1','order-profitability-consistency',
    'dashboard-cost-coherence-v1','technical-sheet-costs','fragrance-library-filters',
    'purchase-planner','purchase-planner-ui','purchase-planner-commitments',
    'preparation-pack','preparation-pack-ui','preparation-pack-display',
    'dashboard-receivables-links-v1','dashboard-workshop-bags-v1','stock-fragrance-filter-v1',
    'order-client-consistency-v1','order-visual-states-19163','order-payment-filters-19164',
    'order-history-catalog','order-overview-sync','client-order-identity-19157',
    'daily-cash-v1',
    'dashboard-cash-v1',
    'dashboard-funds-v1',
    'dashboard-navigation-v1',
    'dashboard-pricing-v1',
    'material-search-v1',
    'monthly-funds-v1',
    'pricing-simulation-v1',
    'quick-sale-v1',
    'backoffice-phase7-responsive-contract','caixa-manual-258','client-history-v1',
    'client-integration-v1','client-links-v1','client-statement',
    'daily-layout','dashboard-board-v1','dashboard-clients-v1',
    'dashboard-compact-functional','dashboard-finance-v1','dashboard-hoje-fase1',
    'dashboard-manual-v1','dashboard-products-v1','dashboard-quotes-v1',
    'dashboard-receivables-consistency','dashboard-resume-v1','dashboard-supplies-v1',
    'dashboard-week-v1','dashboard-workshop-v1','funds-coverage',
    'funds-period-balances-19137','funds-sales-allocation-19136','indicator-scopes',
    'product-cost-review-v1','product-inventory-v1','product-stale-tabs',
    'quote-simulation-v1','quote-tracking-v1','receivables-overview','order-payment-correction',
    'retired-ai-contract','stock-compact-contract','stock-manual-258','material-unit-cost-independent','stock-refresh-retry',
    'task-dashboard-19165','ui-compact-integration-contract'
  ];
  run(['--test','--test-reporter=spec',...tests.map(name=>'tests/'+name+'.test.cjs')]);
} else if (extrasPreview && process.env.VERCEL==='1') {
  const tests=['catalog-packaging-profiles','packaging-simulator','preparation-pack','order-profitability','purchase-planner'];
  if(economatoPreview || reservationsPreview || entryPreview)require('node:child_process').execFileSync(process.execPath,['scripts/check_pwa_release_versions.cjs'],{stdio:'inherit'});
  require('node:child_process').execFileSync(process.execPath,['--test','--test-reporter=spec',
    ...(checksPreview?['tests/preparation-checks-sql.test.cjs']:[]),
    ...(entryPreview?['entry-startup-ui','app-entry-lock-19135','app-entry-lock-cache','cloud-auth-session-resume',
      'cloud-startup-auth-listener-19134','cloud-local-read','cloud-incomplete-read','cloud-foreground-state',
      'dashboard-resume-v1','order-overview-sync','stock-refresh-retry'].map(name=>'tests/'+name+'.test.cjs'):[]),
    ...(reservationsPreview?['ready-orders-ui','ready-order-actions','ready-selection-refresh','ready-stock','pending-conversion',
      'daily-cash-v1','order-payment-correction','cash-consulta-v1','dashboard-cash-v1','report-cash-discounts',
      'order-profitability-consistency','cost-margin-integrity-20261202','funds-sales-allocation-19136','funds-coverage',
      'funds-period-balances-19137','dashboard-funds-v1','direct-sale-pos',
      'production-bag-cost','catalog-extras-order','sale-tablet-ux-19165','direct-sale-historical-reconciliation',
      'production-order-packaging','order-packaging','quote-packaging','packaging-settings','quote-payment-cents','quote-editor-terms','quote-simulation-v1','quote-tracking-v1','quote-pdf-pagination',
      'cash-movements-v1','caixa-manual-258','conta-artessencia','operational-reports','dashboard-finance-v1','monthly-funds-v1',
      'app-entry-lock-19135','app-entry-lock-cache','cloud-auth-session-resume',
      'cloud-startup-auth-listener-19134'].map(name=>'tests/'+name+'.test.cjs'):[]),
    ...(economatoPreview?['stock-economato','stock-economato-sync','purchase-planner-economato','material-search-v1',
      'dashboard-supplies-v1','stock-compact-functional','material-unit-cost-independent','stock-refresh-retry',
      'cloud-operational-rebase-v19186','cloud-operational-hydration','indicator-scopes'].map(name=>'tests/'+name+'.test.cjs'):[]),
    ...tests.flatMap(test=>['tests/'+test+'.test.cjs','tests/'+test+'-ui.test.cjs'])],
    {stdio:'inherit',timeout:85000,env:{PATH:process.env.PATH,TZ:'Europe/Lisbon'}});
}

// Shared by the protected preview and its build. No login, session cookies or order data.
async function checkQuoteAccess({url,key}) {
  const options = () => ({headers:{apikey:key},credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
  const settings = await fetch(url+'/auth/v1/settings',options());
  if (!settings.ok) throw Error();
  const path = '/rest/v1/artessencia_shop_event_requests?select=request_id&request_id=eq.00000000-0000-4000-8000-000000000350&limit=0';
  const orders = await fetch(url+path,options());
  if (![401,403].includes(orders.status) || (await orders.json()).code !== '42501') throw Error();
  return [settings.status,orders.status];
}

// The static preview receives only the public client configuration. Unknown
// previews get an empty configuration, including on a custom-domain alias.
let html = fs.readFileSync('index.html', 'utf8');
// Ensaio do painel sem autenticação, pedidos de rede ou dados do projeto.
if (modulesPreview) {
  fs.mkdirSync('public',{recursive:true});
  require('./hoje-ensaio/build.cjs')();
  fs.renameSync('public/hoje.html','public/index.html');
  fs.copyFileSync('version.json','public/version.json');
  return;
}
const offersBranch = process.env.VERCEL_GIT_COMMIT_REF === 'feature/ofertas-e-ocasioes-20261221';
if (offersBranch) {
  if (process.env.VERCEL_ENV !== 'preview' || process.env.VERCEL_TARGET_ENV === 'production')
    throw Error('Este ramo só admite pré-visualização.');
  require('./ofertas-ensaio/build.cjs')();
  return;
}
// Até à instalação autorizada de pending_requests_v1.sql, não montar
// os atalhos que consultam a nova tabela. As reservas normais mantêm-se.
if (process.env.VERCEL_ENV === 'production' || process.env.VERCEL_TARGET_ENV === 'production') {
  const pendingRequestsTag = '<script src="pending-requests-v1.js" defer></script>';
  html = html.replaceAll(pendingRequestsTag, '');
  if (html.includes('pending-requests-v1.js')) throw Error('Verificar o acesso aos pedidos por confirmar.');
}
// A proposta da migração é manual. O editor existente permanece por omissão.
const useOffersV1 = process.env.VERCEL_ENV === 'production' &&
  process.env.VERCEL_GIT_COMMIT_REF === 'main' && process.env.AE_CATALOG_OFFERS_V1 === '1';
if (useOffersV1) html = require('./ofertas-integracao.cjs')(html);
const coverBranch = process.env.VERCEL_GIT_COMMIT_REF === 'feature/capa-catalogo-20261220';
if (coverBranch && process.env.VERCEL_ENV === 'production') throw Error('A capa está em ensaio.');
if (coverBranch && process.env.VERCEL_ENV === 'preview') {
  // O ensaio contém apenas o editor. Os ficheiros escolhidos ficam na memória do separador.
  const cards = html.match(/<section id="catalogCoverEditor"[^>]*>[\s\S]*?<\/section>/g);
  if (cards?.length !== 1) throw Error('Missing cover editor');
  const card = cards[0].replace('<section ', '<section data-ensaio ');
  const page = `<!doctype html>
<html lang="pt-PT"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Ensaio da fotografia de capa · ArtEssencia</title>
<link rel="stylesheet" href="./catalog-cover-admin.css">
<style>
body{margin:0;color:#422c22;background:#f6f1e9;font:15px/1.5 system-ui,sans-serif}
main{max-width:980px;margin:0 auto;padding:clamp(12px,4vw,48px)}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #d6c6b3;padding-bottom:14px}
header b{font:normal 24px Georgia,serif}header span{font-size:13px;font-weight:600;color:#315340}
h1{font:normal clamp(27px,4vw,36px)/1.2 Georgia,serif;margin:24px 0 8px}
p{margin:0 0 18px;font-size:14px}
</style>
<script src="./catalog-cover-admin.js" defer></script></head>
<body><main><header><b>ArtEssencia</b><span>Ensaio local</span></header>
<h1>Catálogo Digital · Página inicial</h1>
<p>Experimenta uma fotografia do teu dispositivo. A imagem fica neste separador e desaparece ao recarregar a página.</p>
${card}</main></body></html>`;
  fs.mkdirSync('public', {recursive:true});
  for (const asset of ['catalog-cover-admin.js','catalog-cover-admin.css','ramo-artessencia.webp']) {
    fs.copyFileSync(asset, 'public/'+asset);
  }
  fs.writeFileSync('public/index.html', page);
  return;
}

const quoteReview = process.env.VERCEL_ENV === 'preview'
  && process.env.VERCEL_GIT_COMMIT_REF === 'fix/quote-personalization-display-20261218';
if (process.env.VERCEL_ENV === 'preview') {
  const env = process.env;
  const promoPermitted = env.VERCEL_GIT_COMMIT_REF === 'feature/promo-campaigns-20261129'
    && env.PROMO_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  const orderPromoPermitted = (quoteReview || ['fix/order-promo-controls-20261206','feature/backoffice-image-egress-20261207','fix/backoffice-card-thumbnails-20261209','feat/order-pickup-notice-20261208','fix/production-cloud-comparison-20261211','fix/promo-decimal-conflict-20261212','fix/promo-explicit-budget-mode-20261212','feat/instrucoes-fabrico','feat/venda-direta-custo-ficha','feat/relatorio-gestao-completo','feat/extrato-cliente','fix/cloud-egress-foreground-20261208','fix/relatorios-caixa-vouchers-20261215','fix/voucher-nova-encomenda-20261215'].includes(env.VERCEL_GIT_COMMIT_REF))
    && env.UIUX_ISOLATED_SUPABASE_URL === isolatedProjectUrl
    && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '');
  if (extrasPreview && (env.UIUX_ISOLATED_SUPABASE_URL !== isolatedProjectUrl ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY || '') ||
      html.includes(env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY)))
    throw Error('Falta a configuração pública do ensaio isolado.');
  const permitted = promoPermitted || orderPromoPermitted || extrasPreview;
  const config = permitted
    ? {url: isolatedProjectUrl, key: orderPromoPermitted || extrasPreview ? env.UIUX_ISOLATED_SUPABASE_PUBLISHABLE_KEY : env.PROMO_ISOLATED_SUPABASE_PUBLISHABLE_KEY}
    : {url: '', key: ''};
  const marker = 'const isolatedPreviewConfig=null;';
  if (html.split(marker).length !== 2) throw Error('Missing unique preview configuration marker');
  html = html.replace(marker, 'const isolatedPreviewConfig=' + JSON.stringify(config) + ';');
  const replaceOnce = (source, replacement) => {
    if (html.split(source).length !== 2) throw Error('Missing unique preview login marker');
    html = html.replace(source, replacement);
  };
  if (extrasPreview) {
    // O Backoffice mantém a entrada e a revisão de encomendas. As funções de envio
    // e os endpoints /api não pertencem a este ensaio.
    const host = new URL(isolatedProjectUrl);
    const fallback = html.match(/const ARTESSENCIA_SUPABASE_V1421=\{[^\n]*?\};/);
    if (!fallback) throw Error('Missing Cloud defaults');
    replaceOnce(fallback[0], 'const ARTESSENCIA_SUPABASE_V1421='+JSON.stringify({...config,projectRef:host.hostname.split('.')[0]})+';');
    html = html.replaceAll('ihtsonqnnlrxvorfrarl.supabase.co',host.hostname);
    if (html.includes('ihtsonqnnlrxvorfrarl')) throw Error('Production reference in preview');
    const connections = ['/auth/v1/user','/auth/v1/token','/auth/v1/logout','/rest/v1/','/storage/v1/object/'].map(p=>host.origin+p);
    connections.push('wss://'+host.host+'/realtime/v1/');
    const csp = "default-src 'none'; script-src 'self' 'unsafe-inline'"+(env.VERCEL==='1'?'':' https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.105.0')+
      "; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: "+host.origin+"/storage/v1/object/public/; connect-src "+connections.join(' ')+
      "; form-action 'none'; base-uri 'self'; manifest-src 'self'; worker-src 'self'";
    replaceOnce('<meta charset="UTF-8">','<meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'">'+
      '<meta name="artessencia-environment" content="isolated"><meta name="robots" content="noindex,nofollow">'+
      `<script>
        window.open=()=>null;
        Object.defineProperty(navigator,'share',{value:undefined});
        for(const name of ['click','auxclick']) document.addEventListener(name,e=>{
          const a=e.target.closest?.('a[href]');
          if(a && a.href.startsWith('blob:'+location.origin+'/') && /^ArtEssencia_(Preparacao|Pavio)_[a-zA-Z0-9_-]+[.]pdf$/.test(a.download))return;
          if(a && !a.href.startsWith(location.origin+'/')){e.preventDefault();e.stopImmediatePropagation()}
        },true);
      </script>`);
    replaceOnce('<title>ArtEssencia Backoffice</title>','<title>[Ensaio] ArtEssencia Backoffice</title>');
    replaceOnce('<main class="main">','<main class="main"><div role="note" style="padding:8px 12px;border-radius:8px;background:#f5e6ca;color:#523519;font:600 14px system-ui">Ensaio isolado · Usa apenas dados fictícios · Contactos e notificações desativados</div>');
    replaceOnce('<script src="pwa-update.js"></script>','');
    replaceOnce('detectSessionInUrl:true','detectSessionInUrl:false');
    for (const fn of ['openWhatsAppBusinessV1801','sendSMS','clientCommunicationV171','quoteEmailV1277','requestEventDateChangeV1283','enablePushV12625','disablePushV12625']) {
      const signature = html.match(new RegExp('function '+fn+'\\([^)]*\\)\\{'));
      if (!signature) throw Error('Missing preview contact marker: '+fn);
      replaceOnce(signature[0],signature[0]+"return toast('Contactos desativados no ensaio.');");
    }
    replaceOnce('function pushSupportedV12625(){','function pushSupportedV12625(){return false;');
  }
  if (quoteReview) {
    // Limit this connectivity check to the test project. Do not accept credentials or sync.
    const host = new URL(isolatedProjectUrl);
    const policy = permitted
      ? 'connect-src '+host.origin+'/auth/v1/settings '+host.origin+'/rest/v1/artessencia_shop_event_requests'
      : "connect-src 'none'";
    const fallback = /const ARTESSENCIA_SUPABASE_V1421=\{[^\n]*?\};/;
    if (!fallback.test(html)) throw Error('Missing Cloud defaults');
    html = html.replace(fallback,'const ARTESSENCIA_SUPABASE_V1421='+JSON.stringify({...config,projectRef:host.hostname.split('.')[0]})+';')
      .replaceAll('ihtsonqnnlrxvorfrarl.supabase.co',host.hostname)
      .replace(/<head\b[^>]*>/i, tag=>tag+'<meta http-equiv="Content-Security-Policy" content="'+policy+
        "; form-action 'none'; img-src 'self' data: blob: "+host.origin+'/storage/v1/object/public/">'+
        '<meta name="artessencia-environment" content="'+(permitted?'isolated':'blocked')+'">')
      .replace('<div class="auth-card-v1880">','<div class="auth-card-v1880"><style>#authGateV1880 :is(.field,button){display:none!important}</style>');
    if (html.includes('ihtsonqnnlrxvorfrarl')) throw Error('Production reference in preview');
    // No SDK or persisted session in this connectivity-only preview.
    replaceOnce('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.105.0"></script>','');
    replaceOnce('startEntryValidationV1();', 'authGateShowV1880();');
    replaceOnce('class="auth-gate-v1880 hidden"','class="auth-gate-v1880"');
    if (permitted) {
      replaceOnce('</head>\n<body>',`<script>
        document.addEventListener('DOMContentLoaded',async function(){
          const label=document.getElementById('quotePreviewStatus');
          try{
            await (${checkQuoteAccess.toString()})(isolatedPreviewConfig);
            label.textContent='Ligação ao ambiente de ensaio confirmada. O acesso anónimo aos pedidos foi recusado.';
          }catch{ label.textContent='Não foi possível confirmar a ligação e as permissões de ensaio.'; }
        },{once:true});
      </script></head>\n<body>`);
      if (env.VERCEL === '1') checkQuoteAccess(config).then(([auth,orders])=>{
        console.log('PR350 PASS: isolated settings HTTP '+auth+', anonymous requests HTTP '+orders+' (42501)');
      }).catch(()=>{console.error('PR350 isolated read check failed');process.exitCode=1;});
    }
  }
  // Change only the preview artefact. Do not change the production login flow.
  replaceOnce('<h1>Iniciar sessão</h1>','<h1>Ambiente de ensaio</h1>');
  replaceOnce('<p>Autentica-te com a conta ArtEssencia para aceder ao Backoffice.</p>', permitted
    ? quoteReview ? '<p>Ensaio de leitura. O início de sessão e os envios estão desativados.</p><p id="quotePreviewStatus" role="status">A verificar a ligação…</p>'
      : todayPreview ? '<p>Para consultar a base de ensaio, entra com uma conta de teste autorizada.</p>'
      : '<p>Utiliza a conta de teste ArtEssencia, independente da aplicação instalada. A palavra-passe de produção não é aceite automaticamente neste ambiente.</p>'
    : '<p>Configuração de ensaio indisponível. Não introduzas credenciais da aplicação instalada.</p>');
  if (todayPreview) {
    const demo = '<a href="/hoje.html" style="display:block;text-align:center;padding:13px 10px;margin:12px auto 6px;border-radius:12px;background:#573928;color:#fff;text-decoration:none;font:600 15px system-ui">Ver demonstração de Hoje</a>'+
      '<small style="display:block;color:#644735;text-align:center;margin-bottom:16px">Dados fictícios · Sem sessão no Backoffice · Sem gravação</small>';
    replaceOnce('<h1>Ambiente de ensaio</h1>', '<h1>Ambiente de ensaio</h1>'+demo);
    replaceOnce('Contactos e notificações desativados</div>', 'Contactos e notificações desativados · <a style="color:inherit;text-decoration:underline" href="/hoje.html">Ver demonstração de Hoje</a></div>');
    replaceOnce('Indica o email e a palavra-passe.', 'Indica o email e a palavra-passe da conta de ensaio.');
    replaceOnce('<h1 id="lockTitleV19135">ArtEssencia</h1>', '<h1 id="lockTitleV19135">Ambiente de ensaio</h1>'+demo);
    replaceOnce('Palavra-passe da conta ArtEssencia', 'Palavra-passe da conta de ensaio');
    replaceOnce('Desbloqueia a aplicação para aceder ao Backoffice.', 'A verificar a sessão de ensaio…');
    replaceOnce('Desbloqueia a Conta ArtEssencia com a palavra-passe ou biometria.', 'Introduz a palavra-passe da conta de ensaio.');
    replaceOnce('Introduz a palavra-passe ou utiliza a biometria para aceder ao Backoffice.', 'Introduz a palavra-passe da conta de ensaio.');
    replaceOnce('Não foi possível confirmar a palavra-passe. Verifica a ligação e tenta novamente.',
      'Não foi possível desbloquear a sessão. Verifica a ligação e a palavra-passe da conta de ensaio.');
  }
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
    if (!/\.(?:html|js|css|svg|png|webmanifest)$/.test(entry.name) && entry.name !== 'version.json' && entry.name !== 'ramo-artessencia.webp') continue;
    if (directory === '.' && entry.name === 'index.html') continue;
    if (directory === '.' && entry.name.startsWith('catalog-offers-')) continue;
    if (extrasPreview && entry.name==='catalog-contact-inbox-v1.js') {
      const inbox=fs.readFileSync(path.join(directory,entry.name),'utf8')
        .replace(/ function canRequestCommunicationRetry\([\s\S]*? function renderCommunicationStatus\(/,
          ' function canRequestCommunicationRetry(){return false}\n function canRequestCommunicationResend(){return false}\n function renderCommunicationStatus(')
        .replace('function businessReplyLink(r,userAgent){','function businessReplyLink(r,userAgent){return null;');
      if (/artessencia_(retry|resend)_catalog_communication_v1/.test(inbox)) throw Error('Unexpected email action in preview');
      fs.writeFileSync(path.join(out,entry.name),inbox);
    } else fs.copyFileSync(path.join(directory, entry.name), path.join(out, entry.name));
  }
}
if (useOffersV1) {
  const worker = fs.readFileSync('public/sw.js','utf8');
  fs.writeFileSync('public/sw.js',require('./ofertas-integracao.cjs').worker(worker));
}
// For the authorised isolated promotion preview, serve the pinned browser SDK
// from the same origin. npm verifies the package integrity during npm pack.
// Keep the official production artifact and other previews unchanged.
if ((extrasPreview && process.env.VERCEL==='1') || (process.env.VERCEL_ENV === 'preview' && ['fix/promo-decimal-conflict-20261212','fix/promo-explicit-budget-mode-20261212','feat/instrucoes-fabrico','feat/venda-direta-custo-ficha','feat/relatorio-gestao-completo','feat/extrato-cliente','fix/cloud-egress-foreground-20261208','fix/relatorios-caixa-vouchers-20261215','fix/voucher-nova-encomenda-20261215'].includes(process.env.VERCEL_GIT_COMMIT_REF))) {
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
// Serve the matching fund calculator with the report even if the asset request fails.
const fundsTag='<script defer src="./funds-ledger-v1.js"></script>';
const fundsSource=fs.readFileSync('funds-ledger-v1.js','utf8');
if(html.split(fundsTag).length!==2||!fundsSource.includes('window.aeReportFunds=')||/<\/script/i.test(fundsSource))throw Error('Missing or invalid funds module');
html=html.replace(fundsTag,()=>'<script>\n'+fundsSource+'\n</script>');
// The campaign validator must load with the form. Otherwise validation falls back to legacy codes.
for(const name of ['core','campaigns','order-integration']){
 const tag='<script src="promotions/'+name+'.js" defer></script>';
 if(!html.includes(tag))continue;
 const source=fs.readFileSync('promotions/'+name+'.js','utf8');
 if(html.split(tag).length!==2||!source.trim()||/<\/script/i.test(source))throw Error('Invalid promotion module: '+name);
 html=html.replace(tag,()=>'<script>\n'+source+'\n</script>');
}
if (quoteReview || extrasPreview) {
  fs.writeFileSync('public/sw.js', "self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));\n"+
    "self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));\n");
}
fs.writeFileSync('public/index.html', html);
if (todayPreview) require('./hoje-ensaio/build.cjs')();
