'use strict';
// Isolado do build do Backoffice. Não inclui autenticação, rede ou armazenamento persistente.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const source=read('index.html'),boxes=read('boxes-atelier-ui-v1.js');
function section(first,end,s=source){
 const i=s.indexOf(first),j=s.indexOf(end,i+first.length);
 assert.ok(i>=0&&j>i,first);
 return s.slice(i,j)+'\n';
}
const functions=['stockByName','productManufacturedV130','productionProductForLineV130','productNullableNumberV110','pricingLaborHourlyRateV1745','orderAlreadyProducedIds','knownLineCostV20261202','relClone','dataFingerprint'];
// Reutilizar o código do formulário. A única cópia de ensaio vive num Map temporário.
const records=section('function waxOrderWithDosesV1(','async function saveOrder(')+
 section('function parseLocal(','\n')+
 section('function localOwnerV1(','function requireLocalAccountV1(')+
 section('function relOrderKey(','function historyCopyV1(')+
 section('function relOrderPendingSet(','function relPruneOrphanPendingOrdersV1741(')+
 section('function relOrderShadowMap(','function relShadowRememberOrders(')+
 section('function relShadowRememberOrder(','function relShadowForgetOrder(')+
 section('function orderNumberConflictV1(','function requireOrderDetailsV1(')+
 section('async function bindOrderRidFromCloud(','async function reconcilePromoOrderBeforeWriteV1(')+
 section('function storedOrderV1(','async function syncSingleOrderToCloud(');
const code=records.replace(/\blocalStorage\b/g,'demoMemory')+
 section('function calcOrder(o){','function saleProductFilterOptionsV1754(')+
 section('function stableStringify(','function dataFingerprint(')+
 functions.map(n=>section('function '+n+'(','\n')).join('')+
 section('function productionLineIgnoredV148(','function productionUnresolvedLinesV148(')+
 section('function captureOrderTechnicalSnapshotV1757(','function productionMissingRecipesV1757(')+
 section('function orderPackagingStockNeedV1757(','function productionNeedsSnapshotV148(')+
 section('function productionOrderNeedsV12632(','function productionFmtQtyV12632(')+
 section('function productionStockIssueV1(','function productionOperationalHintV12633(')+
 section('function productionActiveCommitmentOrdersV136(','function productionOrderInstructionsV136(')+
 section('function aeSuggestedPriceV1(','function aeMissingProductCostsV1(',boxes)+
 section('function techCostV2(','let originRequestIdV4=',boxes).replace('window.aeBoxTechDraftV2=techDraftV2;','')+
 section('async function jpegBlobsToPDF(','function quoteFileName(');
const logo='data:image/svg+xml;base64,'+Buffer.from(read('brand-artessencia-transparente.svg')).toString('base64');
const scripts=[code,read('fragrance-ledger.js'),read('wax-melt-boxes-v1.js'),
 read('wax-melt-card-v1.js').replace('brand-artessencia-transparente.svg',logo),
 read('wax-melt-order-save-v1.js').replace(/\blocalStorage\b/g,'demoMemory').replace(/\bnavigator\.onLine\b/g,'cloudClient.online'),
 read('wax-melt-order-ui.js').replace(/\bCloud\b/g,'Cloud simulada'),read('scripts/wax-ensaio/demo.js')];
for(const js of scripts){
 new vm.Script(js);
 assert.doesNotMatch(js,/<\/script|localStorage|sessionStorage|supabase|XMLHttpRequest|\bfetch\s*\(/i);
}
const page=read('scripts/wax-ensaio/demo.html').replace('/* editor */',()=>read('wax-melt-order-ui.css')).replace('<!--demo-->',()=>scripts.map(s=>'<script>'+s+'</script>').join('\n'));
assert.ok(process.argv[2]&&/\.html$/.test(process.argv[2]),'Indica o ficheiro HTML de ensaio a criar.');
fs.writeFileSync(process.argv[2],page,{flag:'wx'});
