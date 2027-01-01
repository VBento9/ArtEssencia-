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
 const box=sample();box.waxMeltDosesV1[0].name=long;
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
