/* Commercial navigation contract V1. No embedded taxonomy or product data. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtEssenciaCatalogNavigationV1=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const idPattern=/^[a-z0-9][a-z0-9_-]{0,39}$/;
 function node(raw){
  if(!raw||typeof raw!=='object'||!idPattern.test(raw.id||'')||typeof raw.label!=='string'||!raw.label.trim()||raw.label.trim().length>40)throw Error('Invalid navigation node');
  if(typeof raw.enabled!=='boolean'||!Number.isInteger(raw.sort_order)||raw.sort_order<0||raw.sort_order>1000)throw Error('Invalid navigation status or order');
  return {id:raw.id,label:raw.label.trim(),enabled:raw.enabled,sort_order:raw.sort_order};
 }
 function normalize(raw){
  if(!raw||raw.version!==1||!Array.isArray(raw.categories)||raw.categories.length<1||raw.categories.length>30)throw Error('Invalid navigation version or category count');
  const ids=new Set();
  const unique=n=>{if(ids.has(n.id))throw Error('Duplicate navigation ID');ids.add(n.id);return n};
  const order=(a,b)=>a.sort_order-b.sort_order||a.id.localeCompare(b.id);
  const categories=raw.categories.map(x=>{
   const n=unique(node(x));if(!Array.isArray(x.subcategories)||x.subcategories.length>30)throw Error('Invalid subcategories');
   return {...n,subcategories:x.subcategories.map(s=>unique(node(s))).sort(order)};
  }).sort(order);
  return {version:1,categories};
 }
 function resolve(config,assignment){
  if(!assignment||typeof assignment!=='object')return null;
  const c=config.categories.find(x=>x.id===assignment.category_id&&x.enabled);
  if(!c)return null;
  if(!assignment.subcategory_id)return {category_id:c.id,subcategory_id:null};
  const s=c.subcategories.find(x=>x.id===assignment.subcategory_id&&x.enabled);
  return s?{category_id:c.id,subcategory_id:s.id}:{category_id:c.id,subcategory_id:null};
 }
 function visibleRows(config,products,isVisible,assignmentOf){
  if(typeof isVisible!=='function'||typeof assignmentOf!=='function')throw Error('Visibility and assignment functions required');
  return products.filter(p=>isVisible(p)===true).map(p=>({product:p,assignment:resolve(config,assignmentOf(p))}));
 }
 function tree(config,products,isVisible,assignmentOf){
  const rows=visibleRows(config,products,isVisible,assignmentOf);
  return config.categories.filter(c=>c.enabled).map(c=>{
   const matches=rows.filter(r=>r.assignment?.category_id===c.id);
   return {...c,count:matches.length,subcategories:c.subcategories.filter(s=>s.enabled).map(s=>({...s,count:matches.filter(r=>r.assignment.subcategory_id===s.id).length})).filter(s=>s.count>0)};
  }).filter(c=>c.count>0);
 }
 function filter(config,products,isVisible,assignmentOf,categoryId='',subcategoryId=''){
  const rows=visibleRows(config,products,isVisible,assignmentOf);
  if(!categoryId)return subcategoryId?[]:rows.map(r=>r.product);
  return rows.filter(r=>r.assignment?.category_id===categoryId&&(!subcategoryId||r.assignment.subcategory_id===subcategoryId)).map(r=>r.product);
 }
 function publicAssignment(config,product,rules=[]){
  if(product?.catalog_navigation!==undefined&&product.catalog_navigation!==null)
   return resolve(config,product.catalog_navigation);
  const group=String(product?.catalog_group||''),sub=String(product?.catalog_subgroup||'');
  if(!group||!Array.isArray(rules))return null;
  const matching=rules.filter(r=>r&&r.group===group&&(r.subgroup===sub||r.subgroup===null));
  const exact=matching.filter(r=>r.subgroup===sub);
  const selected=exact.length?exact:matching;
  if(selected.length!==1)return null;
  return resolve(config,selected[0]);
 }
 // Suspensão de exposição. Não altera fichas, classificações nem edições.
 // A regra também se aplica à leitura sem taxonomia e às ligações antigas.
 const plasterPaused=true;
 function pausedText(value){
  return plasterPaused&&typeof value==='string'&&/(^|[^\p{L}\p{N}])(gessos?|gypsum|plaster|estuque)(?=$|[^\p{L}\p{N}])/iu.test(value);
 }
 function pausedProduct(p,categories=[]){
  if(!plasterPaused||!p)return false;
  const assignment=p.catalog_navigation;
  const fields=[p.name,p.title,p.slug,p.description,p.category_id,p.category_name,p.category,
   p.catalog_group,p.catalog_subgroup,assignment?.category_id,assignment?.subcategory_id];
  if(fields.some(pausedText))return true;
  for(const a of [p,p.characteristics,p.public_characteristics,p.personalization?.public_info?.characteristics]){
   if(a&&[a.material,a.materialType,a.material_type,a.materialContainer,a.material_container].some(pausedText))return true;
  }
  // Se uma categoria de gesso ficar inativa, o seu nome desaparece da resposta.
  // Uma ficha sem categoria atribuída continua a ser avaliada pelos próprios campos.
  if(p.category_id==null)return false;
  const category=Array.isArray(categories)&&categories.find(c=>String(c?.id)===String(p.category_id));
  return !category||category.active===false||pausedText(category.name);
 }
 return Object.freeze({normalize,resolve,tree,filter,publicAssignment,pausedText,pausedProduct});
});
