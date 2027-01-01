const CACHE='artessencia-backoffice-1.9.361';
const SUPABASE_SDK="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.105.0";
const CORE=["/pending-requests-v1.css","/pending-conversion-v1.js","/pending-requests-v1.js","/backoffice-typography.css","/dashboard-sales-v1.css","/dashboard-cash-v1.css","/dashboard-funds-v1.css","/dashboard-pricing-v1.css","/dashboard-navigation-v1.css","/quick-sale-v1.js","/dashboard-sales-v1.js","/daily-cash-v1.js","/dashboard-cash-v1.js","/monthly-funds-v1.js","/dashboard-funds-v1.js","/pricing-simulation-v1.js","/dashboard-pricing-v1.js","/dashboard-navigation-prefs-v1.js","/dashboard-navigation-v1.js","/dashboard-quotes-v1.js","/dashboard-quotes-v1.css","/quote-tracking-v1.js","/dashboard-clients-v1.js","/dashboard-clients-v1.css","/client-links-v1.js","/client-history-v1.js","/dashboard-products-v1.js","/dashboard-products-v1.css","/product-cost-review-v1.js","/product-inventory-v1.js","/dashboard-finance-v1.js","/dashboard-finance-v1.css","/dashboard-supplies-v1.js","/dashboard-supplies-v1.css","/dashboard-workshop-v1.js","/dashboard-workshop-v1.css","/dashboard-board-v1.js","/dashboard-board-v1.css","/dashboard-week-v1.js","/dashboard-week-v1.css","/ready-orders-v1.css","/ready-orders-v1.js","/ready-order-actions-v1.js","/order-profitability-v1.css","/order-profitability-v1.js","/purchase-planner-v1.css","/purchase-planner-v1.js","/catalog-packaging-profiles-v2.js","/packaging-simulator-v1.css","/packaging-simulator-v1.js","/preparation-pack-v1.css","/preparation-pack-v1.js","/catalog-extras-admin-v1.css","/catalog-extras-admin-v1.js","/catalog-type-labels-v1.css","/catalog-type-labels-v1.js","/catalog-type-labels-cloud-v1.js","/catalog-cover-admin.js","/catalog-cover-admin.css","/ramo-artessencia.webp","/client-statement.js","/catalog-navigation-v1.js","/catalog-navigation-seed-v1.js","/catalog-navigation-admin-v1.js?rev=lote191-1","/material-margin-impact.js","/order-pickup-notice-v1.js","/order-pickup-notice-ui-v1.js","/promotions/core.js","/promotions/campaigns.js","/promotions/campaigns.css","/promotions/order-integration.js","/conta-artessencia.css","/conta-artessencia.webmanifest","/ready-stock.js","/direct-sale-pos.js","/direct-sale-pos.css","/catalog-contact-inbox-v1.js","/catalog-capacity.js","/catalog-capacity-admin.js","/sale-cart-shortcuts-v19166.css","/dashboard-delivery-focus-v19165.js","/dashboard-delivery-focus-v19165.css","/sale-tablet-ux-v19165.css","/fragrance-ledger.js","/fragrance-library.js","/fragrance-library.css","/backoffice-visual.css","/edition-calendar-v1.js","/special-editions-assistant-v193.js","/special-editions-assistant-v193.css","/task-capacity-v1.js","/task-capacity-v1.css","/task-manager-v2.js","/task-manager-v2.css","/digital-insights-advisor-v1968.js","/digital-insights-advisor-v1968.css","/digital-stats-compare-v1967.js","/digital-stats-compare-v1967.css","/digital-stats-decisions-v1966.js","/digital-stats-decisions-v1966.css","/quote-history-compact-v1965.js","/quote-history-compact-v1965.css","/special-editions-overview-v1964.js","/special-editions-overview-v1964.css","/special-editions-compact-v1962.js","/special-editions-compact-v1962.css","/quantity-pricing-v2.js","/quantity-pricing-v2.css","/boxes-atelier-ui-v1.js","/catalog-pdf-manager-v2.js","/catalog-background-presets.js","/module-search-shortcut.js", "/module-search-shortcut.css", "/tablet-navigation.js", "/tablet-navigation.css", "/layout-refinement.css?v=20261026", "/cash-compact-ui.js","/funds-ledger-v1.js","/funds-ledger-v1.css", "/cash-compact-ui.css", "/purchases-compact-ui.js", "/purchases-compact-ui.css", "/clients-compact-ui.js", "/clients-compact-ui.css", "/", "/index.html", "/catalog-classification-bulk-v192.js?rev=lote191-1", "/catalog-classification-bulk-v192.css?rev=lote191-1", "/catalog-review-workflow-v1995.js", "/catalog-review-workflow-v1995.css", "/pwa-update.js", "/manifest.webmanifest", "/brand-artessencia-transparente.svg", "/icon-192.png","/notification-badge-96.png", "/icon-512.png", "/order-add-products-ui.js","/order-add-products-ui.css","/order-price-edit-v19168.js","/order-price-edit-v19168.css","/order-detail-compact-ui.js", "/order-detail-compact-ui.css", "/production-compact-ui.js", "/production-compact-ui.css", "/product-editor-guide.js", "/product-editor-guide.css", "/stock-compact-ui.js", "/stock-compact-ui.css", "/dashboard-compact-ui.js", "/dashboard-compact-ui.css", "/product-technical-sheet.js", "/products-compact-ui.js", "/products-compact-ui.css", "/orders-compact-ui.js", "/orders-compact-ui.css"];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE).then(()=>c.addAll([SUPABASE_SDK]).catch(()=>{}))));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE&&(k.startsWith('artessencia-backoffice-')||k.startsWith('artessencia-v12-'))).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url),sdk=url.href===SUPABASE_SDK;
 if(url.origin!==self.location.origin&&!sdk)return;
 const manifest=['/manifest.webmanifest','/conta-artessencia.webmanifest'].includes(url.pathname);
 // API responses and version discovery remain network-only.
 if(!sdk&&!manifest&&(/\.(?:json|webmanifest)$/i.test(url.pathname)||url.pathname==='/sw.js'||url.pathname.startsWith('/api/'))){event.respondWith(fetch(event.request,{cache:'no-store'}));return}
 const fresh=sdk||manifest||/\.(?:js|css)$/i.test(url.pathname);
 const task=(async()=>{
  const cache=await caches.open(CACHE);
  // Este URL identifica uma versão fixa do SDK, sem dados da sessão.
  if(sdk){
   const saved=await cache.match(event.request).catch(()=>null);
   if(saved?.ok)return saved;
  }
  try{
   const response=await fetch(event.request,{cache:fresh||event.request.mode==='navigate'?'no-store':'default'});
   // A classic cross-origin script may return an opaque response. Let the browser
   // validate it; do not cache an unverifiable status. Other resources stay strict.
   if(sdk&&event.request.mode==='no-cors'&&response.type==='opaque')return response;
   if(!response.ok)throw new Error('Resource unavailable');
   try{await cache.put(event.request,response.clone())}catch(e){}
   return response;
  }catch(e){
   return await cache.match(event.request)||(event.request.mode==='navigate'?await cache.match('/index.html'):null)||Response.error();
  }
 })();
 event.respondWith(task);
});
function pushPayload(event){try{return event.data?.json?.()||{}}catch(e){return {body:event.data?.text?.()||''}}}
self.addEventListener('push',event=>{
 const data=pushPayload(event),kind=String(data.type||data.kind||data.event||'').toLowerCase();
 const isEvent=kind.includes('event')||kind.includes('quote')||kind.includes('orcamento')||kind.includes('orçamento');
 const id=data.order_id||data.orderId||data.request_id||data.requestId||data.id||'';
 const title=data.title||(isEvent?'Novo pedido de orçamento ArtEssencia':'Nova encomenda ArtEssencia');
 const body=data.body||data.message||(isEvent?'Recebeste um novo pedido de orçamento.':'Recebeste uma nova encomenda.');
 const url=data.url||(isEvent&&id?`./?pushEventRequest=${encodeURIComponent(id)}`:id?`./?pushOrder=${encodeURIComponent(id)}`:'./');
 const msgType=isEvent?'ArtEssencia_PUSH_EVENT_REQUEST':'ArtEssencia_PUSH_ORDER';
 event.waitUntil(Promise.all([
  self.registration.showNotification(title,{body,icon:'/icon-192.png',badge:'/notification-badge-96.png',tag:isEvent?'artessencia-event':'artessencia-order',renotify:true,data:{url,msgType,id}}),
  self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>cs.forEach(c=>c.postMessage({type:msgType,id})))
 ]));
});
function safePushUrl(value){try{const u=new URL(String(value||'/'),self.location.origin);return u.origin===self.location.origin?u.href:self.location.origin+'/'}catch{return self.location.origin+'/'}}
self.addEventListener('notificationclick',event=>{
 event.notification.close();const url=safePushUrl(event.notification?.data?.url);
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async cs=>{for(const c of cs){if('focus'in c){await c.focus();if('navigate'in c)await c.navigate(url);return}}if(self.clients.openWindow)return self.clients.openWindow(url)}));
});
