/* Revisão do custo unitário na ficha guardada. Não consulta o formulário nem altera preços. */
(function(root){
 'use strict';
 const key=v=>String(v??'').trim().normalize('NFC').toUpperCase();
 const blank=v=>v==null||v==='';
 const amount=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0;
 const positive=v=>amount(v)&&Number(v)>0;
 const clean=v=>Number(v.toPrecision(14));

 function materialRows(recipe,stock,flag){
  const counts=new Map(),items=new Map();
  for(const row of recipe){
   const k=key(row?.item);
   counts.set(k,(counts.get(k)||0)+1);
  }
  for(const x of stock){
   const k=key(x?.name);
   if(counts.has(k))items.set(k,items.has(k)?null:x);
  }
  return recipe.map(row=>{
   const item=typeof row?.item==='string'?row.item:'',k=key(item);
   const x=items.get(k),qty=positive(row?.qty)?Number(row.qty):null;
   const unit=typeof x?.unit==='string'?x.unit.trim():'';
   let cost=null;
   if(!k)flag('Material sem nome');
   else if(counts.get(k)>1)flag('Material repetido na ficha · '+item);
   else if(x===null)flag('Material repetido no stock · '+item);
   else if(!x||x.name!==item)flag('Material em falta no stock · '+item);
   else if(!qty)flag('Quantidade por confirmar · '+item);
   else if(!unit)flag('Unidade em falta · '+item);
   else{
    // O stock pode ter custo inicial zero antes da primeira compra.
    const meta=db.costMeta?.[item];
    const free=positive(meta?.packQty)&&amount(meta.packPrice)&&Number(meta.packPrice)===0;
    const value=amount(x.unitCost)?qty*Number(x.unitCost):null;
    if(!Number.isFinite(value)||(!value&&!free))flag('Custo por confirmar · '+item);
    else cost=clean(value);
   }
   return {item,qty,unit,cost};
  });
 }

 function checkCosts(p,s,flag){
  if(!positive(p.laborMinutes))flag('Tempo de produção por confirmar');
  if(!blank(p.otherCost)&&!amount(p.otherCost))flag('Outros custos por confirmar');
  if(!s){flag('Configuração de custos em falta');return}
  const salary=s.pricingLaborMode==='salary';
  const rate=salary?s.pricingSalaryMonthly:blank(s.pricingHourlyRate)?s.laborRate:s.pricingHourlyRate;
  if(!positive(rate)||!['hourly','salary',undefined].includes(s.pricingLaborMode))flag('Mão de obra por confirmar');
  const fixed=s.pricingFixedCosts;
  if(!Array.isArray(fixed)||fixed.some(row=>!amount(row?.value)))flag('Custos fixos por confirmar');
  if((salary||Array.isArray(fixed)&&fixed.some(row=>positive(row?.value)))&&
     (!positive(s.pricingProductiveHoursMonthly)||Number(s.pricingProductiveHoursMonthly)<1||
      Number(s.pricingProductiveHoursMonthly)>744))flag('Horas produtivas por confirmar');
  const waste=s.pricingGlobalWastePctV1802;
  if(!blank(waste)&&(!amount(waste)||Number(waste)>100))flag('Desperdício por confirmar');
  if(!blank(s.pricingElectricityHourlyV1802)&&!amount(s.pricingElectricityHourlyV1802))flag('Eletricidade por confirmar');
  if(normalizeProductAvailabilityV1244(p)==='edition'&&!blank(s.pricingSeasonalLaborPctV1802)&&
     !amount(s.pricingSeasonalLaborPctV1802))flag('Acréscimo sazonal por confirmar');
 }

 function aeProductCostReviewV1(p){
  const issues=[];
  const result={price:null,cost:null,margin:null,target:null,suggested:null,breakdown:null,
   lines:[],issues,tech:'Sem produto',health:'incomplete'};
  if(!p||typeof p!=='object'){issues.push('Produto em falta');return result}
  const add=message=>{if(!issues.includes(message))issues.push(message)};
  let valid=true;
  const flag=message=>{valid=false;add(message)};
  const code=key(p.code),s=db.settings;
  const duplicate=code&&Array.isArray(db.products)&&db.products.filter(x=>key(x?.code)===code).length>1;
  const draft=!editingProductCodeV147&&code===key(newProductRecipeDraftV1805.code);
  // recipeLinesForCodeV1805 pode devolver o rascunho do editor. Não misturar as duas fichas.
  const recipe=Array.isArray(db.productRecipes?.[p.code])?Array.from(db.productRecipes[p.code]):[];
  const stock=Array.isArray(db.stock)?db.stock:[];
  const readable=!draft&&!!code&&Array.isArray(db.stock)&&!stock.includes(null)&&!stock.includes(undefined)&&
   recipe.every(row=>row&&typeof row==='object');
  const state=readable?productTechSheetStateV146(p):null;
  result.tech=state?.label||'Por rever';
  if(!productUsableV1803(p)){
   result.tech='Indisponível';flag('Produto inativo ou arquivado');
  }else if(!code)flag('Referência em falta');
  else if(duplicate){result.tech='Por rever';flag('Referência de produto repetida')}
  else if(draft){result.tech='Rascunho';flag('Existe uma ficha em edição com esta referência')}
  else if(!productManufacturedV130(p)){
   result.tech='Não produzido';flag('Confirmar o custo de compra');
  }else{
   if(!recipe.length){result.tech='Sem materiais';flag('Ficha técnica sem materiais')}
   else if(!readable)flag('Ficha técnica ou stock por rever');
   result.lines=materialRows(recipe,stock,flag);
   if(state?.key==='draft'&&valid)flag('Ficha técnica por rever');
   if(!valid&&recipe.length)result.tech='Por rever';
   checkCosts(p,s,flag);
  }

  if(productHasPvpV1(p))result.price=Number(p.price);
  else add(p.publicPriceMode==='quote'?'Sob consulta · sem PVP direto':'Sem PVP de venda direta');
  const own=p.marginPct??p.profitPct;
  const target=blank(own)?s?.pricingDefaultMarginPct:own;
  if(s&&amount(target)&&Number(target)<=95)result.target=pricingProductMarginPctV1745(p);
  else add('Margem pretendida por confirmar');
  const rounding=blank(s?.priceRoundStep)||positive(s.priceRoundStep);
  if(!rounding)add('Arredondamento do preço por confirmar');
  if(valid){
   const b=productCostBreakdownV110(p);
   if(Number.isFinite(b.total)&&b.total>=0){
    result.breakdown=b;
    result.cost=clean(b.total);
    const h=artessenciaPriceHealthV1251(p,b.total);
    if(h.margin!=null&&Number.isFinite(h.margin*100))result.margin=clean(h.margin*100);
    if(h.key==='missing'||h.key==='loss'||result.target!==null&&result.margin!==null)result.health=h.key;
    if(h.key==='loss')add('PVP abaixo do custo');
    if(result.health==='warn')add('Margem abaixo do objetivo');
    if(result.target!==null&&rounding){
     const price=pricingSalePriceV1744(p);
     if(Number.isFinite(price)&&price>0)result.suggested=clean(price);
     else add('Preço sugerido por confirmar');
    }
   }else add('Custo total por confirmar');
  }
  const info=readable?productCompletenessV1762(p):null;
  if(!(info?.photo??String(p.shopImageUrl||'').trim()))add('Falta a fotografia');
  if(!(info?.description??productPublicDescriptionV1762(p)))add('Falta a descrição');
  if(info?.review??(p.aprecoNeedsReviewV1753||Array.isArray(p.tagsV1753)&&p.tagsV1753.includes('Por rever')))add('Produto marcado para revisão');
  if(p.publicReleasePendingV1803)add('Visibilidade no catálogo por rever');
  return result;
 }
 root.aeProductCostReviewV1=aeProductCostReviewV1;
 if(typeof module==='object'&&module.exports)module.exports={aeProductCostReviewV1};
})(typeof window==='undefined'?globalThis:window);
