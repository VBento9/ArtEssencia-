/* Backoffice hierarchy editor. Cloud confirmation required before enabling product controls. */
(function(root){
'use strict';
const E=id=>document.getElementById(id);
let saved=null,draft=null,loading=false,dirty=false,originalAssignment=undefined,editorDirty=false,editorProduct=null;
const clone=x=>JSON.parse(JSON.stringify(x));
const api=()=>root.ArtEssenciaCatalogNavigationV1;
const seed=()=>root.ArtEssenciaCatalogNavigationSeedV1;
function status(s){const el=E('catalogNavigationStatusV1');if(el)el.textContent=s}
function node(tag,text){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el}
function field(parent,label,value,type,change){
 const wrapper=node('label',label),input=node('input');input.type=type;
 if(type==='checkbox')input.checked=value;else input.value=value;
 if(type==='number'){input.min='0';input.max='1000';input.step='1'}
 if(type==='text')input.maxLength=40;
 const update=()=>{change(type==='checkbox'?input.checked:type==='number'?Number(input.value):input.value);dirty=true;status('Alterações por guardar')};
 input.addEventListener('input',update);
 input.addEventListener('change',update);
 wrapper.append(input);parent.append(wrapper);return input;
}
function button(parent,label,fn){const b=node('button',label);b.type='button';b.className='btn';b.onclick=fn;parent.append(b);return b}
function freshId(){return 'nav-'+crypto.randomUUID().replace(/-/g,'').slice(0,24)}
function newNode(label){return {id:freshId(),label,enabled:true,sort_order:100}}
function render(){
 const host=E('catalogNavigationListV1');if(!host)return;
 host.replaceChildren();if(!draft)return;
 for(const c of draft.taxonomy.categories){
  const card=node('div');card.className='card';card.append(node('strong','Categoria principal'));
  field(card,'Nome',c.label,'text',v=>c.label=v);field(card,'Ordem',c.sort_order,'number',v=>c.sort_order=v);field(card,'Visível',c.enabled,'checkbox',v=>c.enabled=v);
  for(const s of c.subcategories){const row=node('div');row.className='form-grid';field(row,'Subcategoria',s.label,'text',v=>s.label=v);field(row,'Ordem',s.sort_order,'number',v=>s.sort_order=v);field(row,'Visível',s.enabled,'checkbox',v=>s.enabled=v);card.append(row)}
  button(card,'+ Subcategoria',()=>{if(c.subcategories.length>=30)return status('Limite de 30 subcategorias');c.subcategories.push(newNode('Nova subcategoria'));dirty=true;render();status('Alterações por guardar')});
  host.append(card);
 }
}
function validated(value){return {taxonomy:api().normalize(value.taxonomy),legacy_rules:Array.isArray(value.legacy_rules)?clone(value.legacy_rules):[]}}
async function client(){const c=initCloudClient();if(!c||!(cloudUser||await ensureCloudSession()))throw Error('Inicia sessão na Cloud');return c}
async function load(){
 if(loading||dirty)return;loading=true;
 try{const c=await client();const {data,error}=await c.rpc('artessencia_catalog_navigation_admin_v1');if(error)throw error;
 saved=data?validated(data):null;draft=saved?clone(saved):{taxonomy:seed().initialTaxonomy(),legacy_rules:seed().initialRules()};
 render();refreshEditor();status(saved?'Estrutura sincronizada':'Proposta inicial — ainda não publicada');
 }catch(e){status('Não foi possível carregar a estrutura. '+String(e.message||e));}
 finally{loading=false}
}
async function save(){
 if(loading||!draft)return;loading=true;
 try{const payload=validated(draft),c=await client();
 const {data,error}=await c.rpc('artessencia_save_catalog_navigation_admin_v1',{p_navigation:payload,p_expected:saved});if(error)throw error;
 saved=validated(data);draft=clone(saved);dirty=false;render();refreshEditor();status('Estrutura guardada na Cloud');
 }catch(e){status('Não guardado: '+String(e.message||e));}
 finally{loading=false}
}
function options(el,rows,value,placeholder){if(!el)return;el.replaceChildren();const blank=node('option',placeholder);blank.value='';el.append(blank);for(const r of rows){const o=node('option',r.label);o.value=r.id;el.append(o)}el.value=rows.some(r=>r.id===value)?value:''}
function refreshEditor(){
 const cat=E('prodNavigationCategoryV1'),sub=E('prodNavigationSubcategoryV1');if(!cat||!sub)return;
 const prior=editorDirty?{category_id:cat.value,subcategory_id:sub.value}:originalAssignment;
 const config=saved?.taxonomy;
 const cats=config?.categories||[];
 options(cat,cats.filter(x=>x.enabled||x.id===prior?.category_id),prior?.category_id,'Por classificar');
 const selected=cats.find(x=>x.id===cat.value);
 options(sub,(selected?.subcategories||[]).filter(x=>x.enabled||x.id===prior?.subcategory_id),prior?.subcategory_id,'Sem subcategoria');
 cat.disabled=!config;sub.disabled=!config||!selected;
}
function fill(p){editorProduct=p||null;originalAssignment=p?.catalogNavigationV1;editorDirty=false;refreshEditor()}
function read(){
 if(!editorDirty||!saved)return originalAssignment===undefined?{}:{catalogNavigationV1:originalAssignment};
 const cat=E('prodNavigationCategoryV1')?.value||'',sub=E('prodNavigationSubcategoryV1')?.value||'';
 return {catalogNavigationV1:cat?{category_id:cat,subcategory_id:sub||null}:{category_id:null,subcategory_id:null}};
}
function init(){
 const add=E('catalogNavigationAddV1'),saveButton=E('catalogNavigationSaveV1'),reload=E('catalogNavigationLoadV1'),cat=E('prodNavigationCategoryV1'),sub=E('prodNavigationSubcategoryV1');
 if(add)add.onclick=()=>{if(!draft||draft.taxonomy.categories.length>=30)return;draft.taxonomy.categories.push({...newNode('Nova categoria'),subcategories:[]});dirty=true;render();status('Alterações por guardar')};
 if(saveButton)saveButton.onclick=save;if(reload)reload.onclick=()=>{if(dirty&&!confirm('Descartar alterações por guardar?'))return;dirty=false;load()};
 if(cat)cat.onchange=()=>{editorDirty=true;sub.value='';refreshEditor()};if(sub)sub.onchange=()=>{editorDirty=true};
 refreshEditor();
}
// Read-only view for product cards, search and commercial filters. Uses the same
// explicit assignment / legacy fallback contract as the public Catalogue.
function browseFamilies(){
 if(!saved)return null;
 return saved.taxonomy.categories.filter(c=>c.enabled).map(c=>({id:c.id,name:c.label,subs:c.subcategories.filter(s=>s.enabled).map(s=>[s.id,s.label])}));
}
function browseAssignment(p){
 if(!saved)return null;
 return api().publicAssignment(saved.taxonomy,{catalog_navigation:p?.catalogNavigationV1,catalog_group:p?.catalogGroupV191,catalog_subgroup:p?.catalogSubgroupV191},saved.legacy_rules);
}
root.ArtEssenciaNavigationAdminV1={load,fill,read,init,browseFamilies,browseAssignment};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window);
