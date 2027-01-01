'use strict';
// Demonstração desligada. As ações que sairiam de Hoje mostram uma ficha de leitura.
const unlocked=true;
const db={clients:[],orders:[],products:[],quotes:[],cash:[],stock:[]};
const sampleCoversV7=[];
const LAST='ensaio';
const $=id=>document.getElementById(id);
function todayISO(){return '2026-12-29'}
const baseDate=Date;class Clock extends baseDate{
 constructor(...args){if(args.length)super(...args);else super('2026-12-29T09:30:00Z')}
 static now(){return baseDate.parse('2026-12-29T09:30:00Z')}
}
window.Date=Clock;
function inspect(title,note,lines=[]){
 const box=$('readOnly');
 $('demoSteps').hidden=true;
 $('readTitle').textContent=title;$('readDesc').textContent=note;
 $('readRows').replaceChildren(...lines.map(text=>{const el=document.createElement('p');el.textContent=text;return el}));
 if(!box.open)box.showModal();
}
function showOrder(id){
 const o=db.orders.find(row=>row.id===id);if(!o)return;
 inspect('Encomenda '+id,o.client+' · '+o.status,[...o.items.map(t=>t.qty+' × '+t.name),
 'Prazo de entrega · '+(o.delivery?o.delivery.split('-').reverse().join('/'):'Por definir'),
 'Total · '+euro(calcOrder(o).total)+'   /   '+dashboardPaymentV1(o,calcOrder(o).total).label]);
 if($('aeOrderBoard')&&!$('aeOrderBoard').hidden)simulateOrder(o);
}
function go(id){
 if(id==='dashboard'){window.scrollTo(0,0);return}
 const name=pages.find(row=>row[0]===id)?.[1]||'Atelier';
 if(id==='products'){document.querySelector('[data-view-products]')?.click();window.scrollTo(0,0);return}
 if(id==='quotes'){document.querySelector('[data-view-quotes]')?.click();window.scrollTo(0,0);return}
 if(id==='clients'){document.querySelector('[data-view-clients]')?.click();window.scrollTo(0,0);return}
 if(id==='orders'){document.querySelector('[data-view-board]')?.click();window.scrollTo(0,0);return}
 if(id==='stock'){document.querySelector('[data-view-supplies]')?.click();window.scrollTo(0,0);return}
 if(id==='production'){document.querySelector('[data-view-workshop]')?.click();window.scrollTo(0,0);return}
 if(id==='cash'||id==='funds'){document.querySelector('[data-view-finance]')?.click();window.scrollTo(0,0);return}
 if(id==='balanceExample')return inspect('Valores por receber','Encomendas do exemplo',receivablesPositionV19223(db.orders,calcOrder).rows.map(r=>r.o.id+' · '+euro(r.due/100)));
 inspect(name,'Na aplicação, este atalho abre o módulo correspondente. A pré-visualização abrange os ecrãs Hoje, Agenda, Quadro, Produção, Stock, Finanças, Produtos e Clientes.');
}
function dashboardGoProduction(id){
 const order=db.orders.find(o=>o.id===id);
 if(!order||!dashboardProductionPendingV1(order,orderAlreadyProducedIds()))return;
 inspect('Produção · '+id,'Apenas esta encomenda · '+order.delivery.split('-').reverse().join('/'),order.items.filter(item=>!productionLineIgnoredV148(item)).map(item=>item.qty+' × '+item.name));
}
function dashboardDailyOpen(id){showOrder(id)}
function toast(t){inspect('ArtEssencia',t)}
function openReceivablesOverviewV19223(){go('balanceExample')}
function openCatalogRequestsV20261204(){inspect('Pedidos do Catálogo','Os pedidos reais estão desligados nesta demonstração.')}
function smartAlertProductsFilterV1811(){go('products')}
function smartAlertArchivedPublicV1811(){go('products')}
function sample(code,client,status,delivery,qty,name,price,paid){
 const cost=price*.4;
 return {id:'DEMO-'+code,client,status,delivery,paid,items:[{name,price,qty,cost,costBreakdownSnapshotV1769:{materials:price*.2,labor:price*.15,fixed:price*.05,total:cost}}]};
}
// Simulação exclusiva desta página autónoma. Apenas os pedidos fictícios deste cenário.
let exampleMode='board';
const undoByOrder=new Map();
function simulateOrder(o){
 const box=$('demoSteps'),advance=$('demoAdvance'),undo=$('demoUndo');
 const states=[['Pedido','Simular confirmação'],['Confirmada','Simular início da produção'],
  ['Em produção','Simular conclusão'],['Pronta','Simular entrega'],['Entregue','']];
 const index=states.findIndex(s=>s[0]===o.status);
 if(exampleMode!=='board'||index<0||o.status==='Entregue'&&!undoByOrder.has(o.id))return;
 const history=undoByOrder.get(o.id)||[];
 const stop=!o.delivery||o.status==='Pronta'&&dashboardPaymentV1(o,calcOrder(o).total).due>0;
 box.hidden=false;
 $('demoStatus').textContent=!o.delivery?'Falta definir o prazo de entrega.':stop?'Há um valor por receber. A simulação não regista pagamentos.':
  index===4?'Entrega simulada. Podes desfazer ou mudar de cenário para repor os exemplos.':'Só neste exemplo. Sem alterações ao stock ou aos pagamentos.';
 advance.hidden=stop||index>=4;
 advance.textContent=states[index][1];undo.hidden=!history.length;
 function update(){
  renderDashboard();showOrder(o.id);
  if(!advance.hidden)advance.focus();else if(!undo.hidden)undo.focus();
 }
 advance.onclick=()=>{
  if(advance.hidden||db.orders.indexOf(o)<0||o.status!==states[index][0])return;
  history.push({status:o.status,deliveredAt:o.deliveredAt});
  undoByOrder.set(o.id,history);
  o.status=states[index+1][0];
  if(o.status==='Entregue')o.deliveredAt=new Date().toISOString();
  update();
 };
 undo.onclick=()=>{
  const past=history.pop();if(!past)return;
  o.status=past.status;
  if(past.deliveredAt)o.deliveredAt=past.deliveredAt;else delete o.deliveredAt;
  if(!history.length)undoByOrder.delete(o.id);
  update();
 };
}
function workshopSample(){
 const rows=[
  sample('061','Marta A.','Em produção','2026-12-29',3,'Vela de lavanda',12,18),
  sample('062','Leonor B.','Confirmada','2026-12-29',2,'Margarida de cera',7,14),
  sample('060','Eva F.','Confirmada','2026-12-28',1,'Vela de lavanda',12,12),
  sample('063','Inês H.','Confirmada','2026-12-30',1,'Anjo em cerâmica',9,0),
  sample('064','Joana C.','Pedido','',1,'Caixa de estrelas',9,0)
 ];
 const wax='Cera de soja',lav='Fragrância de lavanda',orange='Fragrância de laranja',wick='Pavio de algodão',box='Caixa kraft',bag='Saco pequeno';
 const mix=(grams,scent)=>[{item:wax,qty:grams},{item:scent,qty:grams/9},{item:wick,qty:1}];
 db.stock=[[wax,400,'g'],[lav,85,'g'],[orange,45,'g'],[wick,20,'un'],[box,15,'un'],[bag,6,'un']].map(([name,qty,unit])=>({name,qty,unit,min:1}));
 db.productRecipes={LV:mix(90,lav),MG:mix(45,orange)};
 db.products=[['LV','Vela de lavanda'],['MG','Margarida de cera'],['AJ','Anjo em cerâmica'],['CE','Caixa de estrelas']].map(([code,name])=>({code,name,manufactured:true}));
 for(const row of rows)row.items[0].code=db.products.find(p=>p.name===row.items[0].name).code;
 rows[0].deliveryTime='16:00';rows[1].deliveryTime='18:00';
 rows[0].box=box;rows[0].boxes=3;
 rows[0].items[0].fragrance='Lavanda';
 rows[0].technicalSnapshotV1757={version:1,lines:[{index:0,code:'LV',manufactured:true,materialsCaptured:true,materials:db.productRecipes.LV.map(r=>({item:r.item,qtyPerUnit:r.qty,unit:stockByName(r.item).unit}))}]};
 rows[1].items[0].fragranceSelectionV1=[{name:'Laranja'}];
 rows[1].catalogExtrasV1={items:[{name:bag,stock_ref:bag,qty:1,price_cents:0}]};
 rows[1].items.push({...rows[1].items[0],qty:1,fulfillment:'ready'});
 db.orders=rows;
}

function suppliesSample(){
 workshopSample();
 const [lv,mg,prior]=db.orders;
 const next={...mg,id:'DEMO-065',delivery:'2026-12-30',client:'Diana D.',items:[{...mg.items[0]}]};
 delete next.catalogExtrasV1;
 db.orders=[lv,mg,prior,next];
 db.stock[0].min=100;
 db.stock[1].min=50;db.stock[1].target=100;
 db.stock[2].min=15;db.stock[3].min=5;db.stock[4].min=3;
 db.stock.push({name:'Etiqueta kraft',qty:3,unit:'un',min:5,target:12});
 db.purchases=[{id:'COMPRA-01',date:'2026-12-27',item:'Etiqueta kraft',qty:10,baseUnit:'un',status:'ordered',expectedReceiptV1:'2026-12-30'}];
}
function financeSample(){
 db.settings={pricingLaborMode:'salary',pricingSalaryMonthly:1300,
  pricingFixedCosts:[{name:'Espaço',value:125},{name:'Energia',value:45},{name:'Outros serviços',value:30}]};
 const sale=(n,name,day,qty,product,price,paid,materials,labor,fixed,other,status='Entregue')=>{
  const o=sample(n,name,status,day,qty,product,price,paid);
  if(status==='Entregue')o.deliveredAt=day+'T15:00:00Z';
  const total=materials+labor+fixed+other;
  Object.assign(o.items[0],{cost:total,costBreakdownSnapshotV1769:{materials,labor,fixed,other,total}});
  return o;
 };
 const previous=sale('070','Clara C.','2026-11-18',6,'Vela de lavanda',15,90,4,5,1,1);
 previous.items[0].cost=null;delete previous.items[0].costBreakdownSnapshotV1769;
 const sales=[
  sale('071','Atelier A.','2026-12-04',30,'Conjunto de velas',28,840,8,10,2,1),
  sale('072','Estúdio B.','2026-12-10',18,'Ritual de Aromas',24,432,8,7,2,1),
  sale('073','Oficina C.','2026-12-19',16,'Arranjo floral',30,360,10,10,3,1),
  sale('074','Sofia D.','2026-12-23',8,'Vela de lavanda',18,144,6,6,2,0),
  sale('075','Raquel E.','2026-12-29',6,'Anjo em cerâmica',12,24,3,4,1,1,'Pronta'),
  sale('076','Leonor F.','2026-12-31',10,'Vela em lata',16,40,5,5,1,1,'Confirmada')
 ];
 db.orders=[previous,...sales];
 db.cash=[{date:'2026-11-01',value:110,type:'Entrada',fundsDepartmentV1929:'materials'},
  ...db.orders.map(o=>({orderId:o.id,date:o.status==='Entregue'?o.delivery:'2026-12-22',type:'Entrada',source:'order_payment',value:o.paid})),
  {date:'2026-12-06',type:'Despesa',source:'purchase',value:165.5,description:'Cera e pavios'},
  {date:'2026-12-13',type:'Saída',fundsDepartmentV1929:'fixed',value:125,description:'Espaço'},
  {date:'2026-12-18',type:'Despesa',source:'purchase',value:84,description:'Frascos e caixas'},
  {date:'2026-12-23',type:'Saída',source:'gateway_fee',value:6.5,description:'Taxas de pagamento'}
 ].map((c,i)=>({...c,id:'MOV-'+i}));
}
function productSample(){
 // Proporções, preços e quantidades de demonstração. Nenhum registo real é consultado.
 const wax='Cera de soja',scent='Fragrância',wick='Pavio',pack='Caixa kraft',tin='Lata',cord='Cordão';
 db.settings={pricingLaborMode:'salary',pricingSalaryMonthly:1300,pricingProductiveHoursMonthly:130,
  pricingFixedCosts:[{name:'Espaço',value:125},{name:'Energia',value:45},{name:'Outros serviços',value:30}],
  pricingGlobalWastePctV1802:5,pricingElectricityHourlyV1802:0.4,pricingSeasonalLaborPctV1802:15,
  pricingDefaultMarginPct:40,priceRoundStep:0.5};
 db.stock=[[wax,'g',0.012,4200],[scent,'g',0.09,360],[wick,'un',0.12,95],[pack,'un',0.55,35],
  [tin,'un',1.25,12],[cord,'m',null,2]].map(([name,unit,unitCost,qty])=>({name,unit,unitCost,qty,min:1}));
 const picks=[['lv','Lavanda'],['cb','Coco & Baunilha'],['rv','Frutos Vermelhos'],['fg','Figo & Lótus'],['as','Âmbar & Sândalo']];
 const choice=(k,qty)=>({id:picks[k][0],name:picks[k][1],qty});
 const rows=[
  ['Coração de rosas',10,100,15,[[0,5],[1,3]]],
  ['Golfinhos',9,150,18,[[3,3]]],
  ['Pequeno Buda',8.5,75,12,[[4,2],[0,2]]],
  ['Trio de gnomos',16,210,24,[[2,2]]],
  ['Bolas de Natal',14,180,25,[[1,2]]],
  ['Casa de gengibre',6.5,70,12,[]],
  ['Vela em lata',11,110,15,[[0,4],[2,1]]],
  ['Lembrança floral',null,0,10,[]]
 ];
 db.products=[];db.orders=[];db.productionRuns=[];db.productRecipes={};
 rows.forEach(([name,price,weight,laborMinutes,variants],i)=>{
  const code='DEMO-'+(101+i),season=i>=3&&i<=5,group=i===3||i===4;
  const p={name,code,price,laborMinutes,manufactured:true,otherCost:0.1,shopVisible:!season&&i!==7,
   category:group?'Conjuntos':i===6?'Velas em recipiente':'Velas decorativas',
   shopDescription:name+' · Peça artesanal em cera de soja.',shopImageUrl:sampleCoversV7[i]||'',
   availabilityType:season?'edition':'regular',seasonalTagsV1761:season?['Natal']:[],publicPriceMode:i===7?'quote':'fixed'};
  db.products.push(p);
  if(weight){
   const parts=[[wax,weight*9/10],[scent,weight/10],[wick,group?3:1],[pack,1]];
   if(i===6)parts.push([tin,1]);
   if(i===5)parts.push([cord,0.3]);
   db.productRecipes[code]=parts.map(([item,qty])=>({item,qty}));
  }
  if(variants.length){
   const qty=variants.reduce((a,b)=>a+b[1],0);
   db.productionRuns.push({id:'LOTE-'+i,kind:'ready_stock',mode:'already',date:'2026-12-17',orders:[],
    products:[{code,name,qty}],fragranceSelectionV1:variants.map(v=>choice(...v)),fragranceLibraryPolicyV1:'already_accounted'});
  }
 });
 const reserved=sample('210','Atelier A.','Pronta','2026-12-30',2,rows[0][0],rows[0][1],10);
 Object.assign(reserved.items[0],{code:'DEMO-101',fulfillment:'ready',readyStockTracked:true,
  fragranceLibraryPolicyV1:'already_accounted',fragranceSelectionV1:[choice(0,2)]});
 db.orders.push(reserved);
}
function quotesSample(){
 db.orders=[];db.cash=[];
 const catalog=new Map();
 function example(code,client,status,validUntil,eventDate,lines,depositPaid=0,extra={}){
  const created='2026-12-19',id='ORC-'+code,clientId='CLI-'+code;
  const items=lines.map(([ref,name,qty,price])=>{
   const line=sample(code,client,'Confirmada',eventDate,qty,name,price,0).items[0];
   line.costBreakdownSnapshotV1769.other=0;
   line.code=ref;line.type='product';
   catalog.set(ref,{code:ref,name,manufactured:true,price});
   return line;
  });
  const statusHistory=[{status:'Rascunho',date:created+'T12:00:00Z'}];
  if(status!=='Rascunho')statusHistory.push({status:'Enviado',date:'2026-12-20T14:00:00Z'});
  if(!['Rascunho','Enviado'].includes(status))statusHistory.push({status,date:'2026-12-22T13:00:00Z'});
  const paymentHistory=[];
  if(depositPaid){
   const p={id:'P-'+code,amount:depositPaid,date:'2026-12-23T12:00:00Z',method:'MB Way',type:'payment'};
   paymentHistory.push(p);
   db.cash.push({id:'CX-'+code,date:'2026-12-23',type:'Entrada',quoteId:id,paymentId:p.id,source:'quote_payment',value:depositPaid,...(extra.orderId?{orderId:extra.orderId}:{})});
  }
  db.clients.push({id:clientId,name:client,created});
  return {id,client,clientId,items,status,validUntil,eventDate,created,depositPaid,paymentHistory,statusHistory,
   depositPct:50,paymentTerms:'50_50',paymentMethod:'MB Way',balanceDays:3,discountType:'none',discountValue:0,...extra};
 }
 db.quotes=[
  example(401,'Leonor Pinto','Enviado','2026-12-30','2027-01-16',[['VEL-10','Vela em lata',12,10]]),
  example(402,'Duarte Silva','Aceite','2026-12-27','2027-01-09',[['FLO-01','Ramo de flores',8,12],['VEL-02','Coração de rosas',4,6]],20),
  example(403,'Inês Vale','Aceite','2026-12-31','2027-01-07',[['KIT-01','Ritual de Aromas',6,15]],45),
  example(404,'Carlos Luz','Aceite','2026-12-25','2027-01-04',[['VEL-04','Vela em frasco',5,16]],40,{orderId:'DEMO-804'}),
  example(405,'Marta Reis','Enviado','2026-12-28','2027-01-10',[['FLO-02','Margarida em cera',25,4]]),
  example(406,'Tiago Paiva','Rascunho','2027-01-03','2027-02-14',[['VEL-02','Coração de rosas',15,6]],0,{paymentTerms:'custom',depositPct:30}),
  example(407,'Luísa Nunes','Enviado','2027-01-02','2027-01-18',[['RES-01','Base em resina',20,8]],0,{discountType:'percent',discountValue:10}),
  example(408,'André Louro','Aceite','2026-12-29','2027-01-05',[['CER-01','Ceras perfumadas',10,5]],10,{paymentTerms:'100_upfront',depositPct:100,balanceDays:0}),
  example(409,'Lia Melo','Recusado','2026-12-30','2027-01-12',[['VEL-10','Vela em lata',4,10]])
 ];
 const q=db.quotes[3];
 q.statusHistory.push({status:'Convertido',date:'2026-12-24T11:00:00Z'});
 const o={id:q.orderId,client:q.client,clientId:q.clientId,sourceQuoteId:q.id,status:'Confirmada',delivery:q.eventDate,
  items:q.items.map(i=>({...i})),created:'2026-12-24',payment:q.paymentMethod,paid:50,
  paymentHistory:[...q.paymentHistory.map(p=>({...p,source:'quote'})),{id:'P-804',date:'2026-12-27T12:00:00Z',method:'MB Way',amount:10,type:'payment'}]};
 db.orders.push(o);
 db.cash.push({id:'CX-804',paymentId:'P-804',date:'2026-12-27',type:'Entrada',orderId:o.id,source:'order_payment',value:10});
 db.products=[...catalog.values()];
}
function restoreQuotesDemo(){
 if(exampleMode!=='quotes')return;
 scenario('quotes');document.querySelector('[data-view-quotes]')?.click();
}

function clientsSample(){
 db.clients=['Inês Matos','Inês Matos','Beatriz Lima','Diogo Vale','Rita Alves','Tomás Leal','Leonor Reis'].map((name,i)=>({
  name,id:'CLI-0'+(i+1),email:'ficha'+(i+1)+'@example.invalid',created:'2026-10-12'
 }));
 const aromas=['Lavanda','Coco & Baunilha','Figo & Lótus','Frutos Vermelhos','Âmbar & Sândalo','Verbena'];
 function purchase(n,who,status,delivery,product,price,paid,groups){
  const c=db.clients[who-1],qty=groups.reduce((sum,g)=>sum+g[1],0);
  const o=sample(String(n),c.name,status,delivery,qty,product,price,paid);
  o.clientId=c.id;o.email=c.email;
  o.created=new Date(Date.parse(delivery+'T12:00:00Z')-4*86400000).toISOString().slice(0,10);
  if(status==='Entregue')o.deliveredAt=delivery+'T15:00:00Z';
  o.items[0].fragranceSelectionV1=groups.map(([k,count])=>({id:'aroma-'+k,name:aromas[k],qty:count}));
  o.items[0].costBreakdownSnapshotV1769.other=0;
  return o;
 }
 db.orders=[
  purchase(301,1,'Entregue','2026-11-18','Coração de rosas',10,20,[[0,2]]),
  purchase(302,1,'Entregue','2026-12-19','Vela em lata',9,36,[[1,2],[0,1],[2,1]]),
  purchase(303,1,'Pronta','2026-12-29','Ritual de Aromas',12,12,[[3,3]]),
  purchase(304,2,'Confirmada','2026-12-31','Conjunto floral',18,0,[[4,1]]),
  purchase(305,3,'Entregue','2026-12-24','Vela em frasco',14,42,[[4,3]]),
  purchase(306,3,'Entregue','2026-11-12','Pequeno Buda',8.5,17,[[2,2]]),
  purchase(307,3,'Entregue','2026-10-28','Arranjo floral',22,22,[[5,1]]),
  purchase(308,4,'Entregue','2026-12-21','Caixa de estrelas',15,15,[[3,2]]),
  purchase(309,5,'Em produção','2026-12-30','Vela de lavanda',10,40,[[0,4]]),
  purchase(310,5,'Entregue','2026-12-05','Vela em lata',9,27,[[0,3]]),
  purchase(311,5,'Entregue','2026-10-10','Arranjo floral',22,22,[[1,1]]),
  purchase(312,6,'Entregue','2026-12-16','Conjunto de velas',19,38,[[4,1],[5,1]]),
  purchase(313,6,'Cancelado','2026-12-26','Vela em lata',9,0,[[2,5]]),
  purchase(314,7,'Pedido','2026-12-31','Coração de rosas',10,0,[[5,2]]),
  sample('399','Inês Matos','Entregue','2026-12-15',1,'Vela de Natal',12,12)
 ];
 // Uma encomenda histórica com identificação apenas por email.
 delete db.orders[4].clientId;
 const list=new Map();
 for(const o of db.orders)for(const item of o.items){
  if(!list.has(item.name))list.set(item.name,'REF-'+(list.size+1));
  item.code=list.get(item.name);
 }
 db.products=Array.from(list,([name,code])=>({name,code,manufactured:true}));
 db.cash=db.orders.filter(o=>o.paid>0).map(o=>({id:'MOV-'+o.id,date:o.delivery,source:'order_payment',type:'Entrada',orderId:o.id,value:o.paid}));
}
function scenario(mode){
 window.aeClearQuotesV1?.();
 exampleMode=mode;undoByOrder.clear();db.quotes=[];
 const rows=[
  sample('042','Marta A.','Em produção','2026-12-29',3,'Ritual de Aromas',12,18),
  sample('043','Leonor B.','Pronta','2026-12-29',2,'Vela de lavanda',9,18),
  sample('044','Joana C.','Confirmada','2026-12-30',4,'Margarida de cera',5,0),
  sample('045','Diana D.','Em produção','2026-12-31',2,'Vela de coco e baunilha',12,24),
  sample('046','André E.','Confirmada','2027-01-04',3,'Ceras perfumadas',4,0),
  sample('041','Eva F.','Entregue','2026-12-28',2,'Vela de frasco',12,24)
 ];
 rows[1].pickupNoticeV1={state:'agendado',date:'2026-12-29',time:'17:30',place:'Atelier'};
 if(mode==='week'||mode==='late')rows.push(sample('040','Teresa G.','Confirmada','2026-12-28',4,'Flor de cera',6,10));
 if(mode==='week'){
  rows.push(sample('048','Inês H.','Pedido','',2,'Vela de verbena',10,0),
   sample('049','Rita I.','Confirmada','2027-01-06',2,'Caixa de estrelas',9,0));
 }
 if(mode==='board'){
  rows[0].deliveryTime='16:00';
  rows[2].delivery='2026-12-28';
  rows[5].deliveredAt='2026-12-28T15:00:00Z';
  rows.push(sample('047','Clara G.','Pedido','2026-12-30',1,'Vela de verbena',10,10),
   sample('048','Inês H.','Pedido','',2,'Anjo em cerâmica',7,0),
   sample('049','Rita I.','Pronta','2026-12-31',2,'Caixa de estrelas',9,0));
 }
 if(mode==='mix'){
  rows[0].items[0].qty=1;
  rows[0].items.push({...rows[0].items[0],name:'Vela pronta em stock',fulfillment:'ready',qty:2});
  rows.push(sample('047','Exemplo','Pedido','2026-12-29',1,'Vela de teste',20,0));
 }
 if(mode==='volume'){
  for(let i=1;i<=5;i++)rows.push(sample('05'+i,'Cliente de demonstração com nome extenso '+i,'Confirmada','2026-12-31',1,'Vela',8,8));
 }
 db.orders=mode==='empty'?[]:rows;
 db.stock=mode==='empty'?[]:[{name:'Caixas kraft',qty:3,min:10,unit:'un.'},{name:'Lavanda',qty:18,min:30,unit:'ml'}];
 db.products=[];db.productionRuns=[];db.productRecipes={};
 db.purchases=[];
 db.cash=[];db.settings={};
 db.clients=[];
 if(mode==='quotes')quotesSample();
 else if(mode==='clients')clientsSample();
 else if(mode==='products')productSample();
 else if(mode==='finance')financeSample();
 else if(mode==='supplies')suppliesSample();
 else if(mode==='workshop')workshopSample();
 else if(mode!=='empty'){
  // Os restantes exemplos não têm fichas técnicas.
  const list=new Map();
  for(const order of db.orders)for(const item of order.items){
   if(!list.has(item.name))list.set(item.name,'REF-'+(list.size+1));
   item.code=list.get(item.name);
  }
  db.products=Array.from(list,([name,code])=>({name,code,manufactured:true}));
 }
 if(!['quotes','clients'].includes(mode)){
  db.clients=db.orders.filter(o=>o.client).map((o,i)=>{
   o.clientId='EX-'+(i+1);
   return {id:o.clientId,name:o.client};
  });
 }
 const ok=mode!=='offline';
 const read=$('dashboardReadV1');
 read.dataset.confirmed=String(ok);
 read.textContent=(ok?'':'Cópia local · Valores por confirmar. ')+'Última leitura completa neste separador · 29/12, 09:30';
 $('cloudStatus').className='pill cloud-status '+(ok?'ok':'warn');
 $('cloudStatusText').textContent=ok?'Dados fictícios':'Cópia local';
 $('dashboard').querySelector('[data-filter=all]')?.click();
 renderDashboard();
}
function installSample(){
 const planner=document.createElement('button');planner.id='aeTaskDashboardShortcutV19165';planner.className='btn ae-task-shortcut-v19165';planner.type='button';
 planner.textContent='Abrir Planeamento de Tarefas';planner.onclick=()=>go('taskPlanning');
 document.querySelector('.ae-ux-daily-guide').after(planner);
 pages.splice(1,0,['taskPlanning','Planeamento de Tarefas']);
 const home=document.querySelector('#nav [data-page="dashboard"]');home.classList.add('active');
 const n=document.createElement('button');n.type='button';n.dataset.page='taskPlanning';n.className='ae-task-nav-v19165';
 n.innerHTML='<span class="nav-icon">📋</span><span class="nav-label">Planeamento de Tarefas</span><span class="nav-active-dot"></span>';
 n.onclick=()=>go('taskPlanning');home.after(n);
 $('today').textContent='Ter., 29 dez. · 09:30';$('runtimeVersion').textContent='1.9.360 · Ensaio';
 $('pageContext').textContent='VISÃO GERAL';
 $('dashYear').value=2026;$('dashMonth').value=12;
 $('readClose').onclick=()=>$('readOnly').close();
 scenario('quotes');
 document.querySelector('[data-view-quotes]')?.click();
}
window.addEventListener('message',e=>{
 if(e.source!==window.parent||!['quotes','clients','products','finance','supplies','workshop','board','week','day','late','empty','volume','offline','mix'].includes(e.data?.example))return;
 if($('readOnly').open)$('readOnly').close();
 if($('aeBuyDialog')?.open)$('aeBuyDialog').close();
 if($('aeFinanceDialog')?.open)$('aeFinanceDialog').close();
 if($('aeProductDialog')?.open)$('aeProductDialog').close();
 if($('aeClientDialog')?.open)$('aeClientDialog').close();
 window.aeClearClientsV1?.();
 scenario(e.data.example);
 if(e.data.example==='quotes')document.querySelector('[data-view-quotes]')?.click();
 if(e.data.example==='clients')document.querySelector('[data-view-clients]')?.click();
 if(e.data.example==='products'){
  document.querySelector('[data-view-products]')?.click();
  document.querySelector('[data-pg-reset]')?.click();
 }
 if(e.data.example==='finance'){
  document.querySelector('[data-view-finance]')?.click();
  document.querySelector('[data-fn-today]')?.click();
 }
 if(e.data.example==='supplies'){
  document.querySelector('[data-view-supplies]')?.click();
  document.querySelector('[data-sp-range=today]')?.click();
  document.querySelector('[data-sp-reset]')?.click();
 }
 document.querySelector('[data-ws-today]')?.click();
 document.querySelector('[data-ws-panel="jobs"]')?.click();
 if(e.data.example==='workshop')document.querySelector('[data-view-workshop]')?.click();
 if(e.data.example==='week')document.querySelector('[data-view-week]')?.click();
 if(!['quotes','clients','products','finance','supplies','board','workshop','week'].includes(e.data.example))document.querySelector('[data-view-today]')?.click();
 if(e.data.example==='board')document.querySelector('[data-view-board]')?.click();
 const clear=$('aeBoardClear');if(clear&&!clear.disabled)clear.click();
 const panel=$('aeWeek');
 if(panel&&!panel.hidden)panel.querySelector('[data-week-reset]')?.click();
 window.scrollTo(0,0);
});
