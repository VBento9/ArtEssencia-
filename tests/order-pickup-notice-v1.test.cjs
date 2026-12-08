const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../order-pickup-notice-v1.js');
const order=Object.freeze({id:'AS-TESTE-0001',client:'Cliente fictício',status:'Pronta',paid:0,internalCost:99});
test('aviso apenas para levantamento pronto, independentemente do pagamento',()=>{
 assert.ok(api.eligible(order));
 assert.ok(api.eligible({...order,paid:50}));
 for(const status of ['Pedido','Confirmada','Em produção','Entregue','Cancelado'])assert.equal(api.eligible({...order,status}),false);
 assert.equal(api.eligible({...order,deliveryMethod:'local_delivery'}),false);
 assert.equal(api.eligible({...order,source:'direct_sale'}),false);
 assert.equal(api.eligible({...order,voidedAt:'2026-12-08'}),false);
});
test('local e horário por combinar; sem custos internos ou alteração da encomenda',()=>{
 const draft=api.prepare(order);
 assert.match(draft.message,/onde e quando/);
 assert.match(draft.subject,/AS-TESTE-0001/);
 assert.doesNotMatch(draft.message,/99|pagamento/i);
 assert.equal(order.status,'Pronta');
});
test('um local e dois horários opcionais, sem confirmação implícita',()=>{
 const draft=api.prepare(order,{place:'Fundão',slots:['10/12 às 15h','11/12 às 17h']});
 assert.match(draft.message,/Local proposto: Fundão/);
 assert.match(draft.message,/10\/12 às 15h ou 11\/12 às 17h/);
 assert.match(draft.message,/confirmar/);
 assert.match(api.prepare(order,{place:'Fundão'}).message,/Quando lhe dá mais jeito/);
 assert.match(api.prepare(order,{slots:['10/12 às 15h']}).message,/Qual seria o local/);
});
test('rejeita entradas inválidas e estados não elegíveis',()=>{
 assert.throws(()=>api.prepare({...order,status:'Entregue'}));
 assert.throws(()=>api.prepare({...order,id:''}));
 assert.throws(()=>api.prepare(order,{slots:['a','b','c']}));
 assert.throws(()=>api.prepare(order,{slots:['a','a']}));
 assert.throws(()=>api.prepare(order,{place:'a\nb'}));
});
test('WhatsApp Android exclusivamente Business; desktop explicitamente web',()=>{
 const link=api.whatsappBusinessLink('912 345 678','Olá & teste',true);
 assert.match(link,/phone=351912345678/);
 assert.match(link,/text=Ol%C3%A1%20%26%20teste/);
 assert.match(link,/package=com.whatsapp.w4b;end$/);
 assert.doesNotMatch(link,/fallback/);
 assert.match(api.whatsappBusinessLink('+351912345678','teste',false),/^https:\/\/web.whatsapp.com\/send\?/);
 assert.throws(()=>api.whatsappBusinessLink('abc','teste',true));
});
