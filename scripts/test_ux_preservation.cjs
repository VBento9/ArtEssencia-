'use strict';
// Guardrail for UX-only changes. Run: node scripts/test_ux_preservation.cjs
const fs=require('node:fs');
const assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const pages=['dashboard','sale','orders','quotes','production','costs','stock','purchases','visualCatalogs','catalogs','commercialCalendar','publication','catalogDigital','specialEditions','homepage','socialAI','campaigns','legal','settings','cash','clients','digitalStats','reports','quantityPricing','products','delivery','email','cloud','backup'];
for(const id of pages)assert.match(html,new RegExp('<section\\s+id="'+id+'"\\s+class="screen'), 'Module missing: '+id);
for(const fn of ['renderDashboard','renderOrders','renderProduction','renderProducts','renderStock','renderClients','renderShopDeliverySettings','renderDeliveryOverview','deliveryPricingCardV199','readDeliveryPricingV199','go'])assert.ok(html.includes('function '+fn+'(')||html.includes('async function '+fn+'('),'Missing function: '+fn);
for(const id of ['globalSearchV142','cloudStatus','runtimeVersion','setLocalEnabled','setLocalMin'])assert.ok(html.includes('id="'+id+'"'),'Critical element missing: '+id);
// Owner-authorized simulator retirement: preserve delivery operations, not the removed feature.
assert.doesNotMatch(html,/calculateQueuedDeliveryEstimateV1911|selectDeliveryReferenceV1914|deliveryEstimateLocalityV1911|\/api\/delivery-estimates/);
const sw=fs.readFileSync('sw.js','utf8'),ver=JSON.parse(fs.readFileSync('version.json','utf8'));
assert.match(ver.app,/^\d+\.\d+\.\d+$/);assert.ok(html.includes("const APP_VERSION='"+ver.app+"'"));assert.ok(sw.includes('artessencia-backoffice-'+ver.app));
console.log('UX baseline checks passed: '+pages.length+' modules, critical functions, PWA '+ver.app);
