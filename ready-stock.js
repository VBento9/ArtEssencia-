/* Produtos acabados: apenas sessões explícitas de stock, nunca inferidas de encomendas antigas. */
(function(){
 'use strict';
 function inventory(runs,orders){
  const result=new Map();
  for(const r of runs||[])if(r.kind==='ready_stock')for(const p of r.products||[]){
   if(!p.code||!Number.isSafeInteger(p.qty)||p.qty<=0)continue;
   const prev=result.get(p.code)||{made:0,sold:0,available:0};
   if(['loss','damage','correct_down'].includes(r.mode))prev.adjusted=(prev.adjusted||0)-p.qty;
   else if(r.mode==='correct_up')prev.adjusted=(prev.adjusted||0)+p.qty;
   else prev.made+=p.qty;
   result.set(p.code,prev);
  }
  for(const o of orders||[])if(o.source==='direct_sale'&&(!o.voidedAt||o.readyRestocked!==true))for(const l of o.items||[]){
   if(!l.readyStockTracked||!result.has(l.code)||!Number.isSafeInteger(l.qty)||l.qty<=0)continue;
   const balances=result.get(l.code);
   if(o.voidedAt)balances.damagedReturns=(balances.damagedReturns||0)+l.qty;
   else balances.sold+=l.qty;
  }
  for(const x of result.values())x.available=x.made+(x.adjusted||0)-x.sold-(x.damagedReturns||0);
  for(const o of orders||[]){
   if(['Cancelado','Cancelada','Entregue'].includes(o.status))continue;
   for(const i of o.items||[]){
    if(i.fulfillment!=='ready'||!i.readyStockTracked||!Number.isSafeInteger(i.qty)||i.qty<=0)continue;
    const x=result.get(i.code);if(!x)continue;
    if(x.physical==null)x.physical=x.available;
    x.reserved=(x.reserved||0)+i.qty;x.available=x.physical-x.reserved;
   }
  }
  return result;
 }
 // FIFO is a valuation view only. Unknown legacy costs are never inferred from today's recipe.
 function knownCost(v){return typeof v==='number'&&Number.isFinite(v)&&v>=0;}
 function productionCostSnapshot(mode,qty,materials,unitCosts,breakdown){
  if(mode!=='consume'||!Number.isSafeInteger(qty)||qty<1||!breakdown)return null;
  const entries=Object.entries(materials||{});
  if(!entries.length||entries.some(([name,n])=>!Number.isFinite(n)||n<=0||!knownCost(unitCosts?.[name])))return null;
  const extra=[breakdown.waste,breakdown.labor,breakdown.editionLabor,breakdown.energy,breakdown.fixed,breakdown.other];
  if(extra.some(v=>!knownCost(v)))return null;
  const materialUnit=entries.reduce((s,[name,n])=>s+n*unitCosts[name],0)/qty;
  const total=materialUnit+extra.reduce((s,n)=>s+n,0);
  if(!knownCost(total))return null;
  return {version:1,method:'production_snapshot',materials:materialUnit,waste:extra[0],labor:extra[1]+extra[2],energy:extra[3],fixed:extra[4],other:extra[5],unitCost:total,estimated:true};
 }
 function fifoValuation(runs,orders,code){
  const events=[],lots=[];let uncertain=false,sequence=0;
  function event(stamp,kind,qty,unitCost,id,snapshot=null){
   const t=Date.parse(stamp||'');
   if(!Number.isFinite(t)||!String(stamp).includes('T')){uncertain=true;return;}
   events.push({t,kind,qty,unitCost,id,snapshot,sequence:sequence++});
  }
  for(const r of runs||[])if(r.kind==='ready_stock')for(const p of r.products||[]){
   if(p.code!==code||!Number.isSafeInteger(p.qty)||p.qty<=0)continue;
   if(['loss','damage','correct_down'].includes(r.mode))event(r.createdAt,'out',p.qty,null,r.id);
   else{const snap=r.readyCostSnapshotV20261202;const value=r.mode==='consume'&&snap?.version===1&&knownCost(snap.unitCost)?snap.unitCost:null;event(r.createdAt,'in',p.qty,value,r.id,value===null?null:snap);}
  }
  for(const o of orders||[])if(o.source==='direct_sale')for(const l of o.items||[]){
   if(l.code!==code||!l.readyStockTracked||!Number.isSafeInteger(l.qty)||l.qty<=0)continue;
   event(o.deliveredAt,'out',l.qty,null,o.id);
   // Restocked returns without explicit lot attribution are kept as unvalued units.
   if(o.voidedAt&&o.readyRestocked===true)event(o.voidedAt,'in',l.qty,null,o.id);
  }
  events.sort((a,b)=>a.t-b.t||a.sequence-b.sequence);
  // Mesma regra da função FIFO do servidor. Duas entradas simultâneas
  // (por exemplo, uma peça e a oferta repostas juntas) não têm ordem certa.
  for(let i=1;i<events.length;i++)if(events[i].t===events[i-1].t&&
   (events[i].kind==='in'||events[i-1].kind==='in'))uncertain=true;
  for(const e of events){
   if(e.kind==='in'){lots.push({id:e.id,qty:e.qty,unitCost:e.unitCost,snapshot:e.snapshot});continue;}
   let left=e.qty;
   for(const lot of lots){const take=Math.min(lot.qty,left);lot.qty-=take;left-=take;if(!left)break;}
   if(left)uncertain=true;
  }
  const remaining=lots.filter(l=>l.qty>0),stock=inventory(runs,orders).get(code),balance=stock?.physical??stock?.available??0;
  const units=remaining.reduce((s,l)=>s+l.qty,0);
  if(units!==balance)uncertain=true;
  const unknown=remaining.reduce((s,l)=>s+(knownCost(l.unitCost)?0:l.qty),0);
  return {lots:remaining,units:balance,unknownUnits:uncertain?Math.max(0,balance):unknown,unitCost:!uncertain&&!unknown&&units>0?remaining.reduce((s,l)=>s+l.qty*l.unitCost,0)/units:null,uncertain};
 }
 function allocateSaleCost(valuation,qty){
  if(!Number.isSafeInteger(qty)||qty<1||!valuation||valuation.units<qty)throw Error('Peças prontas insuficientes.');
  if(valuation.uncertain)return {cost:null,readyCostStatusV20261202:'unknown',readyCostLotsV20261202:[]};
  let left=qty,total=0,materials=0,labor=0,fixed=0,other=0,unknown=false,knownQty=0;
  const allocations=[];
  for(const lot of valuation.lots){
   const take=Math.min(left,lot.qty);if(!take)continue;
   const s=lot.snapshot,values=[s?.materials,s?.waste,s?.labor,s?.energy,s?.fixed,s?.other];
   const valid=knownCost(lot.unitCost)&&values.every(knownCost)&&Math.abs(values.reduce((a,b)=>a+b,0)-lot.unitCost)<1e-7;
   allocations.push({runId:lot.id,qty:take,unitCost:valid?lot.unitCost:null});
   if(!valid)unknown=true;
   else{knownQty+=take;total+=take*lot.unitCost;materials+=take*s.materials;labor+=take*s.labor;fixed+=take*s.fixed;other+=take*(s.waste+s.energy+s.other);}
   left-=take;if(!left)break;
  }
  if(left||unknown)return {cost:null,readyCostStatusV20261202:'unknown',readyCostLotsV20261202:allocations,...(!left&&knownQty?{partialFifo:{qty:knownQty,materials,labor,fixed,other}}:{})};
  return {cost:total/qty,readyCostStatusV20261202:'fifo_estimated',readyCostLotsV20261202:allocations,costBreakdownSnapshotV1769:{version:1,materials:materials/qty,labor:labor/qty,fixed:fixed/qty,other:other/qty,total:total/qty,source:'ready_stock_fifo',estimated:true}};
 }
 function fragranceMaterial(item){
  return /^fragrancias?(?: |$)/.test(String(item||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' '));
 }
 function plan(product,qty,mode,recipes,stock,committed={}){
  if(!product?.code||!Number.isSafeInteger(qty)||qty<1||qty>100000||!['consume','partial','already','loss','damage','correct_down','correct_up'].includes(mode))throw Error('Selecione um produto, quantidade e modo válidos.');
  if(!['consume','partial'].includes(mode))return {};
  if(product.manufactured===false)throw Error('Este produto não está definido como fabricado.');
  const recipe=recipes[product.code];
  if(!Array.isArray(recipe)||!recipe.length)throw Error('Falta a ficha técnica de materiais.');
  const needs=Object.create(null);
  for(const r of recipe){
   const n=Number(r.qty);
   if(!r.item||!Number.isFinite(n)||n<=0)throw Error('Ficha técnica inválida.');
   needs[r.item]=(needs[r.item]||0)+n*qty;
  }
  if(mode==='partial'){
   const aroma=Object.keys(needs).filter(fragranceMaterial);
   if(!aroma.length)throw Error('A ficha não inclui fragrância.');
   for(const name of aroma)delete needs[name];
   if(!Object.keys(needs).length)throw Error('Não há outros materiais para descontar.');
  }
  for(const [name,need] of Object.entries(needs)){
   const rows=stock.filter(s=>s.name===name),have=rows.length===1?Number(rows[0].qty):NaN;
   if(!Number.isFinite(have)||have-(Number(committed[name])||0)+1e-8<need)throw Error('Stock insuficiente ou comprometido: '+name);
  }
  return needs;
 }
 // O custo inclui toda a ficha. Só o movimento físico exclui a fragrância.
 function partialDetails(product,n,recipes,stock,committed,breakdown){
  const needs=plan(product,n,'partial',recipes,stock,committed);
  const full=Object.create(null),costs=Object.create(null);
  for(const r of recipes[product.code]){
   const rows=stock.filter(s=>s.name===r.item);
   if(rows.length!==1||!knownCost(rows[0].unitCost))throw Error('Confirma o custo unitário de '+r.item+'.');
   if(fragranceMaterial(r.item)&&rows[0].unit!=='ml')throw Error('Confirma a unidade de fragrância em ml.');
   costs[r.item]=rows[0].unitCost;
   full[r.item]=(full[r.item]||0)+Number(r.qty)*n;
  }
  const snapshot=productionCostSnapshot('consume',n,full,costs,breakdown);
  if(!snapshot)throw Error('Confirma os custos da ficha antes de continuar.');
  return {needs,full,costs,snapshot};
 }
 function canRegularize(run,code,moves){
  return !!code&&run.kind==='ready_stock'&&run.mode==='already'&&!!run.id&&
   run.products?.length===1&&run.products[0].code===code&&Number.isSafeInteger(run.products[0].qty)&&run.products[0].qty>0&&
   run.fragranceLibraryPolicyV1==='already_accounted'&&Array.isArray(run.fragranceSelectionV1)&&run.fragranceSelectionV1.length>0&&
   run.materials&&Object.keys(run.materials).length===0&&!run.materialRegularizationV1&&
   !run.voidedAt&&!run.deletedAt&&!run.archivedAt&&!run.archived&&
   !(moves||[]).some(m=>m.productionRunId===run.id);
 }
 // A location is a distribution of available pieces. It is never a sale or a stock movement.
 function shopRows(db,shops,id){
  const stock=inventory(db.productionRuns,db.orders);
  const products=new Map((db.products||[]).map(p=>[p.code,p])),names=new Map(),used=new Map();
  for(const r of db.productionRuns||[])if(r.kind==='ready_stock')for(const p of r.products||[])if(p.name)names.set(p.code,p.name);
  const selected=new Map(),assignments=new Map();
  for(const shop of shops)for(const item of shop.items){
   if(!Number.isSafeInteger(item.qty)||item.qty<1)throw Error('Distribuição inválida. Verifica as quantidades guardadas.');
   used.set(item.code,(used.get(item.code)||0)+item.qty);
   if(!assignments.has(item.code))assignments.set(item.code,[]);
   assignments.get(item.code).push({shop,item});
   if(shop.id===id)selected.set(item.code,item);
  }
  return [...new Set([...stock.keys(),...used.keys()])].map(code=>{
   const p=products.get(code),balance=stock.get(code)||{},current=selected.get(code);
   const available=Math.max(0,balance.available||0),assigned=used.get(code)||0,qty=current?.qty||0;
   const signature=[balance.sold||0,balance.adjusted||0,balance.damagedReturns||0].join('/');
   // O total geral é conhecido após uma quebra. Só a conferência das
   // lojas distingue uma peça perdida na loja de uma peça sem local.
   const seen=new Set(),pending=new Map();
   for(const {shop,item} of assignments.get(code)||[]){
    if(item.signature!==signature||seen.has(shop.id))pending.set(shop.id,shop.name);
    seen.add(shop.id);
   }
   const price=p?.price;
   const cents=price!=null&&String(price).trim()!==''&&Number.isFinite(+price)&&+price>=0?Math.round(+price*100):null;
   return {code,name:p?.name||names.get(code)||code,cents,available,assigned,qty,signature,pendingShops:[...pending.values()],
    max:Math.max(0,available-assigned+qty),review:pending.has(id)};
  }).filter(r=>r.available||r.assigned).sort((a,b)=>a.name.localeCompare(b.name,'pt'));
 }
 function editShop(db,shops,id,name,values,consignment=false){
  name=name.trim().replace(/\s+/g,' ');
  if(!name||name.length>60)throw Error('Indica o nome da loja com até 60 caracteres.');
  if(shops.some(s=>s.id!==id&&s.name.localeCompare(name,'pt',{sensitivity:'base'})===0))throw Error('Já existe uma loja com esse nome.');
  const items=[];
  for(const row of shopRows(db,shops,id)){
   const qty=values.get(row.code)??row.qty;
   if(!Number.isSafeInteger(qty)||qty<0||qty>row.max)throw Error(row.name+' · indica entre 0 e '+row.max+' unidades.');
   if(qty)items.push({code:row.code,qty,signature:row.signature});
  }
  return [...shops.filter(s=>s.id!==id),{id,name,items,consignment}].sort((a,b)=>a.name.localeCompare(b.name,'pt'));
 }
 // Mudar a distribuição em memória uma única vez. Não recalcular a contagem de outras fichas.
 function transferStock(db,shops,code,from,to,qty){
  if(!Number.isSafeInteger(qty)||qty<1)throw Error('Indica um número inteiro de unidades, a partir de 1.');
  if(!from||!to||from===to||[from,to].some(id=>id!=='free'&&shops.filter(s=>s.id===id).length!==1))
   throw Error('Escolhe locais de origem e destino diferentes.');
  const row=shopRows(db,shops,from).find(r=>r.code===code);
  if(!row||row.assigned>row.available)throw Error('Revê a distribuição deste artigo.');
  for(const s of shops){
   const matches=s.items.filter(i=>i.code===code);
   if(matches.length>1||matches.some(i=>i.signature!==row.signature))
    throw Error('Confirma a contagem de '+row.name+' em '+s.name+' antes de transferir.');
  }
  const units=id=>id==='free'?row.available-row.assigned:shops.find(s=>s.id===id).items.find(i=>i.code===code)?.qty||0;
  const origin=units(from),destination=units(to);
  if(qty>origin)throw Error('Só há '+origin+' un. na origem. Revê a quantidade.');
  const next=shops.map(s=>{
   if(s.id!==from&&s.id!==to)return s;
   const n=s.id===from?origin-qty:destination+qty;
   const items=s.items.filter(i=>i.code!==code);
   if(n)items.push({...s.items.find(i=>i.code===code),code,qty:n,signature:row.signature});
   return {...s,items};
  });
  return {next,origin,destination,total:row.available,name:row.name};
 }
 // O produto pago e a oferta podem sair da mesma referência. O servidor
 // confirma novamente a contagem na transação que regista a venda.
 function saleLocations(db,shops,lines){
  if(!shops?.length||!lines.length)return [];
  const ready=inventory(db.productionRuns,db.orders),wanted=new Map();
  for(const line of lines){
   if(!ready.has(line.code))continue;
   const qty=(wanted.get(line.code)||0)+line.qty;
   if(!Number.isSafeInteger(qty)||qty<1)throw Error('Confirma a quantidade de '+line.name+'.');
   wanted.set(line.code,qty);
  }
  if(!wanted.size)return [];
  const rows=new Map(shopRows(db,shops,'all').map(r=>[r.code,r]));
  return Array.from(wanted,([code,qty])=>{
   const row=rows.get(code),name=row?.name||code;
   const options=[],ids=new Set(['free','all','new','']);
   let review=!row||row.assigned>row.available;
   for(const shop of shops){
    const items=shop.items.filter(i=>i.code===code);
    if(ids.has(shop.id)||!shop.id||items.length>1||items.some(i=>i.signature!==row?.signature))review=true;
    ids.add(shop.id);
    if(items.length)options.push({id:shop.id,name:shop.name,available:items[0].qty,consignment:shop.consignment===true});
   }
   if(row&&row.available>row.assigned)options.push({id:'free',name:'Por distribuir',available:row.available-row.assigned});
   const error=review?'Confirma a contagem em Produtos acabados → Lojas e PDF.':
    !options.some(o=>o.available>=qty)?'Nenhum local tem '+qty+' un. Reduz a quantidade ou transfere primeiro as peças.':'';
   return {code,name,qty,options:review?[]:options,error};
  });
 }
 function reviewMessage(row){return 'Confirma a contagem de '+row.name+' em '+row.pendingShops.join(', ')+'.'}
 function stockReport(db,shops,id,prices){
  const shop=shops.find(s=>s.id===id);
  if(!shop&&id!=='all'&&id!=='free')throw Error('Guarda a loja antes de gerar o PDF.');
  const rows=[];let units=0,total=0;
  for(const row of shopRows(db,shops,id)){
   if(id!=='all'&&row.assigned>row.available&&(row.qty||id==='free'))throw Error('Revê a distribuição de '+row.name+'. Há mais peças distribuídas do que disponíveis.');
   if(id==='free'&&row.pendingShops.length)throw Error(reviewMessage(row));
   if(shop&&row.review)throw Error('O stock mudou. Confirma as quantidades desta loja e guarda novamente.');
   const qty=id==='all'?row.available:id==='free'?row.available-row.assigned:row.qty;
   if(!qty)continue;
   if(prices&&(row.cents===null||!Number.isSafeInteger(row.cents*qty)))throw Error('PVP indisponível para '+row.name+'. Revê o preço ou oculta os preços.');
   rows.push({code:row.code,name:row.name,qty,...(prices?{cents:row.cents}:{} )});
   units+=qty;if(prices)total+=qty*row.cents;
  }
  if(!rows.length)throw Error('Não há peças disponíveis nesta seleção.');
  return {title:shop?.name||(id==='all'?'Inventário geral':'Por distribuir'),shop:!!shop,consignment:!!shop?.consignment,rows,units,prices,...(prices?{total}:{})};
 }
 function inventoryPDF(report,date){
  const {title,rows,units,prices,total}=report, pages=[];
  let page,y;
  const money=n=>(n/100).toLocaleString('pt-PT',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
  const ink='0.22 0.15 0.11 rg',muted='0.39 0.33 0.28 rg',green='0.18 0.31 0.25 rg';
  function rect(x,y,w,h,c){page.push(c+' '+x+' '+y+' '+w+' '+h+' re f')}
  function width(s,size){return Array.from(s).reduce((n,c)=>n+(/[MW@%]/.test(c)?.97:/[ilI., ']/.test(c)?.31:/[A-ZÀ-Ü]/.test(c)?.78:.58),0)*size}
  function line(x,y,s,size=10,bold=false,color=ink,max=520){
   const f=Math.min(size,size*max/Math.max(1,width(s,size)));
   page.push(color+' '+pdfText(x,y,s,+f.toFixed(2),bold?'F2':'F1'));
  }
  function wrap(s,max,size){
   let part='',lines=[];
   for(const word of String(s).trim().split(/\s+/)){
    if(part&&width(part+' '+word,size)>max){lines.push(part);part=''}
    if(part)part+=' ';
    for(const c of word){if(width(part+c,size)>max){lines.push(part);part=''}part+=c}
   }
   lines.push(part);return lines
  }
  function start(){
   page=[];pages.push(page);
   rect(36,799,523,2,green);line(36,773,'ArtEssencia',17,true);
   line(431,775,date.split('-').reverse().join('/'),10,true,muted);
   line(36,738,report.consignment?'INVENTÁRIO EM LOJA · À CONSIGNAÇÃO':report.shop?'INVENTÁRIO EM LOJA':'INVENTÁRIO DE PRODUTOS ACABADOS',9,true,green);
   y=710;
   for(const t of wrap(title,520,21)){line(36,y,t,21,true);y-=24}
   y-=6;
   line(36,y,rows.length+(rows.length===1?' referência':' referências')+'  /  '+units+(units===1?' unidade':' unidades'),10,false,muted);
   if(prices)line(360,y,'Total a PVP   '+money(total),11,true,green,198);
   y-=34;rect(36,y,523,24,green);
   for(const [x,t] of [[45,'Referência'],[150,'Produto'],[prices?350:493,'Qtd.'],...(prices?[[397,'PVP unitário'],[475,'Valor total']]:[])])line(x,y+8,t,9,true,'1 1 1 rg');
  }
  start();
  rows.forEach((r,i)=>{
   const a=wrap(r.code,96,8),b=wrap(r.name,prices?189:332,10);
   let count=Math.max(a.length,b.length),offset=0;
   while(offset<count){
    if(y<100)start();
    const length=Math.min(count-offset,Math.floor((y-72)/13));
    const height=length*13+14;
    if(i%2===0)rect(36,y-height,523,height,'0.965 0.953 0.928 rg');
    for(let n=0;n<length;n++){
     if(a[offset+n])line(45,y-16-n*13,a[offset+n],8,false,muted,96);
     if(b[offset+n])line(150,y-16-n*13,b[offset+n],10,false,ink,prices?189:332);
    }
    if(!offset){
     line(prices?350:493,y-16,r.qty.toLocaleString('pt-PT')+' un.',10,true,ink,42);
     if(prices){line(397,y-16,money(r.cents),9,false,ink,73);line(475,y-16,money(r.cents*r.qty),9,true,ink,80)}
    }
    y-=height;offset+=length;
   }
  });
  const objects=['','',''],kids=[];
  pages.forEach((commands,i)=>{
   page=commands;rect(36,49,523,1,green);
   line(36,31,'Produtos acabados por vender'+(prices?' · Valores a preço de venda ao público':''),8,false,muted);
   line(482,31,'Pág. '+(i+1)+' / '+pages.length,8,true);
   const body=commands.join('\n'),stream=objects.length;
   objects.push('<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream');
   kids.push(objects.length+' 0 R');
   objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> >> >> /Contents '+stream+' 0 R >>');
  });
  objects[1]='<< /Type /Catalog /Pages 2 0 R >>';objects[2]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+kids.length+' >>';
  let out='%PDF-1.4\n',xref='0000000000 65535 f \n';
  for(let n=1;n<objects.length;n++){xref+=String(out.length).padStart(10,'0')+' 00000 n \n';out+=n+' 0 obj\n'+objects[n]+'\nendobj\n'}
  out+='xref\n0 '+objects.length+'\n'+xref+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+out.length+'\n%%EOF';
  return new Blob([out],{type:'application/pdf'});
 }
 if(typeof module!=='undefined'&&module.exports){module.exports={shopRows,editShop,transferStock,saleLocations,stockReport,inventoryPDF,inventory,plan,productionCostSnapshot,fifoValuation,allocateSaleCost,partialDetails,canRegularize};return}
 if(typeof productionPendingRpcV20261202==='function'){
  const previousRpc=productionPendingRpcV20261202;
  productionPendingRpcV20261202=function(pending){
   if(pending?.kind==='ready_stock'&&pending.rpcVersion===3&&pending.args?.p_run?.partialMaterialsV1==='fragrance')return 'artessencia_register_ready_partial_v1';
   return previousRpc.apply(this,arguments);
  };
 }
 window.readySaleLocationsV1=lines=>saleLocations(db,db.settings?.readyShopsV1,lines);
 window.readyStockInventory=()=>inventory(db.productionRuns,db.orders);
 // Indícios do histórico local. A quantidade elegível vem sempre da consulta de reserva.
 window.readyStockNotesV1=()=>{
  const notes=new Map(),shops=db.settings?.readyShopsV1||[];
  for(const r of db.productionRuns||[]){
   if(r.kind!=='ready_stock'||r.mode!=='correct_up')continue;
   for(const p of r.products||[])if(p.code&&p.qty>0)
    notes.set(p.code,'Há entradas por ajuste. O ajuste, por si só, não identifica a fragrância. Confere o lote original sem repetir a entrada ou o consumo.');
  }
  if(shops.length)for(const r of shopRows(db,shops,'all')){
   if(!r.assigned)continue;
   const review=r.pendingShops.length||r.assigned>r.available;
   const text='Distribuição por lojas · '+r.assigned+(review?' un. · Por conferir.':' un.');
   notes.set(r.code,[text,notes.get(r.code)].filter(Boolean).join(' '));
  }
  return notes;
 };
 window.readyStockValuationV20261202=code=>fifoValuation(db.productionRuns,db.orders,code);
 window.readyStockSaleCostV20261202=(code,qty)=>allocateSaleCost(window.readyStockValuationV20261202(code),qty);
 let dialog,busy=false,fragranceDraft=null;
 const el=id=>document.getElementById(id);
 const auth=()=>unlocked===true&&(!el('authGateV1880')||el('authGateV1880').classList.contains('hidden'));
 const selected=()=> (db.products||[]).find(p=>p.code===el('readyProduct').value&&productUsableV1803(p));
 const qty=()=>Number(el('readyQty').value);
 const mode=()=>el('readyMode').value;
 // A contagem depende das encomendas e dos movimentos. Uma leitura parcial
 // não permite inferir quantas peças podem ser vendidas ou transferidas.
 let refreshing=false,resumeShops;
 const unconfirmed=()=>refreshing||!!window.aeStockReadPendingV1?.();
 function syncAccess(){
  const body=dialog.querySelector('.ready-body'),notice=el('readySyncNotice');
  const blocked=unconfirmed(),resume=body.hidden&&!blocked;
  body.hidden=blocked;notice.hidden=!blocked;
  if(blocked){
   for(const id of ['readySubmit','rsMove','rsSave','rsPdf'])el(id).disabled=true;
   dialog.scrollTop=0;return;
  }
  if(!resume)return;
  renderOptions();
  if(!el('readyInventory').hidden)renderList();
  if(!el('readyShops').hidden)resumeShops();
 }
 function mountSync(){
  const notice=document.createElement('section');
  notice.id='readySyncNotice';notice.className='card';notice.hidden=true;
  notice.innerHTML='<h3>Stock por confirmar</h3><p role="status">Faltam dados para confirmar as quantidades. Atualiza antes de mover peças, guardar uma contagem ou gerar o PDF.</p><button class="btn primary" type="button" id="readyRetryStock">Atualizar disponibilidade</button>';
  dialog.append(notice);
  const button=el('readyRetryStock'),message=notice.querySelector('p');
  button.onclick=async()=>{
   if(refreshing||busy||!auth()||!window.aeStockReadPendingV1?.())return;
   refreshing=true;button.disabled=true;button.textContent='A atualizar…';
   let reason='Não foi possível confirmar o stock. Verifica a ligação e tenta novamente.';
   try{reason=await confirmReadyAvailabilityV1()||reason}
   catch{/* Uma consulta incompleta mantém as ações protegidas. */}
   finally{
    refreshing=false;button.disabled=false;button.textContent='Atualizar disponibilidade';
    if(dialog.open&&auth()){
     syncAccess();
     if(unconfirmed())message.textContent=reason;
    }
   }
  };
  window.addEventListener('ae-stock-read-change',()=>{if(dialog.open)syncAccess()});
 }
 function mountShops(){
  const section=document.createElement('section');section.id='readyShops';section.hidden=true;
  section.innerHTML=`
   <h3>Inventário por loja</h3>
   <div class="rs-pick"><label>Local<select id="rsLocation"></select></label><button type="button" class="btn" id="rsNew">+ Nova loja</button></div>
   <details id="rsTransfer">
    <summary>Transferir peças entre locais</summary>
    <label>Produto acabado<select id="rsProduct"></select></label>
    <div class="rs-places">
     <label>Origem<select id="rsFrom"></select></label>
     <label>Destino<select id="rsTo"></select></label>
     <label>Quantidade (un.)<input type="number" id="rsQty" inputmode="numeric" min="1" step="1" aria-describedby="rsEffect"></label>
    </div>
    <div id="rsEffect" role="status"></div>
    <div class="rs-buttons ae-edit-actions">
     <button type="button" id="rsCancel" class="btn">Cancelar</button>
     <button type="button" id="rsMove" class="btn primary" disabled>Confirmar transferência</button>
    </div>
   </details>
   <div id="rsEdit">
    <label>Nome da loja / ponto de venda<input id="rsName" maxlength="60" placeholder="Ex. Estúdio do Fundão"></label>
    <label class="ready-confirm"><input type="checkbox" id="rsConsign"> À consignação</label>
    <small>Indica quantas peças estão agora nesta loja. Usa 0 para retirar unidades. Esta distribuição não regista vendas nem movimenta a caixa.</small>
   </div>
   <div class="rs-actions">
    <strong id="rsTotal"></strong>
    <label class="ready-confirm"><input type="checkbox" id="rsPrices" checked> Incluir PVP e totais no PDF</label>
    <div class="rs-buttons"><button type="button" class="btn" id="rsSave">Guardar loja e quantidades</button><button type="button" class="btn primary" id="rsPdf">Gerar PDF</button></div>
    <div id="rsMessage" role="status"></div>
   </div>
   <label>Pesquisar produto<input type="search" id="rsSearch" placeholder="Nome ou referência"></label>
   <small>A pesquisa só filtra o ecrã. O PDF inclui todos os artigos do local escolhido.</small>
   <div id="rsRows"></div>`;
  el('readyInventory').after(section);
  const shops=()=>db.settings?.readyShopsV1||[];
  const msg=(t,saved=false)=>{el('rsMessage').textContent=t;el('rsMessage').dataset.saved=String(saved)};
  let id='all',base='',rows=[],inputs=[],dirty=false;
  const editing=()=>id!=='all'&&id!=='free';
  const values=()=>new Map(inputs.map(({item,input})=>[item.code,input.value===''&&!input.validity.badInput?0:input.valueAsNumber]));
  const stamp=()=>JSON.stringify([shops(),shopRows(db,shops(),id)]);
  const hasMove=()=>!!el('rsQty').value||el('rsQty').validity.badInput;
  const canLeave=()=>!(dirty||hasMove())||confirm('Descartar as alterações por guardar no inventário?');
  const filter=()=>{
   const q=el('rsSearch').value.toLocaleLowerCase('pt').trim();
   for(const node of el('rsRows').children)node.hidden=!node.dataset.label.includes(q)
  };
  function total(){
   const amounts=values();let n=0,value=0,invalid=false,missing=false;
   for(const r of rows){
    const qty=editing()?amounts.get(r.code):id==='all'?r.available:r.available-r.assigned;
    if(!Number.isSafeInteger(qty)||qty<0||editing()&&qty>r.max)invalid=true;
    if(qty&&r.cents===null)missing=true;
    n+=qty;value+=qty*r.cents;
   }
   const pending=id==='free'&&rows.some(r=>r.pendingShops.length);
   el('rsTotal').textContent=invalid?'Revê as quantidades':pending?'Contagem por confirmar':n+(n===1?' unidade':' unidades')+(el('rsPrices').checked?(missing?' · PVP em falta':' · '+euro(value/100)+' a PVP'):'');
   el('rsPdf').disabled=dirty||invalid||pending||!n||!!(editing()&&rows.some(r=>r.review));
  }
  function changed(){
   dirty=true;
   msg(hasMove()?'Cancela primeiro a transferência por guardar.':'Guarda a loja antes de gerar o PDF ou transferir peças.');
   for(const {item,input} of inputs){
    const invalid=!input.validity.valid;input.setAttribute('aria-invalid',String(invalid));
    input.parentElement.firstChild.textContent=invalid?'0 a '+item.max+' un.':'Máx. '+item.max+' un.';
   }
   total();previewTransfer();
  }
  function load(next){
   id=next;dirty=false;inputs=[];base=stamp();rows=shopRows(db,shops(),id);
   const shop=shops().find(s=>s.id===id),pick=el('rsLocation'),host=el('rsRows');
   pick.replaceChildren(new Option('Inventário geral','all'),new Option('Por distribuir','free'));
   for(const s of shops())pick.add(new Option(s.name,s.id));
   if(id==='new')pick.add(new Option('Nova loja','new'));
   pick.value=id;el('rsName').value=shop?.name||'';el('rsConsign').checked=!!shop?.consignment;
   el('rsTransfer').hidden=id==='new'||!shops().length||!rows.length;
   el('rsTransfer').open=false;el('rsQty').value='';
   el('rsProduct').replaceChildren(new Option('Escolher produto',''),...rows.map(r=>new Option(r.name+' · '+r.code,r.code)));
   for(const select of [el('rsFrom'),el('rsTo')]){
    select.replaceChildren(new Option('Por distribuir','free'),...shops().map(s=>new Option(s.name,s.id)));
   }
   el('rsFrom').value=shop?.id||'free';
   el('rsTo').value=shop?'free':shops()[0]?.id||'free';
   previewTransfer();
   el('rsSearch').value='';el('rsEdit').hidden=el('rsSave').hidden=!editing();
   host.replaceChildren();let excess=false,review=false;
   for(const item of rows){
    const here=editing()?item.qty:id==='all'?item.available:item.available-item.assigned;
    const pending=!editing()&&(item.pendingShops.length>0||item.assigned>item.available);
    if(!editing()&&here===0&&!pending)continue;
    const node=document.createElement('div'),info=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small');
    node.className='rs-line';node.dataset.label=(item.name+' '+item.code).toLocaleLowerCase('pt');
    name.textContent=item.name;
    meta.textContent=item.code+' · '+(item.cents===null?'Sem PVP':euro(item.cents/100))+' · '+item.available+' un. em stock';
    info.append(name,meta);node.append(info);
    const alert=document.createElement('small');
    if(item.assigned>item.available){
     alert.textContent='Excesso de '+(item.assigned-item.available)+' un. · '+shops().filter(s=>s.items.some(x=>x.code===item.code)).map(s=>s.name).join(', ');
     excess=true
    }else if(pending){alert.textContent='Confirma a contagem em '+item.pendingShops.join(', ')+'.';review=true}
    else if(item.review){alert.textContent='Movimento de stock · confirma a contagem';review=true}
    if(alert.textContent){alert.className='rs-alert';info.append(alert)}
    if(editing()){
     const label=document.createElement('label'),input=document.createElement('input');
     label.textContent='Máx. '+item.max+' un.';input.type='number';input.inputMode='numeric';input.min='0';input.max=String(item.max);input.step='1';input.value=String(item.qty);
     input.setAttribute('aria-label',item.name+' · unidades na loja');input.oninput=changed;
     inputs.push({input,item});label.append(input);node.append(label)
    }else{
     const amount=document.createElement('b');amount.textContent=id==='free'&&pending?'Por rever':Math.max(0,here)+' un.';node.append(amount);
     if(id==='all'&&!pending){
      const distribution=shops().flatMap(s=>s.items.filter(i=>i.code===item.code).map(i=>s.name+' · '+i.qty+' un.'+(s.consignment?' à consignação':'')));
      if(distribution.length){const where=document.createElement('small');where.textContent=distribution.join(' / ')+' / Por distribuir · '+(item.available-item.assigned)+' un.';info.append(where)}
     }
    }
    host.append(node)
   }
   if(!host.childElementCount)host.textContent='Não há peças disponíveis neste local.';
   msg(excess?'Há peças em excesso. Reduz as quantidades nas lojas indicadas.':review?(editing()?'Confere as unidades e toca em «Guardar loja e quantidades».':'Em «Local», escolhe cada loja indicada. Confere as unidades e toca em «Guardar loja e quantidades».'):editing()?'As vendas com local de saída atualizam a contagem desta loja.':'');
   total();
  }
  function check(){
   if(unconfirmed())throw Error('Atualiza a disponibilidade antes de continuar.');
   if(!auth()||busy||productionBlockedV1926())throw Error('Aguarda a confirmação dos movimentos de stock.');
   if(stamp()!==base)throw Error('Os dados mudaram. Volta a abrir o inventário e confirma as quantidades.');
   if(cloudMeta().conflict||cloudConflict||cloudHydrating||cloudValidationFailureV19131||localSaveFailedV1926)throw Error('Confirma a sincronização antes de continuar.');
  }
  function previewTransfer(){
   const product=el('rsProduct'),from=el('rsFrom'),to=el('rsTo'),n=el('rsQty'),effect=el('rsEffect');
   el('rsMove').disabled=true;el('rsSave').disabled=hasMove();n.removeAttribute('aria-invalid');
   effect.textContent='Só muda a localização. Sem venda nem movimento de Caixa.';
   n.disabled=dirty&&!hasMove();
   if(dirty){effect.textContent=hasMove()?'Cancela esta transferência e guarda a contagem da loja.':'Guarda primeiro a contagem da loja.';return}
   if(!product.value){effect.textContent='Escolhe um produto para ver a distribuição. Sem venda nem movimento de Caixa.';return}
   const row=rows.find(r=>r.code===product.value);
   if(!row||row.assigned>row.available||row.pendingShops.length){
    n.removeAttribute('max');n.disabled=true;
    effect.textContent=row?.pendingShops.length?reviewMessage(row):'Revê a distribuição deste artigo.';
    return;
   }
   const available=from.value==='free'?row.available-row.assigned:shops().find(s=>s.id===from.value)?.items.find(i=>i.code===product.value)?.qty||0;
   n.max=String(Math.max(0,available));
   if(!hasMove()){effect.textContent='Na origem · '+Math.max(0,available)+' un. disponíveis. Sem venda nem movimento de Caixa.';return}
   try{
    const quantity=n.valueAsNumber,plan=transferStock(db,shops(),product.value,from.value,to.value,quantity);
    effect.textContent=plan.name+' · '+quantity+' un.\n'+from.selectedOptions[0].text+' · '+plan.origin+' → '+(plan.origin-quantity)+' un.\n'+to.selectedOptions[0].text+' · '+plan.destination+' → '+(plan.destination+quantity)+' un.\nTotal inalterado · '+plan.total+' un.\nSem venda nem movimento de Caixa.';
    el('rsMove').disabled=false;
    return plan;
   }catch(error){
    if(!n.validity.valid)n.setAttribute('aria-invalid','true');
    effect.textContent=error.message;
   }
  }
  for(const field of ['rsProduct','rsFrom','rsTo'])el(field).onchange=previewTransfer;
  el('rsQty').oninput=previewTransfer;
  el('rsCancel').onclick=()=>{
   if(hasMove()&&!confirm('Descartar esta transferência por guardar?'))return;
   el('rsQty').value='';el('rsTransfer').open=false;previewTransfer();if(dirty)changed();
  };
  el('rsMove').onclick=()=>{
   if(el('rsMove').disabled||dirty)return;
   try{
    check();
    const plan=previewTransfer();if(!plan)return;
    el('rsMove').disabled=true;
    const summary=el('rsQty').value+' un. de '+plan.name+' · '+el('rsFrom').selectedOptions[0].text+' → '+el('rsTo').selectedOptions[0].text;
    db.settings.readyShopsV1=plan.next;
    if(!save('none'))return void(el('rsEffect').textContent='Gravação local por confirmar. Mantém a aplicação aberta e verifica a recuperação antes de repetir.');
    load('all');msg('Guardado neste dispositivo. '+summary+'. Total inalterado · '+plan.total+' un. Sem venda nem movimento de Caixa.',true);
   }catch(error){el('rsEffect').textContent=error.message;el('rsMove').disabled=true}
  };
  el('rsLocation').onchange=e=>{if(canLeave())load(e.target.value);else e.target.value=id};
  el('rsNew').onclick=()=>{if(canLeave()){load('new');el('rsName').focus()}};
  el('rsName').oninput=el('rsConsign').onchange=changed;
  el('rsSearch').oninput=filter;el('rsPrices').onchange=total;
  el('rsSave').onclick=()=>{
   try{
    check();
    const key=id==='new'?uid('LOJA'):id;
    const next=editShop(db,shops(),key,el('rsName').value,values(),el('rsConsign').checked);
    db.settings=db.settings||{};db.settings.readyShopsV1=next;
    if(!save('none'))return msg('Gravação local por confirmar. Mantém a aplicação aberta e verifica a recuperação.');
    load(key);msg('Contagem guardada neste dispositivo. Consulta a confirmação em Cloud Sync.',true);
   }catch(e){msg(e.message)}
  };
  el('rsPdf').onclick=()=>{
   try{
    check();if(dirty)return msg('Guarda as quantidades primeiro.');
    const report=stockReport(db,shops(),id,el('rsPrices').checked),date=todayISO();
    const slug=report.title.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'_');
    downloadPdfBlob(()=>inventoryPDF(report,date),'ArtEssencia_Inventario_'+slug+'_'+date+(report.prices?'':'_sem_precos')+'.pdf');
   }catch(e){msg(e.message)}
  };
  // Recalcular limites e totais a partir das duas leituras completas.
  // Apenas as quantidades de facto editadas passam para a nova contagem.
  resumeShops=()=>{
   const oldShop=JSON.parse(base)[0].find(s=>s.id===id);
   const transfer=el('rsTransfer').open||hasMove();
   const saved=['rsProduct','rsFrom','rsTo','rsQty','rsSearch'].map(key=>[key,el(key).value]);
   const name=el('rsName').value,consign=el('rsConsign').checked,edited=dirty;
   const changes=new Map(inputs.filter(({item,input})=>input.value!==String(item.qty)).map(({item,input})=>[item.code,input.value]));
   const removed=editing()&&id!=='new'&&!shops().some(s=>s.id===id);
   load(removed?'all':id);
   if(removed){msg('A loja foi removida. Confirma a distribuição antes de continuar.');return}
   if(edited){
    if(name!==(oldShop?.name||''))el('rsName').value=name;
    if(consign!==!!oldShop?.consignment)el('rsConsign').checked=consign;
    for(const {item,input} of inputs)if(changes.has(item.code))input.value=changes.get(item.code);
    changed();msg('Stock atualizado. Revê os valores que editaste antes de guardar.');
   }
   if(transfer&&!el('rsTransfer').hidden){
    el('rsTransfer').open=true;
    for(const [key,value] of saved)el(key).value=value;
    previewTransfer();
   }
  };
  const tab=document.createElement('button');tab.type='button';tab.id='rsTab';tab.className='btn';tab.textContent='Lojas e PDF';el('readyInventoryTab').after(tab);
  tab.onclick=()=>{
   if(!auth()||busy||unconfirmed()||!section.hidden)return;
   el('readyInventory').hidden=el('readyForm').hidden=true;section.hidden=false;
   tab.setAttribute('aria-pressed','true');for(const k of ['readyInventoryTab','readyRegisterTab'])el(k).setAttribute('aria-pressed','false');
   load('all');
  };
  for(const key of ['readyClose','readyInventoryTab','readyRegisterTab'])el(key).addEventListener('click',e=>{
   if(!section.hidden&&!canLeave())e.stopImmediatePropagation();
  },true);
  dialog.addEventListener('cancel',e=>{if(!section.hidden&&!canLeave())e.preventDefault()});
  dialog.addEventListener('close',()=>{section.hidden=true;dirty=false;el('rsQty').value=''});
 }
 function mount(){
  if(dialog)return;
  dialog=document.createElement('dialog');dialog.id='readyStockDialog';dialog.className='ae-edit-dialog';
  dialog.innerHTML='<header><div><small>PRODUÇÃO PARA STOCK</small><h2>Produtos acabados</h2></div><button type="button" class="btn" id="readyClose">Fechar</button></header><div class="ready-body"><nav><button type="button" id="readyRegisterTab" class="btn">Registar movimento</button> <button type="button" id="readyInventoryTab" class="btn">Inventário e histórico</button></nav><section id="readyForm"><p>Regista a produção ou um ajuste à contagem física.</p><label>Pesquisar produto<input id="readySearch" placeholder="Nome ou código"></label><label>Produto<select id="readyProduct"></select></label><label>Data do movimento<input type="date" id="readyDate" required></label><label>Unidades<input id="readyQty" type="number" min="1" step="1" value="1"></label><label>Movimento<select id="readyMode"><option value="consume">Descontar pela ficha técnica</option><option value="already">Materiais já contabilizados</option><option value="damage">Peças danificadas</option><option value="loss">Perda</option><option value="correct_down">Correção de contagem (retirar)</option><option value="correct_up">Correção de contagem (adicionar)</option></select></label><label id="readyReasonLabel" hidden>Motivo do ajuste<input id="readyReason" maxlength="250"></label><div id="readyPreview" role="status"></div><label class="ready-confirm"><input id="readyConfirm" type="checkbox"> Confirmo a quantidade física e o estado dos materiais.</label><button id="readySubmit" type="button" class="btn primary">Confirmar registo</button></section><section id="readyInventory"><h3>Inventário e histórico</h3><p>O saldo livre exclui as reservas. Consulta as fragrâncias elegíveis em Encomendas › Reservar peças.</p><label>Pesquisar no inventário<input id="readyFilter" placeholder="Nome, código ou categoria"></label><label>Saldo no inventário<select id="readyAvailability"><option value="">Todos</option><option value="yes">Com saldo livre</option><option value="no">Sem saldo livre</option></select></label><div id="readyList"></div></section></div>';
  document.body.append(dialog);mountShops();mountSync();el('readyRegisterTab').onclick=()=>showArea(false);el('readyInventoryTab').onclick=()=>showArea(true);el('readyClose').onclick=()=>{if(!busy)dialog.close()};
  el('readyMode').add(new Option('Fragrância já descontada · descontar restantes materiais','partial'),1);
  const lot=document.createElement('label');
  lot.id='readyPartialLabel';lot.hidden=true;lot.textContent='Lote a regularizar';
  const select=document.createElement('select');select.id='readyPartialLot';lot.append(select);
  el('readyReasonLabel').before(lot);
  select.onchange=()=>{el('readyConfirm').checked=false;fragranceDraft=null;preview()};
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  el('readyFilter').oninput=renderList;el('readyAvailability').onchange=renderList;el('readySearch').oninput=renderOptions;for(const id of ['readyProduct','readyQty','readyMode','readyDate','readyReason'])el(id).onchange=()=>{el('readyConfirm').checked=false;preview()};
  el('readyQty').oninput=el('readyReason').oninput=()=>{el('readyConfirm').checked=false;preview()};el('readyConfirm').onchange=preview;el('readySubmit').onclick=submit;
 }
 function showArea(inventoryOnly){
  el('readyShops').hidden=true;el('rsTab').setAttribute('aria-pressed','false');
  el('readyForm').hidden=inventoryOnly;el('readyInventory').hidden=!inventoryOnly;
  el('readyRegisterTab').setAttribute('aria-pressed',String(!inventoryOnly));
  el('readyInventoryTab').setAttribute('aria-pressed',String(inventoryOnly));
  syncAccess();
  if(inventoryOnly&&!unconfirmed())renderList();
 }
 function renderOptions(){
  const s=el('readyProduct'),previous=s.value,q=el('readySearch').value.toLowerCase().trim();
  s.replaceChildren(new Option('Selecionar produto',''));
  for(const p of (db.products||[]).filter(p=>productUsableV1803(p)&&[p.name,p.code].join(' ').toLowerCase().includes(q)).sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt')))s.append(new Option(p.name,p.code));
  if([...s.options].some(o=>o.value===previous))s.value=previous;
  el('readyConfirm').checked=false;preview();
 }
 function validateMovement(){
  const adjustment=!['already','consume','partial'].includes(mode());
  el('readyReasonLabel').hidden=!adjustment;
  const day=el('readyDate').value;
  if(!day||day>todayISO())throw Error('Seleciona a data do movimento, até hoje.');
  if(adjustment&&!el('readyReason').value.trim())throw Error('Indica o motivo do ajuste.');
  if(adjustment&&mode()!=='correct_up'&&(window.readyStockInventory().get(selected()?.code)?.available||0)<qty())throw Error('Não existem unidades suficientes para retirar.');
 }
 function partialLot(){
  const picker=el('readyPartialLot'),label=el('readyPartialLabel'),code=selected()?.code;
  const partial=mode()==='partial';
  label.hidden=!partial;
  const runs=partial?(db.productionRuns||[]).filter(r=>canRegularize(r,code,db.stockMoves)):[];
  const ids=JSON.stringify(runs.map(r=>r.id));
  const changed=partial&&picker.dataset.code===code&&picker.value&&picker.dataset.ids!==ids;
  if(picker.dataset.code!==code||!partial||picker.dataset.ids!==ids){
   picker.dataset.code=code||'';picker.dataset.ids=ids;
   picker.replaceChildren(new Option('Selecionar lote ou nova entrada',''),new Option('Nova entrada · peças ainda não registadas','new'));
   for(const r of runs)picker.add(new Option(r.date+' · '+r.products[0].qty+' un. · '+r.fragranceSelectionV1.map(a=>a.name).join(', ')+' · '+r.id,r.id));
   if(changed)el('readyConfirm').checked=false;
   else if(!runs.length)picker.value='new';
  }
  const prior=runs.find(r=>r.id===picker.value);
  if(!prior&&el('readyQty').disabled){el('readyQty').value='1';el('readyDate').value=todayISO()}
  el('readyQty').disabled=el('readyDate').disabled=!!prior;
  if(prior){el('readyQty').value=String(prior.products[0].qty);el('readyDate').value=prior.date}
  if(changed)throw Error('A lista de lotes mudou. Revê o movimento e seleciona novamente.');
  if(partial&&code&&!picker.value)throw Error('Indica se as unidades já estão no inventário.');
  return prior;
 }
 function partialSnapshot(p){
  return partialDetails(p,qty(),db.productRecipes||{},db.stock||[],productionOtherCommitmentsV20261021('',[]),productCostBreakdownV110(p));
 }
 function fragranceForMovement(p,n,m){
  if(!['consume','already','partial'].includes(m)||!p)return null;
  const ledger=window.FragranceLedger,recipe=ledger.recipeFragrance(db.productRecipes?.[p.code]||[],db.stock||[]);
  if(!recipe)return null;
  if(!fragranceDraft||fragranceDraft.code!==p.code)fragranceDraft={code:p.code,qty:n};
  fragranceDraft.qty=n;
  return {ledger,recipe,rows:db.settings?.manualFragranceLibraryV1||[]};
 }
 function preview(){
  const host=el('readyPreview');host.replaceChildren();let ok=false;
  if(unconfirmed()){el('readySubmit').disabled=true;return}
  try{
   const prior=partialLot();validateMovement();
   const p=selected(),partial=mode()==='partial'?partialSnapshot(p):null;
   const needs=partial?.needs||plan(p,qty(),mode(),db.productRecipes||{},db.stock||[],productionOtherCommitmentsV20261021('',[]));
   const text=document.createElement('p');
   text.textContent=!Object.keys(needs).length?'Sem desconto de materiais. Só muda a quantidade de produtos acabados.':'Materiais a descontar ao confirmar · '+Object.entries(needs).map(([name,n])=>name+' · '+displayQuantityV1(n,stockByName(name)?.unit)).join(' | ');
   host.append(text);
   if(partial){
    const note=document.createElement('p');
    note.textContent='A fragrância mantém o saldo no stock e na biblioteca. '+(prior?
     'O lote já existe. Não serão adicionadas peças nem recalculados custos anteriores. Confirma que a ficha abaixo corresponde ao lote e que os restantes materiais estão por descontar.':
     'Serão adicionadas '+qty()+' un. ao inventário. Custo unitário estimado com fragrância · '+euro(partial.snapshot.unitCost)+'.');
    host.append(note);
    const list=document.createElement('small');
    list.textContent=Object.entries(partial.full).map(([name,n])=>name+' · '+displayQuantityV1(n,stockByName(name)?.unit)+' · '+euro(n*partial.costs[name])+(fragranceMaterial(name)?' (já descontada)':'')).join(' | ');
    host.append(list);
   }
   const fragrance=fragranceForMovement(p,qty(),mode());
   if(prior){
    const selection=fragrance?.ledger.captureSelection(fragrance.rows,prior.fragranceSelectionV1,qty(),fragrance.recipe);
    if(!fragrance||!fragrance.ledger.sameFragranceSelection(selection,prior.fragranceSelectionV1))throw Error('A seleção ou a dose da fragrância já não corresponde à ficha original.');
    ok=true;
   }else if(fragrance){
    fragrance.ledger.mountSelection(host,fragranceDraft,fragrance.recipe,fragrance.rows,{disabled:busy,onChange:()=>{el('readyConfirm').checked=false;el('readySubmit').disabled=true}});
    try{fragrance.ledger.lineSelection(fragranceDraft,fragrance.recipe,fragrance.rows);ok=true}catch(e){ok=false}
   }else ok=!partial;
  }catch(e){host.textContent=e.message}
  if(selected()&&Number.isSafeInteger(qty())&&qty()>0){
   const summary=document.createElement('strong');summary.textContent=selected().name+' · '+qty()+' un. · '+el('readyMode').selectedOptions[0].text;
   host.prepend(summary,document.createElement('br'));
  }
  el('readySubmit').disabled=busy||!ok||!el('readyConfirm').checked;
 }
 function inventoryDate(value){
  return String(value||'—').replace(/^(\d{4})-(\d{2})-(\d{2})$/,'$3/$2/$1');
 }
 function renderList(){
  const host=el('readyList');host.replaceChildren();
  let notes;
  try{notes=window.readyStockNotesV1()}catch{} // Uma falha nos locais não apaga o histórico.
  for(const [code,x] of window.readyStockInventory()){
   const p=(db.products||[]).find(p=>p.code===code);
   const label=[p?.name,code,p?.category].filter(Boolean).join(' · ');
   if(!label.toLowerCase().includes(el('readyFilter').value.trim().toLowerCase()))continue;
   if(el('readyAvailability').value==='yes'&&x.available<=0||el('readyAvailability').value==='no'&&x.available>0)continue;
   const details=document.createElement('details'),summary=document.createElement('summary');
   const runs=(db.productionRuns||[]).filter(r=>r.kind==='ready_stock'&&r.products.some(i=>i.code===code));
   const events=runs.map(r=>({date:r.date,text:(r.partialMaterialsV1==='fragrance'?'Produção (fragrância já descontada)':({consume:'Produção',already:'Produção (materiais contabilizados)',damage:'Danos',loss:'Perda',correct_down:'Correção (retirar)',correct_up:'Correção (adicionar)'})[r.mode])+' · '+r.products[0].qty+' un.'+(r.reason?' · '+r.reason:'')}));
   for(const r of runs)if(r.materialRegularizationV1){
    const rec=r.materialRegularizationV1;
    events.push({date:rec.date,text:'Materiais regularizados sem repetir a fragrância · '+Object.keys(rec.materials).join(', ')});
   }
   for(const o of db.orders||[]){
    if(o.source!=='direct_sale')continue;
    const item=o.items?.find(i=>i.code===code&&i.readyStockTracked);
    if(!item)continue;
    events.push({date:o.created,text:'Venda '+o.id+' · '+item.qty+' un.'});
    if(o.voidedAt)events.push({date:o.voidedAt.slice(0,10),text:o.readyRestocked?'Devolução com reposição · '+item.qty+' un.':'Devolução sem reposição · '+item.qty+' un.'});
   }
   const last=runs.filter(r=>['consume','already'].includes(r.mode)).map(r=>r.date).sort().pop();
   const img=visualProductImageV192(p);
   const heading=document.createElement('span'),identity=document.createElement('span');
   heading.className='ready-identity';
   if(img){
    const photo=new Image();
    photo.alt='';photo.loading='lazy';photo.decoding='async';
    photo.onerror=()=>photo.remove();
    photo.src=img;heading.append(photo);
   }
   const name=document.createElement('strong');name.textContent=p?.name||code;
   identity.append(name);
   const meta=[p?.name&&code,p?.category].filter(Boolean).join(' · ');
   if(meta){
    const reference=document.createElement('small');reference.textContent=meta;
    identity.append(reference);
   }
   heading.append(identity);
   const balance=document.createElement('span');
   balance.className='ready-balances';
   for(const [caption,amount] of [['Físico',x.physical??x.available],['Reservado',x.reserved||0],['Livre',x.available]]){
    const metric=document.createElement('span'),value=document.createElement('b');
    value.textContent=String(amount);
    metric.append(caption+' ',value);
    if(balance.childElementCount)balance.append(' · ');
    balance.append(metric);
   }
   balance.append(' no inventário');
   summary.append(heading,' ',balance);
   const stats=document.createElement('small');stats.textContent='Produzidas '+x.made+' un. · Vendidas '+x.sold+' un. · Devolvidas sem reposição '+(x.damagedReturns||0)+' un. · Ajustes '+(x.adjusted||0)+' un. · Última produção '+inventoryDate(last);
   stats.className='ready-stats';
   details.append(summary,stats);
   if(notes?.has(code)){
    const note=document.createElement('p');note.textContent=notes.get(code);details.append(note);
   }
   const valuation=window.readyStockValuationV20261202(code),costLine=document.createElement('p');costLine.textContent=valuation.unitCost===null?'Custo histórico: N/D'+(valuation.unknownUnits?' · '+valuation.unknownUnits+' un. sem valorização verificável':''):'Custo médio do stock produzido (estimado à data do fabrico): '+euro(valuation.unitCost)+' / un.';details.append(costLine);
   for(const event of events.sort((a,b)=>String(b.date).localeCompare(String(a.date)))){
    const line=document.createElement('p'),date=document.createElement('time');
    line.className='ready-event';
    date.textContent=inventoryDate(event.date);
    if(event.date)date.dateTime=event.date;
    line.append(date,document.createTextNode(event.text));details.append(line);
   }
   host.append(details);
  }
  if(!host.childElementCount)host.textContent='Sem produtos acabados para esta pesquisa.';
 }
 async function submit(){
  if(busy||!auth()||unconfirmed()||!el('readyConfirm').checked)return;
  if(productionBlockedV1926())return toast('Existe uma produção por confirmar.');
  if(!navigator.onLine)return toast('Liga a internet para registar produção com segurança.');
  if(cloudBusy||cloudPushRunning||cloudHydrating||!cloudStartupDone)return toast('Aguarda a sincronização Cloud.');
  relDetectChangedOrders();
  if(cloudMeta().dirty||cloudMeta().conflict||localStorage.getItem(REL_DIRTY)==='1'||relOrderPendingSet().size){scheduleCloudPushV1860(100);return toast('Sincroniza as alterações antes de registar as peças.')}
  busy=true;productionBusyV1926=true;preview();
  try{
   const prior=partialLot();validateMovement();
   if(!el('readyConfirm').checked)throw Error('Revê o movimento e confirma novamente.');
   const p=selected(),n=qty(),m=mode(),partial=m==='partial'?partialSnapshot(p):null;
   const needs=partial?.needs||plan(p,n,m,db.productRecipes||{},db.stock||[],productionOtherCommitmentsV20261021('',[]));
   const fragrance=fragranceForMovement(p,n,m),fragranceSelectionV1=prior?prior.fragranceSelectionV1:fragrance?fragrance.ledger.lineSelection(fragranceDraft,fragrance.recipe,fragrance.rows).fragranceSelectionV1:[];
   if(m==='consume'&&fragranceSelectionV1.length)fragrance.ledger.planLinkedConsumption(fragrance.rows,fragranceSelectionV1,{id:'preview',kind:'production',date:el('readyDate').value},fragrance.ledger.apply);
   const user=await ensureCloudSession();if(!user||!auth())throw Error('Sessão necessária.');
   const [state,products]=await Promise.all([fetchCloudRowAuthoritative(user),relFetchAll(REL_TABLES.products)]);
   if(unconfirmed())throw Error('Atualiza a disponibilidade antes de continuar.');
   if(!state||stableStringify(operationalCloudSnapshotV139())!==stableStringify(operationalCloudRowSnapshotV1858(state)))throw Error('Os dados mudaram na Cloud. Recebe os dados antes de continuar.');
   const row=products.find(x=>x.id===p._rid);if(!row||productionComparableV1926(row.data,'product')!==productionComparableV1926(p,'product'))throw Error('Produto ainda não sincronizado ou alterado.');
   if(!auth())throw Error('Desbloqueia a aplicação.');
   if(partial&&(!el('readyConfirm').checked||mode()!==m||selected()?.code!==p.code||qty()!==n||partialLot()?.id!==prior?.id))throw Error('O movimento mudou. Confirma novamente.');
   const costs=partial?.costs||Object.fromEntries(Object.keys(needs).map(name=>[name,materialUnitCost(name)]));
   const rawCosts=Object.fromEntries(Object.keys(needs).map(name=>[name,stockByName(name)?.unitCost]));
   const lotCost=partial?.snapshot||productionCostSnapshot(m,n,needs,rawCosts,productCostBreakdownV110(p));
   const run={id:uid('PROD'),kind:'ready_stock',mode:m,date:el('readyDate').value,reason:['consume','already'].includes(m)?'':el('readyReason').value.trim(),products:[{code:p.code,name:p.name,qty:n}],total:n,materials:needs,materialUnitCosts:costs,materialCostTotal:Object.entries(needs).reduce((s,[name,q])=>s+q*costs[name],0),orders:[],orderMaterials:{},orderProducts:{},readyCostSnapshotV20261202:lotCost,...(fragranceSelectionV1.length?{fragranceSelectionV1,fragranceLibraryPolicyV1:m==='already'?'already_accounted':'consume_on_production'}:{})};
   if(partial){
    Object.assign(run,{mode:'consume',reason:'',partialMaterialsV1:'fragrance',fragranceLibraryPolicyV1:'already_accounted',
     fullMaterialsV1:partial.full,materialCostTotal:Object.entries(partial.full).reduce((s,[name,q])=>s+q*costs[name],0),
     recipeSnapshotV1:db.productRecipes[p.code]});
    if(prior)Object.assign(run,{id:prior.id,regularizeRunV1:true});
   }
   localStorage.setItem(PRODUCTION_PENDING_V1926,JSON.stringify({kind:'ready_stock',rpcVersion:partial?3:2,userId:user.id,args:{p_revision:state.revision,p_run:run,p_product:row,p_device:getDeviceId()}}));
   dialog.close();fragranceDraft=null;
  }catch(e){toast(e.message||'Não foi possível preparar o registo.');return}
  finally{busy=false;productionBusyV1926=false;preview()}
  await resumeProductionV1926();
 }
 window.openReadyStock=(inventoryOnly=false)=>{if(!auth())return;mount();fragranceDraft=null;el('readyPartialLot').removeAttribute('data-code');if(mode()==='partial')el('readyMode').value='consume';el('readyDate').value=todayISO();el('readyDate').max=todayISO();renderOptions();showArea(inventoryOnly);if(!dialog.open){dialog.showModal();window.aeFitEditorV1?.(dialog)}if(inventoryOnly)el('readyFilter').focus()};
 window.closeReadyStockOnLock=()=>{if(dialog?.open)dialog.close()};
})();
