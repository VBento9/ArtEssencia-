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

// Montar o payload com a lógica da função e entregá-lo ao service worker sem rede.
function payloadFor(personalization){
 const block=event.slice(event.indexOf('const qty=Number(r.unidade_qty)'),event.indexOf('let sent=0,failed=0;'));
 const requestId='19191919-1000-4000-8000-000000000001';
 const r={personalization,customer_name:'Cliente de ensaio',event_type:'Ensaio',event_date:'2027-02-11',unidade_qty:2};
 return JSON.parse(vm.runInNewContext(block+'\npayload',{r,requestId}));
}
function simulatedWorker(){
 const handlers={},posted=[],shown=[],opened=[];
 const client={postMessage:m=>posted.push(m),focus:async()=>{},navigate:async url=>opened.push(url)};
 const self={location:{origin:'https://art-essencia.vercel.app'},addEventListener:(name,h)=>{handlers[name]=h},
  registration:{showNotification:(title,options)=>shown.push({title,...options})},clients:{matchAll:async()=>[client]}};
 const source=fs.readFileSync('sw.js','utf8');
 const core=vm.runInNewContext(source+'\nCORE',{self,URL});
 return {posted,shown,opened,core,dispatch:async(name,fields)=>{
  let completed;handlers[name]({...fields,waitUntil:p=>{completed=p}});await completed;
 }};
}
for(const [kind,intent,fields,expected] of [
 ['catalog_contact','order',{},'Nova encomenda do Catálogo'],
 ['catalog_contact','order',{catalogPromotion:{state:'reserved'},requested_order:{version:2,items:[{price_mode:'quote'}]}},'Nova encomenda do Catálogo'],
 ['catalog_contact','information',{},'Novo contacto do Catálogo Digital'],
 ['catalog_contact','favorites',{},'Novo contacto do Catálogo Digital'],
 ['catalog_contact','general',{},'Novo contacto do Catálogo Digital'],
 ['catalog_contact',null,{},'Novo contacto do Catálogo Digital'],
 [undefined,undefined,{},'Novo pedido de orçamento']
]){
 test('Título e destino da notificação · '+(intent||kind||'orçamento')+(fields.catalogPromotion?' com promoção':''),async()=>{
  const payload=payloadFor({source:'catalog',request_kind:kind,intent,...fields});
  assert.equal(payload.title,expected);
  assert.equal(payload.type,'event_request');
  assert.equal(payload.body,'Cliente de ensaio · Ensaio · 2 un. · 2027-02-11');
  assert.equal(payload.url,'https://art-essencia.vercel.app/?pushEventRequest='+payload.request_id);
  const w=simulatedWorker();
  await w.dispatch('push',{data:{json:()=>payload}});
  assert.equal(w.shown.length,1);
  const n=w.shown[0];
  assert.equal(n.title,expected);assert.equal(n.body,payload.body);
  assert.equal(n.icon,'/icon-192.png');assert.equal(n.badge,'/notification-badge-96.png');
  assert.ok(w.core.includes(n.badge));assert.ok(w.core.includes(n.icon));
  assert.equal(w.posted.length,1);assert.equal(w.posted[0].id,payload.request_id);
  assert.equal(w.posted[0].type,'ArtEssencia_PUSH_EVENT_REQUEST');
  await w.dispatch('notificationclick',{notification:{data:n.data,close(){}}});
  assert.deepEqual(w.opened,[payload.url]);
 });
}
test('Símbolo monocromático separado do ícone dourado da aplicação',()=>{
 const png=fs.readFileSync('notification-badge-96.png');
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(png.readUInt32BE(16),96);assert.equal(png.readUInt32BE(20),96);
 assert.equal(png[25],6);
 assert.ok(!fs.readFileSync('manifest.webmanifest','utf8').includes('notification-badge'));
});
