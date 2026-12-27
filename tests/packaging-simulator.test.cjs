'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {simulate}=require('../packaging-simulator-v1.js');

// Mesmas entradas fictícias e resultados de catalog-bag-planner-isolated.sql.
// O planeador é puro. Não há rede, encomendas nem ligações ao Supabase.
function fixture() {
  const box=(id,refs,w,d,h,g)=>({id,name:'Caixa '+id,refs,w,d,h,g});
  const bag_boxes=[box('a',['REN','REN2'],100,100,100,240),box('b',['ANJ'],60,60,80,120),box('c',['RET'],120,45,95,220)];
  const variant=(size,w,d,h,g,price_cents)=>({id:size,name:'Kraft '+size,stock_ref:'Interno '+size,active:true,
    max_qty:10,price_cents,cost_cents:25,bag:{style:'Kraft',size,w,d,h,g,boxes:['a','b','c']}});
  const options=[variant('XL',310,300,150,1800,200),variant('M',100,125,110,310,100),
    variant('S',70,70,90,160,50),variant('L',220,120,110,900,150)];
  const stock=options.map(o=>({name:o.stock_ref,unit:'un',qty:20,unitCost:.25}));
  return {config:{options,bag_boxes},stock,reserved:{},boxReserved:{}};
}
const line=(product_ref,quantity=1)=>({product_ref,quantity});
const one=[line('REN')], two=[line('REN',2)], mixed=[line('ANJ'),line('REN')];
const single={joint:{M:1}},pair={joint:{L:1},individual:{M:2}};
function summary(r) {
  assert.doesNotMatch(JSON.stringify(r.plans),/cost_cents|stock_ref|max_qty|Interno|weights|product_ref/);
  return Object.fromEntries(r.plans.map(p=>[p.mode,Object.fromEntries(p.items.map(i=>[i.size,i.qty]))]));
}
const bulk=c=>{for(const n of [1,2]) c.config.options[n].max_qty=c.stock[n].qty=99;};
for(const [title,lines,expected,change] of [
  ['Uma unidade',one,single],
  ['Base rodada',[line('RET')],single],
  ['Duas unidades',two,pair],
  ['Mesma caixa',[...one,line('REN2')],pair],
  ['Referência repetida',[...one,...one],pair],
  ['Caixas diferentes',mixed,{joint:{L:1},individual:{M:1,S:1}}],
  ['Várias filas',[line('REN',4)],{joint:{XL:1},individual:{M:4}}],
  ['Peso total excedido',[line('REN',9)],{individual:{M:9}}],
  ['Peso unitário excedido',one,{joint:{L:1}},c=>c.config.options[1].bag.g=239],
  ['Altura excedida',one,{},c=>c.config.bag_boxes[0].h=151],
  ['Volume suficiente e base incompatível',one,{},c=>c.config.bag_boxes[0].w=311],
  ['Compatibilidade retirada',one,{joint:{L:1}},c=>c.config.options[1].bag.boxes=['b']],
  ['Caixa em falta',[...one,line('X')],{}],
  ['Caixa ambígua',one,{},c=>c.config.bag_boxes[1].refs.push('REN')],
  ['Quantidade fracionária',[line('REN',1.5)],{}],
  ['99 unidades',[line('ANJ',49),line('REN',50)],{individual:{S:49,M:50}},bulk],
  ['100 unidades',[line('ANJ',50),line('REN',50)],{},bulk],
  ['Máximo da variante',two,{joint:{L:1}},c=>c.config.options[1].max_qty=1],
  ['Rutura de M sem promoção a L',one,{},c=>c.stock[1].qty=0],
  ['Rutura de L sem promoção a XL',two,{individual:{M:2}},c=>c.stock[3].qty=0],
  ['Stock insuficiente para dois individuais',two,{joint:{L:1}},c=>c.stock[1].qty=1],
  ['Unidade inválida',one,{},c=>c.stock[1].unit='g'],
  ['Referência de stock duplicada',one,{},c=>c.stock.push({...c.stock[1]})],
  ['Stock partilhado',mixed,{joint:{L:1}},c=>{c.config.options[2].stock_ref='Interno M'; c.stock[1].qty=1;}]
]) test(title,()=>{
  const c=fixture();
  if(change) change(c);
  const old=structuredClone(c);
  assert.deepEqual(summary(simulate(c,lines)),expected);
  assert.deepEqual(c,old);
});

// Mesmo perfil de caixa e pesos por produto de catalog-bag-profiles-isolated.sql.
for(const [title,refs,expected] of [
  ['Peso específico',['P'],{joint:{M:1}}],
  ['Peso normal',['N'],{joint:{S:1}}],
  ['Limite exato de 550 g',['P','L'],{joint:{M:1},individual:{M:1,S:1}}],
  ['Peso normal supera o limite',['P','N'],{joint:{L:1},individual:{M:1,S:1}}],
  ['Referência repetida com peso próprio',['P','L','L'],{joint:{L:1},individual:{M:1,S:2}}],
  ['Quantidade agregada com peso próprio',['P',['L',2]],{joint:{L:1},individual:{M:1,S:2}}],
  ['Sem opção conjunta',['P','P'],{individual:{M:2}}],
  ['Produto desconhecido',['P','X'],{}]
]) test(title,()=>{
  const c=fixture();
  c.config.bag_boxes=[{id:'a',name:'Tripla',w:90,d:90,h:90,g:120,refs:['L','N','P'],weights:{L:100,P:450}}];
  c.config.options.shift();
  for(const [index,w,g] of [[0,200,550],[1,100,150],[2,300,700]])
    Object.assign(c.config.options[index].bag,{w,d:100,h:120,g,boxes:['a']});
  const lines=refs.map(x=>Array.isArray(x)?line(...x):line(x));
  assert.deepEqual(summary(simulate(c,lines)),expected);
});

for(const [pass,w,d,wa,da,qa,wb,db,qb] of [
  [0,7,8,3,2,2,1,2,4],[1,7,10,4,3,3,3,3,3],[2,9,6,5,2,4,5,2,1],[3,5,9,1,4,2,2,3,6]
]) test('Disposição sem sobreposição, passagem '+pass,()=>{
  const c=fixture();
  c.config.options=[c.config.options[0]];
  Object.assign(c.config.options[0].bag,{w,d,g:10000});
  Object.assign(c.config.bag_boxes[0],{w:wa,d:da});
  Object.assign(c.config.bag_boxes[1],{w:wb,d:db});
  const r=simulate(c,[line('ANJ',qb),line('REN',qa)]).checks[0];
  const diagram=r.drawings[0].diagram;
  assert.equal(diagram.pass,pass);
  assert.equal(diagram.pieces.length,qa+qb);
  const used=new Set();
  for(const b of diagram.pieces) {
    assert.ok(b.x>=0 && b.y>=0 && b.x+b.w<=w && b.y+b.d<=d);
    for(let i=b.x;i<b.x+b.w;i++) for(let j=b.y;j<b.y+b.d;j++) {
      const key=i+','+j;
      assert.ok(!used.has(key)); used.add(key);
    }
  }
});

test('As reservas reduzem a quantidade livre sem promover outro tamanho',()=>{
  const c=fixture(); c.reserved['Interno M']=20;
  const r=simulate(c,one);
  assert.deepEqual(r.plans,[]);
  assert.equal(r.checks[0].items[0].size,'M');
  assert.equal(r.checks[0].items[0].stock.free,0);
});
test('Ensaio com inativos não muda a configuração',()=>{
  const c=fixture(); c.config.options[1].active=false;
  assert.deepEqual(summary(simulate(c,one)),{joint:{L:1}});
  assert.deepEqual(summary(simulate(c,one,{includeInactive:true})),single);
  assert.equal(c.config.options[1].active,false);
});
test('Saco sem artigo de stock mantém a indicação física e fica indisponível',()=>{
  const c=fixture(); c.config.options[1].stock_ref='';
  const r=simulate(c,one);
  assert.deepEqual(r.plans,[]);
  assert.equal(r.checks[0].items[0].size,'M');
  assert.match(r.checks[0].issues[0],/ligação ao stock/);
});
test('Volume igual escolhe o preço inferior e, em empate, a ordem de configuração',()=>{
  const c=fixture(); const [xl,m]=c.config.options;
  Object.assign(xl.bag,{w:m.bag.w,d:m.bag.d,h:m.bag.h});
  assert.deepEqual(summary(simulate(c,one)),single);
  xl.price_cents=m.price_cents;
  assert.deepEqual(summary(simulate(c,one)),{joint:{XL:1}});
});
test('Agrupa por modelo e avalia o stock separadamente',()=>{
  const c=fixture(); c.config.options[0].bag.style='Janela';
  assert.deepEqual(simulate(c,one).plans.map(x=>[x.style,x.items[0].size]),[['Janela','XL'],['Kraft','M']]);
});
test('Respeita 50 linhas, a referência exata e o tipo de quantidade',()=>{
  const c=fixture();
  for(const items of [[],Array(51).fill(one[0]),[line('ren')],[line('REN','1')],[line('REN',0)]])
    assert.deepEqual(simulate(c,items).plans,[]);
});
function priced() {
  const c=fixture();
  c.config.bag_boxes[0].stock_ref='Caixa de ensaio';
  c.stock.push({name:'Caixa de ensaio',unit:'unidades',qty:3,unitCost:.325},{name:'Cera',unit:'g',qty:10,unitCost:.1});
  c.boxReserved['Caixa de ensaio']=2;
  c.products=[{code:'REN',price:8}];
  c.recipes={REN:[{item:'Cera',qty:2},{item:'Caixa de ensaio',qty:1}]};
  c.productCost=()=>3;
  return c;
}
test('Caixa incluída uma vez, stock líquido, custos e margens',()=>{
  const r=simulate(priced(),two);
  assert.equal(r.boxes[0].stock.free,1);
  assert.equal(r.boxes[0].qty,2);
  assert.deepEqual(r.base,{cost:600,revenue:1600,boxCost:65,extraCost:0});
  assert.equal(r.checks[0].bagMargin,125);
  assert.equal(r.checks[0].margin,1125);
  assert.equal(r.checks[1].margin,1150);
});
test('Caixa em falta na ficha acresce só ao custo',()=>{
  const c=priced(); c.recipes.REN.pop();
  const r=simulate(c,two);
  assert.deepEqual(r.base,{cost:665,revenue:1600,boxCost:65,extraCost:65});
  assert.equal(r.checks[0].margin,1060);
});
test('Recupera caixa da ficha sem ligação explícita',()=>{
  const c=priced(); delete c.config.bag_boxes[0].stock_ref;
  assert.equal(simulate(c,two).base.extraCost,0);
});
test('Dados incompletos não se convertem em custos nulos',()=>{
  const c=priced(); delete c.stock[4].unitCost;
  assert.equal(simulate(c,two).checks[0].margin,null);
  const d=priced(); d.products[0].publicPriceMode='quote';
  assert.equal(simulate(d,two).checks[0].margin,null);
  const e=priced(); delete e.config.options[3].cost_cents;
  assert.equal(simulate(e,two).checks[0].bagMargin,null);
  const f=priced(); f.recipes.REN.push({item:'Caixa diferente',qty:1});
  assert.equal(simulate(f,two).base.cost,null);
});
