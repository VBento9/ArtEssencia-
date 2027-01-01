/* Ensaio local. Cartão A6 a 300 ppp, um par de páginas por encomenda. */
(function(root){
 'use strict';
 const width=1240,height=1748,ink='#42271d',rose='#a02b54',muted='#714f40',rule='#dbcbbd';
 const pageW=105*72/25.4,pageH=148*72/25.4;
 const sans='Arial, sans-serif',serif='Georgia, "Times New Roman", serif';
 const label=value=>typeof value==='string'?value.trim():'';
 const doses=n=>n+(n===1?' dose':' doses');
 function checkOrder(order,groups,totals,total){
  const marked=Object.hasOwn(order,'waxMeltProductCodeV1');
  if(!marked&&!Object.hasOwn(order,'items'))return; // Cartão isolado, sem encomenda.
  const mismatch=()=>{throw Error('A composição das caixas diverge da encomenda. Revê os artigos e as doses por fragrância.')};
  if(!Array.isArray(order.items))mismatch();
  if(marked&&(!label(order.box)||order.boxes!==groups.length||
   order.thematicBoxes.some(b=>!b.unidades||!Number.isSafeInteger(b.capacity)||!label(b.personalization?.message))))mismatch();
  const product=order.thematicBoxes.find(b=>b.unidades)?.unidades?.[0]?.name;
  for(const [i,b] of order.thematicBoxes.entries()){
   if(product&&b.unidades?.[0]?.name!==product)mismatch();
   // A Preparação recebe uma cópia da distribuição por caixa. Uma troca de
   // doses entre caixas pode conservar todos os totais da linha agregada.
   const message=b.personalization?.message;
   if(message!==undefined&&message!==['Caixa '+(i+1),...groups[i].scents.map(s=>s.qty+' × '+s.name)].join(' · '))mismatch();
  }
  function matches(line){
   const selected=line?.fragranceSelectionV1;
   if((product&&line?.name!==product)||line?.qty!==total||!Array.isArray(selected)||selected.length!==totals.size)return false;
   const pending=new Map(totals);
   for(const s of selected){
    const expected=pending.get(s?.id);
    if(!expected||expected.name!==s.name||expected.qty!==s.qty)return false;
    pending.delete(s.id);
   }
   return pending.size===0;
  }
  if(marked){
   const code=order.waxMeltProductCodeV1;
   const lines=order.items.filter(line=>line?.code===code);
   if(!label(code)||label(code)!==code||lines.length!==1||!matches(lines[0]))mismatch();
  }else if(order.items.filter(matches).length!==1)mismatch();
 }
 function composition(order){
  if(order?.voidedAt||order?.status==='Cancelado')throw Error('Esta encomenda foi anulada.');
  const id=label(order?.id),boxes=order?.thematicBoxes;
  if(!id||!Array.isArray(boxes)||boxes.length<1||boxes.length>2)
   throw Error('Confirma a referência e seleciona uma ou duas caixas para o cartão A6.');
  if(Object.hasOwn(order,'boxes')&&order.boxes!==boxes.length)throw Error('Confirma o número de caixas da encomenda.');
  // Reimprimir segundo a encomenda guardada, sem consultar a ficha atual.
  if(boxes.length===2&&boxes[0]?.box===boxes[1]?.box&&boxes[0]?.capacity!==boxes[1]?.capacity)
   throw Error('As caixas da mesma referência têm capacidades diferentes. Revê a encomenda.');
  const totals=new Map();
  let sum=0;
  const groups=Array.from(boxes,b=>{
   const name=label(b?.box),entries=b?.waxMeltDosesV1;
   if(!name||b.qty!==1||!Array.isArray(entries)||!entries.length||entries.length>5)
    throw Error('Identifica cada caixa separadamente, com uma a cinco fragrâncias.');
   const seen=new Set();
   let total=0;
   const scents=Array.from(entries,s=>{
    const ref=label(s?.id),name=label(s?.name),qty=s?.qty;
    if(!ref||seen.has(ref)||!name||!Number.isSafeInteger(qty)||qty<1||!Number.isSafeInteger(total+qty))
     throw Error('Confirma os nomes e as doses por fragrância em cada caixa.');
    const prior=totals.get(ref);
    if((prior&&prior.name!==name)||!Number.isSafeInteger(sum+qty))
     throw Error('Confirma os nomes e o total de doses nas caixas.');
    seen.add(ref);total+=qty;sum+=qty;
    totals.set(ref,{name,qty:(prior?.qty??0)+qty});
    return {name,qty};
   });
   if((Object.hasOwn(order,'box')&&order.box!==name)||
      (Object.hasOwn(b,'capacity')&&(!Number.isSafeInteger(b.capacity)||b.capacity<total)))
    throw Error('Confirma a embalagem e a capacidade de cada caixa.');
   if(Object.hasOwn(b,'unidades')&&(!Array.isArray(b.unidades)||b.unidades.length!==1||
      !label(b.unidades[0]?.name)||b.unidades[0].qty!==total))
    throw Error('Confirma o artigo e o total de doses de cada caixa.');
   return {name,scents,total};
  });
  checkOrder(order,groups,totals,sum);
  return {id,groups};
 }
 function face(logo,id,front,boxCount){
  const canvas=root.document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const c=canvas.getContext('2d');
  if(!c)throw Error('Não foi possível preparar o cartão.');
  function text(value,x,y,limit,size,align='left',color=ink,font=sans,weight='normal'){
   c.font=weight+' '+size+'px '+font;
   c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';
   if(/[\u0000-\u001f\u007f\u2028\u2029]/.test(value)||c.measureText(value).width>limit)
    throw Error('O texto não cabe no cartão A6. Revê a referência e os nomes das caixas e fragrâncias.');
   c.fillText(value,x,y);
  }
  function line(y,color=rule){c.fillStyle=color;c.fillRect(90,y,1060,2)}
  c.fillStyle='#fffcf6';c.fillRect(0,0,width,height);
  c.drawImage(logo,487,82,266,164);
  text(front?'Wax melts':'Como usar',620,344,1050,102,'center',ink,serif);
  const subtitle=boxCount===1?'CAIXA DE EXPERIMENTAÇÃO':'CAIXAS DE EXPERIMENTAÇÃO';
  text(front?subtitle:'WAX MELTS',620,440,1050,35,'center',rose,sans,'bold');
  line(1568);
  text('Ref. '+id,90,1630,870,37,'left',muted);
  text(front?'1 / 2':'2 / 2',1150,1630,140,37,'right',muted);
  return {canvas,text,line,c};
 }
 function contents({text,line},groups){
  const rows=groups.reduce((n,g)=>n+g.scents.length,0);
  const spacing=Math.min(134,Math.floor((1020-groups.length*103-(groups.length-1)*60)/rows));
  const height=g=>103+g.scents.length*spacing;
  let y=1012-(groups.reduce((n,g)=>n+height(g),0)+(groups.length-1)*60)/2;
  for(const [index,g] of groups.entries()){
   text('0'+(index+1),90,y+38,74,41,'left',rose,sans,'bold');
   text(g.name,176,y+38,695,49,'left',ink,serif,'bold');
   text(doses(g.total),1150,y+38,255,41,'right',rose,sans,'bold');
   line(y+86,rose);
   for(const [i,s] of g.scents.entries()){
    text(s.name,90,y+92+(i+.5)*spacing,785,42);
    text(doses(s.qty),1150,y+92+(i+.5)*spacing,255,40,'right',muted);
    line(y+92+(i+1)*spacing);
   }
   y+=height(g)+60;
  }
 }
 function instructions({text,line,c}){
  const steps=[
   ['Preparar','Coloca uma dose no recipiente de um','queimador próprio para wax melts.'],
   ['Aquecer','Segue as instruções do queimador.','Não juntes água à cera.'],
   ['Deixar arrefecer','Desliga ou apaga o queimador. Deixa a cera','arrefecer antes de a retirar.']
  ];
  steps.forEach(([title,a,b],i)=>{
   const y=561+i*233;
   text('0'+(i+1),90,y,74,41,'left',rose,sans,'bold');
   text(title,176,y,974,50,'left',ink,serif,'bold');
   text(a,176,y+68,974,41);
   text(b,176,y+121,974,41);
   if(i<2)line(y+177);
  });
  c.fillStyle='#f6ede6';c.fillRect(86,1244,1068,268);
  ['Nunca deixes o queimador sem vigilância.',
   'Mantém fora do alcance de crianças e animais.',
   'Não ingerir. Lê o rótulo antes de usar.',
   'Este cartão não substitui a rotulagem.']
   .forEach((s,i)=>text(s,620,1301+i*51,1000,39,'center',i===3?muted:ink));
 }
 async function render(order){
  const {id,groups}=composition(order);
  const logo=new root.Image();
  logo.src='brand-artessencia-transparente.svg';
  await logo.decode();
  const front=face(logo,id,true,groups.length),back=face(logo,id,false);
  contents(front,groups);instructions(back);
  const pages=[front.canvas,back.canvas];
  const images=await Promise.all(pages.map(page=>new Promise((resolve,reject)=>{
   page.toBlob(blob=>blob?resolve(blob):reject(Error('Não foi possível preparar o cartão.')),'image/jpeg',.98);
  })));
  const pdf=await root.jpegBlobsToPDF(images,width,height,pageW,pageH);
  return {pages,pdf};
 }
 root.WaxMeltCard=Object.freeze({render,validate:composition});
})(window);
