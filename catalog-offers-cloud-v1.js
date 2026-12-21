(function(root){
 'use strict';
 const cards=[
  ['obrigado','Para agradecer'],['aniversario','Aniversário'],['casa','Casa nova'],
  ['casamento','Casamento'],['batizado','Batizado'],['comunhao','Comunhão e profissão de fé'],
  ['lembranca-aniversario','Aniversário'],['empresas','Empresas']
 ].map(([id,label],i)=>({id,label,group:i<3?'Ofertas e ocasiões':'Lembrancinhas',
     name:(i<3?'':'Lembrancinhas · ')+label}));
 const norm=x=>String(x).trim().replace(/\s+/g,' ').normalize('NFC').toLocaleLowerCase('pt-PT');
 const byName=new Map(cards.map(c=>[norm(c.name),c.id]));
 const clone=structuredClone;
 const same=(a,b)=>{
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
 };
 const conflict=()=>Object.assign(Error('Outra versão já foi gravada.'),{code:'40001'});
 function groups(entries) {
  const output=Object.fromEntries(cards.map(c=>[c.id,[]]));
  if(!Array.isArray(entries))throw Error('Falta a seleção de ocasiões.');
  for(const entry of entries){
   if(typeof entry?.label!=='string'||typeof entry.code!=='string'||typeof entry.enabled!=='boolean')throw Error('Há uma seleção num formato desconhecido.');
   const list=output[byName.get(norm(entry.label))];
   if(!list||!entry.enabled)continue;
   if(list.includes(entry.code))throw Error('A mesma referência consta duas vezes da mesma ocasião. Revê a configuração.');
   list.push(entry.code);
  }
  return output;
 }
 function snapshot(data,user,base){
  if(data?.owner!==user||!Array.isArray(data.products)||typeof data.revision?.exists!=='boolean')throw Error('Não consegui confirmar a sessão e a lista de produtos.');
  const source=new Map(),products=[],reasons=new Map(),plaster=[];
  const gesso=data.canClassifyPlaster===true&&
    data.navigation?.taxonomy?.categories?.some(x=>x.id==='gesso'&&x.enabled===true)===true;
  for(const p of data.products){
   if(!p.code||source.has(p.code))throw Error('Há uma referência repetida. Confirma as fichas antes de editar.');
   source.set(p.code,p);
   if(p.category==='gesso')plaster.push(p.code);
   const v=[p.material,p.materialAlt].filter(z=>z!=null);
   const verified=v.length>0&&v.every(z=>typeof z==='string'&&norm(z)==='gesso');
   const confirmed=!!gesso&&verified&&p.unique===true&&(!p.category||p.category==='gesso');
   let photo='';
   if(typeof p.image==='string'&&p.image.startsWith(base+'/storage/v1/object/public/artessencia-shop/'))photo=p.image;
   const unavailable=verified&&!gesso?'A categoria Peças em gesso ainda não está configurada.':
     verified&&p.category&&p.category!=='gesso'?'A ficha já tem outra categoria.':null;
   products.push({code:p.code,name:p.name||p.code,material:verified?'Gesso':v[0]||'Por confirmar',
    materialAlt:p.materialAlt,category:p.category,confirmed,photo,unavailable});
   reasons.set(p.code,typeof p.reason==='string'?p.reason:'Disponibilidade por confirmar.');
  }
  const state={revision:JSON.stringify([data.revision.exists,data.revision.stamp,data.revision.ideas,data.navigation,gesso,
     data.products.map(p=>[p.id,p.code,p.stamp,p.reason,p.category])]),groups:groups(data.revision.ideas),plaster:plaster.sort()};
  return {state,products,source,data,canClassifyPlaster:gesso,reason:code=>reasons.get(code)??'Ficha indisponível.'};
 }
 function delta(current,draft){
  if(draft.revision!==current.state.revision)throw conflict();
  const updates={},changes=[];
  for(const c of cards){
   const requested=draft.groups[c.id],before=current.state.groups[c.id];
   if(!same(requested,before)){
    if(!Array.isArray(requested)||new Set(requested).size!==requested.length||
       requested.some(x=>!before.includes(x)&&current.reason(x)))throw Error('Confirma as sugestões desta ocasião.');
    updates[c.name]=requested;
   }
  }
  for(const code of new Set([...draft.plaster,...current.state.plaster])){
   const assigned=draft.plaster.includes(code);
   if(assigned===current.state.plaster.includes(code))continue;
   const source=current.source.get(code);
   if(!current.products.find(x=>x.code===code)?.confirmed||!source.stamp)throw Error('Falta confirmar o gesso ou a versão da ficha.');
   changes.push({id:source.id,code,stamp:source.stamp,assigned});
  }
  return {p_revision:current.data.revision,p_navigation:current.data.navigation,p_groups:updates,p_plaster:changes};
 }
 function sameSelection(state,draft){
  return cards.every(c=>same(state.groups[c.id],draft.groups[c.id]))&&same([...state.plaster].sort(),[...draft.plaster].sort());
 }
 // Só aceitar a transição pedida. As datas são carimbos PostgreSQL,
 // não contadores. Conservar os microssegundos e os campos de outras edições.
 function expectedWrite({base,draft,change,receipt},next){
  if(receipt&&receipt!==next.state.revision)return false;
  if(!sameSelection(next.state,draft)||!same(base.data.navigation,next.data.navigation)||
     base.source.size!==next.source.size)return false;
  const previous=base.data.revision,actual=next.data.revision;
  const modified=new Set(Object.keys(change.p_groups).map(norm));
  if(!modified.size){
   if(!same(previous,actual))return false;
  }else{
   if(!actual.exists||!actual.stamp||actual.stamp===previous.stamp)return false;
   const retained=e=>!e.enabled||!modified.has(norm(e.label));
   if(!same(previous.ideas.filter(retained),actual.ideas.filter(retained)))return false;
   for(const name of Object.keys(change.p_groups)){
    const selected=e=>e.enabled&&norm(e.label)===norm(name);
    const old=new Map(previous.ideas.filter(selected).map(e=>[e.code,e]));
    const wanted=change.p_groups[name].map(code=>old.get(code)||{code,label:name,enabled:true});
    const rows=actual.ideas.filter(selected);
    if(!wanted.every((e,i)=>same(e,rows[i])))return false;
   }
  }
  for(const [code,prior] of base.source){
   const now=next.source.get(code),edit=change.p_plaster.find(x=>x.code===code);
   if(!now)return false;
   if(!edit){if(!same(prior,now))return false;continue}
   if(!now.stamp||now.stamp===prior.stamp||
      !same({...prior,stamp:now.stamp,category:edit.assigned?'gesso':null},now))return false;
  }
  return true;
 }
 function verify(current,view){
  const wanted=current.data.revision.ideas.filter(e=>e.enabled&&current.reason(e.code)===''&&e.label.trim()).map(e=>[e.label,e.code]);
  const actual=view.content?.homepage?.catalogGiftIdeasV1??[];
  if(!Array.isArray(actual)||actual.some(e=>!e?.enabled||Object.keys(e).some(k=>!['label','code','enabled'].includes(k)))||
    !same(wanted,actual.map(e=>[e.label,e.code])))return false;
  const online=view.catalog?.products;
  if(!Array.isArray(online))return false;
  for(const p of current.products){
   if(current.reason(p.code))continue;
   const matches=online.filter(r=>r.code===p.code);
   if(matches.length!==1||matches[0].backoffice_product_id!==current.source.get(p.code).id)return false;
   if((matches[0].catalog_navigation?.category_id==='gesso')!==current.state.plaster.includes(p.code))return false;
  }
  return true;
 }
 async function openOffersCloud(){
  const cfg=cloudCfg(),client=initCloudClient(),uid=cloudUser?.id;
  const origin=String(cfg.url||'').replace(/\/$/,'');
  if(!uid||!client||!unlocked||typeof isolatedPreviewConfig==='undefined'||isolatedPreviewConfig!==null||
    origin!==ARTESSENCIA_SUPABASE_V1421.url||cfg.key!==ARTESSENCIA_SUPABASE_V1421.key||localAccountMismatchV1())
    throw Error('Confirma a sessão do Backoffice.');
  const check=()=>{
   if(!unlocked||cloudUser?.id!==uid||initCloudClient()!==client||cloudCfg().url!==origin||localAccountMismatchV1())
    throw Error('A sessão mudou. Reabre o Backoffice.');
  };
  async function identify(){
   check();const {data,error}=await client.auth.getUser();check();
   if(error||data?.user?.id!==uid)throw Error('Não foi possível confirmar a sessão do Backoffice.');
  }
  async function rpc(name,args={}){
   check();
   const {data,error}=await client.rpc(name,args);
   check();
   if(error){
    if(['40001','23505'].includes(error.code))throw conflict();
    if(error.code==='22023')throw Object.assign(Error('Confirma as referências e os materiais. A última alteração não foi guardada.'),{code:error.code});
    throw Error('A Cloud não confirmou a operação. Tenta novamente.');
   }
   return snapshot(data,uid,origin);
  }
  const load=()=>rpc('artessencia_offers_editor_v1');
  async function anonymous(name){
   const r=await fetch(origin+'/rest/v1/rpc/'+name,{method:'POST',credentials:'omit',cache:'no-store',
    redirect:'error',headers:{apikey:cfg.key,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error('A leitura do Catálogo ficou por confirmar.');
   return r.json();
  }
  async function readPublic(){
   const [content,catalog,navigation]=await Promise.all(['store_public_content_v3','store_public_catalog_v1','store_public_navigation_v1'].map(anonymous));
   check();return {content,catalog,navigation};
  }
  await identify();
  let current=await load(),busy=false,uncertain=null,blocked=false;
  async function confirm(snapshot){
   let view;
   try{view=await readPublic()}catch{check();throw Error('A Cloud guardou a seleção. Falta confirmar a leitura no Catálogo. Tenta novamente.')}
   check();
   const latest=await load();
   if(latest.state.revision!==snapshot.state.revision)throw conflict();
   if(!same(snapshot.data.navigation,view.navigation)||!verify(snapshot,view))
    throw Error('A Cloud guardou a seleção. O Catálogo ainda não confirmou a mesma versão.');
   return latest;
  }
  return Object.freeze({
   cloud:true,cards,pending:()=>!!uncertain,
   get products(){return current.products},
   get canClassifyPlaster(){return current.canClassifyPlaster},
   reason:code=>current.reason(code),load:()=>clone(current.state),
   // Rever é só leitura. Só a escolha explícita do utilizador altera a
   // base, depois de conferir que a versão mostrada ainda é a mais recente.
   review:async()=>{
    if(busy)throw Error('Aguarda pela operação em curso.');
    busy=true;
    try{
     await identify();
     const latest=await load();
     return clone(latest.state);
    }finally{busy=false}
   },
   adopt:async expected=>{
    if(busy)throw Error('Aguarda pela operação em curso.');
    const revision=expected?.revision;
    busy=true;
    try{
     await identify();
     const latest=await load();
     if(!revision||revision!==latest.state.revision){blocked=true;throw conflict()}
     current=latest;uncertain=null;blocked=false;
     return clone(current.state);
    }finally{busy=false}
   },
   refresh:async()=>{
    if(busy||blocked)return;
    const previous=current;
    await identify();
    const latest=await load();
    if(!busy&&!uncertain&&!blocked&&previous===current)current=latest;
   },
   preview:async(draft,id)=>{
    check();delta(current,draft);
    if(id==='gesso'&&!current.canClassifyPlaster)throw Error('A categoria de gesso está indisponível.');
    const view=await readPublic();
    check();
    const ordered=id==='gesso'?draft.plaster:draft.groups[id];
    const items=[],euro=new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
    for(const code of ordered){
     if(current.reason(code))continue;
     const product=current.products.find(p=>p.code===code);
     const matches=view.catalog.products.filter(p=>p.code===code&&p.backoffice_product_id===current.source.get(code)?.id);
     if(!product||matches.length!==1||(id==='gesso'&&!product.confirmed))continue;
     const row=matches[0],mode=String(row.personalization?.pricing?.mode||'fixed').toLowerCase();
     const amount=Number(row.price_direct);
     const priceLabel=row.price_validated===false?'Preço a confirmar':mode==='quote'?'Preço sob consulta':
       Number.isFinite(amount)&&amount>0?(mode==='from'?'Desde ':'')+euro.format(amount):'Preço a confirmar';
     items.push({code,name:product.name,photo:product.photo,priceLabel});
    }
    root.previewOfferDraftV1({id,items,check});
   },
   save:async draft=>{
    if(busy)throw Error('Aguarda pela gravação em curso.');
    if(blocked)throw conflict();
    draft=clone(draft);
    busy=true;
    try{
     await identify();
     if(draft.revision!==current.state.revision)throw conflict();
     // A base apresentada ao editor só avança após a confirmação pública.
     // Uma nova tentativa pode conter edições posteriores à resposta perdida.
     let base=current,confirmed=false;
     if(uncertain){
      const latest=await load();
      if(latest.state.revision===uncertain.base.state.revision&&!uncertain.receipt){
       base=latest; // A tentativa anterior não alterou a versão.
      }else{
       if(!expectedWrite(uncertain,latest))throw conflict();
       uncertain.receipt=latest.state.revision;
       base=await confirm(latest);
       uncertain.reflect?.(base.data.products);
       confirmed=true;
      }
     }
     if(!sameSelection(base.state,draft)){
      draft.revision=base.state.revision;
      const change=delta(base,draft);
      const reflect=change.p_plaster.length?root.catalogOffersCacheV1({uid,client,items:change.p_plaster}):null;
      uncertain={base,draft,change,receipt:null,reflect};
      let saved;
      try{saved=await rpc('artessencia_save_offers_v1',change)}
      catch(err){
       if(err.code==='22023'&&base.state.revision===current.state.revision)uncertain=null;
       throw err;
      }
      if(!expectedWrite(uncertain,saved))throw conflict();
      uncertain.receipt=saved.state.revision;
      base=await confirm(saved);
      uncertain.reflect?.(base.data.products);
     }else if(!confirmed)base=await confirm(base);
     current=base;uncertain=null;
     return clone(current.state);
    }catch(error){
     if(error.code==='40001')blocked=true;
     throw error;
    }finally{busy=false}
   }
  });
 }

 const E=id=>document.getElementById(id);
 const region=E('oe-editor');
 if(!region)return;
 const shell=region.querySelector('.oe-shell'),actions=region.querySelector('.oe-actions');
 const status=E('catalogGiftStatus'),link=E('oe-saved'),panel=E('catalogGiftEditor');
 let opening=false,owner=null,api,editor;
 function session(){
  if(!owner)return true;
  const valid=unlocked&&cloudUser?.id===owner&&!localAccountMismatchV1();
  region.hidden=!valid;
  if(!valid){
   E('oe-draft')?.close();
   E('oe-review')?.close();
   E('oe-import-review')?.close();
  }
  return valid;
 }
 function selected(id){
  E('oe-plaster-open').hidden=!api.canClassifyPlaster;
  if(id==='gesso'&&!api.canClassifyPlaster){link.hidden=true;return}
  link.href='https://catalogo.artessenciatlier.pt/?ocasiao='+encodeURIComponent(id);
  const label=cards.find(card=>card.id===id)?.name||'Peças em gesso';
  link.setAttribute('aria-label','Abrir a seleção guardada de «'+label+'» noutro separador');
  link.hidden=false;
 }
 async function open(plaster){
  if(opening||panel.getAttribute('aria-busy')==='true'||!session())return;
  shell.inert=opening=true;
  actions.hidden=false;
  if(!editor){
   E('oe-preview').disabled=true;
   status.textContent='A confirmar a seleção na Cloud…';
  }
  try{
   if(!editor){
    const uid=cloudUser?.id;
    api=await openOffersCloud();
    owner=uid;
    if(!session())return;
    editor=root.createOffersEditorV1({
     live:true,cloud:true,cards:api.cards,get products(){return api.products},
     reason:api.reason,review:api.review,adopt:api.adopt,pending:api.pending,active:session,
     load:api.load,save:api.save,preview:api.preview,loading:()=>opening,selected
    });
    E('oe-preview').disabled=false;
   }else{
    await api.refresh();
    if(!session())return;
    editor.applyLatest();
   }
   E('oe-plaster-open').hidden=!api.canClassifyPlaster;
   editor.setMode(plaster&&api.canClassifyPlaster);
  }catch(err){
   status.textContent=err.message||'Não foi possível confirmar a seleção.';
   status.dataset.state='error';
  }finally{shell.inert=opening=false;session()}
 }
 E('catalogGiftOpen').onclick=()=>open(false);
 E('oe-plaster-open').onclick=()=>open(true);
 document.addEventListener('visibilitychange',session);
 root.addEventListener('beforeunload',event=>{
  if(editor?.dirty()){event.preventDefault();event.returnValue=true}
 });
 const guard=new MutationObserver(session);
 for(const gate of [E('authGateV1880'),E('lockScreen')]){
  if(gate)guard.observe(gate,{attributes:true,attributeFilter:['class','hidden','style']});
 }
})(window);
