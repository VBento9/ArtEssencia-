'use strict';
// Estes valores pertencem apenas à simulação em memória.
const el=id=>document.getElementById(id);
const product={code:'WM-ENSAIO',name:'Wax melt de ensaio'},box='Caixa de ensaio';
const recipe=[{item:'Cera',qty:7,unit:'g'},{item:'Fragrância',qty:.5,unit:'ml'},{item:'Invólucro individual',qty:1,unit:'un'}];
const library=['Coco','Framboesa e Baunilha','Caramelo, Framboesa e Baunilha','Coco e Cítricos','Peónia Exótica']
 .map((name,i)=>FragranceLedger.apply({id:'aroma-'+i,name,movements:[],catalogMinimumUnitsV1:0},
  {id:'ensaio-'+i,date:'2090-01-01',type:'refill',quantity:'20'}));
const db={orders:[],productionRuns:[],products:[product],productRecipes:{[product.code]:recipe},settings:{pricingHourlyRate:9},
 stock:[{name:'Cera',unit:'g',qty:350,unitCost:.01},{name:'Fragrância',unit:'ml',qty:100,unitCost:.15},
 {name:'Invólucro individual',unit:'un',qty:50,unitCost:.08},{name:box,unit:'un',qty:2,unitCost:.45}],
 packaging:[{name:box,cost:.45}]};
const money=v=>v.toLocaleString('pt-PT',{style:'currency',currency:'EUR'}),num=v=>v.toLocaleString('pt-PT',{maximumFractionDigits:2});
const count=()=>Number(el('count').value),integer=id=>el(id).validity.valid&&Number.isSafeInteger(el(id).valueAsNumber)?el(id).valueAsNumber:0;
let version=0,url=null,plan=null;
const quantities=[[2,1,1,1,0],[1,1,0,1,2]];
function node(tag,text,cls=''){
 const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;
}
function build(){
 el('boxes').replaceChildren();
 for(let b=0;b<count();b++){
  const article=node('article',''),head=node('div','','line'),badge=node('strong','','pill');
  badge.id='filled'+b;head.append(node('h2','Caixa '+(b+1)),badge);article.append(head);
  library.forEach((f,i)=>{
   const row=node('div','','row'),step=node('div','','step'),q=node('output',String(quantities[b][i]));
   const button=delta=>{
    const a=node('button',delta===1?'+':'−');
    a.setAttribute('aria-label',(delta===1?'Adicionar':'Retirar')+' uma dose de '+f.name+' na caixa '+(b+1));
    a.id=(delta===1?'plus':'minus')+b+'-'+i;
    a.onclick=()=>{quantities[b][i]+=delta;q.textContent=String(quantities[b][i]);update()};
    return a;
   };
   step.append(button(-1),q,button(1));row.append(node('span',f.name),step);article.append(row);
  });
  el('boxes').append(article);
 }
 update();
}
function invalidate(){
 version++;plan=null;el('render').disabled=true;el('pdf').hidden=true;el('pdf').removeAttribute('href');
 if(url)URL.revokeObjectURL(url);
 url=null;el('pages').replaceChildren();el('mix').replaceChildren();el('breakdown').replaceChildren();
}
function costs(order){
 const needs=productionOrderNeedsV12632(order),committed=productionCommittedNeedsV136();
 const materials=Object.entries(needs).map(([name,n])=>{
  const item=stockByName(name),reserved=committed[name]??0,problem=productionStockIssueV1(item,reserved);
  if(problem||item.qty-reserved<n)throw Error(problem||'O stock fictício não chega para '+name.toLowerCase()+'.');
  return name+' · '+num(n)+' '+item.unit;
 });
 const snapshots=order.thematicBoxes.map(b=>{
  const qty=b.waxMeltDosesV1.reduce((sum,d)=>sum+d.qty,0);
  const materialsCost=recipe.reduce((s,r)=>s+stockByName(r.item).unitCost*r.qty*qty,0);
  return window.aeBoxCostSnapshotV4([],{mode:'joint',materialsCost,productionMinutes:qty,packagingMinutes:2,energyCost:.1,otherCost:.2},b.box,0,0);
 });
 const target=el('margin').valueAsNumber,price=el('price').valueAsNumber;
 const total=snapshots.reduce((s,snap)=>s+snap.total,0);
 const info=node('p',materials.join(' · '));
 const lines=['Custo estimado de ensaio · '+money(total)];
 if(el('price').validity.valid&&Number.isFinite(price))lines.push('Margem simulada · '+num(aeActualMarginV1(total,price))+' %');
 if(el('margin').validity.valid&&Number.isFinite(target))lines.push('Preço para a margem indicada · '+money(aeSuggestedPriceV1(total,target)));
 el('breakdown').append(info,node('p',lines.join('  /  ')),
  node('p','A ficha fictícia usa 7 g de cera e 0,5 ml de fragrância por dose. Inclui um invólucro por dose, uma caixa por conjunto, mão de obra, energia e outros custos.','note'));
}
function update(){
 invalidate();
 const total=integer('total'),capacity=integer('capacity'),state=el('state');
 let sum=0;
 const boxes=quantities.slice(0,count()).map((row,b)=>{
  const filled=row.reduce((n,q)=>n+q,0);sum+=filled;
  el('filled'+b).textContent=filled+' de '+(capacity||'—')+' doses';
  el('filled'+b).className=filled>capacity?'pill warning':'pill';
  return {box,capacity,doses:row.map((qty,i)=>({id:library[i].id,qty})).filter(d=>d.qty>0)};
 });
 el('counter').textContent=sum+' / '+(total||'—')+' doses';
 for(let b=0;b<count();b++)quantities[b].forEach((v,i)=>{
  el('minus'+b+'-'+i).disabled=v===0;
  el('plus'+b+'-'+i).disabled=sum>=total||quantities[b].reduce((n,q)=>n+q,0)>=capacity;
 });
 try{
  if(!total||!capacity)throw Error('Indica números inteiros positivos para o total e para a capacidade.');
  if(total>capacity*count())throw Error('As caixas não têm capacidade para todas as doses.');
  if(boxes.some(b=>b.doses.reduce((n,d)=>n+d.qty,0)>capacity))throw Error('Retira as doses em excesso da caixa.');
  if(sum<total)throw Error(total-sum===1?'Falta distribuir uma dose.':'Faltam distribuir '+(total-sum)+' doses.');
  if(sum>total)throw Error('Retira '+(sum-total)+(sum-total===1?' dose.':' doses.'));
  const order=WaxMeltBoxes.plan({orderId:'ENSAIO-01',product,library,recipe,boxes,totalDoses:total,state:db});
  captureOrderTechnicalSnapshotV1757(order);
  const reopened=JSON.parse(JSON.stringify(order));
  costs(reopened);
  el('mix').append(node('p',reopened.items[0].fragranceSelectionV1.map(d=>d.qty+' × '+d.name).join(' · ')));
  state.className='good';state.textContent='Distribuição completa. Confere o cartão antes de imprimir.';
  plan=reopened;el('render').disabled=false;
 }catch(error){state.className='warning';state.textContent=error.message}
}
el('render').onclick=async()=>{
 if(!plan)return;
 const token=version;el('render').disabled=true;
 try{
  const {pages,pdf}=await WaxMeltCard.render(plan);
  if(token!==version)return;
  url=URL.createObjectURL(pdf);el('pdf').href=url;el('pdf').hidden=false;
  pages.forEach((canvas,i)=>canvas.setAttribute('aria-label',i?'Verso do cartão':'Frente do cartão'));
  el('pages').replaceChildren(...pages);el('pdf').focus();
 }catch(error){
  if(token!==version)return;
  el('state').className='warning';el('state').textContent=error.message;el('render').disabled=false;
 }
};
el('count').onchange=build;
for(const id of ['total','capacity','price','margin'])el(id).oninput=update;
el('restart').onclick=()=>location.reload();
build();
