/* Backoffice hierarchy editor. Cloud confirmation required before enabling product controls. */
(function(root){
'use strict';
const E=id=>document.getElementById(id);
let saved=null,draft=null,loading=false,dirty=false,originalAssignment=undefined,editorDirty=false,editorProduct=null,revertedDraft=null,navigationConfirmed=false;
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
 const update=()=>{if(loading||batchBusy)return;change(type==='checkbox'?input.checked:type==='number'?Number(input.value):input.value);dirty=true;invalidateCoverage();refreshRevertButton();status('Alterações por guardar')};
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
  button(card,'+ Subcategoria',()=>{if(loading||batchBusy)return;if(c.subcategories.length>=30)return status('Limite de 30 subcategorias');c.subcategories.push(newNode('Nova subcategoria'));dirty=true;invalidateCoverage();render();status('Alterações por guardar')});
  host.append(card);
 }
}
function validated(value){return {taxonomy:api().normalize(value.taxonomy),legacy_rules:Array.isArray(value.legacy_rules)?clone(value.legacy_rules):[]}}
async function client(){const c=initCloudClient();if(!c||!(cloudUser||await ensureCloudSession()))throw Error('Inicia sessão na Cloud');return c}
async function load(){
 if(loading||dirty||batchBusy)return;loading=true;navigationConfirmed=false;invalidateCoverage();
 try{const c=await client();const {data,error}=await c.rpc('artessencia_catalog_navigation_admin_v1');if(error)throw error;
 saved=data?validated(data):null;revertedDraft=null;
 if(!saved){
  const recovery=await c.rpc('artessencia_read_reverted_catalog_navigation_admin_v1');
  if(recovery.error)throw recovery.error;
  revertedDraft=recovery.data?validated(recovery.data):null;
 }
 draft=saved?clone(saved):revertedDraft?clone(revertedDraft):{taxonomy:seed().initialTaxonomy(),legacy_rules:seed().initialRules()};
 navigationConfirmed=true;
 render();refreshEditor();renderBatchRows();status(saved?'Estrutura sincronizada':revertedDraft?'Estrutura revertida — proposta recuperada, ainda não publicada':'Proposta inicial — ainda não publicada');
 }catch(e){status('Não foi possível carregar a estrutura. '+String(e.message||e));}
 finally{loading=false;refreshEditor();renderBatchRows();refreshRevertButton()}
}
async function save(){
 if(loading||!draft||batchBusy||!navigationConfirmed)return;loading=true;
 try{cleanCloud();const payload=validated(draft),c=await client();cleanCloud();
 if(!saved){if(recoveryRead(cloudUser?.id)?.state==='pending')throw Error('Existe um lote com receção incerta.');await verifyInitialCoverage(c,payload);cleanCloud();}
 if(!saved&&!confirm('Publicar a estrutura comercial preparada? Os produtos e as edições mantêm-se.'))return;
 const {data,error}=await c.rpc('artessencia_save_catalog_navigation_admin_v1',{p_navigation:payload,p_expected:saved});if(error)throw error;
 saved=validated(data);draft=clone(saved);dirty=false;revertedDraft=null;navigationConfirmed=true;invalidateCoverage();render();refreshEditor();renderBatchRows();status('Estrutura guardada na Cloud');
 }catch(e){status('Não guardado: '+String(e.message||e));}
 finally{loading=false;renderBatchRows();refreshRevertButton()}
}
function refreshRevertButton(){
 const b=E('catalogNavigationRevertV1');
 if(b)b.disabled=!navigationConfirmed||!saved||dirty||loading||batchBusy;
}
async function revertNavigation(){
 if(loading||batchBusy||dirty||!saved||!navigationConfirmed)return;
 let attempted=false;loading=true;refreshRevertButton();
 try{
  cleanCloud();const c=await client();cleanCloud();
  const uid=cloudUser?.id;if(!uid)throw Error('Sessão Cloud indisponível.');
  if(recoveryRead(uid)?.state==='pending')throw Error('Existe um lote com receção incerta.');
  if(!confirm('Repor a navegação comercial anterior? A estrutura atual ficará guardada na Cloud. Os produtos, preços e edições não serão alterados.'))return;
  const expected=clone(saved);
  attempted=true;
  const {data,error}=await c.rpc('artessencia_revert_catalog_navigation_admin_v1',{p_expected:expected});
  if(error)throw error;
  if(data?.reverted!==true||!data.draft||!same(validated(data.draft),expected))throw Error('Resposta de reversão não confirmada.');
  if(cloudUser?.id!==uid)throw Error('A sessão mudou; recarrega a estrutura.');
  saved=null;revertedDraft=validated(data.draft);draft=clone(revertedDraft);dirty=false;navigationConfirmed=true;invalidateCoverage();
  batchRows=[];batchSelected.clear();batchOwner=null;
  render();refreshEditor();status('Navegação anterior reposta. Estrutura recuperável guardada na Cloud; classificações preservadas.');
 }catch(e){
  if(attempted){navigationConfirmed=false;status('Reversão por confirmar. Recarrega a estrutura antes de guardar ou repetir. '+String(e.message||e))}
  else status('Reversão não executada: '+String(e.message||e));
 }finally{loading=false;refreshEditor();renderBatchRows();refreshRevertButton()}
}
function options(el,rows,value,placeholder){if(!el)return;el.replaceChildren();const blank=node('option',placeholder);blank.value='';el.append(blank);for(const r of rows){const o=node('option',r.label);o.value=r.id;el.append(o)}el.value=rows.some(r=>r.id===value)?value:''}
function refreshEditor(){
 const cat=E('prodNavigationCategoryV1'),sub=E('prodNavigationSubcategoryV1');if(!cat||!sub)return;
 const prior=editorDirty?{category_id:cat.value,subcategory_id:sub.value}:originalAssignment;
 const config=navigationConfirmed?saved?.taxonomy:null;
 const cats=config?.categories||[];
 options(cat,cats.filter(x=>x.enabled||x.id===prior?.category_id),prior?.category_id,'Por classificar');
 const selected=cats.find(x=>x.id===cat.value);
 options(sub,(selected?.subcategories||[]).filter(x=>x.enabled||x.id===prior?.subcategory_id),prior?.subcategory_id,'Sem subcategoria');
 cat.disabled=!config||!!editorProduct;sub.disabled=!config||!selected||!!editorProduct;
 const hint=E('prodNavigationHintV1');
 if(hint)hint.textContent=editorProduct?'Para alterar a classificação de uma referência existente, utiliza o painel Classificação comercial independente. A gravação da ficha não substitui a classificação.':'A nova classificação pode ser escolhida após carregar uma estrutura confirmada.';
}
function fill(p){editorProduct=p||null;originalAssignment=p?.catalogNavigationV1;editorDirty=false;refreshEditor()}
function read(){
 if(editorProduct)return {};
 if(!editorDirty||!saved||!navigationConfirmed)return originalAssignment===undefined?{}:{catalogNavigationV1:originalAssignment};
 const cat=E('prodNavigationCategoryV1')?.value||'',sub=E('prodNavigationSubcategoryV1')?.value||'';
 return {catalogNavigationV1:cat?{category_id:cat,subcategory_id:sub||null}:{category_id:null,subcategory_id:null}};
}

/* Independent commercial editor: never calls saveProduct(), save('products'),
   syncProductEditionAvailabilityV12618 or any catalogue publication routine. */
let batchRows=[],batchSelected=new Set(),batchBusy=false,batchRecovery=null,batchOwner=null,batchRecoveryAction='restore';
const recoveryAction=value=>['undo','redo','restore'].includes(value)?value:'restore';
const recoveryLabel=()=>batchRecoveryAction==='undo'?'Desfazer último lote':batchRecoveryAction==='redo'?'Refazer último lote':'Repor estado anterior do lote';
function refreshRecoveryButton(){const b=E('catalogClassifyRecoveryV1');if(b){b.textContent=recoveryLabel();b.disabled=batchBusy||loading||!batchRecovery?.length||!batchOwner||batchOwner!==cloudUser?.id;}}
const recoveryKey=uid=>'ae_catalog_classification_recovery_v1_'+uid;
function recoveryRead(uid){
 const raw=localStorage.getItem(recoveryKey(uid));if(raw===null)return null;
 let entry;try{entry=JSON.parse(raw)}catch(_){throw Error('Registo de recuperação ilegível; não guardar até verificar.')}
 if(!entry||!['pending','confirmed'].includes(entry.state)||!(Array.isArray(entry.changes)||(entry.state==='confirmed'&&entry.changes===null)))
  throw Error('Registo de recuperação inválido; não guardar até verificar.');
 return entry;
}
function recoveryWrite(uid,entry){localStorage.setItem(recoveryKey(uid),JSON.stringify(entry))}
const same=(a,b)=>stableStringify(a)===stableStringify(b);
const batchStatus=s=>{const el=E('catalogClassifyStatusV1');if(el)el.textContent=s};
function batchConfig(){return dirty||loading||!navigationConfirmed?null:(saved||(draft?validated(draft):null))}
function fieldState(data){return {present:Object.prototype.hasOwnProperty.call(data||{},'catalogNavigationV1'),value:data?.catalogNavigationV1??null}}
function cleanCloud(){
 if(navigator.onLine===false||cloudBusy||cloudPushRunning||productSyncBusyV19104||
    productionBlockedV1926()||hasRestorePendingV12645()||cloudMeta().dirty||cloudMeta().conflict||
    localStorage.getItem(REL_DIRTY)==='1'||hasPendingProductEditsV19102())
   throw Error('Sincroniza as alterações pendentes antes de classificar. Nenhum dado foi substituído.');
}
let coverageDisplayed=false;
const coverageStatus=s=>{const el=E('catalogClassifyCoverageV1');if(el)el.textContent=s};
function invalidateCoverage(){
 if(coverageDisplayed){coverageDisplayed=false;coverageStatus('Cobertura desatualizada. Verifica novamente a Cloud.')}
}
async function refreshCoverageAfterWrite(c,config,uid){
 if(!coverageDisplayed)return;
 coverageDisplayed=false;
 coverageStatus('A atualizar a cobertura após a gravação…');
 try{
  const result=await readCoverage(c,config);
  if(cloudUser?.id!==uid)throw Error('A sessão mudou.');
  showCoverage(result);
 }catch(e){coverageStatus('Classificação guardada. Cobertura por confirmar: '+String(e.message||e))}
}
async function readCoverage(c,payload){
 const {data,error}=await c.rpc('store_public_catalog_v1');if(error)throw error;
 if(!Array.isArray(data?.products))throw Error('Não foi possível verificar a cobertura pública.');
 const missing=data.products.filter(p=>!api().publicAssignment(payload.taxonomy,p,payload.legacy_rules)?.category_id);
 return {total:data.products.length,missing};
}
function showCoverage({total,missing}){
 coverageDisplayed=true;
 const labels=missing.slice(0,25).map(p=>[p.code,p.name||p.title].filter(Boolean).join(' · ')||String(p.id||'Referência não identificada'));
 coverageStatus('Última consulta à Cloud: '+(total-missing.length)+'/'+total+' produto(s) públicos com categoria válida.'+
  (missing.length?' Por classificar: '+labels.join('; ')+(missing.length>25?' (+ '+(missing.length-25)+' adicionais)':'')+'.':' Nenhum produto sem categoria.'));
}
async function checkCoverage(){
 if(batchBusy||loading)return;
 const config=batchConfig();
 if(!config){coverageStatus('Carrega a estrutura e guarda ou descarta alterações pendentes antes de verificar.');return}
 batchBusy=true;coverageDisplayed=false;coverageStatus('A verificar os produtos públicos na Cloud…');
 try{const c=await client();const uid=cloudUser?.id;if(!uid)throw Error('Sessão Cloud indisponível.');
  const result=await readCoverage(c,config);if(cloudUser?.id!==uid)throw Error('A sessão mudou; volta a verificar.');
  showCoverage(result);
 }catch(e){coverageStatus('Cobertura não confirmada: '+String(e.message||e))}
 finally{batchBusy=false;renderBatchRows();refreshRevertButton()}
}
async function verifyInitialCoverage(c,payload){
 const result=await readCoverage(c,payload);showCoverage(result);
 if(result.missing.length)throw Error(result.missing.length+' produto(s) sem categoria na nova estrutura. Prepara as classificações no painel abaixo antes de publicar.');
}
function batchTargetOptions(){
 const config=batchConfig(),cat=E('catalogClassifyCategoryV1'),sub=E('catalogClassifySubcategoryV1');
 if(!cat||!sub)return;
 const old=cat.value,oldSub=sub.value;
 options(cat,(config?.taxonomy.categories||[]).filter(x=>x.enabled),old,'Selecionar categoria');
 options(sub,(config?.taxonomy.categories.find(x=>x.id===cat.value)?.subcategories||[]).filter(x=>x.enabled),oldSub,'Sem subcategoria');
}
function renderBatchRows(){
 const host=E('catalogClassifyRowsV1');if(!host)return;
 host.replaceChildren();
 const query=String(E('catalogClassifySearchV1')?.value||'').trim().toLocaleLowerCase('pt-PT');
 const config=batchConfig(),onlyMissing=!!E('catalogClassifyOnlyMissingV1')?.checked;
 const visibleIds=[];
 for(const r of batchRows){
  const p=r.data||{},label=String(p.code||r.id)+' · '+String(p.name||'Sem nome');
  if(query&&!label.toLocaleLowerCase('pt-PT').includes(query))continue;
  const assignment=config?api().publicAssignment(config.taxonomy,{catalog_navigation:p.catalogNavigationV1,catalog_group:p.catalogGroupV191,catalog_subgroup:p.catalogSubgroupV191},config.legacy_rules):null;
  if(onlyMissing&&config&&assignment?.category_id)continue;
  visibleIds.push(r.id);
  const wrapper=node('label');wrapper.className='soft-note';wrapper.setAttribute('style','display:flex;align-items:flex-start;gap:10px;overflow-wrap:anywhere;min-width:0;');
  const check=node('input');check.type='checkbox';check.checked=batchSelected.has(r.id);check.disabled=batchBusy;
  check.onchange=()=>{if(check.checked){if(batchSelected.size>=25){check.checked=false;batchStatus('Limite de 25 referências por lote.');return}batchSelected.add(r.id)}else batchSelected.delete(r.id);batchStatus(batchSelected.size+' selecionado(s)');updateSelectionCount()};
  const category=config?.taxonomy.categories.find(x=>x.id===assignment?.category_id);
  const subgroup=category?.subcategories.find(x=>x.id===assignment?.subcategory_id);
  wrapper.append(check,node('span',label+' — '+[category?.label,subgroup?.label].filter(Boolean).join(' / ')+(category?'':'Por classificar')));
  host.append(wrapper);
 }
 function updateSelectionCount(){
  const count=E('catalogClassifySelectionV1'),visibleSelected=visibleIds.filter(id=>batchSelected.has(id)).length;
  if(count)count.textContent=visibleIds.length+' referência(s) visíveis · '+batchSelected.size+' selecionada(s)'+(batchSelected.size>visibleSelected?' ('+(batchSelected.size-visibleSelected)+' fora do filtro)':'');
 }
 updateSelectionCount();
 if(!visibleIds.length&&batchRows.length)host.append(node('p','Nenhuma referência corresponde aos filtros.'));
 batchTargetOptions();refreshRecoveryButton();
}
async function loadBatch(){
 if(batchBusy||loading)return;
 batchBusy=true;batchRows=[];batchSelected.clear();batchOwner=null;batchRecovery=null;batchRecoveryAction='restore';refreshRecoveryButton();batchStatus('A ler produtos confirmados na Cloud…');
 try{
  cleanCloud();const c=await client(),u=cloudUser;
  if(!u?.id)throw Error('Sessão Cloud indisponível.');
  const rows=[];
  for(let offset=0;;offset+=200){
   const {data,error}=await c.from(REL_TABLES.products).select('id,data,updated_at').eq('user_id',u.id).order('id').range(offset,offset+199);
   if(error)throw error;if(!Array.isArray(data))throw Error('Resposta Cloud inválida.');
   rows.push(...data);if(data.length<200)break;
   if(offset>=19800)throw Error('Limite de leitura atingido; nenhuma classificação alterada.');
  }
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Identidades duplicadas; volta a carregar.');
  cleanCloud();if(cloudUser?.id!==u.id)throw Error('A sessão mudou; volta a carregar.');
  batchRows=rows;batchSelected.clear();batchOwner=u.id;
  const recovery=recoveryRead(u.id);
  if(recovery?.state==='confirmed'){batchRecovery=recovery.changes;batchRecoveryAction=recoveryAction(recovery.action);}
  else if(recovery?.state==='pending'){
   const byId=new Map(rows.map(r=>[r.id,r]));
   const unchanged=recovery.changes.every(x=>{const r=byId.get(x.id);return r&&r.updated_at===x.expected_updated_at&&same(fieldState(r.data),x.before)});
   const applied=recovery.changes.every(x=>{const r=byId.get(x.id);return r&&same(fieldState(r.data),x.after)});
   if(unchanged){batchRecovery=recovery.previous||null;batchRecoveryAction=recoveryAction(recovery.previousAction);recoveryWrite(u.id,{state:'confirmed',changes:batchRecovery,action:batchRecoveryAction});}
   else if(applied){batchRecovery=null;batchStatus('Receção anterior incerta: os valores pretendidos existem na Cloud, mas não há confirmação da revisão do lote. Verifica o registo de recuperação antes de avançar.');return;}
   else{batchRecovery=null;batchStatus('Receção anterior incerta: houve alterações concorrentes. Não guardar novos lotes até reconciliar.');return;}
  }else batchRecovery=null;
  batchStatus(rows.length+' referências carregadas. Seleciona até 25.');
 }catch(e){batchStatus(String(e.message||e))}
 finally{batchBusy=false;renderBatchRows();refreshRevertButton()}
}
async function applyBatch(changes,undo=false){
 if(batchBusy||loading||!changes.length)return;
 let committed=false,lock=false,attempted=false,uid=null;
 const action=undo?batchRecoveryAction:'save';
 const priorRecovery=batchRecovery,priorAction=batchRecoveryAction;
 batchBusy=true;refreshRecoveryButton();
 try{
  cleanCloud();const config=batchConfig();if(!config)throw Error('Carrega a estrutura; guarda ou descarta alterações aos nomes antes de classificar.');
  const c=await client();cleanCloud();uid=cloudUser?.id;
  if(!uid||uid!==batchOwner)throw Error('Carrega os produtos desta sessão antes de guardar ou repor.');
  if(recoveryRead(uid)?.state==='pending')throw Error('Existe um lote com receção incerta. Carrega os produtos e reconcilia antes de continuar.');
  if(!confirm((undo?recoveryLabel()+' —':'Guardar apenas a classificação comercial de')+' '+changes.length+' produto(s)? Nenhum preço, ficha ou edição será gravado.'))return;
  recoveryWrite(uid,{state:'pending',changes,previous:priorRecovery,previousAction:priorAction,at:new Date().toISOString()});
  cloudBusy=true;lock=true;attempted=true;batchStatus('A guardar apenas a classificação comercial…');
  const {data,error}=await c.rpc('artessencia_save_catalog_classifications_v1',{p_expected_navigation:saved,p_draft_navigation:saved?null:config,p_changes:changes});
  if(error){
   // SQLSTATE 40001 returned by the RPC confirms transaction rejection.
   if(error.code==='40001'){
    recoveryWrite(uid,{state:'confirmed',changes:priorRecovery,action:priorAction});
    batchRows=[];batchSelected.clear();batchOwner=null;batchRecovery=null;batchRecoveryAction='restore';
    invalidateCoverage();batchStatus('Conflito: estrutura ou produto alterado noutra sessão. Nenhuma classificação deste lote foi guardada. Recarrega a estrutura e os produtos antes de tentar novamente.');return;
   }
   throw error;
  }
  if(!Array.isArray(data)||data.length!==changes.length)throw Error('Resposta inesperada: volta a carregar a Cloud antes de repetir.');
  committed=true;
  const original=new Map(changes.map(x=>[x.id,x]));
  if(new Set(data.map(x=>x.id)).size!==data.length)throw Error('Confirmação duplicada; não repetir sem recarregar.');
  for(const x of data){const p=original.get(x.id);if(!p||!x.updated_at||!same(p.before,x.before)||!same(p.after,x.after))throw Error('Confirmação incompleta; não repetir sem recarregar.')}
  batchRecovery=data.map(x=>({id:x.id,expected_updated_at:x.updated_at,before:x.after,after:x.before}));
  batchRecoveryAction=action==='save'||action==='redo'?'undo':action==='undo'?'redo':'restore';
  recoveryWrite(uid,{state:'confirmed',changes:batchRecovery,action:batchRecoveryAction,at:new Date().toISOString()});
  // Acknowledge only through a non-forced read. It refuses to overwrite edits made while the RPC was in flight.
  await refreshCoverageAfterWrite(c,config,uid);
  const refreshed=await relationalHydrateCore(false,false);
  batchRows=[];batchSelected.clear();
  batchStatus(refreshed?'Classificação confirmada na Cloud. Carrega os produtos para o próximo lote.':'Classificação confirmada na Cloud; receção local pendente. Sincroniza antes de continuar.');
 }catch(e){if(attempted){invalidateCoverage();batchRows=[];batchSelected.clear();batchRecovery=null;batchRecoveryAction='restore';batchOwner=null}batchStatus((committed?'Cloud guardada; ':attempted?'Receção por confirmar; carrega os produtos antes de repetir. ':'Não confirmado; ')+String(e.message||e))}
 finally{
  if(lock){cloudBusy=false;renderCloudUI();if(cloudPushPending&&!cloudPushRunning&&cloudStartupDone&&!cloudHydrating&&!cloudMeta().conflict&&!hasRestorePendingV12645()&&navigator.onLine!==false)scheduleCloudPushV1860(250)}
  batchBusy=false;renderBatchRows();refreshRevertButton()
 }
}
function submitBatch(){
 const cat=E('catalogClassifyCategoryV1')?.value,sub=E('catalogClassifySubcategoryV1')?.value||null;
 if(!cat){batchStatus('Seleciona uma categoria.');return}
 const chosen=batchRows.filter(r=>batchSelected.has(r.id));
 const changes=chosen.map(r=>({id:r.id,expected_updated_at:r.updated_at,before:fieldState(r.data),after:{present:true,value:{category_id:cat,subcategory_id:sub}}}));
 if(!changes.length){batchStatus('Seleciona pelo menos um produto.');return}
 void applyBatch(changes);
}
function initBatch(){
 const host=E('catalogNavigationCardV1');if(!host||E('catalogClassifyPanelV1'))return;
 const panel=node('section');panel.id='catalogClassifyPanelV1';panel.className='card';
 panel.append(node('h3','Classificação comercial independente'),node('p','Prepara a classificação antes de publicar a estrutura. Seleciona uma referência ou um lote até 25. Não altera fichas técnicas nem edições.'));
 const statusEl=node('p','Carrega os produtos confirmados na Cloud.');statusEl.id='catalogClassifyStatusV1';statusEl.setAttribute('role','status');statusEl.setAttribute('aria-live','polite');panel.append(statusEl);
 button(panel,'Verificar cobertura comercial',checkCoverage);
 const coverageEl=node('p','Consulta de leitura: identifica produtos públicos sem categoria.');coverageEl.id='catalogClassifyCoverageV1';coverageEl.setAttribute('role','status');coverageEl.setAttribute('aria-live','polite');panel.append(coverageEl);
 const filters=node('div');filters.setAttribute('style','display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px;align-items:end;');
 button(filters,'Carregar produtos',loadBatch).setAttribute('style','width:100%;min-height:44px;');
 const searchLabel=node('label','Pesquisar por referência ou nome'),search=node('input');searchLabel.className='field';search.id='catalogClassifySearchV1';search.type='search';search.oninput=renderBatchRows;searchLabel.append(search);filters.append(searchLabel);
 panel.append(filters);
 const missingLabel=node('label','Mostrar apenas por classificar'),missing=node('input');missing.id='catalogClassifyOnlyMissingV1';missing.type='checkbox';missing.onchange=renderBatchRows;missingLabel.setAttribute('style','display:flex;align-items:center;gap:10px;min-height:44px;');missingLabel.append(missing);panel.append(missingLabel);
 const selection=node('p','0 referências selecionadas');selection.id='catalogClassifySelectionV1';selection.setAttribute('role','status');panel.append(selection);
 button(panel,'Limpar seleção',()=>{if(batchBusy)return;batchSelected.clear();renderBatchRows()});
 const rows=node('div');rows.id='catalogClassifyRowsV1';panel.append(rows);
 const targets=node('div');targets.setAttribute('style','display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;');
 const catLabel=node('label','Categoria comercial'),cat=node('select');catLabel.className='field';cat.id='catalogClassifyCategoryV1';cat.onchange=batchTargetOptions;catLabel.append(cat);targets.append(catLabel);
 const subLabel=node('label','Subcategoria comercial'),sub=node('select');subLabel.className='field';sub.id='catalogClassifySubcategoryV1';subLabel.append(sub);targets.append(subLabel);panel.append(targets);
 button(panel,'Guardar só classificação',submitBatch);
 const recoveryButton=button(panel,'Repor estado anterior do lote',()=>{if(batchRecovery)void applyBatch(batchRecovery,true);else batchStatus('Não há lote confirmado. Carrega os produtos para recuperar o último lote.')});recoveryButton.id='catalogClassifyRecoveryV1';recoveryButton.disabled=true;
 button(panel,'Exportar registo de recuperação',()=>{const uid=cloudUser?.id,entry=uid&&localStorage.getItem(recoveryKey(uid));if(!entry){batchStatus('Não há registo de recuperação.');return}const url=URL.createObjectURL(new Blob([entry],{type:'application/json'}));const link=node('a');link.href=url;link.download='ArtEssencia-classificacao-recuperacao.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
 const revert=button(panel,'Repor navegação anterior',revertNavigation);revert.id='catalogNavigationRevertV1';revert.disabled=true;
 panel.append(node('p','A reversão conserva as classificações e guarda a estrutura na Cloud para nova publicação.'));
 host.append(panel);batchTargetOptions();refreshRevertButton();
}

function init(){
 const add=E('catalogNavigationAddV1'),saveButton=E('catalogNavigationSaveV1'),reload=E('catalogNavigationLoadV1'),cat=E('prodNavigationCategoryV1'),sub=E('prodNavigationSubcategoryV1');
 if(add)add.onclick=()=>{if(loading||batchBusy||!draft||draft.taxonomy.categories.length>=30)return;draft.taxonomy.categories.push({...newNode('Nova categoria'),subcategories:[]});dirty=true;invalidateCoverage();render();status('Alterações por guardar')};
 if(saveButton)saveButton.onclick=save;if(reload)reload.onclick=()=>{if(loading||batchBusy)return;if(dirty&&!confirm('Descartar alterações por guardar?'))return;dirty=false;load()};
 if(cat)cat.onchange=()=>{if(editorProduct||cat.disabled)return;editorDirty=true;sub.value='';refreshEditor()};if(sub)sub.onchange=()=>{if(editorProduct||sub.disabled)return;editorDirty=true};
 refreshEditor();initBatch();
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
