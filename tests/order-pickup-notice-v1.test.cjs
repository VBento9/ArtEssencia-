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

const at='2026-12-08T22:00:00.000Z';
test('registo explícito de aviso e agendamento preserva encomenda e histórico',()=>{
 const first=api.record(order,'notice_confirmed',{channel:'WhatsApp Business'},at);
 assert.equal(first.state,'aguardar_resposta');
 const next=api.record({...order,pickupNoticeV1:first},'appointment_confirmed',{place:'Fundão',date:'2026-12-10',time:'15:30'},at);
 assert.equal(next.state,'agendado');
 assert.equal(first.history.length,1);
 assert.equal(next.history.length,2);
 assert.equal(next.place,'Fundão');
 assert.equal(order.status,'Pronta');
 assert.equal(order.paid,0);
 assert.equal(order.pickupNoticeV1,undefined);
 const restored=JSON.parse(JSON.stringify({...order,pickupNoticeV1:next}));
 assert.deepEqual(api.tracking(restored),next);
 assert.equal(api.tracking({...restored,status:'Entregue'}).state,'concluido');
});
test('reagendamento, desmarcação e confirmação idempotente',()=>{
 const opts={place:'Castelejo',date:'2026-12-11',time:'16:00'};
 const first=api.record(order,'appointment_confirmed',opts,at);
 const current={...order,pickupNoticeV1:first};
 assert.deepEqual(api.record(current,'appointment_confirmed',opts,at),first);
 const changed=api.record(current,'appointment_confirmed',{...opts,time:'17:00'},at);
 assert.equal(changed.history.length,2);
 const reset=api.record({...order,pickupNoticeV1:changed},'reset',{},at);
 assert.equal(reset.state,'por_combinar');
 assert.equal(reset.place,'');
 assert.equal(reset.date,'');
 assert.equal(reset.time,'');
 assert.equal(reset.history.length,3);
});
test('não altera encomendas concluídas e rejeita dados impossíveis',()=>{
 for(const bad of [{place:'',date:'2026-12-11',time:'12:00'},{place:'Fundão',date:'2026-02-30',time:'12:00'},{place:'Fundão',date:'2026-12-11',time:'25:00'}])assert.throws(()=>api.record(order,'appointment_confirmed',bad,at));
 assert.throws(()=>api.record({...order,status:'Entregue'},'reset',{},at));
 assert.throws(()=>api.record(order,'notice_confirmed',{channel:'Inválido'},at));
});

test('agenda separa datas, estados e não duplica encomendas nem inclui entregas',()=>{
 const make=(id,date,time)=>({...order,id,pickupNoticeV1:api.record(order,'appointment_confirmed',{place:'Fundão',date,time},at)});
 const late=make('L','2026-12-07','12:00'),today=make('T','2026-12-08','15:00'),early=make('E','2026-12-08','09:00'),future=make('F','2026-12-09','11:00');
 const waiting={...order,id:'W',pickupNoticeV1:api.record(order,'notice_confirmed',{channel:'Email'},at)};
 const rows=Object.freeze([late,today,early,future,waiting,{...order,id:'U'},today,{...today,id:'D',status:'Entregue'},{...today,id:'C',status:'Cancelado'},{...today,id:'X',deliveryMethod:'local_delivery'},{...today,id:'S',source:'direct_sale'}]);
 const before=JSON.stringify(rows);
 const g=api.agenda(rows,'2026-12-08');
 assert.deepEqual(g.overdue.map(x=>x.id),['L']);
 assert.deepEqual(g.today.map(x=>x.id),['E','T']);
 assert.deepEqual(g.upcoming.map(x=>x.id),['F']);
 assert.deepEqual(g.awaiting.map(x=>x.id),['W']);
 assert.deepEqual(g.unplanned.map(x=>x.id),['U']);
 assert.equal(JSON.stringify(rows),before);
});
