const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const base='https://catalogo.artessenciatlier.pt/';
const campaign=fs.readFileSync('supabase/functions/artessencia-push-campaign-admin/index.ts','utf8');
const event=fs.readFileSync('supabase/functions/artessencia-event-request-push/index.ts','utf8');
const code=campaign.match(/function targetUrl\(c:any\)\{[\s\S]*?\n\}/)[0].replace('c:any','c');
const ctx={};vm.createContext(ctx);vm.runInContext(code,ctx);
test('all legacy and current campaign destinations resolve to catalogue',()=>{
 for(const destination of ['shop','home','catalog','unknown',undefined])assert.equal(ctx.targetUrl({destination}),base);
 assert.equal(ctx.targetUrl({destination:'collection'}),base+'#colecoes');
 assert.equal(ctx.targetUrl({destination:'product',destination_value:'AE 001/é'}),base+'#produto=AE%20001%2F%C3%A9');
 assert.equal(ctx.targetUrl({destination:'product'}),base);
 assert.equal(ctx.targetUrl({destination:'product',destination_value:'https://example.com/#x'}),base+'#produto=https%3A%2F%2Fexample.com%2F%23x');
});
test('admin notifications and authentication retained; no old shop URLs',()=>{
 for(const s of [campaign,event]){assert.doesNotMatch(s,/artessencia-loja\.vercel\.app|loja\.artessenciatlier\.pt/);assert.ok(s.includes('Deno.env.get("VAPID_SUBJECT")||"'+base+'"'));}
 assert.match(event,/https:\/\/art-essencia\.vercel\.app\/\?pushEventRequest=/);
 assert.match(campaign,/https:\/\/art-essencia\.vercel\.app\/#campaigns/);
 assert.match(campaign,/ownerFromRequest\(req\)/);
 assert.match(event,/ALLOWED_KEYS\.has/);
});

test('catalogue push preserves deep links on both verified origins',()=>{
 const helper=campaign.match(/function recipientTargetUrl\(c:any,source:string\)\{[\s\S]*?\n\}/)[0].replace('c:any,source:string','c,source');
 ctx.URL=URL;vm.runInContext(helper,ctx);
 for(const origin of ['https://catalogo.artessenciatlier.pt','https://art-essencia-catalogo.vercel.app']){
  const relative=ctx.recipientTargetUrl({destination:'product',destination_value:'AE 001'},'catalog');
  assert.equal(relative,'/#produto=AE%20001');
  assert.equal(new URL(relative,origin).href,origin+'/#produto=AE%20001');
  assert.equal(ctx.recipientTargetUrl({destination:'collection'},'catalog'),'/#colecoes');
 }
 assert.equal(ctx.recipientTargetUrl({destination:'shop'},'shop'),base);
 assert.match(campaign,/JSON\.stringify\(\{\.\.\.payload,url:kind==="marketing"\?recipientTargetUrl/);
});
