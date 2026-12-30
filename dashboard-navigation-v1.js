/* Navegação das vistas do painel. Os botões de origem conservam os seus eventos. */
(function(root){
 'use strict';
 const groups=[
  ['Dia a dia',['today','week']],
  ['Gestão comercial',['sales','board','quotes','clients']],
  ['Gestão financeira',['cash','funds','pricing','finance']],
  ['Atelier',['workshop','supplies','products']]
 ];
 const areas={
  today:['Hoje','Prioridades','agora dia tarefas prazos pendentes'],
  week:['Agenda','Próximos dias','entregas levantamento calendário semana prazos'],
  sales:['Vendas','Peças disponíveis','estúdio feira venda direta balcão fragrância disponíveis'],
  cash:['Caixa','Movimentos do dia','diária numerário pagamento mb way fundo despesa entrada saída diário'],
  board:['Quadro','Encomendas','pedidos encomenda estado'],
  quotes:['Orçamentos','Propostas e sinais','sinal orcamento proposta validade'],
  clients:['Clientes','Fichas e histórico','contactos cliente nome'],
  funds:['Fundos','Saldos e objetivos','mapa salário mão de obra reserva custos fixos metas lucro materiais despesas conciliar'],
  pricing:['Preços','Custos e margens','preço precificação simular custo margem rentabilidade simulação lucro pvp quantidade'],
  finance:['Finanças','Resumo mensal','caixa receber despesa saldo custos pagamentos dinheiro'],
  workshop:['Produção','Peças a preparar','preparação produzir fabrico bancada'],
  supplies:['Stock','Materiais e compras','fornecedor fornecedores compras reposição embalagens medidas reservas existências inventário matéria prima material'],
  products:['Produtos','Preços e fichas','produto vela fragrâncias catálogo preços'],

 };
 const keys=groups.flatMap(g=>g[1]);
 const defaults=['week','board'];
 const term=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-\s]+/g,' ');
 const valid=(pins,list=keys)=>Array.isArray(pins)&&pins.length===2&&new Set(pins).size===2&&
  pins.every(v=>v!=='today'&&keys.includes(v)&&list.includes(v));
 function pinsFor(pins,list=keys){
  if(valid(pins,list))return pins.slice();
  return [...new Set([...defaults,...keys])].filter(k=>k!=='today'&&list.includes(k)).slice(0,2);
 }
 function matching(query,list=keys){
  const words=term(query).split(' ');
  return keys.filter(k=>list.includes(k)&&words.every(part=>term(areas[k].join(' ')).includes(part)));
 }
 function toggle(pins,key,list=keys){
  if(key==='today'||!keys.includes(key)||!list.includes(key))return pins.slice();
  if(pins.includes(key))return pins.filter(p=>p!==key);
  return pins.length<2?[...pins,key]:pins.slice();
 }
 if(typeof module==='object'&&module.exports){module.exports={areas,keys,valid,pinsFor,matching,toggle};return}
 const glyphs={
  today:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  week:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 14h1m5 0h1m-7 3h1',
  sales:'M4 8h16l1 13H3zM8 10V6a4 4 0 0 1 8 0v4',
  cash:'M3 9h18v12H3zM6 9V3h12v6M9 6h6M3 15h18M7 12h1m3 0h1m-2 6h4',
  funds:'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  pricing:'M3 3h10l9 9-10 10-9-9V3zM9 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0M11 16l5-5M11 11h.2M16 16h.2',
  board:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M8 7v7m4-7v10m4-10v4',
  quotes:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4',
  clients:'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M17 5a4 4 0 0 1 0 7m1 3q4 1 4 5',
  finance:'M20 5H5a2 2 0 0 0-2 2v11q0 2 2 2h15V8H5Q3 8 3 6M20 12h-4a2 2 0 1 0 0 4h4M8 5l9-3v3',
  workshop:'M12 2c1 3 4 4 3 6a3 3 0 1 1-6-1q0-2 3-5M6 13h12v8H6zM9 16h6M3 21h18',
  supplies:'M3 6h18v4H3zM5 10v10h14V10M10 14h4M8 6V3h8v3',
  products:'M3 4h9l9 9-8 8-10-10zM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',

  more:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  search:'M18 10.5a7.5 7.5 0 1 0-15 0 7.5 7.5 0 0 0 15 0Zm-2 5.5 5 5',
  edit:'M16 4l4 4M4 20l5-1 12-12-4-4L5 15zM13 20h8',
  close:'M6 6l12 12M6 18 18 6',back:'M19 12H5m7-7-7 7 7 7',
  check:'m5 12 4 4 10-10',undo:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  next:'m9 6 6 6-6 6',plus:'M4 12h16M12 4v16'
 };
 const icon=k=>'<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="'+glyphs[k]+'"/></svg>';
 const byId=id=>document.getElementById(id);
 const focus=b=>b?.focus({preventScroll:true});
 root.aeMountNavigationV1=function(switcher){
  if(!switcher||!byId('dashboardReadV1')||byId('aeNavBar')||typeof HTMLDialogElement==='undefined'||!HTMLDialogElement.prototype.showModal)return;
  const tabs=new Map(keys.map(k=>[k,switcher.querySelector('[data-view-'+k+']')]).filter(e=>e[1]));
  const list=[...tabs.keys()];
  if(!tabs.has('today')||list.length<4)return;
  const bar=document.createElement('div'),dialog=document.createElement('dialog');
  bar.id='aeNavBar';
  bar.innerHTML='<button type="button" id="aeNavMore" aria-haspopup="dialog" aria-controls="aeNavDialog" aria-expanded="false">'+icon('more')+'<span>Mais</span></button>';
  const more=bar.querySelector('button');
  dialog.id='aeNavDialog';dialog.setAttribute('aria-labelledby','aeNavTitle');
  dialog.innerHTML='<header class="nv-heading"><h2 id="aeNavTitle"></h2><button type="button" data-nv-close aria-label="Fechar menu" autofocus>'+icon('close')+'</button></header>'+
   '<div class="nv-browse"><div class="nv-find">'+icon('search')+'<input autocomplete="off" type="text" inputmode="search" enterkeyhint="go" data-nv-search aria-label="Pesquisar áreas" placeholder="Pesquisar área ou tarefa…">'+
    '<button type="button" data-nv-clear hidden aria-label="Limpar pesquisa">'+icon('close')+'</button></div>'+
    '<div class="nv-groups">'+groups.map(([group,members])=>'<section><h3>'+group+'</h3><div class="nv-grid">'+
     members.filter(k=>tabs.has(k)).map(k=>'<button type="button" data-nv-go="'+k+'">'+icon(k)+'<span><b>'+areas[k][0]+'</b><small>'+areas[k][1]+'</small></span></button>').join('')+
    '</div></section>').join('')+'</div><p data-nv-empty role="status" hidden>Sem resultados. Experimenta «compras» ou «agenda».</p></div>'+
   '<div class="nv-custom" hidden><p>Hoje fica sempre na barra. Escolhe mais duas áreas pela ordem que preferires.</p>'+
    '<div class="nv-selection" aria-label="Pré-visualização da barra"></div>'+
    '<div class="nv-options">'+list.filter(k=>k!=='today').map(k=>'<button type="button" data-nv-pin="'+k+'">'+icon(k)+'<b>'+areas[k][0]+'</b><span></span></button>').join('')+'</div>'+
    '<div class="nv-feedback"><span role="status" aria-live="polite"></span><button type="button" data-nv-defaults>'+icon('undo')+'Repor</button></div>'+
    '<small data-nv-scope></small></div>'+
   '<footer class="nv-main"><button type="button" data-nv-modules>Outros módulos'+icon('next')+'</button>'+
   '<button type="button" data-nv-edit class="nv-primary">'+icon('edit')+'Editar atalhos</button></footer>'+
   '<footer class="nv-confirm" hidden><button type="button" data-nv-cancel>Cancelar</button>'+
   '<button type="button" class="nv-primary" data-nv-save>'+icon('check')+'Guardar</button></footer>';
  const q=s=>dialog.querySelector(s),all=s=>[...dialog.querySelectorAll(s)];
  const search=q('[data-nv-search]'),prefs=root.aeNavPrefsV1;
  let owner=null,pins=pinsFor(null,list),draft=[],edit=false,returnTo=null;
  const activeKey=()=>list.find(k=>tabs.get(k).getAttribute('aria-pressed')==='true')||'today';
  const notice=document.createElement('p');notice.id='aeNavNote';notice.setAttribute('role','status');notice.hidden=true;
  const dash=byId('dashboard');
  const shortcut=document.createElement('button');shortcut.id='aeNavEdit';shortcut.type='button';
  shortcut.innerHTML=icon('edit')+'Editar atalhos';shortcut.setAttribute('aria-haspopup','dialog');shortcut.setAttribute('aria-controls',dialog.id);
  function mark(){
   const current=activeKey(),other=tabs.get(current).hidden;
   more.dataset.active=String(other);
   more.setAttribute('aria-label',other?'Mais áreas. Vista atual, '+areas[current][0]:'Mais áreas');
   for(const b of all('[data-nv-go]')){
    if(b.dataset.nvGo===current)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
   }
  }
  function apply(){
   const top=['today',...pins];
   // A ordem no DOM acompanha também a navegação por teclado.
   for(const k of [...top,...list.filter(k=>!top.includes(k))]){
    const b=tabs.get(k);b.hidden=!top.includes(k);switcher.append(b);
   }
   mark();
  }
  function reload(){
   const key=prefs?.account()||'';
   if(key===owner)return;
   if(dialog.open)dialog.close();
   owner=key;pins=pinsFor(prefs?.read(owner),list);apply();notice.hidden=true;
  }
  function filter(){
   const matches=matching(search.value,list);
   for(const b of all('[data-nv-go]'))b.hidden=!matches.includes(b.dataset.nvGo);
   for(const g of all('.nv-groups section'))g.hidden=!g.querySelector('[data-nv-go]:not([hidden])');
   q('[data-nv-empty]').hidden=!!matches.length;q('[data-nv-clear]').hidden=!search.value;
  }
  function paintEdit(warn=false){
   q('.nv-selection').innerHTML=['today',draft[0],draft[1]].map(k=>k?
    '<span>'+areas[k][0]+'</span>':'<span class="nv-slot">Livre</span>').join('');
   for(const b of all('[data-nv-pin]')){
    const i=draft.indexOf(b.dataset.nvPin);
    b.setAttribute('aria-pressed',String(i!==-1));
    b.querySelector('span').innerHTML=i===-1?icon('plus'):String(i+1);
   }
   q('[data-nv-save]').disabled=!valid(draft,list);
   q('.nv-feedback [role=status]').textContent=warn?'Retira um atalho antes de escolher outro.':
    draft.length===2?'Toca num atalho para o retirar.':draft.length===1?'Escolhe mais uma área.':'Escolhe duas áreas.';
  }
  function mode(custom){
   edit=custom;
   q('#aeNavTitle').textContent=edit?'Editar atalhos':'Áreas do painel';
   q('.nv-browse').hidden=q('.nv-main').hidden=edit;
   q('.nv-custom').hidden=q('.nv-confirm').hidden=!edit;
   q('[data-nv-modules]').hidden=!byId('aeJumpModule');
   dialog.scrollTop=0;q('.nv-browse').scrollTop=0;q('.nv-custom').scrollTop=0;
   if(edit){
    draft=pins.slice();paintEdit();
    q('[data-nv-scope]').textContent=owner?'Preferência guardada neste dispositivo para a tua conta.':'Os atalhos mantêm-se durante esta sessão.';
   }else{draft=[];filter();mark()}
  }
  function open(origin,custom=false){
   if(dialog.open||!dash.classList.contains('active')||document.querySelector('dialog[open]'))return;
   reload();returnTo=origin;notice.hidden=true;search.value='';mode(custom);
   dialog.showModal();more.setAttribute('aria-expanded','true');
   // Não abrir o teclado virtual por cima das opções no telemóvel.
   if(!custom&&root.matchMedia?.('(min-width:800px) and (pointer:fine)')?.matches)focus(search);
   else focus(q('[data-nv-close]'));
  }
  function clear(){
   more.setAttribute('aria-expanded','false');
   search.value='';draft=[];edit=false;returnTo=null;filter();
   q('.nv-selection').replaceChildren();q('.nv-feedback [role=status]').textContent='';
   for(const b of all('[data-nv-pin]')){b.removeAttribute('aria-pressed');b.querySelector('span').replaceChildren()}
  }
  function close(target=returnTo){
   if(dialog.open)dialog.close();
   clear();if(target)focus(target);
  }
  function goTo(k){
   const b=tabs.get(k);
   if(!b||b.disabled||edit)return;
   close(null);b.click();focus(b.hidden?more:b);
  }
  function save(){
   if(!edit||!valid(draft,list))return;
   if((prefs?.account()||'')!==owner){reload();clear();return}
   pins=draft.slice();apply();
   const kept=owner&&prefs?.write(owner,pins);
   close();
   notice.textContent=owner&&!kept?'Atalhos alterados apenas nesta sessão. Não foi possível guardá-los neste dispositivo.':
    'Atalhos atualizados · '+pins.map(k=>areas[k][0]).join(' e ');
   notice.hidden=false;
  }
  switcher.before(bar);bar.prepend(switcher);bar.after(shortcut);
  byId('dashboardReadV1').before(notice);dash.append(dialog);
  for(const [k,b] of tabs){
   b.innerHTML=icon(k)+'<span>'+areas[k][0]+'</span>';
   b.title=areas[k][0]+' · '+areas[k][1];
  }
  const simplifyTasks=()=>{
   const tasks=byId('aeTaskDashboardShortcutV19165');
   if(!tasks)return false;
   tasks.setAttribute('aria-label','Abrir planeamento de tarefas');
   tasks.innerHTML=icon('quotes')+'Tarefas';return true;
  };
  if(!simplifyTasks()){
   const watch=new MutationObserver(()=>{if(simplifyTasks())watch.disconnect()});
   watch.observe(bar.closest('.ae-dash-intro')||dash,{childList:true});
  }
  more.setAttribute('aria-keyshortcuts','/');more.title='Mais áreas (/)';
  dash.classList.add('nv-ready');
  reload();
  more.addEventListener('click',()=>open(more));
  shortcut.addEventListener('click',()=>open(shortcut,true));
  search.addEventListener('input',filter);
  switcher.addEventListener('click',()=>{notice.hidden=true;mark()});
  dialog.addEventListener('click',e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   if(b.hasAttribute('data-nv-close'))close();
   else if(b.hasAttribute('data-nv-clear')){search.value='';filter();focus(search)}
   else if(b.dataset.nvGo)goTo(b.dataset.nvGo);
   else if(b.hasAttribute('data-nv-edit')){mode(true);focus(q('[data-nv-pin]'))}
   else if(b.hasAttribute('data-nv-cancel')){
    if(returnTo===shortcut)close();
    else{mode(false);focus(q('[data-nv-edit]'))}
   }else if(b.hasAttribute('data-nv-defaults')){draft=pinsFor(null,list);paintEdit()}
   else if(b.dataset.nvPin){
    const wasFull=draft.length===2&&!draft.includes(b.dataset.nvPin);
    draft=toggle(draft,b.dataset.nvPin,list);paintEdit(wasFull);
   }else if(b.hasAttribute('data-nv-save'))save();
   else if(b.hasAttribute('data-nv-modules')){
    close(more);byId('aeJumpModule')?.click();
   }
  });
  dialog.addEventListener('keydown',e=>{
   if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopPropagation();return}
   if(edit||e.isComposing)return;
   const options=all('[data-nv-go]:not([hidden])');
   if(e.target===search&&e.key==='Enter'){
    e.preventDefault();if(options.length)options[0].click();return;
   }
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    const i=options.indexOf(e.target);
    if(i===-1&&e.target!==search)return;
    e.preventDefault();const step=e.key==='ArrowDown'?1:-1;
    focus(options[i+step]||search);document.activeElement?.scrollIntoView?.({block:'nearest'});
   }
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('close',()=>{if(!dialog.open)clear()});
  document.addEventListener('keydown',e=>{
   if(e.key!=='/'||e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey||e.isComposing||e.repeat||
      !dash.classList.contains('active')||!more.getClientRects().length||more.closest('[inert]')||
      e.target.closest?.('input,textarea,select,[contenteditable="true"]')||[...document.querySelectorAll('dialog[open],[role="dialog"][aria-modal="true"]')].some(d=>d.getClientRects().length)||
      byId('lockScreen')?.getClientRects().length||!byId('aeModulePaletteBackdrop')?.hidden)return;
   e.preventDefault();open(more);focus(search);
  });
  root.aeClearNavigationV1=()=>{close(null);notice.hidden=true;notice.textContent='';owner=null;pins=pinsFor(null,list);apply()};
  return {refresh:reload};
 };
})(typeof window==='undefined'?globalThis:window);
