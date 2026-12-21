'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const inboxSource=fs.readFileSync('catalog-contact-inbox-v1.js','utf8');
const sw=fs.readFileSync('sw.js','utf8');
const sql=fs.readFileSync('migrations/catalog_contact_requests_v1.sql','utf8');
test('Backoffice inbox script parses and its view is mounted in Orçamentos',()=>{
 new vm.Script(inboxSource,{filename:'catalog-contact-inbox-v1.js'});
 assert.match(html,/id="catalogContactInboxSectionV1"/);
 assert.match(html,/src="\.\/catalog-contact-inbox-v1\.js"/);
 assert.match(sw,/catalog-contact-inbox-v1\.js/);
});
test('Owner identity must be verified before reading or updating requests',()=>{
 assert.match(inboxSource,/cloudClient\.auth\.getUser/);
 assert.match(inboxSource,/\.eq\('user_id',user\.id\)/);
 assert.match(inboxSource,/\.eq\('personalization->>request_kind','catalog_contact'\)/);
 assert.doesNotMatch(inboxSource,/localStorage\.clear\(/);
});
test('Client names and notes are rendered as text not HTML',()=>{
 assert.match(inboxSource,/\.textContent=String\(text\)/);
 assert.doesNotMatch(inboxSource,/innerHTML/);
});
test('Migration limits anonymous to a narrow, non-read RPC',()=>{
 assert.match(sql,/security definer/);
 assert.match(sql,/set search_path = ''/);
 assert.match(sql,/grant execute on function public\.catalog_submit_contact_request_v1\(jsonb\) to anon/);
 assert.doesNotMatch(sql,/grant select.+ to anon/);
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/privacy_consent/);
 assert.match(sql,/pg_catalog\.octet_length\(p_payload::text\)>\(case when v_multi then 64000 else 5000 end\)/);
 assert.match(sql,/already received recently|Já recebemos um pedido/);
});

test('Inbox refreshes on entering Orçamentos without excessive polling',()=>{
 assert.match(inboxSource,/new MutationObserver\(refreshIfVisible\)/);
 assert.match(inboxSource,/attributeFilter:\['class','hidden','style'\]/);
 assert.match(inboxSource,/document\.addEventListener\('visibilitychange',refreshIfVisible\)/);
 assert.match(inboxSource,/Date\.now\(\)-lastRefresh<90000/);
 assert.match(inboxSource,/refreshIfVisible\(\);/);
});

test('Purchase requests are shown under orders and not under quotes',()=>{
 assert.match(inboxSource,/personalization\?\.intent==='order'/);
 assert.match(inboxSource,/renderGroup\(root,count,records\.filter\(r=>!isOrder\(r\)\),false\)/);
 assert.match(inboxSource,/renderGroup\(orderRoot,orderCount,purchases\.filter\(r=>r.status===orderFilter\),true\)/);
 assert.match(inboxSource,/catalogOrderInboxSectionV1/);
 assert.match(inboxSource,/observer\.observe\(orders/);
 assert.match(inboxSource,/Pendente de confirmação/);
 assert.doesNotMatch(inboxSource,/convertQuoteToOrder|saveOrder\(/);
});

test('Confirmation requires explicit review and a canonical Cloud order',()=>{
 assert.match(inboxSource,/consent\.required=true/);
 assert.match(inboxSource,/form\.reportValidity\(\)/);
 assert.match(inboxSource,/user\.id!==r\.user_id/);
 assert.match(inboxSource,/c\.rpc\('artessencia_confirm_catalog_order_v1'/);
 assert.match(inboxSource,/data\?\.order\?\.sourceCatalogRequestId!==r\.request_id/);
 assert.match(inboxSource,/captureOrderTechnicalSnapshotV1757\(data\.order,false\)/);
 assert.match(inboxSource,/if\(!save\(\)\)/);
});

test('legacy events exclude direct catalog contacts and orders have separate histories',()=>{
 assert.ok(html.includes("personalization->>request_kind.is.null,personalization->>request_kind.neq.catalog_contact"));
 assert.ok(html.includes("data.filter(r=>r?.personalization?.request_kind!=='catalog_contact')"));
 assert.match(inboxSource,/orderFilter='new'/);
 assert.match(inboxSource,/\['converted','Confirmadas'\]/);
 assert.match(inboxSource,/\['dismissed','Recusadas \/ arquivadas'\]/);
 assert.match(inboxSource,/\.eq\('status',row.status\)/);
 assert.match(inboxSource,/Recusar encomenda/);
});
test('requested delivery date and new order notice are available',()=>{
 const source=inboxSource.slice(inboxSource.indexOf(' function requestedDate('),inboxSource.indexOf(' function renderRequested('));
 const date=vm.runInNewContext(source+';requestedDate');
 assert.equal(date({personalization:{requested_delivery_date:'2027-01-15'}}),'2027-01-15');
 assert.equal(date({event_date:'2027-02-01'}),'2027-02-01');
 assert.equal(date({personalization:{requested_delivery_date:'2027-02-30'},event_date:'2027-02-28'}),'2027-02-28');
 assert.equal(date({personalization:{requested_delivery_date:'2027-03-01'},event_date:'2027-02-28'}),'2027-03-01');
 assert.equal(date({personalization:{catalogCapacityV1:{estimatedDate:'2027-01-15'}},event_date:null}),'');
 assert.equal(date({event_date:'2027-02-29'}),'');
 assert.equal(date({}),'');
 assert.match(inboxSource,/catalogNewOrderNoticeV1/);
 assert.match(inboxSource,/noticeSeen.add\(row.request_id\)/);
 assert.match(inboxSource,/delivery.value=requestedDate\(r\)/);
});

test('preference is visible separately from a missing, earlier or later estimate',()=>{
 const output=[],warnings=[];
 const render=vm.runInNewContext(inboxSource.slice(inboxSource.indexOf(' function requestedDate('),inboxSource.indexOf(' function promotionOf('))+';renderDeliveryDates',{
  line:(_,title,value)=>output.push([title,value]),element:(_,text)=>text,activeStatus:s=>s==='new'
 });
 const show=(event_date,capacity,status='new')=>{
  output.length=warnings.length=0;
  render({append:text=>warnings.push(text)},{status,event_date,personalization:{catalogCapacityV1:capacity}});
  return output.map(x=>x[1]);
 };
 assert.deepEqual(show(null,{estimatedDate:'2027-01-09'}),['Não registada','09/01/2027']);
 assert.equal(warnings.length,0);
 assert.deepEqual(show('2027-01-08',{estimatedDate:'2027-01-09'}),['08/01/2027','09/01/2027']);
 assert.equal(warnings.length,1);
 assert.deepEqual(show('2027-01-10',{estimatedDate:'2027-01-09'}),['10/01/2027','09/01/2027']);
 assert.equal(warnings.length,0);
 assert.deepEqual(show('2027-01-08',{quote:true}),['08/01/2027','Sob consulta']);
 assert.equal(warnings.length,0);
 assert.deepEqual(show('2027-01-08',{}),['08/01/2027','A confirmar']);
});

test('Android WhatsApp replies explicitly target Business, not personal WhatsApp',()=>{
 const source=inboxSource.slice(inboxSource.indexOf(' function businessReplyLink('),inboxSource.indexOf(' function renderGroup('));
 const reply=vm.runInNewContext(source+';businessReplyLink');
 const r={phone:'912 345 678',customer_name:'João & Ana',request_id:'12345678-0000-4000-8000-000000000000'};
 const android=reply(r,'Mozilla/5.0 (Linux; Android 17)');
 assert.equal(android.phone,'351912345678');
 assert.ok(android.href.startsWith('intent://send?phone=351912345678&text='));
 assert.ok(android.href.endsWith('#Intent;scheme=whatsapp;package=com.whatsapp.w4b;end'));
 assert.ok(!android.href.includes('browser_fallback_url'));
 assert.match(decodeURIComponent(android.href),/João & Ana/);
 assert.equal(reply({...r,phone:'+351 912 345 678'},'Android').phone,'351912345678');
 assert.equal(reply({...r,phone:'123'},'Android'),null);
 const desktop=reply(r,'Mozilla/5.0 (Macintosh)');
 assert.ok(desktop.href.startsWith('https://web.whatsapp.com/send?phone=351912345678&text='));
 assert.match(inboxSource,/Confirma que o WhatsApp Web está ligado à conta Business/);
 assert.match(inboxSource,/Responder por WhatsApp Business/);
 assert.match(inboxSource,/Copiar resposta/);
 assert.doesNotMatch(inboxSource,/https:\/\/wa\.me\//);
});

function quotePresentation(personalization){
 const row={request_id:'fixture-1',event_type:'Personalização',event_date:'2099-12-22',status:'new',
  products:['AE-TEST-002 — Vela'],unidade_qty:2,notes:'Cor bege · Lavanda',personalization};
 const before=JSON.stringify(row);
 const fields={eventRequestsV1276:{},eventRequestsStatusV1276:{},quoteNotes:{},quoteEmail:{}};
 const ctx=vm.createContext({...fields,document:{getElementById:id=>fields[id]},eventRequestsV1276:[row],
  db:{settings:{}},boxCreatorSettings:()=>({}),normText:String,
  quoteClient:{},quoteContact:{},quoteEventDate:{},quoteValidUntil:{},
  clearQuoteForm(){},renderQuoteCart(){},focusQuoteEditor(){},toast(){}});
 const start=html.indexOf('function eventLeadActionsV1283(');
 const end=html.indexOf('function openQuoteOrder(',start);
 assert.ok(start>=0&&end>start);
 vm.runInContext(html.match(/^function escapeHtml\(s\).*$/m)[0]+'\n'+html.slice(start,end),ctx);
 ctx.setEventRequestStatusV1276=()=>{};
 ctx.renderEventRequestsV1276();
 ctx.eventRequestToQuoteV1276(row.request_id);
 assert.equal(JSON.stringify(row),before);
 assert.equal(ctx.quoteEventDate.value,row.event_date);
 assert.equal(ctx.currentEventRequestedQtyV1279,2);
 const card=fields.eventRequestsV1276.innerHTML,notes=fields.quoteNotes.value;
 for(const text of [card,notes]){
  assert.doesNotMatch(text,/\[object Object\]|request_kind|catalog_product|private-marker/);
  assert.match(text,/AE-TEST-002 — Vela/);
  assert.match(text,/Cor bege · Lavanda/);
 }
 return {card,notes};
}

test('Resumo do Catálogo legível no pedido e nas observações, com HTML tratado como texto',()=>{
 for(const kind of ['catalog_product','custom']){
  const {card,notes}=quotePresentation({source:'catalog',request_kind:kind,request_summary:'Vela <azul> & dourada',other:'private-marker'});
  assert.match(card,/Vela &lt;azul&gt; &amp; dourada/);
  assert.doesNotMatch(card,/<azul>/);
  assert.match(notes,/Personalização: Vela <azul> & dourada/);
 }
});

test('Personalização antiga e pedidos sem resumo não expõem dados internos',()=>{
 const legacy=quotePresentation('Gravar iniciais');
 assert.match(legacy.card,/Gravar iniciais/);
 assert.match(legacy.notes,/Personalização: Gravar iniciais/);
 for(const value of [null,' ',{}, {request_kind:'custom',source:'private-marker'}, {request_summary:{value:'private-marker'}}]){
  const {card,notes}=quotePresentation(value);
  assert.doesNotMatch(card,/<b>Personalização:<\/b>/);
  assert.doesNotMatch(notes,/Personalização: /);
 }
});
