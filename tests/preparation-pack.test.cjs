'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),test=require('node:test');
const pack=require('../preparation-pack-v1.js');
const read=name=>fs.readFileSync(path.resolve(__dirname,'..',name),'utf8');
const html=read('index.html');
function extract(start,end) {
 const a=html.indexOf(start),b=html.indexOf(end,a+1);
 assert.ok(a>=0&&b>a,start);return html.slice(a,b);
}
const actual=extract('function productionLineIgnoredV148(','function productionUnresolvedLinesV148(')
 +extract('function orderSnapshotLineV1757(','function productionMissingRecipesV1757(')
 +extract('function catalogReplacesBoxV1(','function saleProductFilterOptionsV1754(')
 +extract('function catalogBagChoiceTextV1(','function orderMessage(')
 +extract('function productionDayOrdersV12653(','function productionDeliveryLabelV12653(')
 +extract('function directOrderLineInstructionsV19158(','function catalogOrderExtrasHtmlV1(')
 +extract('function productManufacturedV130(','function castingPiece(')
 +extract('function isCandleProductV1853(','function candleCareTextV1853(')
 +extract('function inferredProductionTypeV130LegacyV1863(','function technicalProductionTypeV1863(');
function fixture(){
 const order={id:'ENS-0001',delivery:'2090-11-30',deliveryTime:'16:00',client:'CLIENTE EM PRIVADO',
  phone:'CONTACTO EM PRIVADO',address:'MORADA EM PRIVADO',notes:'NOTA EM PRIVADO',paid:7.81,status:'Confirmada',
  box:'Caixa de envio',boxes:1,items:[
   {code:'A',name:'Vela de ensaio',qty:3,fragranceSelectionV1:[{name:'Lavanda',qty:2},{name:'Mirtilo',qty:1}]},
   {code:'B',name:'Peça de teste',qty:1,fragrance:'Aroma não destinado ao pavio'},
   {type:'quote_discount',name:'Não contar desconto',qty:1},
   {type:'quote_adjustment',name:'Não contar ajuste',qty:1},
   {type:'quote_extra',name:'Postal adicional',qty:1}],
  technicalSnapshotV1757:{lines:[{index:0,code:'A',materialsCaptured:true,manufactured:true,materials:[
   {item:'Caixa original',unit:'un',qtyPerUnit:1},{item:'Cera',unit:'g',qtyPerUnit:21},{item:'Fita',unit:'cm',qtyPerUnit:12.5}]}]},
  catalogExtrasV1:{standard:{name:'Apresentação do atelier'},bag_choice:{mode:'individual',style:'Kraft'},
   items:[{name:'Saco pequeno',bag_size:'S',qty:3,stock_ref:'Kraft S',cost_cents:189},
    {name:'Saco médio',bag_size:'M',qty:1,stock_ref:'Kraft M',cost_cents:639},
    {name:'Cartão',qty:2,stock_ref:''}]}};
 const db={orders:[order],products:[{code:'A',category:'Velas em molde'},{code:'B',category:'Acessórios',manufactured:false}],
  productRecipes:{A:[{item:'Caixa nova',qty:1}]},stock:[{name:'Caixa nova',unit:'un'}]};
 const funcs={db,stockByName:name=>db.stock.find(r=>r.name===name),dynamicPersonalizationLabelsV12658:()=>[]};
 vm.runInNewContext(actual,funcs);
 const api={done:new Set(),ignored:funcs.productionLineIgnoredV148,product:funcs.productionProductForLineV130,
  snapshot:funcs.orderSnapshotLineV1757,manufactured:funcs.productManufacturedV130,
  recipe:funcs.productionRecipeForOrderLineV1757,unit:item=>funcs.stockByName(item)?.unit,
  instructions:funcs.directOrderLineInstructionsV19158,replaces:funcs.catalogReplacesBoxV1,boxes:funcs.productionOrderBoxesV12653,
  themes:b=>funcs.productionOrderPersonalizationV12653({items:[],thematicBoxes:[b]}),candle:funcs.isCandleProductV1853};
 return {db,order,api};
}
test('Separar produtos a fabricar, acessórios, linhas financeiras e extras. Não gravar alterações',()=>{
 const {db,order,api}=fixture(),before=JSON.stringify(db);
 const rows=pack.prepare([order],api);
 assert.deepEqual(pack.totals(rows),{orders:1,make:3,pick:1,pack:0,labels:4,wicks:3});
 assert.deepEqual(rows[0].packs.map(p=>[p.name,p.qty]),[['Postal adicional',1],['Caixa de envio',1],['Saco pequeno',3],['Saco médio',1],['Cartão',2]]);
 assert.deepEqual(rows[0].materials.map(p=>[p.name,p.qty]),[['Caixa original',3],['Fita',37.5]]);
 assert.equal(rows[0].warnings.length,0);
 assert.equal(JSON.stringify(db),before);
 assert.doesNotMatch(JSON.stringify(rows),/CLIENTE EM PRIVADO|MORADA EM PRIVADO|CONTACTO EM PRIVADO|cost_cents|Não contar/);
});
test('Encomendas inválidas, entregues, anuladas, vendas diretas e pedidos por confirmar ficam de fora',()=>{
 const {order,api}=fixture();
 for(const patch of [{status:'Pedido'},{status:'Cancelado'},{status:'Entregue'},{voidedAt:'data'},{deliveredAt:'data'},
  {source:'direct_sale'},{promoReconciliationPending:{newOrder:true}}])
   assert.deepEqual(pack.prepare([{...order,...patch}],api),[]);
 for(const status of ['Confirmada','Em produção','Produção','Pronta'])assert.ok(pack.active({...order,status}));
 api.done.add(order.id);
 assert.deepEqual(pack.totals(pack.prepare([order],api)),{orders:1,make:0,pick:0,pack:4,labels:4,wicks:3});
});
test('Substituição e referência idêntica eliminam a caixa global e preservam a ficha congelada',()=>{
 const {order,api}=fixture();
 for(const item of [{replaces_box:true,stock_ref:'Kraft'},{stock_ref:order.box}]){
  order.catalogExtrasV1={items:[{...item,name:'Saco conjunto',bag_size:'G',qty:1}],bag_choice:{mode:'joint',style:'Kraft'}};
  const r=pack.prepareOrder(order,api);
  assert.equal(r.packs.some(p=>p.name===order.box),false);
  assert.equal(r.packs.filter(p=>p.kind==='Saco conjunto').length,1);
  assert.match(r.packs.at(-1).detail,/Kraft · Tamanho G/);
  assert.equal(r.materials[0].name,'Caixa original');
 }
});
test('Avaliação de saco não conta como saco reservado. Conjuntos e ofertas conservam a origem',()=>{
 const {order,api}=fixture();
 order.thematicBoxes=[{name:'Uma caixa',personalization:{ribbon:true,label:true}}];
 order.promoCustomBenefit={label:'Oferta artesanal',status:'prepared'};
 order.catalogExtrasV1={items:[],bag_choice:{mode:'review'}};
 const row=pack.prepareOrder(order,api);
 assert.match(row.warnings[0],/Sem saco cobrado ou reservado/);
 assert.equal(row.packs.filter(x=>x.kind.includes('Saco')).length,0);
 assert.match(row.packs.find(x=>x.kind==='Conjunto').detail,/Fita.*Etiqueta/);
 assert.equal(row.packs.find(x=>x.kind==='Oferta').detail,'Preparada');
});
test('Uma única etiqueta de pavio por vela e distribuição por fragrância sem inferir opções em falta',()=>{
 const {order,api}=fixture();
 const rows=pack.prepare([order],api);
 const labels=Array.from(pack.pages(rows,'wicks')).flat();
 assert.deepEqual(labels.map(x=>x.name),['Lavanda','Lavanda','Mirtilo']);
 assert.doesNotMatch(JSON.stringify(labels),/PRIVADO|cost|paid|Aroma não destinado/);
 const line=order.items[0];
 line.fragranceSelectionV1[1].qty=2;
 assert.deepEqual(pack.prepareOrder(order,api).wicks,[]);
 assert.match(pack.prepareOrder(order,api).warnings[0],/fragrâncias/);
 delete line.fragranceSelectionV1;
 line.directSaleOptionsV19158={fragrance:'Rosa',colors:['Branco']};
 assert.deepEqual(pack.prepareOrder(order,api).wicks,[{name:'Rosa',qty:3}]);
 line.directSaleOptionsV19158.fragrance='por definir';
 assert.deepEqual(pack.prepareOrder(order,api).wicks,[]);
});
test('Separar folhas após 24, sem completar com sobras ou perder a numeração de cada encomenda',()=>{
 const {order,api}=fixture();
 order.items=[{code:'A',name:'Ensaio',qty:24,fragrance:'Rosa'}];
 const other={...order,id:'ENS-002',items:[{...order.items[0],qty:1}]};
 const sheets=[...pack.pages(pack.prepare([order,other],api),'labels')];
 assert.deepEqual(sheets.map(s=>s.length),[24,1]);
 assert.equal(sheets[0][23].number,24);assert.equal(sheets[1][0].number,1);assert.equal(sheets[1][0].id,'ENS-002');
});
function canvas(){
 const rects=[],texts=[],holes=[];
 return {rects,texts,holes,ctx:{fillRect(){},strokeRect(...r){rects.push(r)},arc(...a){holes.push(a)},lineTo(){},moveTo(){},stroke(){},beginPath(){},
 measureText(t){return {width:t.length*9}},fillText(t){texts.push(t)}}};
}
test('A4, dimensões em milímetros, furo de 3 mm e impressão sem contactos ou notas',()=>{
 const {order,api}=fixture();order.items=[{code:'A',name:'Vela',qty:24,fragrance:'Baunilha da Polinésia Francesa'}];
 for(const [w,h] of [[50,20],[52,21]])for(const kind of ['labels','wicks']){
  const {ctx,rects,texts,holes}=canvas();
  pack.labelPage(ctx,[...pack.pages(pack.prepare([order],api),kind)][0],kind,String(w),1);
  assert.equal(rects.length,24);
  for(const [left,top,width,height] of rects){
   assert.ok(left>0&&top>70&&left+width<1240&&top+height<1580);
   assert.ok(Math.abs(width*210/1240-w)<.001);assert.ok(Math.abs(height*297/1754-h)<.001);
  }
  assert.doesNotMatch(texts.join(' '),/PRIVADO|Custo/);
  if(kind==='wicks'){
   assert.equal(holes.length,24);assert.ok(Math.abs(holes[0][2]*2*210/1240-3)<.001);
   assert.match(texts.join(' '),/RETIRAR ANTES DE ACENDER/);
   assert.doesNotMatch(texts.join(' '),/ENS-0001/);
  }else assert.equal(holes.length,0);
 }
});
test('Uma sessão alterada durante a geração impede a saída do PDF',async t=>{
 const {order,api}=fixture();let checks=0;
 global.createCatalogPrintCanvas=()=>({getContext:()=>canvas().ctx,toBlob:f=>f(new Blob(['x']))});
 global.jpegBlobsToPDF=async()=>new Blob(['y']);
 t.after(()=>{delete global.createCatalogPrintCanvas;delete global.jpegBlobsToPDF});
 await assert.rejects(pack.labelsPdf(pack.prepare([order],api),'wicks','50',()=>{if(++checks>1)throw Error('sessão')}),
  /sessão/);
});
test('O conversor PDF da aplicação preserva o tamanho real em A4 em uma ou várias páginas',async()=>{
 const api={Blob,TextEncoder,Uint8Array};
 vm.runInNewContext(extract('async function jpegBlobsToPDF(','function quoteFileName('),api);
 for(const size of [1,2]){
  const pdf=await api.jpegBlobsToPDF(Array.from({length:size},()=>new Blob([new Uint8Array([255,216,255,217])])),2480,3508);
  const bytes=await pdf.text();
  assert.equal(pdf.type,'application/pdf');
  const boxes=[...bytes.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)];
  assert.equal(boxes.length,size);
  for(const [,pw,ph] of boxes){
   const {ctx,rects}=canvas();
   for(const [w,h] of [[50,20],[52,21]]){
    pack.labelPage(ctx,[{name:'Rosa',id:'A'}],'wicks',String(w),1);
    const [,,width,height]=rects.at(-1);
    assert.ok(Math.abs((width*2/2480)*Number(pw)*25.4/72-w)<0.001);
    assert.ok(Math.abs((height*2/3508)*Number(ph)*25.4/72-h)<0.001);
   }
  }
 }
});
