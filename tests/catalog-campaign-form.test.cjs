const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const page=fs.readFileSync('index.html','utf8');
const start=page.indexOf('const CAMPAIGN_PRESETS_V183='),end=page.indexOf('// V12.6.37',start);
assert.ok(start>=0&&end>start);
function setup(){
 const values={campaignTitleV12626:{value:'Título'},campaignBodyV12626:{value:'Mensagem'},campaignDestinationV12626:{value:'product'},campaignProductV214:{value:'AE001'},campaignAudienceV1796:{value:'shop'}};
 const ctx={$:id=>values[id],toast:()=>{},updateCampaignPreviewV12626:()=>{}};
 vm.createContext(ctx);vm.runInContext(page.slice(start,end),ctx);return {ctx,values,run:s=>vm.runInContext(s,ctx)};
}
test('campaigns use catalogue only and transmit product code',()=>{
 const {run,values}=setup();assert.equal(run('campaignFormV12626().audience'),'catalog');assert.equal(run('campaignFormV12626().destination_value'),'AE001');
 assert.equal(run('Object.values(CAMPAIGN_PRESETS_V183).every(p=>p.audience==="catalog")'),true);
 values.campaignDestinationV12626.value='collection';assert.equal(run('campaignFormV12626().destination_value'),'');
 const audience=page.match(/<select id="campaignAudienceV1796">[\s\S]*?<\/select>/)[0];
 assert.doesNotMatch(audience,/value="shop"|value="both"/);
});
test('public product selection is required and unknown references blocked',()=>{
 const {run}=setup();assert.equal(run('campaignProductReadyV214(campaignFormV12626())'),false);
 run('campaignProductsV214.add("AE001")');assert.equal(run('campaignProductReadyV214(campaignFormV12626())'),true);
 run('campaignProductsBusyV214=true');assert.equal(run('campaignProductReadyV214(campaignFormV12626())'),false);
 assert.match(page,/if\(!campaignProductReadyV214\(x\)\)return toast/);
});
test('normalization excludes explicitly unavailable records and duplicate codes',()=>{
 const {run}=setup();
 assert.equal(run('JSON.stringify(normalizeCampaignProductsV214({products:[{code:"A",name:"A"},{code:"A"},{code:"B",available:false},{code:"C",active:false},{code:""}]}))'),'[{"code":"A","name":"A"}]');
 assert.throws(()=>run('normalizeCampaignProductsV214({})'),/Lista pública indisponível/);
});
