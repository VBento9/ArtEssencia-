// Contextual navigation only. Keeps existing searches, filters and editor drafts.
(function(){
 'use strict';

 // Commercial navigation: preserves existing screens, handlers and business data.
 function initCommercialHub(){
  if(location.pathname.match(/^\/conta\/?$/)||document.getElementById('commercialHub'))return;
  const nav=document.getElementById('nav'),anchor=document.getElementById('catalogDigital');
  if(!nav||!anchor||typeof go!=='function'||typeof pages==='undefined'||!Array.isArray(pages))return;
  const routes=['publication','homepage','specialEditions'];
  if(routes.some(id=>!document.getElementById(id)||!nav.querySelector('button[data-page="'+id+'"]')))return;
  const make=(tag,cls,value)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value)el.textContent=value;return el};
  const action=(id,label)=>{const b=make('button','btn',label);b.type='button';b.addEventListener('click',()=>go(id));return b};
  // Os diagnósticos existentes ficam junto dos controlos do Catálogo.
  // O antigo atalho de gestão da Loja encaminhava apenas para Entregas.
  const hub=make('details','card ae-catalog-checks');hub.id='commercialHub';
  hub.append(make('summary','','Verificações e organização do Catálogo'));
  // Reuse the canonical publication reconciliation. Do not recalculate
  // visibility, seasonal rules or product readiness in a second module.
  const publicationTitle=document.getElementById('publicationSyncTitleV1812');
  const publicationDetail=document.getElementById('publicationSyncDetailV1812');
  if(publicationTitle&&publicationDetail&&typeof loadPublicationRemoteV1812==='function'){
   const overview=make('section','card'),headline=make('h3','','Publicação de produtos e coleções');
   const result=make('p','muted','Por verificar'),detail=make('p','muted');
   result.setAttribute('role','status');
   const controls=make('div','btnrow'),verify=make('button','btn','Verificar publicação');
   verify.type='button';
   verify.addEventListener('click',async()=>{
    if(verify.disabled)return;
    verify.disabled=true;result.textContent='A verificar…';detail.textContent='';
    try{
     await loadPublicationRemoteV1812(true);
     result.textContent=publicationTitle.textContent||'Estado não confirmado';
     detail.textContent=publicationDetail.textContent||'';
    }catch(error){result.textContent='Estado não confirmado';detail.textContent='Não foi possível verificar a publicação.';}
    finally{verify.disabled=false;}
   });
   controls.append(verify,action('publication','Consultar publicação'));
   overview.append(headline,make('p','muted','Compara os dados sem mudar a visibilidade dos produtos.'),result,detail,controls);
   overview.id='commercialPublicationOverview';
   hub.append(overview);
  }
  // Read only: use the same collection scheduling and readiness rules as
  // the existing commercial calendar, with no membership reconciliation.
  if(typeof commercialEditionStateV1850==='function'&&typeof commercialReadinessV1850==='function'){
   const collections=make('section','card'),summary=make('p','muted','Por consultar'),list=make('div','form-grid');
   collections.id='commercialCollectionsOverview';
   summary.setAttribute('role','status');
   const refresh=make('button','btn','Consultar coleções');refresh.type='button';
   refresh.addEventListener('click',async()=>{
    if(refresh.disabled)return;
    refresh.disabled=true;summary.textContent='A consultar…';list.replaceChildren();
    try{
     const client=typeof initCloudClient==='function'?initCloudClient():null;
     const user=typeof cloudUser!=='undefined'&&cloudUser?cloudUser:typeof ensureCloudSession==='function'?await ensureCloudSession():null;
     if(!client||!user)throw Error('Cloud indisponível');
     const {data,error}=await client.rpc('artessencia_list_shop_special_editions_admin_v1');
     if(error||!Array.isArray(data))throw Error('Coleções não confirmadas');
     const rows=data.map(ed=>({ed,state:commercialEditionStateV1850(ed),readiness:commercialReadinessV1850(ed)}));
     const count=key=>rows.filter(r=>r.state.key===key).length;
     summary.textContent='A decorrer: '+count('live')+' · Agendadas: '+count('planned')+' · Terminadas: '+count('ended')+' · Inativas: '+count('off');
     const upcoming=rows.filter(r=>['live','planned'].includes(r.state.key)).sort((a,b)=>a.state.rank-b.state.rank||String(a.ed.starts_at||'').localeCompare(String(b.ed.starts_at||'')));
     for(const {ed,state,readiness} of upcoming.slice(0,6)){
      const item=make('div','card');
      item.append(make('h3','',ed.name||ed.slug||'Sem nome'),make('p','muted',state.label+' · '+readiness.label),action('specialEditions','Gerir edições'));
      list.append(item);
     }
     if(upcoming.length>6)list.append(make('p','muted','Mais coleções no Calendário Comercial.'));
     if(!upcoming.length)list.append(make('p','muted','Sem coleções a decorrer ou agendadas.'));
    }catch(error){summary.textContent='Coleções não confirmadas';list.replaceChildren();}
    finally{refresh.disabled=false;}
   });
   const controls=make('div','btnrow');controls.append(refresh,action('commercialCalendar','Abrir Calendário Comercial'));
   collections.append(make('div','section-title','Planeamento de coleções'),make('p','muted','Consulta o planeamento guardado. Uma edição a decorrer não implica visibilidade pública.'),summary,controls,list);
   hub.append(collections);
  }
  // One canonical editor per configuration. These shortcuts open the existing
  // controls rather than cloning inputs, saving settings or copying data.
  const shortcuts=[
   ['catalogFamiliesCardV1823','Famílias públicas','Organizar os filtros e famílias sem modificar as categorias técnicas.'],
   ['catalogAppearanceCardV1864','Aparência do Catálogo','Personalizar o fundo geral, independentemente da página inicial.']
  ].filter(([id])=>document.getElementById(id));
  if(shortcuts.length){
   const config=make('section','card'),configGrid=make('div','form-grid');
   config.append(make('div','section-title','Organização e aparência'),configGrid);
   for(const [id,label,description] of shortcuts){
    const item=make('div','card'),button=make('button','btn','Gerir '+label);
    button.type='button';button.setAttribute('aria-controls',id);
    button.addEventListener('click',()=>{
     go('catalogDigital');
     requestAnimationFrame(()=>{
      if(anchor.classList.contains('active'))document.getElementById(id)?.scrollIntoView?.({block:'start',behavior:'auto'});
     });
    });
    item.append(make('h3','',label),make('p','muted',description),button);
    configGrid.append(item);
   }
   hub.append(config);
  }
  const gifts=document.getElementById('catalogGiftCard');
  if(gifts)gifts.after(hub);else anchor.append(hub);
  for(const id of routes){
   const back=make('div','btnrow');
   back.append(action('catalogDigital','‹ Catálogo Digital'));
   document.getElementById(id).prepend(back);
  }
 }

 function init(){
  initCommercialHub();
  const heading=document.querySelector('.page-heading');
  if(!heading||document.getElementById('aeModuleSearch'))return;
  const fields={orders:['orderSearch','Pesquisar encomendas'],products:['productSearch','Pesquisar produtos'],stock:['stockSearch','Pesquisar stock'],clients:['clientSearch','Pesquisar clientes'],production:['prodDate','Data de entrega']};
  const button=document.createElement('button');button.id='aeModuleSearch';button.type='button';button.className='btn';
  function target(){const active=document.querySelector('.screen.active'),entry=fields[active?.id];return entry&&{id:active.id,input:document.getElementById(entry[0]),label:entry[1]}}
  function update(){const t=target();button.hidden=!t?.input;if(t?.input){button.textContent=t.label;button.setAttribute('aria-controls',t.input.id)}else button.removeAttribute('aria-controls')}
  button.addEventListener('click',()=>{
   const t=target();if(!t?.input)return;
   // Reuse the catalogue action so the compact editor retains its draft and state.
   if(t.id==='products'&&t.input.closest('[hidden]'))document.querySelector('#aeProductsCompact button')?.click();
   if(!t.input.getClientRects().length)return;
   t.input.focus({preventScroll:true});
   t.input.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  });
  const actions=document.createElement('div');actions.className='ae-heading-actions';
  const menu=document.getElementById('aeTabletMenu');if(menu)actions.append(menu);
  actions.append(button);heading.append(actions);
  // Pesquisa de módulos baseada exclusivamente na navegação já existente.
  const jump=document.createElement('button');
  jump.id='aeJumpModule';jump.type='button';jump.className='btn ghost';
  jump.textContent='Ir para módulo';jump.setAttribute('aria-haspopup','dialog');
  jump.setAttribute('aria-label','Ir rapidamente para outro módulo do Backoffice');
  jump.title='Ir para módulo (Ctrl+K)';
  actions.append(jump);
  const backdrop=document.createElement('div');
  backdrop.id='aeModulePaletteBackdrop';backdrop.className='ae-module-palette-backdrop';
  backdrop.hidden=true;
  const dialog=document.createElement('div');
  dialog.className='ae-module-palette';dialog.setAttribute('role','dialog');
  dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','aePaletteHeading');
  const header=document.createElement('div');header.className='ae-module-palette-header';
  const title=document.createElement('strong');title.id='aePaletteHeading';title.textContent='Ir para módulo';
  const close=document.createElement('button');close.type='button';close.className='ae-palette-close';close.textContent='Fechar';
  close.setAttribute('aria-label','Fechar pesquisa de módulos');
  header.append(title,close);
  const search=document.createElement('input');search.id='aeModulePaletteInput';
  search.type='search';search.autocomplete='off';search.placeholder='Pesquisar Produtos, Stock, Encomendas…';
  search.setAttribute('aria-label','Pesquisar módulo');
  search.setAttribute('aria-controls','aeModulePaletteResults');
  const results=document.createElement('div');results.id='aeModulePaletteResults';
  results.className='ae-module-palette-results';results.setAttribute('role','listbox');
  results.setAttribute('aria-label','Módulos disponíveis');
  const help=document.createElement('p');help.className='ae-module-palette-help';
  help.textContent='Pesquisa por módulo ou tarefa. Enter para abrir · Esc para fechar.';
  dialog.append(header,search,results,help);backdrop.append(dialog);document.body.append(backdrop);
  let returnFocus=null;
  const items=()=>[...document.querySelectorAll('.sidebar .nav button, .sidebar .nav-btn, .app .nav button')]
    .filter((item,index,all)=>all.indexOf(item)===index&&!item.disabled&&!item.hidden)
    .map(item=>({item,label:String(item.querySelector('.nav-label')?.textContent||item.textContent||'').replace(/\s+/g,' ').trim()}))
    .filter(({item,label})=>label.length>1&&!item.closest('.sidebar-footer'));
  function closePalette(){
   if(backdrop.hidden)return;
   backdrop.hidden=true;document.body.classList.remove('ae-palette-open');
   const target=returnFocus;returnFocus=null;
   if(target&&document.contains(target))target.focus({preventScroll:true});
  }
  function navigate(target){
   if(!target||!document.contains(target))return;
   closePalette();
   target.click();
  }
  const term=s=>String(s||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-PT');
  function renderPalette(){
   const query=term(search.value);
   const matches=items().filter(x=>typeof taskMatchV1==='function'
    ?taskMatchV1(x.item.dataset.page,x.label,query):term(x.label).includes(query));
   results.replaceChildren();
   if(!matches.length){
    const empty=document.createElement('p');empty.className='ae-palette-empty';
    empty.textContent='Nenhum módulo encontrado. Experimenta outra palavra.';
    results.append(empty);return;
   }
   for(const {item,label} of matches){
    const row=document.createElement('button');row.type='button';row.className='ae-palette-result';
    row.setAttribute('role','option');row.textContent=label;
    if(item.classList.contains('active')||item.getAttribute('aria-current')==='page'){
     row.classList.add('is-current');row.setAttribute('aria-selected','true');
    }
    row.addEventListener('click',()=>navigate(item));
    results.append(row);
   }
  }
  function openPalette(){
   if(!backdrop.hidden){search.focus();return}
   const options=items();
   if(!options.length)return;
   returnFocus=document.activeElement;
   search.value='';renderPalette();backdrop.hidden=false;
   document.body.classList.add('ae-palette-open');search.focus();
  }
  jump.addEventListener('click',openPalette);
  close.addEventListener('click',closePalette);
  backdrop.addEventListener('click',event=>{if(event.target===backdrop)closePalette()});
  search.addEventListener('input',renderPalette);
  search.addEventListener('keydown',event=>{
   if(event.key==='Enter'){
    const first=results.querySelector('.ae-palette-result');
    if(first){event.preventDefault();first.click()}
    else if(search.value.trim()&&typeof globalSearchKeyV142==='function'){
     // Também aceitar os nomes alternativos da caixa de pesquisa original.
     event.preventDefault();globalSearchKeyV142(event);
     if(!search.value)closePalette();
    }
   }else if(event.key==='ArrowDown'){
    const first=results.querySelector('.ae-palette-result');if(first){event.preventDefault();first.focus()}
   }
  });
  results.addEventListener('keydown',event=>{
   const options=[...results.querySelectorAll('.ae-palette-result')];
   const at=options.indexOf(document.activeElement);
   if(event.key==='ArrowDown'&&at>=0){event.preventDefault();options[Math.min(options.length-1,at+1)]?.focus()}
   if(event.key==='ArrowUp'&&at>=0){event.preventDefault();at===0?search.focus():options[at-1]?.focus()}
   if(event.key==='Enter'&&at>=0){event.preventDefault();options[at].click()}
  });
  document.addEventListener('keydown',event=>{
   if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!event.altKey){
    if(!backdrop.hidden){event.preventDefault();search.focus();return}
    if(!event.target.closest('input,textarea,select,[contenteditable="true"]')){
     event.preventDefault();openPalette();
    }
    return;
   }
   if(backdrop.hidden)return;
   if(event.key==='Escape'){event.preventDefault();closePalette();return}
   if(event.key==='Tab'){
    const focusables=[close,search,...results.querySelectorAll('.ae-palette-result')];
    const first=focusables[0],last=focusables[focusables.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
   }
  });
  const observer=new MutationObserver(update);
  document.querySelectorAll('.screen').forEach(screen=>observer.observe(screen,{attributes:true,attributeFilter:['class']}));
  update();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
