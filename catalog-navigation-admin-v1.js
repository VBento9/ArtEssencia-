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
let groupsOwner=null;
function isGroupsMode(){return !!groupsOwner&&cloudUser?.id===groupsOwner&&saved===null}
async function load(forBatch=false){
 if(loading||dirty){
  if(forBatch)throw Error('Conclui a edição ou o carregamento das categorias antes de classificar.');
  return;
 }
 loading=true;
 const owner=cloudUser?.id;
 let confirmed=false;
 groupsOwner=null;
 try{const c=await client();const {data,error}=await c.rpc('artessencia_catalog_navigation_admin_v1');if(error)throw error;
 if(data!==null&&!data?.taxonomy)throw Error('Não foi possível confirmar a estrutura do Catálogo.');
 if(data===null){
  // Uma falha numa leitura nunca autoriza o regresso às famílias V191.
  try{
   const check=await c.rpc('store_public_navigation_v1');
   confirmed=!check?.error&&check?.data===null;
  }catch{confirmed=false}
  if(forBatch&&!confirmed)throw Error('O Catálogo e o Backoffice não confirmaram a mesma estrutura. Recarrega a lista.');
 }
 if(owner&&cloudUser?.id!==owner)throw Error('A conta mudou. Volta a carregar as categorias.');
 if(dirty)throw Error('Há alterações à estrutura por guardar.');
 saved=data?validated(data):null;draft=saved?clone(saved):{taxonomy:seed().initialTaxonomy(),legacy_rules:seed().initialRules()};
 if(confirmed)groupsOwner=owner;
 render();refreshEditor();status(saved?'Estrutura sincronizada':'Proposta inicial — ainda não publicada');
 // O servidor compara o JSON original. A normalização pode reordenar as listas.
 if(forBatch)return data?clone(data):null;
 }catch(e){groupsOwner=null;status('Não foi possível carregar a estrutura. '+String(e.message||e));if(forBatch)throw e}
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
 const current=isGroupsMode(),hint=E('prodNavigationHintV1');
 if(hint)hint.textContent=current?'Os filtros usam a família comercial e a respetiva subcategoria. A estrutura alternativa está inativa.':
  saved?'A estrutura confirmada define as categorias do Catálogo Digital.':'Atualiza as categorias para confirmar a estrutura do Catálogo.';
 for(const [id,title] of [['prodCatalogGroupV191','Família comercial'],['prodCatalogSubgroupV191','Subcategoria']]){
  const label=document.querySelector?.('label[for="'+id+'"]');
  if(label)label.textContent=title+(current?' do Catálogo Digital':saved?' anterior (compatibilidade)':'');
 }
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
// A lista vive em homepage, junto da aparência pública. Só os códigos são referências de produtos.
function initGiftIdeas(){
 if(E('oe-editor'))return; // Apenas um editor pode controlar estes campos.
 const panel=E('catalogGiftEditor'),list=E('catalogGiftRows');
 if(!panel||!list)return;
 const toggle=E('catalogGiftOpen'),saveButton=E('catalogGiftSave'),add=E('catalogGiftAdd'),reload=E('catalogGiftReload');
 const key='catalogGiftIdeasV1';
 const defaults=[
  {label:'Para agradecer',code:'APR-0001',enabled:true},
  {label:'Aniversário',code:'AE-0245',enabled:true},
  {label:'Casa nova',code:'AE-0267',enabled:true}
 ];
 let base=null,rows=[],products=[],owner='',busy=false,changed=false;
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const storageKey=()=>key+':'+location.host+':'+owner;
 const read=value=>{
  if(value===undefined)return null;
  if(!Array.isArray(value)||!value.every(r=>typeof r?.label==='string'&&typeof r.code==='string'&&typeof r.enabled==='boolean'))throw Error('A lista guardada tem um formato desconhecido. Revê a configuração.');
  return value.map(({label,code,enabled})=>({label,code,enabled}));
 };
 // A Cloud mantém o formato anterior. O editor reúne as referências da mesma ocasião.
 const labelKey=value=>value.trim().replace(/\s+/g,' ').normalize('NFC').toLocaleLowerCase('pt-PT');
 const records=groups=>groups.flatMap(({label,codes,enabled})=>codes.map(code=>({label,code,enabled})));
 function groupRecords(entries){
  const groups=new Map();
  for(const {label,code,enabled} of entries){
   // Nunca ativar uma referência anteriormente oculta ao agrupar dados antigos.
   const id=String(enabled)+'|'+labelKey(label);
   if(!groups.has(id))groups.set(id,{label,codes:[],enabled});
   const codes=groups.get(id).codes;
   if(!codes.includes(code))codes.push(code);
  }
  return [...groups.values()];
 }
 function draftGroups(local){
  if(Array.isArray(local?.groups)&&local.groups.every(g=>typeof g?.label==='string'&&typeof g.enabled==='boolean'&&
    Array.isArray(g.codes)&&g.codes.length&&g.codes.every(code=>typeof code==='string')))return local.groups;
  return Array.isArray(local?.rows)?groupRecords(read(local.rows)):null;
 }
 function say(message,state=''){
  const output=E('catalogGiftStatus');output.textContent=message;output.dataset.state=state;
 }
 function lock(value){
  busy=value;
  panel.setAttribute('aria-busy',String(value));
  E('catalogGiftFields').disabled=value||!owner;
  reload.disabled=value;
  saveButton.disabled=value||!owner||!changed;
 }
 function remember(){
  try{sessionStorage.setItem(storageKey(),JSON.stringify({base,groups:rows}));return true}
  catch{return false}
 }
 function forget(){
  try{sessionStorage.removeItem(storageKey())}catch{}
 }
 function edit(){
  changed=true;saveButton.disabled=busy;
  say(remember()?'Rascunho guardado neste separador. Falta guardar os destaques na Cloud.':'Rascunho apenas em memória. Mantém esta página aberta.','pending');
 }
 function draw(focusIndex,focusProduct){
  list.replaceChildren();
  rows.forEach((row,i)=>{
   const card=node('div');card.className='gift-edit-row';
   const label=node('label','Ocasião '+(i+1)),name=node('input');name.type='text';name.maxLength=60;
   name.value=row.label;name.placeholder='Ex. Dia da Mãe';name.required=true;
   name.oninput=()=>{row.label=name.value;edit()};label.append(name);
   const choices=node('div');choices.className='gift-products';
   const refreshOptions=()=>{
    choices.querySelectorAll('select').forEach((el,j)=>{
     for(const opt of el.options)opt.disabled=!!opt.value&&opt.value!==row.codes[j]&&row.codes.includes(opt.value);
    });
    const plus=choices.querySelector('.gift-add-product');
    plus.disabled=row.codes.includes('')||!products.some(p=>!row.codes.includes(p.code));
   };
   row.codes.forEach((code,j)=>{
    const line=node('div'),select=node('select'),caption=node('label','Produto '+(j+1));
    line.className='gift-product-line';
    const id='catalogGiftProduct-'+i+'-'+j;
    caption.htmlFor=select.id=id;select.required=true;
    const available=products.some(p=>p.code===code);
    select.add(new Option(code&&!available?code+' · indisponível':'Escolhe um produto',available?'':code));
    for(const p of products)select.add(new Option(p.name+' · '+p.code,p.code));
    select.value=code;
    const hint=node('small','Produto fora do Catálogo geral. O atalho fica oculto até ter um produto visível.');
    const refresh=()=>{hint.hidden=!row.codes[j]||products.some(p=>p.code===row.codes[j])};
    select.onchange=()=>{row.codes[j]=select.value;refresh();refreshOptions();edit()};
    const head=node('div');head.className='gift-product-head';head.append(caption);
    if(row.codes.length>1){
     for(const [delta,text,symbol] of [[-1,'Subir','↑'],[1,'Descer','↓']]){
      const target=j+delta;
      const move=button(head,symbol,()=>{
       [row.codes[j],row.codes[target]]=[row.codes[target],row.codes[j]];
       edit();draw(i,target);
      });
      move.disabled=target<0||target>=row.codes.length;
      move.title=text+' produto '+(j+1)+' da ocasião '+(i+1);move.setAttribute('aria-label',move.title);
     }
     const remove=button(head,'Retirar',()=>{
      row.codes.splice(j,1);edit();draw(i,Math.min(j,row.codes.length-1));
     });
     remove.setAttribute('aria-label','Retirar produto '+(j+1)+' da ocasião '+(i+1));
    }
    line.append(head,select,hint);choices.append(line);refresh();
   });
   const more=button(choices,'+ Adicionar produto',()=>{
    row.codes.push('');edit();draw(i,row.codes.length-1);
   });
   more.classList.add('gift-add-product');more.setAttribute('aria-label','Adicionar produto à ocasião '+(i+1));
   refreshOptions();
   const actions=node('div');actions.className='gift-actions';
   const visible=node('label'),check=node('input'),state=node('span');
   check.type='checkbox';check.checked=row.enabled;visible.append(check,state);actions.append(visible);
   const refresh=()=>{
    state.textContent=row.enabled?'Ativo':'Oculto';card.dataset.enabled=String(row.enabled);
   };
   check.setAttribute('aria-label','Ativar ocasião '+(i+1));
   check.onchange=()=>{row.enabled=check.checked;refresh();edit()};
   for(const [delta,text] of [[-1,'Subir'],[1,'Descer']]){
    const target=i+delta;
    const move=button(actions,text,()=>{
     [rows[i],rows[target]]=[rows[target],rows[i]];edit();draw(target);
    });
    move.disabled=target<0||target>=rows.length;
    move.setAttribute('aria-label',text+' destaque '+(i+1));
   }
   const remove=button(actions,'Remover',()=>{
    if(row.label&&!confirm('Retirar esta ocasião e os seus atalhos? Os produtos mantêm-se no Catálogo.'))return;
    rows.splice(i,1);edit();draw(Math.min(i,rows.length-1));
   });
   remove.setAttribute('aria-label','Remover destaque '+(i+1));
   card.append(label,choices,actions);list.append(card);refresh();
  });
  if(!rows.length)list.append(node('p','Sem destaques. Ao guardar, a secção fica oculta.'));
  if(focusIndex!==undefined){
   const card=list.children[focusIndex];
   const input=focusProduct===undefined?card?.querySelector('input'):card?.querySelectorAll('select')[focusProduct];
   (input||add).focus();
  }
 }
 function eligible(catalog,content){
  const now=Date.now();
  const active=(content.campaigns||[]).filter(c=>(!c.starts_at||+new Date(c.starts_at)<=now)&&(!c.ends_at||+new Date(c.ends_at)>=now));
  const future=(content.upcoming_campaigns||[]).filter(c=>c.starts_at&&+new Date(c.starts_at)>now);
  const exclusive=new Set([...active,...future].filter(c=>c.active!==false&&c.data?.catalogEnabled!==false)
   .flatMap(c=>Array.isArray(c.data?.products)?c.data.products:[]).filter(r=>r?.exclusive===true)
   .map(r=>String(r.id||r.backoffice_product_id||r.code||'')).filter(Boolean));
  if(!Array.isArray(catalog?.products))throw Error('Lista pública indisponível.');
  const counts=new Map();
  for(const p of catalog.products)counts.set(p?.code,(counts.get(p?.code)||0)+1);
  return normalizeCampaignProductsV214({products:catalog.products.filter(p=>p?.code&&counts.get(p.code)===1&&
   !/(^|\s)teste(\s|$)/i.test(p.name||'')&&![p.id,p.backoffice_product_id,p.product_id,p.code].some(x=>exclusive.has(String(x||''))))});
 }
 function checkSession(c,userId){
  if(cloudUser?.id!==userId||initCloudClient()!==c)throw Error('A sessão mudou. Volta a carregar os destaques.');
 }
 // A projeção pública admite o papel anon. Não lhe enviar a sessão do gestor.
 async function giftPublicContent(){
  const {url,key:apiKey}=cloudCfg();
  if(!url||!apiKey)throw Error('Falta a ligação ao Catálogo.');
  const ac=new AbortController(),timeout=setTimeout(()=>ac.abort(),12000);
  try{
   const response=await fetch(url.replace(/\/$/,'')+'/rest/v1/rpc/store_public_content_v3',{
    method:'POST',headers:{apikey:apiKey,'Content-Type':'application/json'},body:'{}',
    cache:'no-store',credentials:'omit',signal:ac.signal
   });
   if(!response.ok)throw Error('Não foi possível consultar os destaques públicos.');
   return await response.json();
  }finally{clearTimeout(timeout)}
 }
 async function snapshot(){
  const c=await client(),id=cloudUser?.id;
  if(!id)throw Error('Inicia sessão na Cloud.');
  const [settings,catalog,content]=await Promise.all([
   c.from('artessencia_shop_settings').select('data,updated_at').eq('user_id',id).maybeSingle(),
   c.rpc('store_public_catalog_v1'),giftPublicContent()
  ]);
  checkSession(c,id);
  if(settings.error||catalog.error||!content)throw Error('Não foi possível ler a configuração e os produtos. Verifica a ligação.');
  const data=settings.data?.data||{};
  return {c,id,data,exists:!!settings.data,version:settings.data?.updated_at,config:read(data.homepage?.[key]),
   available:eligible(catalog.data,content),publicConfig:read(content.homepage?.[key])};
 }
 function confirmSave(payload){
  base=clone(payload);changed=false;forget();
  say('Sincronizado · destaques confirmados no Catálogo.','ok');
 }
 async function loadIdeas(discard=false){
  if(busy)return;
  if(discard&&changed&&!confirm('Substituir o rascunho pela lista guardada na Cloud?'))return;
  lock(true);say('A carregar os destaques…');
  try{
   const remote=await snapshot();
   owner=remote.id;products=remote.available;base=remote.config;rows=groupRecords(base??defaults);changed=false;
   let local;
   if(discard)forget();
   else try{local=JSON.parse(sessionStorage.getItem(storageKey()))}catch{}
   const draft=draftGroups(local);
   if(draft&&!same(records(draft),base)){
    rows=draft;base=local.base===null?null:read(local.base);changed=true;
    say(same(base,remote.config)?'Rascunho recuperado. Falta guardar os destaques na Cloud.':'Há outra versão na Cloud. O rascunho foi preservado. Revê antes de recarregar.','pending');
   }else if(!same(remote.publicConfig,base)){
    changed=true;say('A configuração ainda não foi confirmada no Catálogo. Volta a verificar.','error');
   }else{
    forget();say(base===null?'A usar os três destaques iniciais.':'Sincronizado','ok');
   }
   draw();
  }catch(e){say('Falha ao carregar. '+e.message,'error')}
  finally{lock(false)}
 }
 async function saveIdeas(){
  if(!owner||busy||!changed)return;
  const seen=new Set();
  for(const [i,row] of rows.entries()){
   const id=String(row.enabled)+'|'+labelKey(row.label);
   if(!row.label.trim()||seen.has(id)){
    say(!row.label.trim()?'Indica o nome da ocasião '+(i+1)+'.':'Esta ocasião já existe. Usa «Adicionar produto» na mesma ocasião.','error');
    list.children[i].querySelector('input').focus();return;
   }
   seen.add(id);
   const invalid=row.codes.findIndex((code,j)=>!code||row.codes.indexOf(code)!==j);
   if(invalid>=0){
    say('Escolhe um produto diferente em cada linha de «'+row.label.trim()+'».','error');
    list.children[i].querySelectorAll('select')[invalid].focus();return;
   }
  }
  rows.forEach(r=>{r.label=r.label.trim().replace(/\s+/g,' ')});
  const payload=records(rows);remember();
  lock(true);say('A sincronizar…');
  try{
   const remote=await snapshot(),{c,id,data,config,version}=remote;
   if(owner!==id)throw Error('A conta mudou. Recarrega a lista.');
   products=remote.available;
   if(!same(config,payload)){
    if(!same(config,base))throw Error('A lista mudou noutro dispositivo. Copia as tuas alterações antes de recarregar a lista.');
    for(const row of payload){
     const old=(base??defaults).find(r=>r.code===row.code&&labelKey(r.label)===labelKey(row.label)&&(!row.enabled||r.enabled));
     if(!old&&!products.some(p=>p.code===row.code))throw Error('O produto '+row.code+' deixou de estar disponível. Escolhe outro produto.');
    }
    const patch={user_id:id,data:{...data,homepage:{...data.homepage,[key]:payload}},updated_at:new Date().toISOString()};
    const table=c.from('artessencia_shop_settings');
    if(remote.exists&&!version)throw Error('Não foi possível confirmar a versão das definições. Recarrega a lista.');
    const write=remote.exists?table.update({data:patch.data,updated_at:patch.updated_at}).eq('user_id',id).eq('updated_at',version):table.insert(patch);
    const result=await write.select('data').maybeSingle();
    checkSession(c,id);
    if(result.error||!same(read(result.data?.data?.homepage?.[key]),payload))throw Error('Gravação por confirmar. Verifica a ligação e tenta novamente.');
   }
   // Se a resposta anterior se perdeu, a leitura acima evita repetir a escrita.
   const publicRead=same(config,payload)?remote.publicConfig:await giftPublicContent().then(r=>read(r?.homepage?.[key])).catch(()=>null);
   checkSession(c,id);
   if(!same(payload,publicRead))throw Error('A Cloud já tem a lista. A leitura do Catálogo ainda não a confirmou. Tenta novamente.');
   confirmSave(payload);
  }catch(e){
   say('Falha na sincronização. '+e.message+(remember()?' Rascunho guardado neste separador.':' Mantém a página aberta.'),'error');
  }finally{draw();lock(false)}
 }
 toggle.onclick=()=>{
  panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));
  toggle.textContent=panel.hidden?'Gerir destaques':'Recolher';
  if(!panel.hidden&&(!owner||owner!==cloudUser?.id||!changed)){
   owner='';list.replaceChildren();loadIdeas();
  }
 };
 add.onclick=()=>{rows.push({label:'',codes:[''],enabled:true});edit();draw(rows.length-1)};
 reload.onclick=()=>loadIdeas(true);saveButton.onclick=saveIdeas;
}
function init(){
 initGiftIdeas();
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
root.ArtEssenciaNavigationAdminV1={load:()=>load(),loadForBatch:()=>load(true),
 isGroupsMode,batchReady:(groups=false)=>(groups?isGroupsMode():!!saved)&&!dirty&&!loading,fill,read,init,browseFamilies,browseAssignment};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window);
