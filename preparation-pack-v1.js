/* Preparação no Backoffice. Os vistos são independentes das encomendas e do stock. */
(function(){
'use strict';
const list=x=>Array.isArray(x)?x:[];
const clean=x=>typeof x==='string'?x.trim().replace(/\s+/gu,' '):'';
const key=x=>clean(x).normalize('NFC').toLocaleLowerCase('pt-PT');
const units=n=>Number.isSafeInteger(Number(n))&&Number(n)>0?Number(n):0;
const dateText=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)?d.split('-').reverse().join('/'):'Sem data';
const count=(n,one,many)=>n+' '+(n===1?one:many);
const sum=rows=>rows.reduce((n,r)=>n+r.qty,0);
const formats={'50':[50,20],'52':[52,21]};
const active=o=>!!o?.id&&!o.voidedAt&&!o.deliveredAt&&!o.promoReconciliationPending?.newOrder&&
 o.source!=='direct_sale'&&['Confirmada','Confirmado','Em produção','Produção','Pronta'].includes(o.status);

// O registo por dose preserva a divisão da linha. Nunca replicar cada aroma pela quantidade total.
function fragrances(line,qty){
 const saved=line.fragranceSelectionV1,chosen=clean(line.directSaleOptionsV19158?.fragrance)||clean(line.fragrance);
 const valid=s=>s&&!/^(?:por definir|a definir|a confirmar|por confirmar|sem (?:aroma|fragrância|perfume)|não indicad[ao]|não aplicável|não se aplica|—|-)$/iu.test(s.normalize('NFC'));
 if(saved!=null&&!Array.isArray(saved))return [];
 if(list(saved).length){
  const groups=saved.map(x=>({name:clean(x?.name),qty:units(x?.qty)}));
  if(groups.some(g=>!valid(g.name)||!g.qty)||sum(groups)!==qty)return [];
  if(chosen&&!groups.some(g=>key(g.name)===key(chosen))&&key(groups.map(g=>g.name).join(' / '))!==key(chosen))return [];
  return groups;
 }
 return valid(chosen)&&!chosen.includes(' / ')?[{name:chosen,qty}]:[];
}
// Só os vistos usam referências ordenadas. A lista apresentada e a encomenda
// continuam na ordem escolhida. A identidade das tarefas comuns não muda.
const waxTaskDetails=new WeakMap();
const byDoseId=doses=>doses.slice().sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const validDoses=doses=>list(doses).length>0&&doses.every(d=>clean(d?.id)&&units(d.qty));
const dosePairs=doses=>doses.map(d=>[d.id,d.qty]);
function productDetail(line,groups,api){
 const detail=api.instructions(line).map(clean).filter(Boolean);
 if(groups.length>1)detail.push(groups.map(g=>g.qty+' × '+g.name).join(' · '));
 return detail.join(' · ');
}
function prepareOrder(o,api){
 if(!active(o))return null;
 const ready=o.status==='Pronta'||api.done.has(o.id);
 const products=[],packs=[],warnings=[],labels=[],wicks=[],materials=new Map();
 const boxes=list(o.thematicBoxes);
 const wax=boxes.some(b=>validDoses(b?.waxMeltDosesV1));
 const warning=s=>warnings.push(s);
 const add=(name,qty,kind,detail='')=>{
  if(!clean(name)||!units(qty))return warning('Confirma a quantidade e a descrição da embalagem ou do extra.');
  const task={kind,name:clean(name),qty:units(qty),detail};
  packs.push(task);
  return task;
 };
 list(o.items).forEach((line,i)=>{
  if(!line)return;
  const qty=units(line.qty),name=clean(line.name)||clean(line.code);
  if(line.type==='quote_extra'){add(name,qty,'Extra do orçamento');return}
  const reserved=line.fulfillment==='ready';
  if(!reserved&&api.ignored(line))return;
  if(!name||!qty){warning('Revê a identificação e a quantidade do artigo '+(i+1)+'.');return}
  const p=api.product(line),code=clean(line.code)||clean(p?.code);
  const known=!!p&&(!code||p.code===code),snapshot=api.snapshot(o,line,i);
  const make=!reserved&&known&&(snapshot?.manufactured??api.manufactured(p));
  const groups=fragrances(line,qty);
  const stage=ready?'Embalar':!known?'Rever ficha':make?'Produzir':'Separar';
  const task={qty,name,code,stage,detail:productDetail(line,groups,api),gift:!!line.promoGiftCode};
  products.push(task);
  if(wax&&(o.waxMeltProductCodeV1?line.code===o.waxMeltProductCodeV1:list(o.items).length===1)&&validDoses(line.fragranceSelectionV1)){
   const doses=byDoseId(line.fragranceSelectionV1),sorted={...line,fragranceSelectionV1:doses};
   waxTaskDetails.set(task,{...task,detail:productDetail(sorted,fragrances(sorted,qty),api),doses:dosePairs(doses)});
  }
  if(!known)warning(name+' · Confirma a ficha de produto.');
  // Uma unidade de venda = uma etiqueta interna, mesmo num conjunto.
  for(const g of groups.length?groups:[{name:'',qty}])labels.push({qty:g.qty,name,code,aroma:g.name});
  if(known&&api.candle(p)){
   if(!groups.length)warning(name+' · Confirma as fragrâncias e quantidades antes de imprimir etiquetas de pavio.');
   for(const g of groups)wicks.push({name:g.name,qty:g.qty});
  }
  if(!known||!make)return;
  const recipe=api.recipe(o,line,i);
  if(!recipe.length&&!ready)warning(name+' · Falta a ficha técnica.');
  for(const row of recipe){
   const item=clean(row?.item),n=Number(row?.qty)*qty;
   if(!item||!Number.isFinite(n)||n<=0)continue;
   const unit=clean(list(snapshot?.materials).find(x=>x.item===item)?.unit)||clean(api.unit(item));
   // Incluir os acessórios da ficha, mesmo quando não há ligação a um extra do Catálogo.
   if(!/^(?:un|uni|unidade|unidades|pc|peça)s?$/iu.test(unit)&&
      !/\b(?:caixas?|sacos?|fitas?|etiquetas?|laços?|embalag(?:em|ens)|papel|cordão|bocais?|cartão|cartões|queimador(?:es)?)\b/iu.test(item))continue;
   const id=JSON.stringify([item,unit]);
   const prev=materials.get(id);
   materials.set(id,{name:item,qty:(prev?.qty||0)+n,unit,kind:'Ficha técnica'});
  }
 });
 if(!products.length)warning('Sem artigos de produção identificados. Revê a encomenda.');
 const extras=o.catalogExtrasV1;
 for(const [index,box] of boxes.entries()){
  const text=api.themes(box).join(' · ');
  const task=add(clean(box?.box)||clean(box?.name)||'Conjunto temático',box?.qty??1,'Conjunto',text);
  if(task&&validDoses(box?.waxMeltDosesV1)){
   const doses=byDoseId(box.waxMeltDosesV1);
   const message=rows=>['Caixa '+(index+1),...rows.map(d=>d.qty+' × '+d.name)].join(' · ');
   // Ordenar apenas o texto gerado pelo plano. Instruções livres continuam a contar.
   const generated=box.personalization?.message===message(box.waxMeltDosesV1);
   const detail=generated?api.themes({...box,personalization:{...box.personalization,message:message(doses)}}).join(' · '):text;
   waxTaskDetails.set(task,{...task,detail,box:index+1,doses:dosePairs(doses)});
  }
 }
 if(!boxes.length&&o.box&&!api.replaces(o))add(o.box,api.boxes(o),'Embalagem da encomenda');
 if(extras?.bag_choice?.mode==='review')warning('Saco conjunto por avaliar. Confirma a embalagem acordada. Sem saco cobrado ou reservado.');
 const choice=extras?.bag_choice,mode=choice?.mode;
 const bags=list(extras?.items).filter(x=>x?.bag_size);
 const bagQty=bags.reduce((n,x)=>n+units(x.qty),0);
 if((mode==='joint'&&bagQty!==1)||(mode==='individual'&&bagQty!==sum(products.filter(x=>!x.gift))))
  warning('Confirma a seleção de sacos na encomenda.');
 for(const item of list(extras?.items)){
  const bag=!!item?.bag_size;
  const details=[bag?clean(choice?.style):'',bag?'Tamanho '+clean(item.bag_size):'',item?.replaces_box?'Substitui a embalagem da encomenda':''].filter(Boolean);
  add(item?.name,item?.qty,bag?(mode==='joint'?'Saco conjunto':'Saco individual'):'Extra',details.join(' · '));
 }
 if(o.promoCustomBenefit){
  const gift=o.promoCustomBenefit;
  add(gift.label||'Oferta',1,'Oferta',gift.status==='prepared'?'Preparada':'Por preparar');
 }
 const standard=!api.replaces(o)?clean(extras?.standard?.name):'';
 return {id:String(o.id),date:clean(o.delivery),time:clean(o.deliveryTime),status:o.status,ready,products,packs,
  materials:[...materials.values()],standard,warnings,labels,wicks,notes:clean(o.notes)};
}
function prepare(orders,api){
 return list(orders).map(o=>prepareOrder(o,api)).filter(Boolean);
}
function totals(rows){
 const products=rows.flatMap(r=>r.products);
 return {orders:rows.length,make:sum(products.filter(x=>x.stage==='Produzir')),pick:sum(products.filter(x=>x.stage==='Separar')),
  pack:sum(products.filter(x=>x.stage==='Embalar')),labels:sum(rows.flatMap(r=>r.labels)),wicks:sum(rows.flatMap(r=>r.wicks))};
}
function* pages(rows,kind){
 let page=[];
 for(const order of rows){
  const total=sum(order[kind]);
  let number=0;
  for(const g of order[kind])for(let i=0;i<g.qty;i++){
   page.push({...g,id:order.id,date:order.date,number:++number,total});
   if(page.length===24){yield page;page=[]}
  }
 }
 if(page.length)yield page;
}
function checklist(row,forKeys=false){
 const lines=[];
 for(const product of row.products)lines.push({
  title:product.qty+' × '+product.name,kind:product.stage,
  detail:[product.code,product.gift?'Oferta':'',product.detail].filter(Boolean).join(' · ')});
 for(const pack of [...row.packs,...row.materials]){
  // O título com quatro casas faz parte da identidade dos vistos já sincronizados.
  const quantity=forKeys?pack.qty.toLocaleString('pt-PT',{maximumFractionDigits:4}):
   pack.qty>0&&pack.qty<1e-9?'menos de 0,000000001':Number(pack.qty.toFixed(9)).toLocaleString('pt-PT',{maximumFractionDigits:9});
  lines.push({kind:pack.kind,title:quantity+(pack.unit?' '+pack.unit+' · ':' × ')+pack.name,detail:pack.detail||''});
 }
 return lines;
}

// O gerador do Backoffice produz A4 a cerca de 300 dpi em coordenadas 1240 × 1754.
function labelPage(ctx,items,kind,format,page){
 const [w,h]=formats[format]||formats['50'];
 const wick=kind==='wicks';
 const mmX=1240/210,mmY=1754/297;
 ctx.fillStyle='#fff';ctx.fillRect(0,0,1240,1754);
 const write=(text,x,y,size,weight='normal',align='left',color='#443326')=>{
  ctx.fillStyle=color;ctx.font=weight+' '+size+'px Arial';ctx.textAlign=align;ctx.fillText(text,x,y);
 };
 write(wick?'Etiquetas de pavio':'Etiquetas de preparação',80,67,31,'bold');
 write('ArtEssencia  ·  A4  ·  '+w+' × '+h+' mm  ·  '+items.length+' / 24  ·  '+page,1160,66,19,'normal','right');
 function fit(orderId,value,x,y,width,base,min,lines){
  for(let size=base;size>=min;size--){
   ctx.font='bold '+size+'px Arial';
   const measure=s=>ctx.measureText(s).width;
   if(measure(value)<=width){write(value,x,y,size,'bold','center');return}
   if(lines===2){
    let best;
    for(let i=1;i<value.length;i++)if(value[i]===' '){
     const a=value.slice(0,i),b=value.slice(i+1),max=Math.max(measure(a),measure(b));
     if(max<=width&&(!best||max<best.max))best={a,b,max};
    }
    if(best){write(best.a,x,y-size*.56,size,'bold','center');write(best.b,x,y+size*.56,size,'bold','center');return}
   }
  }
  throw Error('Um texto é demasiado comprido para a etiqueta. Revê a referência ou a fragrância da encomenda '+orderId+'.');
 }
 items.forEach((g,i)=>{
  const left=(105+(i%3-1)*62-w/2)*mmX,top=(24+Math.floor(i/3)*30)*mmY;
  const width=w*mmX,height=h*mmY;
  ctx.strokeStyle='#a49380';ctx.lineWidth=.85;ctx.strokeRect(left,top,width,height);
  if(wick){
   const cx=left+5.4*mmX,cy=top+height*.43;
   ctx.beginPath();ctx.arc(cx,cy,1.5*mmX,0,2*Math.PI);ctx.stroke();
   ctx.beginPath();ctx.moveTo(left,cy);ctx.lineTo(cx-1.5*mmX,cy);ctx.stroke();
   fit(g.id,g.name,left+width*.57,top+height*.32,width*.8,20,13,2);
   write('FRAGRÂNCIA',left+width*.57,top+height*.59,12,'normal','center');
   write('RETIRAR ANTES DE ACENDER',left+width/2,top+height*.86,14,'bold','center');
  }else{
   const center=left+width/2;
   fit(g.id,g.id+' · '+g.number+'/'+g.total,center,top+height*.2,width-20,17,12,1);
   fit(g.id,g.name.length>43&&g.code?g.code:g.name,center,top+height*.49,width-20,18,12,2);
   fit(g.id,g.aroma||dateText(g.date),center,top+height*.84,width-18,15,12,2);
  }
 });
 write('A4 a 100%  ·  Imprimir em tamanho real, sem ajustar à página.',80,1583,20,'bold');
 if(wick){
  write('Recorta o contorno, fura o círculo de 3 mm e abre o rasgo à esquerda.',80,1625,18);
  write('Coloca apenas na vela fria e apagada, sem cola. Retira a etiqueta antes de acender.',80,1656,18);
  write('Esta etiqueta não substitui a rotulagem obrigatória da vela.',80,1687,18);
 }else write('Uso interno do atelier. Não substitui a rotulagem dos produtos.',80,1624,18);
}
async function labelsPdf(rows,kind,format,check){
 const count=totals(rows)[kind];
 if(!count)throw Error('Sem etiquetas para imprimir.');
 if(count>2400)throw Error('Mais de 100 folhas. Gera as etiquetas por encomenda.');
 const blobs=[];
 for(const page of pages(rows,kind)){
  check();
  const canvas=createCatalogPrintCanvas();
  try{
   labelPage(canvas.getContext('2d'),page,kind,format,blobs.length+1);
   blobs.push(await new Promise((ok,fail)=>canvas.toBlob(blob=>blob?ok(blob):fail(Error('Não foi possível gerar a página.')),'image/jpeg',.98)));
  }finally{canvas.width=0;canvas.height=0}
 }
 const pdf=await jpegBlobsToPDF(blobs,2480,3508);
 check();return pdf;
}
if(typeof module!=='undefined'&&module.exports){
 module.exports={active,fragrances,prepareOrder,prepare,totals,pages,checklist,labelPage,labelsPdf};
 return;
}
function model(orders){
 const api={done:orderAlreadyProducedIds(),ignored:productionLineIgnoredV148,product:productionProductForLineV130,
  snapshot:orderSnapshotLineV1757,manufactured:productManufacturedV130,recipe:productionRecipeForOrderLineV1757,
  unit:name=>stockByName(name)?.unit,instructions:directOrderLineInstructionsV19158,
  replaces:catalogReplacesBoxV1,boxes:productionOrderBoxesV12653,
  themes:box=>productionOrderPersonalizationV12653({items:[],thematicBoxes:[box]}),
  candle:p=>['wax_mold','wax_container'].includes(p.productionType||inferredProductionTypeV130LegacyV1863(p))||
   (!p.productionType&&isCandleProductV1853(p))};
 return prepare(orders,api);
}
function dayOrders(){
 const date=document.getElementById('prodDate').value||todayISO();
 const orders=productionDayOrdersV12653(date);
 const context=document.getElementById('orderProductionContextV1915');
 if(!context||context.hidden)return orders;
 const origin=productionListOriginV1915;
 if(!origin?.id)return [];
 const same=orders.filter(o=>String(o.id)===origin.id&&(!origin.rid||origin.rid===o._rid));
 return same.length===1?same:[];
}
const node=(tag,text,cls)=>{
 const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
};
const button=(text,action)=>{
 const b=node('button',text,'btn');b.type='button';b.addEventListener('click',action);return b;
};
// Cada visto diz respeito a uma tarefa concreta, nunca à sua posição no ecrã.
// Linhas visualmente iguais têm um ordinal próprio. Só os identificadores ficam na Cloud.
const marks=new Map(),panels=new WeakMap();
const orderFields=['items','status','box','boxes','thematicBoxes','catalogExtrasV1',
 'promoCustomBenefit','delivery','deliveryTime','notes','technicalSnapshotV1757'];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let lastOwner,lastClient,lastLock,lastOrigin,format='50';
function session(){
 const owner=cloudUser?.id||null,client=typeof cloudClient==='undefined'?null:cloudClient;
 const lock=typeof lockRevisionV1==='undefined'?0:lockRevisionV1;
 const origin=typeof cloudCfg==='function'?cloudCfg()?.url:'';
 if(owner!==lastOwner||client!==lastClient||lock!==lastLock||origin!==lastOrigin||
    !orderEditorAvailableV2()||localAccountMismatchV1()){
  marks.clear();lastOwner=owner;lastClient=client;lastLock=lock;lastOrigin=origin;
 }
 return owner;
}
function locate(id){
 const found=list(db.orders).filter(o=>String(o?.id)===id);
 if(found.length!==1||!active(found[0]))return null;
 const o=found[0];
 if(o._rid&&db.orders.some(x=>x!==o&&x?._rid===o._rid))return null;
 return o;
}
function snapshot(o){
 const expected={};
 for(const k of orderFields)if(o[k]!=null)expected[k]=o[k];
 return {rid:o._rid,id:String(o.id),expected};
}
async function taskKeys(row,rid){
 const forKey=task=>waxTaskDetails.get(task)||task;
 row={...row,products:row.products.map(forKey),packs:row.packs.map(forKey)};
 const checks=checklist(row,true);
 const seen=new Map(),encoder=new TextEncoder();
 return Promise.all(checks.map(async(line,i)=>{
  const raw=row.products[i]||[...row.packs,...row.materials][i-row.products.length];
  const value=JSON.stringify([rid,row.id,row.notes,row.standard,line,raw]);
  const occurrence=seen.get(value)||0;
  seen.set(value,occurrence+1);
  const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(value+'#'+occurrence));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
 }));
}
function current(rec){
 return session()===rec.owner&&marks.get(rec.id)===rec&&orderEditorAvailableV2()&&!localAccountMismatchV1();
}
function unchanged(rec){
 const o=locate(rec.id);
 if(!o||JSON.stringify(snapshot(o))!==rec.stamp||window.relIsOrderPending?.(o)||o._pendingSync)return false;
 return JSON.stringify(model([o])[0])===rec.identity;
}
function updatePanels(rec){
 for(const host of document.querySelectorAll('.pp-order')){
  const p=panels.get(host);
  if(p?.record===rec)p.paint();
 }
}
function blocked(rec){
 rec.busy=false;rec.ready=false;
 rec.message='Encomenda por confirmar. Revê a sincronização e volta a abrir a preparação.';
 updatePanels(rec);
}
function receipt(rec,reply,writing){
 if(!current(rec))return;
 if(!unchanged(rec)||reply?.state==='stale')return blocked(rec);
 if(!reply||reply.rid!==rec.input.rid||!['ok','conflict'].includes(reply.state)||
    !Number.isSafeInteger(reply.revision)||reply.revision<0||!Array.isArray(reply.checked)||
    reply.checked.some(k=>typeof k!=='string'||!/^([a-f0-9]{64})$/.test(k))||
    (writing&&reply.state==='ok'&&reply.revision!==rec.revision+1))throw Error('Confirmação inválida');
 const saved=new Set(reply.checked);
 const checked=new Set(rec.keys.flatMap((k,i)=>saved.has(k)?[i]:[]));
 const pending=rec.pending;
 const matched=pending&&checked.has(pending.index)===pending.checked;
 if(writing&&reply.state==='ok'&&!matched)throw Error('Gravação por confirmar');
 rec.checked=checked;rec.revision=reply.revision;
 rec.busy=false;rec.ready=true;rec.pending=null;
 if(pending&&!matched)
  rec.message=reply.state==='conflict'||reply.revision!==pending.revision?
   'Outro dispositivo alterou a lista. Confere os vistos atuais antes de repetir a alteração.':
   'A alteração ficou por guardar. Confere a linha e volta a marcar ou desmarcar.';
 else if(saved.size>checked.size)rec.message='A lista mudou. Confere novamente as linhas alteradas.';
 else rec.message='Vistos sincronizados';
 updatePanels(rec);
}
async function transfer(records,writing=false){
 const batch=records.filter(rec=>current(rec)&&!rec.busy&&!rec.local);
 if(!batch.length)return;
 for(const rec of batch){
  rec.busy=true;rec.message=writing?'A guardar o visto…':'A confirmar os vistos…';updatePanels(rec);
 }
 const client=lastClient,owner=lastOwner;
 try{
  await Promise.all(batch.map(async rec=>{
   if(!rec.keys)rec.keys=await taskKeys(rec.row,rec.input.rid);
  }));
  const selected=batch.filter(rec=>{
   if(!current(rec))return false;
   if(!unchanged(rec)){blocked(rec);return false}
   return true;
  });
  if(!selected.length)return;
  const first=selected[0];
  const change=writing?{revision:first.revision,checked:first.keys.filter((k,i)=>first.checked.has(i))}:null;
  const query=client.rpc('artessencia_preparation_v1',{
   p_user:owner,p_orders:selected.map(r=>r.input),p_change:change
  });
  const result=await (query.abortSignal&&typeof AbortSignal?.timeout==='function'?
   query.abortSignal(AbortSignal.timeout(15000)):query);
  if(result.error||!Array.isArray(result.data)||result.data.length!==selected.length)throw Error('Resposta incompleta');
  selected.forEach((rec,i)=>receipt(rec,result.data[i],writing));
 }catch{
  for(const rec of batch){
   if(!current(rec)||!rec.busy)continue;
   rec.busy=false;rec.ready=false;
   rec.message=rec.pending?'Visto por confirmar. Atualiza antes de continuar noutro dispositivo.':
    'Não foi possível confirmar os vistos. Verifica a ligação e atualiza.';
   updatePanels(rec);
  }
 }
}
function refreshPanels(scope=document,force=false){
 if(document.hidden||!session()||!orderEditorAvailableV2())return;
 const todo=new Set();
 for(const host of scope.querySelectorAll('.pp-order')){
  const rec=panels.get(host)?.record;
  if(!rec||rec.local||rec.busy||!current(rec))continue;
  if(host.closest('.pp-detail')&&(!host.closest('.pp-detail').open||!host.closest('dialog')?.open))continue;
  if(!force&&rec.requested)continue;
  rec.requested=true;todo.add(rec);
 }
 const records=[...todo];
 for(let i=0;i<records.length;i+=40)void transfer(records.slice(i,i+40));
}
function attachChecks(row,checks,host,listBox,progress,fromDetail){
 const owner=session(),order=locate(row.id);
 const input=order?snapshot(order):null,stamp=JSON.stringify(input),identity=JSON.stringify(row);
 let record=marks.get(row.id);
 if(!record||record.identity!==identity||record.stamp!==stamp){
  const local=!lastClient||!owner||!uuid.test(input?.rid||'');
  record={owner,id:row.id,row,input:JSON.parse(stamp),stamp,identity,local,ready:local,checked:new Set(),
   message:local?'Vistos temporários neste separador. Confirma a encomenda na Cloud para partilhar.':''};
  marks.set(row.id,record);
 }
 const note=node('div','','pp-sync'),message=node('span'),retry=button('Atualizar vistos',()=>{
  if(current(record))void transfer([record]);
 });
 message.setAttribute('role','status');retry.classList.add('pp-refresh');retry.hidden=record.local;
 note.append(message,retry);listBox.append(note);
 const inputs=[];
 function paint(){
  const n=record.checked.size,confirmed=record.ready&&!record.busy;
  progress.textContent=confirmed?n+' / '+checks.length+(checks.length===1?' conferido':' conferidos'):record.busy?'A sincronizar…':'Por confirmar';
  progress.classList.toggle('pp-done',confirmed&&n===checks.length&&n>0);
  message.textContent=record.message;retry.disabled=!!record.busy;
  note.classList.toggle('pp-unconfirmed',!record.busy&&(!record.ready||record.local||record.message!=='Vistos sincronizados'));
  inputs.forEach((box,i)=>{box.checked=record.checked.has(i);box.disabled=!confirmed});
 }
 panels.set(host,{record,paint});
 checks.forEach((line,i)=>{
  const label=node('label','','pp-line'),tick=node('input'),body=node('span');
  tick.type='checkbox';inputs.push(tick);
  tick.addEventListener('change',()=>{
   if(!current(record)||!host.isConnected||!record.ready||record.busy){paint();return}
   if(fromDetail&&(!document.getElementById('orderDialog')?.aeOrderEditor?.valid(row.id)||
     orderDraftV2().length||window.hasPriceDraftV2?.()||window.hasAddDraftV2?.())){
    record.message='Guarda primeiro as alterações da encomenda.';paint();return;
   }
   if(!unchanged(record)){blocked(record);return}
   if(tick.checked)record.checked.add(i);else record.checked.delete(i);
   if(record.local){updatePanels(record);return}
   record.pending={index:i,checked:tick.checked,revision:record.revision};
   void transfer([record],true);
  });
  body.append(node('small',line.kind),node('strong',line.title));
  if(line.detail)body.append(node('span',line.detail));
  label.append(tick,body);listBox.append(label);
 });
 paint();
}
function outputControls(rows,resolve,fromDetail){
 const area=node('div','','pp-output'),controls=node('div','','pp-actions');
 const formatLabel=node('label','Formato A4'),select=node('select');
 for(const [w,h] of Object.values(formats))select.add(new Option(w+' × '+h+' mm',String(w)));
 select.value=format;select.addEventListener('change',()=>{format=select.value});
 formatLabel.append(select);controls.append(formatLabel);
 const values=totals(rows),owner=session(),saved=JSON.stringify(rows);
 const status=node('small','','pp-note');status.setAttribute('role','status');
 const check=()=>{
  if(!area.isConnected||owner!==session()||!orderEditorAvailableV2()||localAccountMismatchV1()||
   (fromDetail&&!document.getElementById('orderDialog')?.aeOrderEditor?.valid(rows[0].id)))
    throw Error('A sessão mudou. Abre novamente a lista.');
  if(fromDetail&&(orderDraftV2().length||window.hasPriceDraftV2?.()||window.hasAddDraftV2?.()))
   throw Error('Guarda primeiro as alterações da encomenda.');
  if(JSON.stringify(resolve())!==saved)throw Error('A encomenda mudou. Atualiza a lista antes de imprimir.');
 };
 function addPdf(kind,title){
  const n=values[kind];
  if(!n)return;
  const b=button(title+' · '+n,async()=>{
   const selected=select.value;
   try{
    check();
    const prefix=kind==='wicks'?'Pavio':'Preparacao';
    const file=rows.length===1?rows[0].id:rows[0].date;
    const filename='ArtEssencia_'+prefix+'_'+file.replace(/[^A-Za-z0-9_-]/g,'_')+'.pdf';
    controls.querySelectorAll('button,select').forEach(el=>{el.disabled=true});
    status.textContent='A gerar '+count(Math.ceil(n/24),'folha','folhas')+'…';
    const pdf=await labelsPdf(rows,kind,selected,check);
    check();downloadBlob(pdf,filename);
    status.textContent='PDF preparado. Imprime em A4 a 100%, sem ajustar à página.';
   }catch(error){status.textContent=error.message||'Não foi possível gerar as etiquetas.'}
   finally{controls.querySelectorAll('button,select').forEach(el=>{el.disabled=false})}
  });
  b.dataset.ppPdf=kind;
  b.setAttribute('aria-label',title+' · '+count(n,'etiqueta','etiquetas')+' · '+(rows.length===1?rows[0].id:'Seleção do dia'));
  controls.append(b);
 }
 addPdf('labels','PDF de preparação');addPdf('wicks','PDF de pavio');
 if(!values.labels)return null;
 area.append(controls,node('small','Uma etiqueta por unidade, até 24 por folha. Pavio apenas para velas com fragrância identificada.','pp-note'),status);
 return area;
}
function orderPanel(row,resolve,fromDetail){
 const host=node('details','','pp-order'),head=node('summary');
 host.open=fromDetail;
 const listBox=node('div','','pp-rows'),progress=node('span','','pp-progress');
 const checks=checklist(row);
 const sign=node('span','','pp-order-title');
 sign.append(node('strong',row.id+(row.time?' · '+row.time:'')),node('small',row.status+' · '+count(sum(row.products),'unidade','unidades')));
 head.append(sign,progress);host.append(head);
 if(row.standard)listBox.append(node('p',row.standard+' · apresentação incluída','pp-note'));
 for(const warning of row.warnings)listBox.append(node('p',warning,'pp-alert'));
 if(row.notes)listBox.append(node('p','Notas da encomenda · '+row.notes,'pp-note'));
 attachChecks(row,checks,host,listBox,progress,fromDetail);
 const controls=outputControls([row],()=>resolve().filter(r=>r.id===row.id),fromDetail);
 if(controls)listBox.append(controls);
 host.append(listBox);
 return host;
}
function show(host,resolve,detail=false){
 const returning=!host.querySelector('.pp-order');
 const expanded=new Set([...host.querySelectorAll('.pp-order[open]')].map(e=>e.dataset.orderId));
 host.replaceChildren();
 session();
 if(!orderEditorAvailableV2()||localAccountMismatchV1())return;
 const rows=resolve();
 if(!rows.length){
  if(!detail)host.append(node('p','Sem encomendas confirmadas, em produção ou prontas para esta seleção.','pp-note'));
  return;
 }
 const values=totals(rows);
 if(!detail){
  const header=node('div','','pp-summary');
  for(const [n,title] of [[values.orders,'Encomendas'],[values.make,'A produzir'],[values.pick,'A separar'],[values.pack,'Prontas a embalar']]){
   const card=node('div');card.append(node('strong',String(n)),node('span',title));header.append(card);
  }
  host.append(header);
 }
 host.append(node('p','Os vistos sincronizados aparecem nos teus dispositivos. Não alteram a encomenda nem o stock.','pp-note'));
 if(rows.length>1){
  const controls=outputControls(rows,resolve,false);
  if(controls)host.append(controls);
 }
 for(const row of rows){
  const card=orderPanel(row,resolve,detail);
  card.dataset.orderId=row.id;
  if(expanded.has(row.id)||rows.length===1)card.open=true;
  host.append(card);
 }
 refreshPanels(host,returning||detail);
}
function init(){
 const root=document.getElementById('production'),pack=document.getElementById('productionPackaging');
 if(!root||!pack||document.getElementById('preparationPackV1'))return;
 const section=pack.closest('.production-section-v1729'),detail=document.getElementById('orderDetail');
 const host=node('section','','pp-view');host.id='preparationPackV1';host.tabIndex=-1;
 const title=node('h3','Preparar e embalar'),content=node('div');
 host.append(title,content);pack.after(host);
 const daily=()=>model(dayOrders());
 const render=()=>{
  if(section?.hidden||!root.classList.contains('active')||!orderEditorAvailableV2()){content.replaceChildren();return}
  title.textContent='Preparar e embalar · '+dateText(document.getElementById('prodDate').value||todayISO());
  try{show(content,daily)}
  catch{content.replaceChildren(node('p','Não foi possível ler a seleção. Revê os artigos e as embalagens.','pp-alert'))}
 };
 const jump=button('Preparar e embalar',()=>{
  if(section?.hidden){
   const sections=[...section.parentElement.querySelectorAll(':scope > .production-section-v1729')];
   document.querySelectorAll('#aeProductionTabs button')[sections.indexOf(section)]?.click();
  }
  render();refreshPanels(host,true);
  const bar=document.querySelector('.app .topbar');
  const fixed=bar&&['fixed','sticky'].includes(getComputedStyle(bar).position);
  host.style.scrollMarginTop=(fixed?bar.offsetHeight+6:0)+'px';
  host.focus({preventScroll:true});host.scrollIntoView({block:'start'});
 });
 jump.id='ppOpenV1';
 root.querySelector('.prod-head-main > div:first-child')?.append(jump);
 const observer=new MutationObserver(render);
 observer.observe(pack,{childList:true});
 observer.observe(root,{attributes:true,attributeFilter:['class']});
 if(section)observer.observe(section,{attributes:true,attributeFilter:['hidden']});
 if(detail){
  const install=()=>{
   const layout=detail.querySelector('.ae-order-detail-layout');
   if(!layout||layout.querySelector('.pp-detail'))return;
   const id=detail.dataset.orderId;
   const getOrders=()=>list(db.orders).filter(o=>String(o.id)===id);
   const orders=getOrders();
   if(orders.length!==1||!active(orders[0]))return;
   const inner=node('div','','pp-view');
   const block=node('details','','ae-order-detail-section pp-detail');
   block.dataset.section='Preparar e embalar';
   block.append(node('summary','Preparar e embalar · Etiquetas'),inner);
   const anchor=layout.querySelector('[data-section="Materiais previstos"]')||layout.querySelector('[data-section="Produtos"]');
   if(anchor)anchor.after(block);else layout.append(block);
   block.addEventListener('toggle',()=>{
    if(!block.open)return;
    try{show(inner,()=>model(getOrders()),true)}
    catch{inner.replaceChildren(node('p','Revê a ficha antes de preparar a encomenda.','pp-alert'))}
   });
  };
  new MutationObserver(install).observe(detail,{childList:true});
  document.getElementById('orderDialog')?.addEventListener('close',render);
  install();
 }
 const resume=()=>refreshPanels(document,true);
 document.addEventListener('visibilitychange',resume);
 window.addEventListener('online',resume);
 window.addEventListener('pageshow',e=>{if(e.persisted)resume()});
 const gate=document.getElementById('authGateV1880');
 if(gate)new MutationObserver(()=>{session();render()}).observe(gate,{attributes:true,attributeFilter:['class']});
 render();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
