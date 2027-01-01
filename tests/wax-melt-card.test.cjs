const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const html=source('index.html');
const pdfCode=html.slice(html.indexOf('async function jpegBlobsToPDF('),html.indexOf('function quoteFileName('));
const sample=(qty=1)=>({box:'Caixa de ensaio',qty:1,waxMeltDosesV1:[{id:'a',name:'Coco',qty}]});
const order=(...boxes)=>({id:'ENSAIO-01',thematicBoxes:boxes});
function fixture(){
 const pages=[],env={Blob,TextEncoder,images:0};
 env.window=env;
 env.Image=class{
  async decode(){assert.equal(this.src,'brand-artessencia-transparente.svg')}
 };
 env.document={createElement(type){
  assert.equal(type,'canvas');
  const strings=[];pages.push(strings);
  const ctx={drawImage(){},fillRect(){},measureText:t=>({width:t.length*18}),fillText:t=>strings.push(t)};
  return {getContext:()=>ctx,toBlob(cb){env.images++;cb(new Blob(['imagem fictícia']))}};
 }};
 vm.runInNewContext(pdfCode+'\n'+source('wax-melt-card-v1.js'),env);
 return {env,pages,render:env.WaxMeltCard.render};
}
test('A6 · duas faces com a mesma referência e separação da mesma fragrância por caixa',async()=>{
 const {render,pages}=fixture();
 const input=order(sample(),sample(3)),before=JSON.stringify(input);
 const {pages:canvases,pdf}=await render(input);
 assert.equal(JSON.stringify(input),before);
 assert.equal(canvases.length,2);
 for(const canvas of canvases)assert.deepEqual([canvas.width,canvas.height],[1240,1748]);
 for(const side of pages)assert.ok(side.includes('Ref. ENSAIO-01'));
 assert.deepEqual(pages[0].filter(s=>s==='Coco'||s.endsWith(' dose')||s.endsWith(' doses')),
  ['1 dose','Coco','1 dose','3 doses','Coco','3 doses']);
 assert.ok(pages[1].some(s=>s.includes('rotulagem')));
 const content=await pdf.text();
 assert.equal(pdf.type,'application/pdf');
 assert.equal(content.split('/MediaBox [0 0 '+105*72/25.4+' '+148*72/25.4+']').length-1,2);
 assert.equal(content.split(105*72/25.4+' 0 0 '+148*72/25.4+' 0 0 cm').length-1,2);
});
test('A6 · uma caixa com cinco fragrâncias preserva todos os nomes e quantidades',async()=>{
 const {render,pages}=fixture(),box=sample();
 box.waxMeltDosesV1=['Coco','Pêssego','Baunilha','Limão','Chá'].map((name,i)=>({name,id:String(i),qty:i+1}));
 await render(order(box));
 for(const {name} of box.waxMeltDosesV1)assert.ok(pages[0].includes(name));
 assert.ok(pages[0].includes('15 doses'));
});
test('A6 · recusa nomes e referências em excesso sem exportar uma imagem ou PDF parcial',async()=>{
 const {env,render}=fixture(),long='M'.repeat(100);
 const box=sample();box.waxMeltDosesV1[0]={id:'b',name:long,qty:1};
 for(const input of [{...order(sample()),id:long},order({...sample(),box:long}),order(sample(),box)])
  await assert.rejects(render(input),/não cabe/);
 assert.equal(env.images,0);
});
test('A6 · recusa conteúdo incompleto, repetido ou superior à capacidade do cartão',async()=>{
 const {env,render}=fixture(),entry=sample().waxMeltDosesV1[0];
 for(const input of [order(),order(sample(),sample(),sample()),order(sample(0)),order(sample(1.5)),
   order({...sample(),waxMeltDosesV1:[entry,entry]}),
   order({...sample(),waxMeltDosesV1:Array.from({length:6},(_,i)=>({...entry,id:String(i)}))})])
  await assert.rejects(render(input));
 assert.equal(env.images,0);
});
test('PDF · uma ou mais páginas mantêm A4 por omissão e respeitam dimensões explícitas',async()=>{
 const {env}=fixture(),image=new Blob(['imagem fictícia']);
 for(const images of [[image],[image,image]]){
  assert.match(await (await env.jpegBlobsToPDF(images,4,5)).text(),/595\.28 0 0 841\.89 0 0 cm/);
  assert.match(await (await env.jpegBlobsToPDF(images,4,5,120,180)).text(),/120 0 0 180 0 0 cm/);
  await assert.rejects(env.jpegBlobsToPDF(images,4,5,-1,0),/Dimensões/);
 }
});

function planned(count=2){
 const {plan}=require('../wax-melt-boxes-v1.js'),ledger=require('../fragrance-ledger.js');
 const box='Caixa de ensaio',product={name:'Wax melt de ensaio',code:'WM-ENSAIO'};
 const recipe=[{item:'Fragrância',qty:0.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'}];
 const library=['Coco','Limão'].map((name,i)=>ledger.apply({id:String(i),name,movements:[],catalogMinimumUnitsV1:0},
  {id:'ensaio-'+i,date:'2090-01-01',type:'refill',quantity:'20'}));
 const boxes=[[3,1],[1,2]].slice(0,count).map(row=>({box,capacity:4,doses:row.map((qty,i)=>({id:String(i),qty}))}));
 const state={orders:[],productionRuns:[],productRecipes:{[product.code]:recipe},
  stock:[{name:box,qty:3,unit:'un'},{name:'Fragrância',qty:40,unit:'ml'},{name:'Cera',qty:100,unit:'g'}]};
 return JSON.parse(JSON.stringify(plan({orderId:'FICT-00'+count,product,library,recipe,boxes,totalDoses:count===1?4:7,state})));
}
for(const count of [1,2])test('A6 · encomenda reaberta com '+count+' caixa(s) e outros artigos',async()=>{
 const input=planned(count),{render,pages}=fixture();
 input.items[0].fragranceSelectionV1.reverse();
 input.items.unshift({name:'Suporte',qty:1},{name:'Vela',qty:1,fragranceSelectionV1:[{id:'p',name:'Pinho',qty:1}]});
 const before=structuredClone(input);
 await render(input);
 assert.deepEqual(input,before);
 for(const side of pages)assert.ok(side.includes('Ref. '+input.id));
 assert.ok(!pages.flat().includes('Pinho'));
 assert.deepEqual(pages[0].filter(s=>s==='Coco'||s==='Limão'||/ doses?$/.test(s)),
  ['4 doses','Coco','3 doses','Limão','1 dose','3 doses','Coco','1 dose','Limão','2 doses'].slice(0,5*count));
});
test('A6 · rejeita uma linha agregada divergente ou ambígua antes de criar as páginas',async()=>{
 const {env,render,pages}=fixture();
 const input=planned();
 for(const change of [
  o=>o.items=null,o=>o.items=[],o=>o.items.push(structuredClone(o.items[0])),
  (o,line)=>line.name='Outro artigo',(o,line)=>line.qty++,
  (o,line)=>delete line.fragranceSelectionV1,
  (o,line,s)=>s[1].id='0',(o,line,s)=>s[0].name='Lima',
  (o,line,s)=>{s[0].qty++;s[1].qty--}
 ]){
  const copy=structuredClone(input);
  change(copy,copy.items[0],copy.items[0].fragranceSelectionV1);
  await assert.rejects(render(copy),/encomenda/,String(change));
 }
 assert.equal(pages.length,0);assert.equal(env.images,0);
});
test('A6 · rejeita divergências de embalagem, capacidade e distribuição por caixa',async()=>{
 const {env,render,pages}=fixture(),input=planned();
 for(const change of [
  o=>o.boxes=1,o=>o.box='Outra caixa',
  (o,b)=>b.capacity=3,(o,b)=>b.unidades[0].qty--,(o,b)=>b.unidades[0].name='Outro artigo',
  (o,b)=>b.waxMeltDosesV1[0].name='Outra fragrância',
  (o,b)=>{b.waxMeltDosesV1[0].qty--;b.waxMeltDosesV1[1].qty++},
  (o,b,c)=>{b.waxMeltDosesV1[0].qty--;b.waxMeltDosesV1[1].qty++;
   c.waxMeltDosesV1[0].qty++;c.waxMeltDosesV1[1].qty--}
 ]){
  const copy=structuredClone(input);
  change(copy,...copy.thematicBoxes);
  await assert.rejects(render(copy),/caixa|encomenda/,String(change));
 }
 assert.equal(pages.length,0);assert.equal(env.images,0);
});
test('A6 · limites incompatíveis na mesma referência impedem a impressão mesmo sem excesso de doses',async()=>{
 const {env,render,pages}=fixture(),o=planned();
 o.thematicBoxes[1].capacity=5;
 for(const marked of [false,true]){
  if(marked)o.waxMeltProductCodeV1=o.items[0].code;
  await assert.rejects(render(o),/capacidades diferentes/);
 }
 assert.equal(env.images,0);assert.equal(pages.length,0);
 o.thematicBoxes[1].capacity=4;
 await render(o);assert.equal(pages.length,2);
});
test('A6 · o código identifica a linha certa entre artigos com a mesma distribuição',async()=>{
 const input=planned(),{render,pages}=fixture();
 input.waxMeltProductCodeV1=input.items[0].code;
 input.items.unshift({...structuredClone(input.items[0]),code:'OUTRO'});
 await render(input);
 assert.equal(pages.length,2);
 input.items[1].qty++;
 await assert.rejects(render(input),/encomenda/);
 input.items[1].qty--;
 input.waxMeltProductCodeV1='INEXISTENTE';
 await assert.rejects(render(input),/encomenda/);
 delete input.items;
 await assert.rejects(render(input),/encomenda/);
 assert.equal(pages.length,2);
});
test('A6 · encomendas anteriores sem código usam uma única linha compatível',async()=>{
 const input=planned(),{render,pages}=fixture();
 delete input.waxMeltProductCodeV1;
 input.items.unshift({name:'Outro',qty:7},{...structuredClone(input.items[0]),code:'OUTRO',qty:1});
 await render(input);
 input.items[1].qty=7;
 await assert.rejects(render(input),/encomenda/);
 assert.equal(pages.length,2);
});
test('A6 · uma encomenda anulada ou com a distribuição guardada incompleta não gera um cartão',async()=>{
 const {env,render,pages}=fixture(),input=planned();
 input.waxMeltProductCodeV1=input.items[0].code;
 for(const change of [
  o=>o.status='Cancelado',o=>o.voidedAt='2090-01-03T10:00:00Z',o=>delete o.box,o=>delete o.boxes,
  (o,b)=>delete b.unidades,(o,b)=>delete b.capacity,(o,b)=>delete b.personalization.message
 ]){
  const copy=structuredClone(input);
  change(copy,copy.thematicBoxes[0]);
  await assert.rejects(render(copy),/encomenda/,String(change));
 }
 assert.equal(pages.length,0);assert.equal(env.images,0);
});
