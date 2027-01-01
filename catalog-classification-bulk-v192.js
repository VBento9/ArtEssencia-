/* Classificar em lote. Reutiliza o contrato transacional do PR 327 e o diálogo existente. */
(()=>{
'use strict';
const E=id=>document.getElementById(id);
const HT=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const admin=window.ArtEssenciaNavigationAdminV1,nav=window.ArtEssenciaCatalogNavigationV1;
const PAGE=18,LIMIT=25,selected=new Set();
let page=0,query='',filter='missing',technical='all',busy=false,session=null,undo=null;
const same=(a,b)=>stableStringify(a)===stableStringify(b);
const groupKeys=['catalogGroupV191','catalogSubgroupV191'];
const groupState=d=>Object.fromEntries(groupKeys.filter(k=>Object.hasOwn(d,k)).map(k=>[k,d[k]]));
const fieldState=d=>session.groups?groupState(d):{present:Object.hasOwn(d,'catalogNavigationV1'),value:d.catalogNavigationV1??null};
const status=s=>{E('bulkStatus192').textContent=s;E('bulkDialog192').scrollTop=0};
const key=uid=>(session.groups?'ae_catalog_groups_recovery_v191_':'ae_catalog_bulk_recovery_v192_')+uid;
const store=entry=>sessionStorage.setItem(key(session.uid),JSON.stringify(entry));
function field(p,state,groups=session.groups){
 if(groups){
  for(const k of groupKeys){
   if(Object.hasOwn(state,k))p[k]=state[k];else delete p[k];
  }
 }else if(state.present)p.catalogNavigationV1=state.value;else delete p.catalogNavigationV1;
}
// Os IDs são os do Catálogo atual. Uma subcategoria pode repetir-se entre famílias.
function currentGroups(){
 return {categories:CATALOG_FAMILIES_V191.map(c=>({id:c.id,label:c.name,enabled:true,
  subcategories:c.subs.map(([id,label])=>({id,label,enabled:true}))}))};
}
function validPair(x){
 if(!x||Array.isArray(x)||typeof x!=='object'||Object.keys(x).some(k=>!groupKeys.includes(k)))return false;
 const {catalogGroupV191:g,catalogSubgroupV191:s}=x;
 if([g,s].some(v=>v!=null&&typeof v!=='string'))return false;
 if(!g)return !s;
 const c=catalogFamilyV191(g);
 return !!c&&(!s||c.subs.some(([id])=>id===s));
}
const rowById=id=>session?.rows.get(id);
const family=()=>session?.taxonomy.categories.find(x=>x.enabled&&x.id===E('bulkFamily192').value);
const assignment=p=>session.groups?nav.resolve(session.taxonomy,{
 category_id:p.catalogGroupV191,subcategory_id:p.catalogSubgroupV191
}):nav.publicAssignment(session.taxonomy,{
 catalog_navigation:p.catalogNavigationV1,catalog_group:p.catalogGroupV191,catalog_subgroup:p.catalogSubgroupV191
},session.raw.legacy_rules);
function label(p){
 const a=assignment(p),c=session.taxonomy.categories.find(x=>x.id===a?.category_id);
 return c?[c.label,c.subcategories.find(x=>x.id===a.subcategory_id)?.label].filter(Boolean).join(' › '):'Por classificar';
}
function clean(s,locked=false){
 if(!s?.uid||cloudUser?.id!==s.uid||cloudClient!==s.client||!s.client||globalThis.localAccountMismatchV1?.())
  throw Error('Confirma a conta e volta a carregar a lista.');
 const meta=cloudMeta();
 const stock=typeof aeStockReadPendingV1==='function'&&aeStockReadPendingV1();
 if(cloudConflict||meta.conflict)throw Error('Conflito de versões. Consulta «Recuperação & conflitos» na Cloud.');
 if(typeof localSaveFailedV1926!=='undefined'&&localSaveFailedV1926)
  throw Error('Falha ao guardar neste dispositivo. Mantém esta página aberta.');
 if(navigator.onLine===false)throw Error('Sem ligação. A classificação aguarda a confirmação da Cloud.');
 if(productionBlockedV1926()||hasRestorePendingV12645())
  throw Error('Sincronização suspensa. Há uma operação por confirmar na Cloud.');
 if((!locked&&cloudBusy)||cloudPushRunning||cloudHydrating||!cloudStartupDone||productSyncBusyV19104||
    (typeof stockReadActiveV1==='function'&&stockReadActiveV1()))
  throw Error('Sincronização em curso. Aguarda a confirmação e volta a carregar a lista.');
 if(cloudValidationFailureV19131)
  throw Error('Validação incompleta.'+(stock?' Stock por confirmar.':'')+' Consulta a atividade na Cloud.');
 if(meta.dirty||localStorage.getItem(REL_DIRTY)==='1'||hasPendingProductEditsV19102()||
    (typeof relOrderPendingSet==='function'&&relOrderPendingSet().size)||
    (typeof db!=='undefined'&&db?.orders?.some(o=>o.promoReconciliationPending?.newOrder)))
  throw Error('Sincroniza as alterações pendentes antes de classificar.');
 if(stock)throw Error('Stock por confirmar. Consulta «Produtos acabados» antes de classificar.');
 if(cloudPushPending||meta.verified!==true)
  throw Error('Confirmação da Cloud em falta. Consulta o estado em Cloud antes de classificar.');
 if(typeof editingProductCodeV147!=='undefined'&&editingProductCodeV147)
  throw Error('Conclui a edição da ficha antes de classificar em lote.');
}
function list(){
 const q=query.trim().toLocaleLowerCase('pt-PT');
 return [...session.rows.values()].filter(({data:p})=>filter==='all'||(filter==='complete')===!!assignment(p))
  .filter(({data:p})=>technical==='all'||p.category===technical)
  .filter(({data:p})=>[p.name,p.code,p.category].join(' ').toLocaleLowerCase('pt-PT').includes(q))
  .sort((a,b)=>String(a.data.name).localeCompare(String(b.data.name),'pt'));
}
function drawSub(){
 const cat=family(),el=E('bulkSub192');
 el.innerHTML='<option value="">Sem subcategoria</option>'+(cat?.subcategories||[]).filter(s=>s.enabled).map(x=>'<option value="'+HT(x.id)+'">'+HT(x.label)+'</option>').join('');
 el.value='';el.disabled=!cat;
}
function target(){
 const cat=family(),sub=E('bulkSub192').value||null;
 if(!cat||(sub&&!cat.subcategories.some(x=>x.id===sub&&x.enabled)))return null;
 return session.groups?{catalogGroupV191:cat.id,catalogSubgroupV191:sub||''}:
  {present:true,value:{category_id:cat.id,subcategory_id:sub}};
}
function changes(){
 const after=target();
 if(!after)return [];
 return [...selected].map(id=>{
  const r=rowById(id);
  return {id,expected_updated_at:r.updated_at,before:fieldState(r.data),after};
 }).filter(x=>session.groups?
  x.before.catalogGroupV191!==after.catalogGroupV191||(x.before.catalogSubgroupV191??'')!==after.catalogSubgroupV191:
  !same(x.before,x.after));
}
function summary(items){
 return items.map(x=>{
  const p={...rowById(x.id).data};
  field(p,x.before);const prior=label(p);field(p,x.after);
  return p.code+' · '+p.name+'\n'+prior+' → '+label(p);
 });
}
function count(){
 const items=session?changes():[];
 E('bulkCount192').textContent=selected.size+' de '+LIMIT+' selecionados';
 E('bulkApply192').disabled=busy||!items.length;
 E('bulkUndo192').disabled=busy||!undo?.length||!session;
 E('bulkPreview192').textContent=items.length?summary(items).join('\n\n'):
  selected.size&&target()?'A seleção já tem esta classificação.':'';
 E('bulkPreview192').hidden=!E('bulkPreview192').textContent;
}
// Diagnóstico local de leitura. As referências são comparadas sem unir registos
// nem alterar a seleção, a paginação ou as regras de confirmação do lote.
function resetBulkScope192(){
 E('bulkProgress192').textContent='';
 const details=E('bulkCompare192');
 details.hidden=true;details.open=false;E('bulkDifferences192').textContent='';
}
function checkCatalogBulkSessionV1(){
 if(session?.uid&&session.client&&session.uid===cloudUser?.id&&session.client===cloudClient&&!globalThis.localAccountMismatchV1?.())return true;
 resetBulkScope192();
 // Ocultar também a lista anterior, sem interferir numa confirmação em curso.
 E('bulkFields192').hidden=true;
 if(session)status('Confirma a conta e volta a carregar a lista.');
 return false;
}
function bulkScope192(rows){
 if(!checkCatalogBulkSessionV1())return false;
 const progress=E('bulkProgress192'),details=E('bulkCompare192'),body=E('bulkDifferences192');
 const localProducts=typeof db!=='undefined'&&Array.isArray(db?.products)?db.products:null;
 const summaryOf=products=>products.filter(p=>p&&assignment(p)).length+'/'+products.length+
  ' classificados · '+products.filter(p=>p?.archivedV1803).length+' em arquivo';
 progress.textContent='Cloud · '+summaryOf(rows.map(r=>r.data))+
  (localProducts?' | Neste dispositivo · '+summaryOf(localProducts):'')+' · Totais antes dos filtros, com arquivo incluído';
 E('bulkFields192').hidden=false;
 details.hidden=true;body.textContent='';
 if(!localProducts)return true;
 const local=new Map(),remote=new Map(rows.map(r=>[r.data.code,r]));
 const remoteIds=new Set(rows.map(r=>r.id)),localIds=new Set(),repeatedIds=new Set();
 const localOnly=[],cloudOnly=[],ambiguous=[],different=[],archive=[];
 let missing=0;
 for(const p of localProducts){
  if(p?._rid){
   if(localIds.has(p._rid))repeatedIds.add(p._rid);
   localIds.add(p._rid);
  }
  if(!String(p?.code||'').trim()){missing++;continue}
  if(local.has(p.code))local.set(p.code,null);
  else local.set(p.code,p);
 }
 // Só comparar classificações quando a referência e a identidade coincidem.
 // Uma referência renomeada não representa duas fichas em falta.
 for(const [code,p] of local){
  const r=remote.get(code);
  if(!p||repeatedIds.has(p._rid)){ambiguous.push(code);continue}
  if(!r){(remoteIds.has(p._rid)?ambiguous:localOnly).push(code);continue}
  if(p._rid!==r.id){ambiguous.push(code);continue}
  const here=assignment(p),there=assignment(r.data);
  if(here?.category_id!==there?.category_id||here?.subcategory_id!==there?.subcategory_id)different.push(code);
  if(!!p.archivedV1803!==!!r.data.archivedV1803)archive.push(code);
 }
 for(const [code,r] of remote){
  if(!local.has(code))(localIds.has(r.id)?ambiguous:cloudOnly).push(code);
 }
 const lines=[['Só neste dispositivo',localOnly],['Só na Cloud',cloudOnly],['Identidade a confirmar',ambiguous],['Classificação diferente',different],['Arquivo diferente',archive]]
  .filter(([,codes])=>codes.length).map(([label,codes])=>label+' · '+codes.join(', '));
 if(missing)lines.push('Sem referência local · '+missing);
 body.textContent=lines.join('\n');details.hidden=!lines.length;
 return true;
}
function draw(){
 if(!bulkScope192([...session.rows.values()]))return;
 const arr=list();page=Math.min(page,Math.max(0,Math.ceil(arr.length/PAGE)-1));
 const shown=arr.slice(page*PAGE,(page+1)*PAGE);
 E('bulkRows192').innerHTML=shown.length?shown.map(({data:p,id})=>'<label class="ae-bulk-row"><input type="checkbox" data-id="'+HT(id)+'" '+(selected.has(id)?'checked':'')+'><span><b>'+HT(p.name)+'</b><small>'+HT(p.code)+' · '+HT(p.category)+'</small></span><em>'+HT(label(p))+'</em></label>').join(''):'<p class="ae-bulk-empty">Nenhum produto com estes filtros.</p>';
 E('bulkRows192').querySelectorAll('[data-id]').forEach(input=>input.onchange=()=>{
  if(input.checked&&selected.size>=LIMIT){input.checked=false;return status('Seleciona até 25 produtos por lote.')}
  input.checked?selected.add(input.dataset.id):selected.delete(input.dataset.id);count();
 });
 E('bulkPage192').textContent='Página '+(page+1)+' / '+Math.max(1,Math.ceil(arr.length/PAGE))+' · '+arr.length+' produto(s)';
 E('bulkPrevious192').disabled=page===0;E('bulkNext192').disabled=(page+1)*PAGE>=arr.length;
 count();
}
function lock(value){
 if(!value)checkCatalogBulkSessionV1();
 busy=value;E('bulkFields192').disabled=value||!session;E('bulkClose192').disabled=value;
 E('bulkReload192').disabled=value;count();
}
// Uma perda de ligação nunca autoriza o reenvio automático nem uma reversão sem revisão.
function recover(){
 const entry=JSON.parse(sessionStorage.getItem(key(session.uid))||'null');
 if(!entry)return;
 const matches=x=>{
  const r=rowById(x.id);
  return r&&x.expected_updated_at===r.updated_at&&same(x.before,fieldState(r.data));
 };
 if(entry.pending){
  if(!entry.pending.every(matches)){
   const applied=entry.pending.every(x=>rowById(x.id)&&same(x.after,fieldState(rowById(x.id).data)));
   status((applied?'A Cloud contém os valores pedidos.':'A Cloud tem uma versão diferente.')+
    ' A resposta anterior perdeu-se. Revê a lista. A reversão automática ficou indisponível.');
   store({undo:null});return;
  }
  store({undo:entry.undo||null});
  status('A Cloud conserva o estado anterior. O pedido não foi repetido.');
 }
 if(entry.undo?.length){
  if(entry.undo.every(matches))undo=entry.undo;
  else status('A versão do último lote mudou. Reversão bloqueada para proteger as alterações mais recentes.');
 }
}
async function open(){
 if(busy)return;
 session=null;undo=null;selected.clear();page=0;query='';filter='missing';technical='all';
 E('bulkSearch192').value='';E('bulkState192').value='missing';E('bulkRows192').innerHTML='';
 resetBulkScope192();E('bulkPage192').textContent='';
 E('bulkFamily192').innerHTML=E('bulkTechnical192').innerHTML='';drawSub();
 if(!E('bulkDialog192').open)E('bulkDialog192').showModal();
 lock(true);status('A confirmar os produtos e as categorias do Catálogo…');
 try{
  const s={uid:cloudUser?.id,client:cloudClient};clean(s);
  if(!admin?.loadForBatch||!admin?.batchReady||!admin?.isGroupsMode||!nav?.normalize)
   throw Error('A atualização do Backoffice está incompleta. Volta a carregar a página com ligação à Internet.');
  s.raw=await admin.loadForBatch();clean(s);
  s.groups=s.raw===null;
  s.taxonomy=s.groups?currentGroups():nav.normalize(s.raw.taxonomy);
  const rows=await readProductRowsV19231(s.uid);clean(s);
  s.rows=new Map();const codes=new Set();
  for(const r of rows){
   if(!r.id||!r.updated_at||!r.data?.code||s.rows.has(r.id)||codes.has(r.data.code))
    throw Error('Existem referências sem identificação, sem revisão ou repetidas. Verifica a sincronização.');
   codes.add(r.data.code);s.rows.set(r.id,r);
  }
  session=s;
  E('bulkFamily192').innerHTML='<option value="">Escolher categoria…</option>'+s.taxonomy.categories.filter(x=>x.enabled).map(x=>'<option value="'+HT(x.id)+'">'+HT(x.label)+'</option>').join('');
  E('bulkFamily192').value='';
  E('bulkTechnical192').innerHTML='<option value="all">Todas as categorias técnicas</option>'+[...new Set(rows.map(r=>r.data.category).filter(Boolean))].sort().map(c=>'<option value="'+HT(c)+'">'+HT(c)+'</option>').join('');
  E('bulkTechnical192').value='all';
  status((s.groups?'Famílias atuais do Catálogo. «Por classificar» indica que não há uma família gravada. O Catálogo pode já usar o tipo do produto. ':'')+'Seleciona até 25 produtos. Confere o antes e o depois.');
  recover();drawSub();draw();
 }catch(e){session=null;status(e.message||'Não foi possível carregar a lista.')}
 finally{lock(false)}
}
// Atualizar só o campo confirmado nas duas cópias da cache, sem enfileirar uma ficha.
// Conservar os valores locais derivados, inclusive quando não existem na Cloud.
function checkRevision(revisions,code,version){
 // PostgREST devolve UTC. Conservar os microssegundos ao comparar.
 const utc=v=>String(v).replace(/(?:\.(\d{1,6}))?(?:Z|\+00:00)$/,(_,digits='')=>'.'+digits.padEnd(6,'0'));
 if(revisions[code]&&utc(revisions[code])>utc(version))throw Error('Há uma versão mais recente. Sincroniza antes de continuar.');
}
function reflect(changed,context=session){
 const lookup=id=>context.rows.get(id);
 const stateOf=p=>context.groups?groupState(p):{present:Object.hasOwn(p,'catalogNavigationV1'),value:p.catalogNavigationV1??null};
 const raw=localStorage.getItem(KEY),cache=raw?JSON.parse(raw):null;
 const revisions=JSON.parse(localStorage.getItem('ae_product_revisions_19107')||'{}');
 const updates=[];
 for(const x of changed){
  const code=lookup(x.id).data.code;
  checkRevision(revisions,code,x.updated_at);
  for(const copy of cache?[db,cache]:[db]){
   const matches=copy.products.filter(p=>p.code===code);
   const p=matches[0];
   if(matches.length!==1||p._rid!==x.id||(!same(stateOf(p),x.before)&&!same(stateOf(p),x.after)))
    throw Error('A cópia local mudou. Sincroniza antes de continuar.');
   updates.push({copy,p,state:x.after});
  }
  revisions[code]=x.updated_at;
 }
 for(const u of updates)if(u.copy===cache)field(u.p,u.state,context.groups);
 if(cache){
  // Um segundo separador pode guardar antes de receber o evento de sincronização.
  // Guardar apenas os campos confirmados, separados por conta, produto e modo.
  const marker='ae_catalog_confirmed_191_'+context.uid;
  const marks=JSON.parse(localStorage.getItem(marker)||'{}');
  const ids=new Set(cache.products.map(p=>p._rid));
  for(const id of Object.keys(marks))if(!ids.has(id))delete marks[id];
  for(const x of changed){
   const code=lookup(x.id).data.code;
   const entry=marks[x.id]?.code===code?marks[x.id]:{code};
   const fields={};field(fields,x.after,context.groups);
   entry[context.groups?'groups':'navigation']=fields;
   marks[x.id]=entry;
  }
  localStorage.setItem(marker,JSON.stringify(marks));
  localStorage.setItem(KEY,JSON.stringify(cache));
 }
 for(const u of updates)if(u.copy===db)field(u.p,u.state,context.groups);
 localStorage.setItem('ae_product_revisions_19107',JSON.stringify(revisions));
}
// Reutilizar apenas a validação de sincronização e a atualização da cache.
// Não abrir um lote, alterar a respetiva sessão ou enviar a ficha completa.
if(document.getElementById('oe-editor')){
 window.catalogOffersCacheV1 = function({uid,client,items}){
  if(busy||!items.length||items.length>LIMIT)throw Error('Confirma as fichas a classificar antes de guardar.');
  const context={uid,client,groups:false,rows:new Map()};
  clean(context);
  const versions=JSON.parse(localStorage.getItem('ae_product_revisions_19107')||'{}');
  for(const item of items){
   const rows=db.products.filter(p=>p.code===item.code);
   const p=rows[0],value=p?.catalogNavigationV1;
   if(rows.length!==1||p._rid!==item.id||!!item.assigned=== (value?.category_id==='gesso')||
      (value?.category_id && value.category_id!=='gesso')||value?.subcategory_id)
    throw Error('A categoria local diverge da Cloud. Confirma a ficha antes de continuar.');
   checkRevision(versions,p.code,item.stamp);
   context.rows.set(item.id,{data:{code:item.code},before:{present:Object.hasOwn(p,'catalogNavigationV1'),value:value??null}});
  }
  return function confirm(products){
   clean(context);
   const changes=items.map(item=>{
    const row=products.find(p=>p.id===item.id&&p.code===item.code);
    if(!row?.stamp||row.stamp===item.stamp||row.category!==(item.assigned?'gesso':null))
     throw Error('A revisão da categoria ficou por confirmar.');
    return {id:item.id,updated_at:row.stamp,before:context.rows.get(item.id).before,
     after:{present:item.assigned,value:item.assigned?{category_id:'gesso',subcategory_id:null}:null}};
   });
   reflect(changes,context);
  };
 };
}
function validate(items){
 if(!admin.batchReady(session.groups)||!items.length||items.length>LIMIT||new Set(items.map(x=>x.id)).size!==items.length)
  throw Error('Recarrega a lista para confirmar o lote.');
 const revisions=JSON.parse(localStorage.getItem('ae_product_revisions_19107')||'{}');
 for(const x of items){
  const r=rowById(x.id),after=x.after;
  if(!r||r.updated_at!==x.expected_updated_at||!same(fieldState(r.data),x.before))
   throw Error('A versão mudou. Recarrega a lista.');
  checkRevision(revisions,r.data.code,r.updated_at);
  // O estado antigo também tem de poder ser reposto pela mesma função.
  for(const state of [x.before,after]){
   if(session.groups){
    if(!validPair(state))throw Error('Família ou subcategoria incompatível. Revê '+r.data.code+'.');
    continue;
   }
   const v=state.value;
   if(typeof state.present!=='boolean'||(!state.present&&v!==null)||
      (v!==null&&!same(v,{category_id:null,subcategory_id:null})&&!same(nav.resolve(session.taxonomy,v),v)))
    throw Error('Classificação incompatível com a estrutura atual. Revê '+r.data.code+'.');
  }
  const matches=db.products.filter(p=>p.code===r.data.code);
  if(matches.length!==1||matches[0]._rid!==r.id||!same(fieldState(matches[0]),x.before))
   throw Error('A classificação local diverge da Cloud. Sincroniza antes de continuar.');
 }
}
async function submit(reverse=false){
 if(!session||busy)return;
 const items=reverse?undo:changes();if(!items?.length)return;
 let attempted=false,confirmed=false,locked=false;
 const s=session;
 try{
  clean(s);validate(items);
  const title=reverse?'Desfazer o último lote?':'Guardar apenas a classificação do Catálogo?';
  if(!confirm(title+'\n\n'+summary(items).join('\n\n')+'\n\nSó serão alteradas a categoria e a subcategoria.'))return;
  clean(s);validate(items);
  lock(true);store({pending:items,undo});
  cloudBusy=true;locked=true;
  status(reverse?'A reverter o lote…':'A guardar a classificação…');
  attempted=true;
  const {data,error}=s.groups?
   await s.client.rpc('artessencia_save_catalog_groups_v191',{p_changes:items}):
   await s.client.rpc('artessencia_save_catalog_classifications_v1',{
    p_expected_navigation:s.raw,p_draft_navigation:null,p_changes:items
   });
  if(error){
   if(['40001','22023','23514','42501','PGRST202','42883'].includes(error.code)){
    store({undo});attempted=false;session=null;
    throw Error(error.code==='40001'?'Conflito de versões. Nenhuma alteração foi guardada. Recarrega a lista.':
     'A Cloud recusou o lote. Nada foi gravado. Verifica a função e as permissões.');
   }
   throw error;
  }
  if(!Array.isArray(data)||data.length!==items.length||new Set(data.map(x=>x.id)).size!==items.length)
   throw Error('Confirmação incompleta.');
  const receipts=new Map(data.map(x=>[x.id,x]));
  for(const item of items){
   const rec=receipts.get(item.id);
   if(!rec?.updated_at||rec.updated_at===item.expected_updated_at||!same(rec.before,item.before)||!same(rec.after,item.after))
    throw Error('Recibo inválido.');
  }
  confirmed=true;
  undo=reverse?null:data.map(x=>({id:x.id,expected_updated_at:x.updated_at,before:x.after,after:x.before}));
  store({undo});clean(s,true);
  const {data:rows,error:readError}=await s.client.from(REL_TABLES.products)
   .select('id,data,updated_at').eq('user_id',s.uid).in('id',items.map(x=>x.id));
  clean(s,true);
  if(readError||!Array.isArray(rows)||rows.length!==items.length||new Set(rows.map(r=>r.id)).size!==items.length)
   throw Error('Leitura incompleta.');
  for(const r of rows){
   const rec=receipts.get(r.id),prior=rowById(r.id);
   if(!rec||r.updated_at!==rec.updated_at)throw Error('A revisão já mudou.');
   const expected={...prior.data};field(expected,rec.after);
   if(!same(expected,r.data))throw Error('A verificação da ficha falhou.');
  }
  reflect(data);
  for(const r of rows)s.rows.set(r.id,r);
  selected.clear();page=0;draw();
  status((reverse?'Lote revertido e confirmado':'Classificação guardada e confirmada')+' na Cloud · '+items.length+(items.length===1?' produto.':' produtos.'));
  renderProducts();
 }catch(e){
  if(attempted){
   session=null;undo=null;
   status(confirmed?'Operação aceite na Cloud. Verificação local por concluir. Sincroniza e recarrega antes de continuar.':
    'Resultado por confirmar. Recarrega a lista antes de repetir.');
  }else status(e.message||'Não foi possível preparar o lote.');
 }finally{
  if(locked){
   cloudBusy=false;renderCloudUI();
   if(cloudPushPending&&!cloudPushRunning&&cloudStartupDone&&!cloudHydrating&&!cloudMeta().conflict&&!hasRestorePendingV12645()&&navigator.onLine!==false)
    scheduleCloudPushV1860(250);
  }
  lock(false);
 }
}
function init(){
 const anchor=E('catalogClassificationProgressV191');if(!anchor||E('bulkDialog192'))return;
 const b=document.createElement('button');b.type='button';b.className='btn ghost ae-bulk-trigger';b.textContent='Classificar em lote';b.onclick=open;anchor.insertAdjacentElement('afterend',b);
 const dialog=document.createElement('dialog');dialog.id='bulkDialog192';dialog.className='ae-bulk-dialog';
 dialog.innerHTML=`
  <div class="ae-bulk-content">
  <div class="ae-bulk-head"><div><strong>Classificação comercial em lote</strong><small id="bulkProgress192"></small></div><button type="button" class="btn ghost" id="bulkClose192">Fechar</button></div>
  <details id="bulkCompare192" hidden><summary>Conferir referências deste dispositivo e da Cloud</summary><p id="bulkDifferences192" style="white-space:pre-line;overflow-wrap:anywhere"></p></details>
  <div class="ae-bulk-choices"><p class="ae-bulk-hint" id="bulkStatus192" role="status"></p><button id="bulkReload192" type="button" class="btn ghost">Recarregar</button></div><fieldset id="bulkFields192">
  <div class="ae-bulk-controls"><input id="bulkSearch192" type="search" placeholder="Pesquisar nome ou código" aria-label="Pesquisar"><select id="bulkState192" aria-label="Estado da classificação"><option value="missing">Por classificar</option><option value="complete">Classificados</option><option value="all">Todos</option></select><select id="bulkTechnical192" aria-label="Categoria técnica"></select></div>
  <div class="ae-bulk-choices"><b id="bulkCount192">0 selecionados</b><button type="button" id="bulkSelectPage192" class="btn ghost">Selecionar página</button><button type="button" id="bulkClear192" class="btn ghost">Limpar</button></div>
  <div class="ae-bulk-rows" id="bulkRows192"></div>
  <div class="ae-bulk-pagination"><button id="bulkPrevious192" type="button" class="btn ghost">Anterior</button><span id="bulkPage192"></span><button id="bulkNext192" type="button" class="btn ghost">Seguinte</button></div>
  <div class="ae-bulk-target"><label>Categoria do Catálogo<select id="bulkFamily192"></select></label><label>Subcategoria<select id="bulkSub192" disabled></select></label></div><div id="bulkPreview192" aria-live="polite" hidden></div>
  <div class="ae-bulk-foot"><button type="button" class="btn ghost" id="bulkUndo192" disabled>Desfazer último lote</button><button type="button" class="btn primary" id="bulkApply192" disabled>Guardar seleção</button></div></fieldset></div>`;
 document.body.append(dialog);
 window.checkCatalogBulkSessionV1=()=>{if(session&&dialog.open)checkCatalogBulkSessionV1()};
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 E('bulkFamily192').onchange=()=>{drawSub();count()};
 E('bulkSub192').onchange=count;
 E('bulkClose192').onclick=()=>dialog.close();
 E('bulkReload192').onclick=open;
 E('bulkSearch192').oninput=e=>{query=e.target.value;page=0;draw()};
 E('bulkState192').onchange=e=>{filter=e.target.value;page=0;draw()};
 E('bulkTechnical192').onchange=e=>{technical=e.target.value;page=0;draw()};
 E('bulkSelectPage192').onclick=()=>{
  const ids=list().slice(page*PAGE,(page+1)*PAGE).map(r=>r.id);
  if(new Set([...selected,...ids]).size>LIMIT)return status('Seleciona até 25 produtos por lote.');
  ids.forEach(id=>selected.add(id));draw();
 };
 E('bulkClear192').onclick=()=>{selected.clear();draw()};
 E('bulkPrevious192').onclick=()=>{page--;draw()};
 E('bulkNext192').onclick=()=>{page++;draw()};
 E('bulkApply192').onclick=()=>submit();
 E('bulkUndo192').onclick=()=>submit(true);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

/* Revisão editorial existente primeiro; o diagnóstico apenas a complementa. */
(function(){
 var css=document.createElement('link');css.rel='stylesheet';css.href='/catalog-review-workflow-v1995.css';document.head.appendChild(css);
 var review=document.createElement('script');review.src='/catalog-review-workflow-v1995.js';
 function loadOverview(){
  var script=document.createElement('script');script.src='/catalog-publication-overview-v1.js';document.head.appendChild(script);
 }
 review.addEventListener('load',loadOverview,{once:true});
 review.addEventListener('error',loadOverview,{once:true});
 document.head.appendChild(review);
})();
