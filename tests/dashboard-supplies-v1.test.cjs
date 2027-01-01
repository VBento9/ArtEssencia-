'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

// Usar as regras de Produção e Stock da aplicação, sem carregar a interface.
const html=source('index.html');
const helpers=(
 'dashboardProductionPendingV1 productionReadyOnlyV1 orderAlreadyProducedIds '+
 'productionLineIgnoredV148 productionProductForLineV130 productManufacturedV130 '+
 'orderSnapshotLineV1757 productionRecipeForOrderLineV1757 productionOrderNeedsV12632 '+
 'orderPackagingStockNeedV1757 catalogReplacesBoxV1 stockByName catalogBagNeedsV1 '+
 'productionOtherCommitmentsV20261021 productionActiveCommitmentOrdersV136 '+
 'catalogReservedBagsV1 productionMissingRecipesV1757 productionUnresolvedLinesV148 '+
 'normalizeOrderSearchV1928 materialQueryV1 stockTargetValueV135 stockMatchesLevelV1 '+
 'purchaseStatusV135 purchaseIsTestVoidedV1770 purchaseForecastDayV1 validProductionActualDateV1'
).split(/\s+/).map(name=>{
 const start=html.indexOf('function '+name+'(');
 assert.ok(start>=0,name);
 const first=html.slice(start,html.indexOf('\n',start));
 return first.endsWith('}')?first:html.slice(start,html.indexOf('\n}',start)+2);
}).join('\n');
const today='2026-12-29';
const candle=qty=>({code:'V',name:'Vela',qty});
const ready=qty=>({...candle(qty),fulfillment:'ready'});
const bags=(qty,replaces_box=false)=>({catalogExtrasV1:{items:[{stock_ref:'Saco',qty,replaces_box}]}});
const order=(id,other={})=>({id,status:'Confirmada',delivery:today,items:[candle(2)],...other});
function forecast(orders,extra={},cutoff=today){
 const db={
  orders,productionRuns:[],purchases:[],
  products:[{code:'V',name:'Vela',manufactured:true},{code:'Q',name:'Queimador',manufactured:false}],
  productRecipes:{V:[{item:'Cera',qty:50},{item:'Lavanda',qty:5}]},
  stock:[{name:'Cera',unit:'g',qty:220},{name:'Lavanda',unit:'ml',qty:100},
   {name:'Caixa',unit:'un',qty:8},{name:'Saco',unit:'un',qty:6}],
  ...extra
 };
 const before=structuredClone(db);
 const context=vm.createContext({db,module:{exports:{}}});
 vm.runInContext(helpers+'\n'+source('dashboard-workshop-v1.js'),context);
 context.aeWorkshopTotalsV1=context.module.exports.totals;
 context.module={exports:{}};
 vm.runInContext(source('dashboard-supplies-v1.js'),context);
 const result=context.module.exports.forecast(cutoff,today);
 assert.deepEqual(db,before,'A previsão não modifica as encomendas, as compras ou o stock');
 return structuredClone(result);
}
const item=(result,name='Cera')=>{
 const matches=result.rows.filter(r=>r.name===name);
 assert.equal(matches.length,1,name+' deve surgir uma única vez');
 return matches[0];
};

test('Stock · conta uma única vez os consumos em atraso, de hoje e até ao prazo escolhido',()=>{
 const orders=[order('A',{delivery:'2026-12-27',items:[candle(5)]}),
  order('B',{delivery:'2026-12-28',items:[candle(1)]}),order('C',{status:'Em produção'}),
  order('D',{delivery:'2027-01-01'}),order('E',{delivery:'2027-01-02'})];
 const {stock,need,balance,gap,topUp,buy}=item(forecast(orders));
 assert.deepEqual([stock,need,balance,gap,topUp,buy],[220,400,-180,180,0,180]);
 const next=item(forecast(orders,{},'2027-01-01'));
 assert.deepEqual([next.need,next.gap,next.buy],[500,280,280]);
});

test('Stock · mantém as reservas de sacos posteriores e sem data, sem duplicar nem antecipar as velas',()=>{
 const orders=[order('A',bags(2)),order('B',{delivery:'2026-12-30',...bags(3)}),
  order('C',{delivery:'',...bags(2)}),order('D',{delivery:'2026-12-30',status:'Cancelada',...bags(4)})];
 const result=forecast(orders);
 assert.equal(item(result).need,100);
 const {unit,need,gap}=item(result,'Saco');
 assert.deepEqual([unit,need,gap],['un',7,1]);
 assert.equal(item(forecast(orders,{},'2026-12-30'),'Saco').need,7);
});

test('Stock · separa o fabrico, as peças prontas e as embalagens',()=>{
 const result=forecast([
  order('M',{items:[ready(3),candle(2),{type:'quote_extra',qty:1},{code:'Q',name:'Queimador',qty:1}],
   technicalSnapshotV1757:{lines:[{index:1,code:'V',materialsCaptured:true,materials:[{item:'Cera',qtyPerUnit:41,unit:'g'}]}]}}),
  order('R',{items:[ready(2)],box:'Caixa',boxes:1}),order('P',{items:[ready(5)]}),
  order('S',{items:[ready(1)],box:'Caixa',boxes:2,...bags(1,true)})]);
 assert.deepEqual(['Cera','Caixa','Saco'].map(n=>item(result,n).need),[82,1,1]);
});

test('Stock · exclui vendas diretas, anulações, pedidos por confirmar e produções já concluídas',()=>{
 const orders=['Pedido','Cancelado','Cancelada','Pronta','Entregue'].map(status=>order(status,{status}));
 orders.push(order('A',{voidedAt:today}),order('B',{source:'direct_sale'}),order('C'),order('D'));
 assert.equal(item(forecast(orders,{productionRuns:[{orders:['C']}]})).need,100);
});

test('Stock · só repõe até ao alvo quando o saldo projetado atinge o mínimo',()=>{
 const stock=[{name:'Cera',qty:120,unit:'g',min:20},{name:'Lavanda',qty:21,unit:'ml',min:10,target:60}];
 const result=forecast([order('A')],{stock});
 const wax=item(result),scent=item(result,'Lavanda');
 assert.deepEqual([wax.balance,wax.target,wax.gap,wax.topUp,wax.buy],[20,40,0,20,20]);
 assert.deepEqual([scent.balance,scent.topUp,scent.buy],[11,0,0]);
 stock[0].qty=60;stock[0].target=90;
 const {gap,topUp,buy}=item(forecast([order('A')],{stock}));
 assert.deepEqual([gap,topUp,buy],[40,90,130]);
});

test('Stock · só conta o remanescente na unidade base, sem disponibilizar compras previstas ou duplicar a compra',()=>{
 const rec={item:'Cera',date:'2026-12-22',id:'A',status:'ordered',receiptGroupV1:'A',
  qty:125,baseUnit:'g',purchaseUnit:'kg',purchaseQtyEntered:0.125,expectedReceiptV1:today};
 const purchases=[rec,{...rec,id:'B',status:'received',qty:375,purchaseQtyEntered:0.375},
  {...rec,id:'C',testVoidedV1770:true},{...rec,id:'D',receiptGroupV1:null,qty:10,expectedReceiptV1:''}];
 const {unit,stock,incoming,need,gap,buy,review}=item(forecast([order('A',{items:[candle(6)]})],{purchases}));
 assert.deepEqual([unit,stock,incoming,need,gap,buy,review],['g',220,135,300,80,0,true]);
});

test('Stock · confirma encomendas ao fornecedor em atraso ou posteriores ao prazo, sem as somar ao saldo',()=>{
 for(const expectedReceiptV1 of ['2026-12-28','2027-01-02','2027-02-29']){
  const purchases=[{id:'P',item:'Cera',date:'2026-12-21',qty:10,baseUnit:'g',status:'ordered',expectedReceiptV1}];
  const row=item(forecast([order('A',{items:[candle(5)]})],{purchases}));
  assert.deepEqual([row.balance,row.gap,row.incoming,row.buy,row.review],[-30,30,10,0,true]);
 }
});

test('Stock · bloqueia a previsão se faltar a ficha ou houver uma referência de encomenda repetida',()=>{
 for(const result of [forecast([order('A')],{productRecipes:{}}),forecast([order('B'),order('B')])]){
  assert.ok(result.blocked&&result.issues.length);
 }
});

test('Stock · uma chegada nesta semana pode ser tardia para a primeira falta',()=>{
 const purchases=[{id:'P',item:'Cera',date:'2026-12-27',qty:10,baseUnit:'g',status:'ordered',expectedReceiptV1:'2026-12-30'}];
 const row=item(forecast([order('A',{items:[candle(5)]})],{purchases},'2027-01-04'));
 assert.equal(row.firstGap,today);
 assert.match(row.lines[0].when,/primeira falta/);
});
test('Stock · uma compra com referência duplicada não entra duas vezes na previsão',()=>{
 const purchase={id:'P',item:'Cera',date:today,qty:10,baseUnit:'g',status:'ordered'};
 const row=item(forecast([order('A')],{purchases:[purchase,{...purchase}]}));
 assert.ok(row.review&&row.invalid&&row.incoming===0);
});
test('Stock · validação das unidades dos sacos igual à usada na produção',()=>{
 for(const data of [{unit:'un.',qty:4},{unit:'un',qty:'4'}]){
  const stock=[{name:'Saco',...data}];
  const row=item(forecast([order('A',{items:[ready(1)],...bags(1)})],{stock}),'Saco');
  assert.ok(row.invalid&&row.review&&row.buy===0);
 }
});
test('Stock · com todos os prazos, inclui o fabrico sem data uma vez',()=>{
 const result=forecast([order('A',{delivery:'',...bags(1)})],{},'9999-12-31');
 assert.equal(item(result,'Saco').need,1);assert.equal(item(result).need,100);
});
test('Stock · ficheiros carregados no painel e incluídos na cache',()=>{
 for(const file of ['dashboard-supplies-v1.js','dashboard-supplies-v1.css']){
  assert.ok(html.includes('./'+file+'"')&&source('sw.js').includes('/'+file+'"'));
 }
});

const wax=(qty,extra={})=>({name:'Cera',unit:'g',qty,...extra});
const purchase=(extra={})=>({id:'P',item:'Cera',baseUnit:'g',qty:80,status:'ordered',
 date:'2026-12-24',expectedReceiptV1:today,...extra});
const oneGram={V:[{item:'Cera',qty:1}]};
const single=(id,change={})=>order(id,{items:[candle(1)],...change});

test('Stock · a previsão e a primeira falta respeitam a tolerância da Produção',()=>{
 for(const [qty,gap] of [[1,0],[0.999999999,0],[0.9999999989,1e-9],[0.99999996,4e-8]]){
  const row=item(forecast([single('A')],{stock:[wax(qty)],productRecipes:oneGram}));
  assert.deepEqual([row.gap,row.buy,row.firstGap],[gap,gap,gap?today:'']);
  assert.equal(row.state==='gap',!!gap);
 }
});
test('Stock · a tolerância do dia anterior não antecipa a primeira falta',()=>{
 const row=item(forecast([single('A',{delivery:'2026-12-28'}),single('B')],
  {stock:[wax(0.999999999)],productRecipes:oneGram,purchases:[purchase()]}));
 assert.equal(row.firstGap,today);
 assert.match(row.lines[0].when,/No dia da primeira falta/);
 assert.equal(row.review,true);
});
test('Stock · as pequenas doses acumulam antes de determinar a falta',()=>{
 const productRecipes={V:[{item:'Cera',qty:4e-10}]};
 const row=item(forecast([single('A'),single('B'),single('C')],{productRecipes,stock:[wax(0)]}));
 assert.equal(row.need,4e-10*3);
 assert.deepEqual([row.gap,row.firstGap,row.buy],[1e-9,today,1e-9]);
});
test('Stock · o agregado segue a ordem da Produção mesmo se as entregas estiverem por outra ordem',()=>{
 const orders=[0.1,0.2,0.3].map((n,i)=>single(String(i),{deliveryTime:(12-i)+':00',
  technicalSnapshotV1757:{lines:[{index:0,code:'V',materialsCaptured:true,materials:[{item:'Cera',unit:'g',qtyPerUnit:n}]}]}}));
 const row=item(forecast(orders,{stock:[wax(0.599999999)]}));
 assert.equal(row.need,0.1+0.2+0.3);
 assert.equal(row.gap,1e-9);assert.equal(row.firstGap,today);
});
test('Stock · sem data reserva primeiro em Todos, sem inventar prazo nem duplicar sacos',()=>{
 const stock=[wax(100),{name:'Saco',qty:3,unit:'un'}];
 const orders=[order('A',bags(2)),order('B',{delivery:'',...bags(2)})];
 const ranged=forecast(orders,{stock});
 assert.equal(item(ranged).need,100);
 assert.equal(item(ranged).firstGap,'');
 assert.equal(item(ranged,'Saco').gap,1);
 for(const rows of [orders,[...orders].reverse()]){
  const all=forecast(rows,{stock,purchases:[purchase()]},'9999-12-31');
  const r=item(all);
  assert.deepEqual([r.need,r.firstGap,r.gap,r.incoming,r.review,r.buy],[200,today,100,80,true,0]);
  assert.match(r.lines[0].when,/No dia da primeira falta/);
  assert.equal(item(all,'Saco').need,4);
  assert.equal(item(all,'Saco').gap,1);
 }
 const undated=item(forecast([orders[1]],{stock:[wax(0)]},'9999-12-31'));
 assert.equal(undated.firstGap,'');assert.equal(undated.gap,100);
});
test('Stock · diferencia receções anteriores, no dia e depois do prazo sem antecipar stock',()=>{
 const tomorrow='2026-12-30';
 const purchases=[today,tomorrow,'2026-12-31','2026-12-28',''].map((expectedReceiptV1,i)=>
  purchase({expectedReceiptV1,id:'P'+i,qty:2}));
 const row=item(forecast([order('A',{delivery:tomorrow})],{stock:[wax(30)],purchases},tomorrow));
 assert.deepEqual([row.balance,row.gap,row.incoming,row.buy,row.review],[-70,70,10,0,true]);
 assert.match(row.lines[0].when,/^Chegada prevista/);
 assert.match(row.lines[1].when,/No dia da primeira falta/);
 assert.match(row.lines[2].when,/Após a primeira falta/);
 assert.match(row.lines[3].when,/Em atraso/);
 assert.match(row.lines[4].when,/Sem previsão válida/);
});
test('Stock · espaços na referência não permitem duplicar compras por receber',()=>{
 const row=item(forecast([order('A')],{stock:[wax(0)],purchases:[purchase(),purchase({id:' P '})]}));
 assert.deepEqual([row.incoming,row.invalid,row.review,row.buy],[0,true,true,0]);
 assert.match(row.warnings.join(' '),/referência da compra/);
});
test('Stock · uma fração por receber exige confirmação mesmo abaixo da precisão de apresentação',()=>{
 const row=item(forecast([order('A')],{stock:[wax(10)],purchases:[purchase({qty:4e-10})]}));
 assert.deepEqual([row.incoming,row.gap,row.review,row.buy],[4e-10,90,true,0]);
});

function panel(t,extra={}){
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<p id="dashboardReadV1" data-confirmed="true"></p><div id="tabs"></div><div id="anchor"></div>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document,get=s=>d.querySelector(s);
 t.after(()=>w.close());
 const db={orders:[single('A')],productionRuns:[],purchases:[],stock:[wax(0)],productRecipes:oneGram,
  products:[{name:'Vela',code:'V',manufactured:true}],...extra};
 const before=structuredClone(db);
 t.after(()=>assert.deepEqual(db,before));
 Object.assign(w,{db,escapeHtml:v=>String(v)});
 w.eval(helpers);
 w.eval(source('dashboard-workshop-v1.js'));
 w.eval(source('dashboard-supplies-v1.js'));
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false};
 const view=w.aeMountSuppliesV1(get('#anchor'),get('#tabs'),()=>today);
 view.panel.hidden=false;view.refresh();
 return {w,get,read:()=>w.dispatchEvent(new w.Event('ae-stock-read-change'))};
}
test('Stock · uma leitura ativa ou pendente fecha a lista e exige nova confirmação antes de a usar',t=>{
 const {w,get,read}=panel(t);
 const list=get('[data-sp-list]'),dialog=get('#aeBuyDialog');
 for(const flag of ['aeStockReadPendingV1','stockReadActiveV1']){
  list.click();assert.equal(dialog.open,true);
  get('[data-sp-check]').click();assert.ok(get('[data-sp-check]').checked);
  read();assert.equal(dialog.open,true);assert.ok(get('[data-sp-check]').checked);
  w[flag]=()=>true;read();
  assert.equal(dialog.open,false);assert.equal(list.disabled,true);
  assert.match(get('.sp-warnings').textContent,/Leitura por confirmar/);
  assert.doesNotMatch(get('.sp-rows').textContent,/\d\s*g|Faltam|Disponível/);
  w[flag]=()=>false;read();
  assert.equal(list.disabled,false);list.click();
  assert.equal(get('[data-sp-check]').checked,false);get('[data-sp-close]').click();
 }
 w.stockReadActiveV1=()=>{throw Error('Leitura indisponível')};
 list.click();assert.equal(dialog.open,false);assert.equal(list.disabled,true);
});
test('Stock · uma receção pequena surge na revisão e impede uma compra repetida',t=>{
 const {get}=panel(t,{purchases:[purchase({qty:4e-10})]});
 get('[data-sp-list]').click();
 assert.equal(get('[data-sp-check]'),null);
 assert.match(get('.sp-review').textContent,/menos de 0,000000001\s*g a caminho/);
});
test('Stock · o resíduo de 0,1 + 0,2 não cria saldo livre e uma fração real continua visível',t=>{
 const orders=[single('A')],productRecipes={V:[{item:'Cera',qty:0.3}]};
 const r=item(forecast(orders,{stock:[wax(0.1+0.2)],productRecipes}));
 assert.equal(r.balance,0);
 assert.equal(r.state,'low');
 const {get}=panel(t,{orders,productRecipes,stock:[wax(0.3000000004)]});
 assert.match(get('.sp-left').textContent,/menos de 0,000000001\s*g/);
});
test('Stock · durante a leitura não anunciar zero faltas nem ocultar o material filtrado',t=>{
 const {w,get,read}=panel(t);
 const all=get('[data-sp-filter=all]'),gap=get('[data-sp-filter=gap]');
 assert.equal(all.querySelector('small').textContent,'Material');
 gap.click();
 w.aeStockReadPendingV1=()=>true;read();
 assert.equal(all.getAttribute('aria-pressed'),'true');
 assert.equal(all.querySelector('b').textContent,'1');
 for(const key of ['gap','pending','low']){
  const b=get('[data-sp-filter='+key+']');
  assert.equal(b.disabled,true);
  assert.equal(b.querySelector('b').textContent,'—');
 }
 assert.ok(get('[data-sp-row="Cera"]'));
 w.aeStockReadPendingV1=()=>false;read();
 assert.equal(gap.disabled,false);
 assert.equal(gap.querySelector('b').textContent,'1');
 assert.equal(gap.getAttribute('aria-pressed'),'true');
});
test('Stock · a pesquisa de fornecedor mantém-se quando o filtro de faltas é retomado',t=>{
 const stock=[wax(0,{preferredSupplier:'Armazém'}),{name:'Fita',unit:'cm',qty:5,preferredSupplier:'Armazém'},
  {name:'Pavio',unit:'un',qty:0,preferredSupplier:'Outro'}];
 const {w,get,read}=panel(t,{stock});
 const field=get('#aeSupplySearch');
 field.value='armazem';field.dispatchEvent(new w.Event('input'));
 get('[data-sp-filter=gap]').click();
 const names=()=>[...w.document.querySelectorAll('[data-sp-row]')].map(e=>e.dataset.spRow);
 assert.deepEqual(names(),['Cera']);
 w.stockReadActiveV1=()=>true;read();
 assert.deepEqual(names(),['Cera','Fita']);
 w.stockReadActiveV1=()=>false;read();
 assert.equal(field.value,'armazem');assert.deepEqual(names(),['Cera']);
 get('[data-sp-reset]').click();assert.equal(field.value,'');assert.equal(names().length,3);
});
