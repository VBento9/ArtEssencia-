// Contextual navigation only. Keeps existing searches, filters and editor drafts.
(function(){
 'use strict';

 // Commercial navigation: preserves existing screens, handlers and business data.
 function initCommercialHub(){
  if(location.pathname.match(/^\/conta\/?$/)||document.getElementById('commercialHub'))return;
  const nav=document.getElementById('nav'),anchor=document.getElementById('catalogDigital');
  if(!nav||!anchor||typeof go!=='function'||typeof pages==='undefined'||!Array.isArray(pages))return;
  const routes=[
   ['catalogDigital','Catálogo Digital','Estado público, aparência e configuração.'],
   ['publication','Publicação','Rever produtos e a respetiva visibilidade.'],
   ['specialEditions','Edições Especiais','Coleções e ocasiões sazonais.'],
   ['homepage','Homepage pública','Conteúdo permanente dos canais públicos.'],
   ['visualCatalogs','Catálogos Visuais','Criar e gerir documentos visuais.'],
   ['catalogs','Catálogos PDF','Gerir os catálogos imprimíveis.'],
   ['delivery','Entregas e capacidade','Preparar as entregas da futura Loja.'],
   ['legal','Informação legal pública','Informação de conformidade dos canais.']
  ];
  const entries=routes.map(([id,label,description])=>({id,label,description,screen:document.getElementById(id),button:nav.querySelector('button[data-page="'+id+'"]')}));
  if(entries.some(entry=>!entry.screen||!entry.button))return;
  const make=(tag,cls,value)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(value)el.textContent=value;return el};
  const action=(id,label)=>{const b=make('button','btn',label);b.type='button';b.addEventListener('click',()=>go(id));return b};
  const hub=make('section','screen');hub.id='commercialHub';
  const hero=make('div','catalog-center-hero'),intro=make('div');
  intro.append(make('div','dashboard-kicker','GESTÃO COMERCIAL'),make('h2','','Catálogo & Loja'),make('p','','Gerir os canais públicos num único local. A disponibilidade do Catálogo e da Loja continua independente.'));
  hero.append(intro);hub.append(hero);
  // A read-only view of the existing Cloud states. Never infer availability
  // from unsaved form values or write a public-channel status here.
  const statusCard=make('section','card'),statusGrid=make('div','form-grid');
  statusCard.append(make('div','section-title','Disponibilidade dos canais'),make('p','muted','Estados confirmados pela Cloud. A consulta não abre a Loja nem altera formulários.'),statusGrid);
  const channelStates=[['catalog','Catálogo Digital','catalogDigital'],['store','Loja Online','delivery']].map(([channel,label,route])=>{
   const item=make('div','card'),value=make('p','muted','Por consultar');
   value.setAttribute('role','status');value.dataset.channelStatus=channel;
   item.append(make('h3','',label),value,action(route,'Gerir '+label));
   statusGrid.append(item);
   return {channel,value};
  });
  const refreshStatus=make('button','btn','Consultar estados na Cloud');
  refreshStatus.type='button';
  refreshStatus.addEventListener('click',async()=>{
   if(refreshStatus.disabled)return;
   refreshStatus.disabled=true;
   for(const {value} of channelStates)value.textContent='A consultar…';
   try{
    const client=typeof initCloudClient==='function'?initCloudClient():null;
    const user=typeof cloudUser!=='undefined'&&cloudUser?cloudUser:typeof ensureCloudSession==='function'?await ensureCloudSession():null;
    if(!client||!user)throw Error('Cloud indisponível');
    await Promise.all(channelStates.map(async({channel,value})=>{
     try{
      const {data,error}=await client.rpc('artessencia_public_channel_status_admin_v1',{p_channel:channel});
      if(error)throw error;
      const labels={open:'Aberto',updating:'Em atualização',closed:'Fechado'};
      const mode=data?.mode;
      value.textContent=Object.prototype.hasOwnProperty.call(labels,mode)?labels[mode]+' · confirmado pela Cloud':'Estado não confirmado';
     }catch(e){value.textContent='Estado não confirmado';}
    }));
   }catch(e){for(const {value} of channelStates)value.textContent='Estado não confirmado';}
   finally{refreshStatus.disabled=false;}
  });
  statusCard.append(refreshStatus);hub.append(statusCard);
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
   controls.append(verify,action('publication','Rever produtos'),action('commercialCalendar','Planear coleções'),action('specialEditions','Gerir edições'),action('homepage','Gerir homepage'));
   overview.append(headline,make('p','muted','Consulta o diagnóstico do Centro de Publicação. Nenhum produto ou coleção é publicado por esta ação.'),result,detail,controls);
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
  const card=make('section','card'),grid=make('div','form-grid');
  card.append(make('div','section-title','Canais públicos'),grid);
  for(const entry of entries){
   const item=make('div','card');
   item.append(make('h3','',entry.label),make('p','muted',entry.description),action(entry.id,'Abrir '+entry.label));
   grid.append(item);
  }
  hub.append(card);
  // One canonical editor per configuration. These shortcuts open the existing
  // controls rather than cloning inputs, saving settings or copying data.
  const shortcuts=[
   ['catalogFamiliesCardV1823','Famílias públicas','Organizar os filtros e famílias sem modificar as categorias técnicas.'],
   ['catalogAppearanceCardV1864','Aparência do Catálogo','Personalizar o fundo geral, independentemente da homepage.']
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
  const related=make('section','card'),buttons=make('div','btnrow');
  related.append(make('div','section-title','Módulos relacionados'),buttons);
  for(const [id,label] of [['products','Produtos'],['orders','Encomendas'],['commercialCalendar','Calendário Comercial']]){
   if(document.getElementById(id))buttons.append(action(id,label));
  }
  hub.append(related);
  anchor.before(hub);
  pages.push(['commercialHub','Catálogo & Loja']);
  // Move original buttons rather than cloning them: all direct routes still work.
  const sourceGroups=new Set(entries.map(entry=>entry.button.closest('details')).filter(Boolean));
  const group=make('details','ae-ux-nav-group'),summary=make('summary','','Catálogo & Loja');
  const navButton=make('button');navButton.type='button';navButton.dataset.page='commercialHub';
  navButton.append(make('span','nav-icon','🌐'),make('span','nav-label','Catálogo & Loja'),make('span','nav-active-dot'));
  navButton.addEventListener('click',()=>go('commercialHub'));
  group.append(summary,navButton);
  const firstGroup=entries[0].button.closest('details');
  if(firstGroup)firstGroup.after(group);else nav.append(group);
  for(const entry of entries){
   group.append(entry.button);
   const back=make('div','btnrow');
   back.append(action('commercialHub','‹ Catálogo & Loja'));
   entry.screen.prepend(back);
  }
  for(const old of sourceGroups)if(!old.querySelector('button[data-page]'))old.remove();
  // The existing mobile picker captures its destinations before this script runs.
  // Extend its results after the original render, without changing its layout.
  const quickbar=document.querySelector('.ae-ux-quickbar');
  const panel=document.querySelector('.ae-ux-module-panel');
  const search=panel?.querySelector('input'),list=panel?.querySelector('.ae-ux-module-list');
  const close=panel?.querySelector('[data-close]');
  if(quickbar&&search&&list&&close){
   const refresh=()=>{
    list.querySelector('[data-commercial-hub-link]')?.remove();
    const label='Catálogo & Loja';
    if(!label.toLocaleLowerCase('pt-PT').includes(search.value.trim().toLocaleLowerCase('pt-PT')))return;
    const link=make('button','',label);
    link.type='button';link.dataset.commercialHubLink='true';
    if(hub.classList.contains('active'))link.setAttribute('aria-current','page');
    link.addEventListener('click',()=>{close.click();go('commercialHub')});
    list.prepend(link);
   };
   quickbar.lastElementChild?.addEventListener('click',refresh);
   search.addEventListener('input',refresh);
  }
  // Keep the new group accessible through the original sidebar and palette.
  group.open=window.matchMedia('(max-width:650px)').matches||entries.some(e=>e.screen.classList.contains('active'));
  document.addEventListener('ae-intelligence-navigation',event=>{
   if(event.detail?.page==='commercialHub'){
    // go() sets the context after dispatching the navigation event.
    queueMicrotask(()=>{
     if(!hub.classList.contains('active'))return;
     const context=document.getElementById('pageContext');
     if(context)context.textContent='CATÁLOGO & LOJA';
    });
   }
  });
 }

 function init(){
  initCommercialHub();
  const heading=document.querySelector('.page-heading');
  if(!heading||document.getElementById('aeModuleSearch'))return;
  const fields={orders:['orderSearch','Pesquisar encomendas'],products:['productSearch','Pesquisar produtos'],stock:['stockSearch','Pesquisar stock'],clients:['clientSearch','Pesquisar clientes'],production:['prodDate','Escolher data de produção']};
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
  help.textContent='Escreve o nome do módulo. Enter para abrir · Esc para fechar.';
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
  function renderPalette(){
   const query=search.value.trim().toLocaleLowerCase('pt-PT');
   const matches=items().filter(x=>x.label.toLocaleLowerCase('pt-PT').includes(query)).slice(0,30);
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
