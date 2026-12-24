/* Configuração de extras. Os movimentos de stock pertencem à encomenda e à produção. */
(() => {
  'use strict';
  const root = document.getElementById('catalogExtrasV1');
  if (!root) return;
  const profileTools = window.catalogPackagingProfilesV2;
  if (!profileTools) {
    root.textContent='Atualiza a aplicação para gerir as embalagens. As opções guardadas mantêm-se.';
    return;
  }
  const bucket = 'catalog-extras';
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const euro = new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
  const clone = value => JSON.parse(JSON.stringify(value));
  let base = null, draft = null, session = null, busy = false, expanded = false;
  const photos = new Map(), opened = new Set(), parkedBags = new WeakMap();
  const id = row => row.id || 'standard';
  const dirty = () => !!base && (!!photos.size || JSON.stringify(base) !== JSON.stringify(draft));
  window.catalogExtrasEditorV1 = Object.freeze({dirty, saving:() => busy});

  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(label, action, cls) {
    const b = node('button',cls,label);
    b.type = 'button';
    b.onclick = () => { if (!busy && checkSession()) action(); };
    return b;
  }
  const header = node('div','ce-head'), intro = node('div');
  intro.append(node('h3','','Embalagens e extras'), node('p','','Define a apresentação incluída e os complementos que o cliente pode escolher no fim da encomenda.'));
  const toggle = button('Gerir opções',() => {
    expanded = !expanded;
    controls();
    if (expanded && !draft) load();
  });
  const panel = node('div'), fields = node('fieldset'), rows = node('div','ce-rows');
  panel.id = 'catalogExtrasEditorV1';
  toggle.setAttribute('aria-controls',panel.id);
  const info = node('p','ce-status');
  info.setAttribute('role','status');
  info.setAttribute('aria-live','polite');
  const save = button('Guardar alterações',saveConfig,'ce-primary');
  const reload = button('Recarregar',() => {
    if (!dirty() || confirm('Descartar as alterações locais e carregar a última versão guardada?')) load();
  });
  const emptyDimensions = () => ({w:'',d:'',h:'',g:''});
  const emptyBag = () => ({style:'',size:'',boxes:[],...emptyDimensions()});
  function addOption(isBag) {
    if (!draft || draft.options.length >= 30) return;
    const row = {id:crypto.randomUUID(),name:'',description:'',image:'',price:'',cost:'0,00',limit:'1',stock_ref:'',replaces_box:false,active:!isBag};
    if(isBag) Object.assign(row,{bag:emptyBag(),limit:'99'});
    draft.options.push(row);
    opened.add(row.id);
    draw(); changed();
    boxFor(row).querySelector('input[type="text"]').focus();
  }
  const add = button('+ Adicionar opção',() => addOption(false));
  const addBag = button('+ Adicionar saco',() => addOption(true));
  const boxConfig = node('div','ce-box-config'), profiles = node('div','ce-profiles');
  const addBox = button('+ Adicionar caixa',() => {
    if (!draft || draft.bag_boxes.length >= 50) return;
    const row={id:crypto.randomUUID(),name:'',refs:[],stock_ref:'',weights:{},...emptyDimensions()};
    draft.bag_boxes.push(row);
    opened.add(row.id);
    draw(); changed();
    boxFor(row).querySelector('[data-key="name"]').focus();
  });
  const boxesHead=node('div','ce-head');
  boxesHead.append(node('strong','','Caixas dos produtos'),addBox);
  boxConfig.append(boxesHead,node('p','ce-note','Associa uma caixa a cada produto. Conta uma caixa por unidade vendida. Sem caixa definida, o tamanho do saco fica por confirmar.'),profiles);
  header.append(intro,toggle);
  const simulate = button('Simular embalagens',showSimulation);
  const actions = node('div','ce-actions');
  actions.append(save,reload);
  const tools=node('div','ce-head ce-sim-tools');
  tools.append(simulate,node('span','ce-note','Usa as opções em edição. Não grava nem reserva stock.'));
  const create = node('div','ce-actions'); create.append(addBag,add);
  fields.append(node('legend','','Apresentação e opções por encomenda'),boxConfig,rows,create);
  panel.append(tools,fields,node('p','ce-note','Cria um saco por tamanho. O Catálogo seleciona o tamanho dentro do modelo escolhido. Os preços são por unidade e os custos são internos.'),info,actions);
  root.append(header,panel);

  function notify(message, error=false) {
    info.textContent = message;
    info.classList.toggle('ce-error',error);
  }
  function controls() {
    toggle.textContent = expanded ? 'Fechar opções' : dirty() ? 'Retomar alterações' : 'Gerir opções';
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.disabled = reload.disabled = fields.disabled = busy;
    fields.hidden = tools.hidden = !draft;
    simulate.disabled=busy;
    panel.hidden = !expanded;
    save.disabled = busy || !dirty();
    add.disabled = addBag.disabled = (draft?.options.length || 0) >= 30;
    addBox.disabled = (draft?.bag_boxes.length || 0) >= 50;
    root.setAttribute('aria-busy',String(busy));
  }
  function changed() {
    notify(dirty() ? 'Alterações por guardar.' : 'Sem alterações.');
    controls();
  }
  function forget(key) {
    const prev = photos.get(key);
    if (prev) URL.revokeObjectURL(prev.url);
    photos.delete(key);
  }
  function reset() {
    window.packagingSimulatorV1?.close();
    for (const key of photos.keys()) forget(key);
    opened.clear();
    rows.replaceChildren();
    profiles.replaceChildren();
    base = draft = session = null;
  }
  function checkSession() {
    if (!session) return true;
    const current = cloudUser?.id === session.uid && cloudCfg().url === session.origin;
    if (!current) {
      reset(); expanded = false; controls();
      return false;
    }
    const ok = unlocked && !localAccountMismatchV1();
    if(!ok)window.packagingSimulatorV1?.close();
    panel.hidden = !ok || !expanded;
    return ok;
  }
  function guard(s) {
    if (s !== session || !checkSession() || initCloudClient() !== s.client)
      throw Error('A sessão mudou. Desbloqueia a conta e volta a verificar a configuração.');
  }
  async function identify(s) {
    guard(s);
    const {data,error} = await s.client.auth.getUser();
    guard(s);
    if (error || data?.user?.id !== s.uid) throw Error('Não foi possível confirmar a sessão da Cloud.');
  }
  function validImage(url,s) {
    if (url === '') return true;
    const prefix = s.origin+'/storage/v1/object/public/'+bucket+'/'+s.uid+'/';
    return typeof url === 'string' && url.startsWith(prefix) && /^[a-f\d-]{36}\.(?:webp|jpg)$/.test(url.slice(prefix.length)) &&
      uuid.test(url.slice(prefix.length).split('.')[0]);
  }
  const decimal = cents => (cents/100).toFixed(2).replace('.',',');
  const isCents = v => Number.isSafeInteger(v) && v >= 0 && v <= 999999;
  const cm = mm => String(mm/10).replace('.',',');
  const mm = value => /^\d{1,3}([.,]\d)?$/.test(value.trim()) ? Math.round(Number(value.trim().replace(',','.'))*10) : 0;
  const inRange = (v,max) => Number.isInteger(v) && v>0 && v<=max;
  const keyOf = value => value.trim().normalize('NFC').toLocaleLowerCase('pt-PT');
  const validText = (t,len) => typeof t==='string' && t.trim().length>0 && t.length<=len && !/[\x00-\x1f\x7f]/.test(t);
  function readConfig(data,s) {
    const fail = () => { throw Error('A configuração recebida não é válida. Volta a carregar as opções.'); };
    if (!Number.isSafeInteger(data?.revision) || data.revision < 0 ||
        !Array.isArray(data.options) || data.options.length > 30) fail();
    function common(row) {
      if (!row || typeof row.name !== 'string' || row.name.length > 80 || typeof row.description !== 'string' ||
          row.description.length > 220 || !validImage(row.image,s)) fail();
      return {name:row.name,description:row.description,image:row.image};
    }
    const standard = common(data.standard);
    const ids = new Set();
    function readDimensions(v) {
      if (!['w','d','h'].every(k=>inRange(v[k],3000)) || !inRange(v.g,100000)) fail();
      return {w:cm(v.w),d:cm(v.d),h:cm(v.h),g:String(v.g)};
    }
    if(data.bag_boxes!==undefined && (!Array.isArray(data.bag_boxes)||data.bag_boxes.length>50))fail();
    const mapped = new Set();
    const bag_boxes = (data.bag_boxes||[]).map(b=>{
      if(!b||typeof b.id!=='string'||!uuid.test(b.id)||ids.has(b.id)||!validText(b.name,80)||
         !Array.isArray(b.refs)||!inRange(b.refs.length,100))fail();
      ids.add(b.id);
      for(const ref of b.refs){
        if(!validText(ref,45)||mapped.has(keyOf(ref)))fail();
        mapped.add(keyOf(ref));
      }
      if(b.stock_ref!==undefined&&(!validText(b.stock_ref,200)||b.stock_ref!==b.stock_ref.trim()))fail();
      return {id:b.id,name:b.name,refs:b.refs.slice(),stock_ref:b.stock_ref||'',weights:profileTools.readWeights(b),...readDimensions(b)};
    });
    const options = data.options.map(r => {
      if (!r || typeof r.id !== 'string' || !uuid.test(r.id) || ids.has(r.id) || typeof r.active !== 'boolean' ||
          !isCents(r.price_cents) || !isCents(r.cost_cents) || typeof r.stock_ref !== 'string' ||
          (r.replaces_box !== undefined && typeof r.replaces_box !== 'boolean') ||
          !Number.isInteger(r.max_qty) || r.max_qty < 1 || r.max_qty > 99) fail();
      ids.add(r.id);
      const option={id:r.id,...common(r),price:decimal(r.price_cents),cost:decimal(r.cost_cents),limit:String(r.max_qty),stock_ref:r.stock_ref,replaces_box:r.replaces_box === true,active:r.active};
      if(r.bag!==undefined){
        const b=r.bag;
        if(!b||!validText(b.style,50)||!validText(b.size,20)||!r.stock_ref.trim()||
          !Array.isArray(b.boxes)||!inRange(b.boxes.length,50)||new Set(b.boxes).size!==b.boxes.length||
          b.boxes.some(id=>!bag_boxes.some(box=>box.id===id)))fail();
        option.bag={style:b.style,size:b.size,boxes:b.boxes.slice(),...readDimensions(b)};
      }
      return option;
    });
    return {revision:data.revision,standard,options,bag_boxes,hasBoxKey:data.bag_boxes!==undefined};
  }
  function accept(data,s) {
    guard(s);
    const current = readConfig(data,s);
    reset();
    session = s;
    base = current;
    draft = clone(current);
    draw();
  }
  async function load() {
    if (busy) return;
    busy = true;
    controls(); notify('A consultar as opções…');
    try {
      const client = initCloudClient(), uid = cloudUser?.id, origin = cloudCfg().url;
      if (!client || !uid || !unlocked || localAccountMismatchV1() || !/^https:\/\/[^/]+$/.test(origin))
        throw Error('Inicia sessão e desbloqueia a conta para continuar.');
      const s = session || (session = {client,uid,origin});
      await identify(s);
      const {data,error} = await client.rpc('catalog_extras_admin_v1');
      guard(s);
      if (error) throw Error('Não foi possível consultar as opções. Tenta novamente mais tarde.');
      accept(data,s);
      notify(draft.revision ? 'Opções carregadas.' : 'A apresentação padrão já está incluída. Adiciona complementos se quiseres.');
    } catch (e) { notify(e instanceof TypeError ? 'Não foi possível consultar as opções. Verifica a ligação.' : e.message,true); }
    finally { busy = false; controls(); checkSession(); }
  }
  async function compress(file) {
    if (!['image/jpeg','image/webp','image/png'].includes(file.type) || !file.size || file.size > 8*1024*1024)
      throw Error('Escolhe uma imagem JPG, PNG ou WebP até 8 MB.');
    let image;
    try {
      image = await createImageBitmap(file);
      if (!image.width || !image.height || image.width * image.height > 50000000) throw Error();
      const scale = Math.min(1,640 / Math.max(image.width,image.height));
      const canvas = node('canvas');
      canvas.width = Math.max(1,Math.round(image.width*scale));
      canvas.height = Math.max(1,Math.round(image.height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const encode = type => new Promise(resolve => canvas.toBlob(resolve,type,0.82));
      let result = await encode('image/webp');
      if (result?.type !== 'image/webp') result = await encode('image/jpeg');
      if (!result || !['image/webp','image/jpeg'].includes(result.type) || result.size > 512*1024) throw Error();
      return result;
    } catch { throw Error('Não foi possível preparar a fotografia. Escolhe outra imagem.'); }
    finally { image?.close(); }
  }
  async function choosePhoto(row,file,refresh) {
    if (!file || busy || !checkSession()) return;
    const s = session;
    busy = true; controls(); notify('A preparar a fotografia…');
    try {
      const blob = await compress(file);
      guard(s);
      forget(id(row));
      photos.set(id(row),{blob,url:URL.createObjectURL(blob)});
      refresh();
      notify('Fotografia preparada. Guarda as alterações para a enviar.');
    } catch (e) { notify(e.message,true); }
    finally { busy = false; controls(); checkSession(); }
  }
  function stockList() {
    const all = Array.isArray(db?.stock) ? db.stock : [];
    const seen = new Map();
    for (const r of all) if (r?.name) seen.set(r.name,(seen.get(r.name)||0)+1);
    return all.filter(r => r?.name && seen.get(r.name) === 1 && r.name.length <= 200 &&
      ['un','unidade','unidades','uni'].includes(String(r.unit || '').toLowerCase().trim()))
      .sort((a,b) => a.name.localeCompare(b.name,'pt'));
  }
  function cents(input) {
    if (!/^\d{1,4}(?:[.,]\d{1,2})?$/.test(input.trim())) return null;
    const [main,fraction=''] = input.trim().split(/[.,]/);
    return Number(main)*100 + Number(fraction.padEnd(2,'0'));
  }
  const boxFor = row => fields.querySelector('[data-id="'+id(row)+'"]');
  // Mantém a seleção dos cartões abertos atualizada sem voltar a desenhar o campo editado.
  const refreshPicker = new WeakMap();
  function refreshOthers(area,skip) {
    for (const panel of area.querySelectorAll('details[open] .ce-picker')) {
      if(panel!==skip)refreshPicker.get(panel)?.();
    }
  }
  function textField(parent,row,key,labelText,max=80,refresh=()=>{},mode='text') {
    const label=node('label'),input=node('input');
    input.type='text';input.inputMode=mode;input.maxLength=max;input.autocomplete='off';
    input.dataset.key=key;input.value=row[key];
    input.oninput=()=>{
      row[key]=input.value;
      input.removeAttribute('aria-invalid');label.querySelector('.ce-validation')?.remove();
      refresh();changed();
    };
    label.append(node('span','',labelText),input);parent.append(label);
    return input;
  }
  function dimensions(parent,row,bag,refresh) {
    const group=node('div','ce-dimensions ce-wide');
    parent.append(node('p','ce-note ce-wide',bag?'Medidas úteis por dentro, já com a folga para as pegas.':'Medidas por fora, incluindo a decoração.'),group);
    for (const [k,label] of [['w','Frente'],['d','Fundo'],['h','Altura']]){
      textField(group,row,k,label+' (cm)',5,refresh,'decimal').placeholder='0,0';
    }
    textField(parent,row,'g',bag?'Carga máxima (g)':'Peso embalado padrão (g)',6,refresh,'numeric').parentElement.className='ce-wide';
  }
  const sizes = b => [b.w,b.d,b.h].every(v=>mm(v))?[b.w,b.d,b.h].join(' × ')+' cm':'Medidas por definir';
  function fits(b,box) {
    const [w,d,h,x,y,z]=[b.w,b.d,b.h,box.w,box.d,box.h].map(mm);
    const lightest=profileTools.minWeight(box);
    if(!w||!d||!h||!x||!y||!z||!lightest||!Number(b.g))return null;
    return z<=h && lightest<=Number(b.g) && ((x<=w&&y<=d)||(y<=w&&x<=d));
  }
  function choices(parent,title,key) {
    const panel=node('div','ce-picker ce-wide'), list=node('div','ce-choice-list');
    panel.dataset.key=key; panel.tabIndex=-1;
    panel.setAttribute('role','group');panel.setAttribute('aria-label',title);
    panel.append(node('span','ce-selection-count',title),list); parent.append(panel);
    return {panel,list};
  }
  function choice(list,values,value,labelText,note,disabled,onChange) {
    const label=node('label','ce-check'),tick=node('input'),text=node('span','',labelText);
    tick.type='checkbox';tick.value=value;tick.disabled=disabled;tick.checked=values.includes(value);
    if(note)text.append(node('small','',note));
    tick.onchange=()=>{
      const i=values.indexOf(value);
      if(tick.checked&&i<0)values.push(value);
      if(!tick.checked&&i>=0)values.splice(i,1);
      list.parentElement.removeAttribute('aria-invalid');list.parentElement.querySelector('.ce-validation')?.remove();
      changed();onChange();
    };
    label.append(tick,text);list.append(label);
    return text;
  }
  function reservedBags(){
    return typeof catalogReservedBagsV1==='function'?catalogReservedBagsV1():Object.create(null);
  }
  function committedMaterials(){
    return typeof productionCommittedNeedsV136==='function'?productionCommittedNeedsV136():Object.create(null);
  }
  function showSimulation(){
    try {
      if(!window.packagingSimulatorV1)throw Error('Atualiza a aplicação para abrir o simulador.');
      const config=serialize(true);
      window.packagingSimulatorV1.open({
        config,products:db.products||[],stock:db.stock||[],reserved:reservedBags(),
        boxReserved:committedMaterials(),recipes:db.productRecipes||{},packaging:db.packaging||[],
        productCost:p=>typeof calculatedProductCost==='function'?calculatedProductCost(p):null
      });
    } catch (e) {
      notify(e.message||'Verifica os dados das embalagens antes de simular.',true);
    }
  }
  function recipePicker(grid,row,materials,committed) {
    const group=node('div','ce-recipe ce-wide'),label=node('label');
    const select=node('select'),status=node('p','ce-note');
    select.dataset.key='box_stock';
    select.add(new Option('Sem ligação automática',''));
    for(const material of materials)select.add(new Option(material.name,material.name));
    if(row.stock_ref&&!materials.some(r=>r.name===row.stock_ref))
      select.add(new Option(row.stock_ref+' · por rever',row.stock_ref));
    select.value=row.stock_ref;
    label.append(node('span','','Caixa usada na ficha técnica'),select);
    const matches=node('div','ce-match');
    const review=button('Procurar produtos pela ficha',()=>{
      matches.replaceChildren();
      const result=profileTools.candidates(row,draft.bag_boxes,db.products||[],db.productRecipes||{},stockList());
      const room=100-row.refs.length;
      const list=node('div','ce-choice-list');
      const selected=result.matches.length<=room?result.matches.map(p=>p.ref):[];
      const apply=button('Associar selecionados',()=>{
        const current=profileTools.candidates(row,draft.bag_boxes,db.products||[],db.productRecipes||{},stockList());
        if(!selected.length||selected.length>100-row.refs.length||selected.some(ref=>!current.matches.some(p=>p.ref===ref))){
          matches.replaceChildren(node('p','ce-error','A seleção mudou. Volta a procurar os produtos.'));return;
        }
        row.refs.push(...selected);
        refreshOthers(profiles);refreshOthers(rows);changed();
        matches.replaceChildren(node('p','ce-selection-count',selected.length+' referências adicionadas à edição. Revê o peso de cada uma antes de guardar.'));
      },'ce-primary');
      const count=()=>{
        apply.textContent='Associar selecionados ('+selected.length+')';
        apply.disabled=!selected.length||selected.length>room;
      };
      if(result.matches.length){
        for(const p of result.matches)choice(list,selected,p.ref,p.name,p.ref,false,count);
        matches.append(node('p','ce-note',result.matches.length+' correspondências com uma unidade desta caixa. '+room+' lugares livres. A ficha técnica mantém-se inalterada.'),list,apply);
        count();
      }else matches.append(node('p','ce-note','Sem novas correspondências inequívocas.'));
      if(result.review.length){
        const issues=node('div','ce-choice-list');
        for(const item of result.review)issues.append(node('p','ce-note',item.ref+' · '+item.reason));
        matches.append(node('p','ce-warn','Para rever manualmente ('+result.review.length+')'),issues);
      }
    });
    function update(){
      matches.replaceChildren();
      review.disabled=!row.stock_ref;
      status.classList.remove('ce-warn');
      status.textContent='Escolhe o material exato para encontrar os produtos que o usam. A associação não cria consumos adicionais.';
      if(row.stock_ref){
        const info=profileTools.stockNote(materials.find(m=>m.name===row.stock_ref),committed[row.stock_ref]??0);
        status.textContent=info.text+' As associações manuais são mantidas.';
        status.classList.toggle('ce-warn',info.warning);
      }
    }
    select.onchange=()=>{row.stock_ref=select.value;update();changed()};
    status.setAttribute('role','status');
    group.append(label,status,review,matches);grid.append(group);update();
  }

  function productPicker(parent,box,update) {
    const {panel,list}=choices(parent,'Produtos nesta caixa','refs');
    const search=node('input');search.type='text';search.autocomplete='off';
    search.placeholder='Pesquisar referência ou produto';search.setAttribute('aria-label',search.placeholder);
    panel.insertBefore(search,list);
    const count=node('span','ce-selection-count');panel.append(count);
    const products=new Map(), conflicts=new Set();
    for(const p of Array.isArray(db?.products)?db.products:[]){
      const code=String(p?.code||'').trim();
      if(!validText(code,45)||p.archivedV1803||p.active===false)continue;
      if(products.has(code))conflicts.add(code);
      products.set(code,String(p.name||code));
    }
    const simplify=t=>keyOf(t).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    function render() {
      list.replaceChildren();
      const q=simplify(search.value),used=new Map();
      for(const row of draft.bag_boxes) if(row!==box) for(const ref of row.refs)used.set(keyOf(ref),row.name||'Outra caixa');
      const selected=new Set(box.refs);
      const refs=[...selected,...[...products.keys()].filter(k=>!selected.has(k))];
      for(const ref of refs){
        const name=products.get(ref);
        if(q&&!simplify(ref+' '+(name||'')).includes(q))continue;
        const current=used.get(keyOf(ref));
        const disabled=!!current||conflicts.has(ref)||!name||selected.size>=100;
        const note=current?'Já associado a '+current:conflicts.has(ref)?'Referência repetida':ref;
        choice(list,box.refs,ref,name||'Produto por rever',note,disabled&&!selected.has(ref),()=>{
          if(!box.refs.includes(ref))delete box.weights[ref];
          update();refreshOthers(profiles,panel);refreshOthers(rows);const y=list.scrollTop;
          render();list.scrollTop=y;
          [...list.querySelectorAll('input')].find(input=>input.value===ref)?.focus({preventScroll:true});
        });
      }
      if(!list.children.length)list.append(node('p','ce-note','Sem produtos para mostrar.'));
      count.textContent=box.refs.length+' de 100 referências selecionadas';
      renderWeights();
    }
    const weights=node('div','ce-weights');
    panel.append(weights);
    function renderWeights(){
      weights.replaceChildren();
      if(!box.refs.length)return;
      weights.append(node('p','ce-note','Peso embalado por produto, em gramas. Se deixares o campo vazio, será usado o peso padrão da caixa.'));
      const grid=node('div','ce-weight-grid');
      for(const ref of box.refs){
        const label=node('label'),input=node('input');
        input.type='text';input.inputMode='numeric';input.maxLength=6;input.autocomplete='off';
        input.dataset.ref=ref;input.placeholder='Padrão';
        input.value=Object.hasOwn(box.weights,ref)?box.weights[ref]:'';
        input.oninput=()=>{
          if(input.value.trim())Object.defineProperty(box.weights,ref,{value:input.value,enumerable:true,writable:true,configurable:true});
          else delete box.weights[ref];
          refreshOthers(rows);changed();
        };
        label.append(node('span','',ref+' · '+(products.get(ref)||'Produto por rever')),input);grid.append(label);
      }
      weights.append(grid);
    }
    refreshPicker.set(panel,render);
    search.oninput=render;render();
  }
  function boxEditor(row,materials,committed) {
    const box=node('details'),summary=node('summary'),text=node('div','ce-summary');
    const title=node('strong'),meta=node('span','ce-badge'),body=node('div','ce-body'),grid=node('div','ce-grid');
    box.dataset.id=row.id;box.open=opened.has(row.id);
    const update=()=>{
      title.textContent=row.name.trim()||'Nova caixa';
      meta.textContent=sizes(row)+' · '+row.refs.length+(row.refs.length===1?' produto':' produtos');
    };
    text.append(title,meta);summary.append(text);box.append(summary,body);body.append(grid);
    function updateDimensions(){update();refreshOthers(rows)}
    const name=textField(grid,row,'name','Nome da caixa',80,updateDimensions);
    name.parentElement.className='ce-wide';
    name.onchange=()=>refreshOthers(profiles,grid.querySelector('.ce-picker'));
    dimensions(grid,row,false,updateDimensions);
    recipePicker(grid,row,materials,committed);
    const actions=node('div','ce-actions');
    actions.append(button('Remover caixa',()=>{
      if(draft.options.some(o=>o.bag?.boxes.includes(row.id))) {
        notify('Retira esta caixa dos sacos associados antes de a remover.',true);
        info.scrollIntoView({block:'center'});return;
      }
      if(!confirm('Remover a caixa e as associações aos produtos? As encomendas existentes mantêm os valores anteriores.'))return;
      draft.bag_boxes.splice(draft.bag_boxes.indexOf(row),1);opened.delete(row.id);draw();changed();addBox.focus();
    },'ce-danger'));
    body.append(actions);
    const showPicker=()=>{
      grid.querySelector('.ce-picker')?.remove();
      if(box.open)productPicker(grid,row,update);
    };
    box.ontoggle=()=>{
      if(!box.isConnected)return;
      box.open?opened.add(row.id):opened.delete(row.id);
      if(box.open&&!grid.querySelector('.ce-picker'))showPicker();
      if(!box.open)grid.querySelector('.ce-picker')?.remove();
    };
    if(box.open)showPicker();
    profiles.append(box);update();
  }
  function bagFields(parent,row) {
    const bag=row.bag;
    const grid=node('div','ce-grid ce-wide ce-bag');
    grid.append(node('strong','ce-size-heading ce-wide','Tamanho automático'));
    const model=textField(grid,bag,'style','Modelo para o cliente',50);
    model.placeholder='Ex. Kraft natural';
    const list=node('datalist');list.id='ce-styles-'+row.id;
    for(const style of new Set(draft.options.map(o=>o.bag?.style.trim()).filter(Boolean)))list.append(new Option(style,style));
    model.setAttribute('list',list.id);model.parentElement.append(list);
    textField(grid,bag,'size','Tamanho',20).placeholder='Ex. M';
    grid.append(node('p','ce-note ce-wide','Usa exatamente o mesmo modelo para todos os tamanhos do mesmo saco.'));
    dimensions(grid,bag,true,refreshBoxes);
    const {panel,list:checks}=choices(grid,'Caixas permitidas','boxes');
    function refreshBoxes(){
      const focused=document.activeElement,wasFocused=checks.contains(focused);
      const y=checks.scrollTop;
      checks.replaceChildren();
      for(const box of draft.bag_boxes){
        const valid=fits(bag,box);
        const t=choice(checks,bag.boxes,box.id,box.name.trim()||'Caixa sem nome',sizes(box)+(valid===false?' · Excede as medidas ou a carga':''),valid===false&&!bag.boxes.includes(box.id),refreshBoxes);
        if(valid===false)t.classList.add('ce-error');
      }
      if(!checks.children.length)checks.append(node('p','ce-note','Adiciona primeiro uma caixa em «Caixas dos produtos».'));
      checks.scrollTop=y;
      if(wasFocused)[...checks.querySelectorAll('input')].find(n=>n.value===focused.value)?.focus({preventScroll:true});
    }
    panel.append(node('p','ce-note','Seleciona só as caixas que testaste. O Catálogo também verifica as medidas e o peso.'));
    refreshPicker.set(panel,refreshBoxes);
    parent.append(grid);refreshBoxes();
    return refreshBoxes;
  }
  function draw() {
    rows.replaceChildren();
    profiles.replaceChildren();
    const materials=stockList(), bagReservations=reservedBags(), committed=committedMaterials();
    draft.bag_boxes.forEach(row=>boxEditor(row,materials,committed));
    function editor(row,index) {
      const extra = index >= 0;
      const key = id(row);
      const box = node('details'), summary = node('summary'), body = node('div','ce-body');
      box.dataset.id = key;
      box.open = opened.has(key);
      box.ontoggle = () => {
        if (box.isConnected) box.open ? opened.add(key) : opened.delete(key);
      };
      const pic = node('img'), badge = node('span','ce-badge'), title = node('strong');
      pic.alt = '';
      pic.loading = 'lazy';
      const text = node('div','ce-summary');
      text.append(title,badge);
      summary.append(pic,text);
      box.append(summary,body);
      const fields = node('div','ce-grid');
      body.append(fields);
      let refreshBoxes;
      function addField(labelText,key,input,parse=value=>value) {
        const label = node('label');
        label.append(node('span','',labelText),input);
        fields.append(label);
        input.dataset.key = key;
        if (input.type === 'checkbox') input.checked = row[key];
        else input.value = row[key];
        input.oninput = () => {
          row[key] = input.type === 'checkbox' ? input.checked : parse(input.value);
          input.removeAttribute('aria-invalid');
          label.querySelector('.ce-validation')?.remove();
          update(); changed();
        };
        return label;
      }
      function field(label,key,max=80,mode='text') {
        const input = node('input');
        input.type = 'text';
        input.maxLength = max;
        input.inputMode = mode;
        input.autocomplete = 'off';
        return addField(label,key,input);
      }
      if(extra){
        const type=node('select');
        type.add(new Option('Extra com quantidade à escolha','extra'));
        type.add(new Option('Saco com tamanho automático','bag'));
        type.value=row.bag?'bag':'extra';
        type.dataset.key='type';
        const label=node('label','ce-wide');
        label.append(node('span','','Tipo de opção'),type);fields.append(label);
        type.onchange=()=>{
          if(type.value==='bag'){
            row.active=false;
            row.bag=parkedBags.get(row)||emptyBag();
            row.bag.boxes=row.bag.boxes.filter(id=>draft.bag_boxes.some(b=>b.id===id));
          }else{
            if(!confirm('Passar a extra de quantidade livre? Ao guardar, este artigo deixa de ter seleção automática de tamanho.')){type.value='bag';return}
            parkedBags.set(row,row.bag);delete row.bag;
          }
          opened.add(key); draw();changed();
          boxFor(row).querySelector('[data-key="name"]').focus();
        };
      }
      field(row.bag?'Nome deste tamanho (ex. Kraft médio)':extra ? 'Nome da opção' : 'Apresentação incluída','name').className = 'ce-wide';
      field('Descrição para o cliente','description',220).className = 'ce-wide';
      const controls = node('div','ce-actions ce-wide');
      const file = node('input');
      file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.hidden = true;
      file.onchange = () => {
        const chosen = file.files?.[0];
        file.value = '';
        choosePhoto(row,chosen,update);
      };
      const choose = button('Carregar fotografia',() => file.click());
      const removePhoto = button('Remover fotografia',() => {
        forget(key); row.image = ''; update(); changed();
      });
      controls.append(file,choose,removePhoto);
      fields.append(controls);
      const stockInfo = node('p','ce-note ce-wide');
      if (extra) {
        field('Preço adicional (€)','price',7,'decimal');
        field('Custo interno (€)','cost',7,'decimal');
        field('Máximo por encomenda','limit',2,'numeric');
        const active = node('input');
        active.type = 'checkbox';
        addField('Disponível no Catálogo','active',active).className = 'ce-check';
        if(row.bag)fields.append(node('p','ce-note ce-wide','Os sacos novos ficam inativos. Antes de os disponibilizares, confirma as medidas úteis, a carga, o preço e o stock.'));
        const mode = node('select');
        mode.add(new Option('Acrescentar à embalagem','false'));
        mode.add(new Option('Substituir a embalagem','true'));
        addField('Embalagem da encomenda','replaces_box',mode,value=>value === 'true').className = 'ce-wide';
        const modeInfo = node('p','ce-note ce-wide',(row.bag?'Escolhe «Acrescentar» se a caixa vai dentro do saco. ':'')+'A substituição aplica-se apenas à embalagem da encomenda. Os materiais da ficha técnica mantêm-se.');
        modeInfo.id = 'ce-box-'+key;
        mode.setAttribute('aria-describedby',modeInfo.id);
        fields.append(modeInfo);
        const stock = node('select');
        stock.add(new Option('Sem ligação ao stock',''));
        for (const item of materials) stock.add(new Option(item.name+' · '+(Number.isFinite(item.qty) ? item.qty+' un.' : 'quantidade por confirmar'),item.name));
        if (row.stock_ref && !materials.some(r => r.name === row.stock_ref))
          stock.add(new Option(row.stock_ref+' · referência por rever',row.stock_ref));
        addField(row.bag?'Artigo em stock para este tamanho':'Artigo em stock (opcional)','stock_ref',stock).className = 'ce-wide';
        stockInfo.id = 'ce-stock-'+key;
        stockInfo.setAttribute('aria-live','polite');
        stock.setAttribute('aria-describedby',stockInfo.id);
        fields.append(stockInfo);
        if(row.bag)refreshBoxes=bagFields(fields,row);
        const actions = node('div','ce-actions');
        function move(step) {
          const list = draft.options;
          list.splice(index,1);
          list.splice(index+step,0,row);
          opened.add(key); draw(); changed();
          boxFor(row).querySelector('summary').focus();
        }
        const up = button('↑ Subir',() => move(-1)), down = button('↓ Descer',() => move(1));
        up.disabled = index === 0;
        down.disabled = index === draft.options.length-1;
        actions.append(up,down,button('Remover opção',() => {
          if (!confirm('Remover esta opção da lista? As encomendas existentes mantêm os valores anteriores.')) return;
          draft.options.splice(index,1); forget(key); opened.delete(key);
          draw(); changed(); add.focus();
        },'ce-danger'));
        body.append(actions);
      }
      function update() {
        const src = photos.get(key)?.url || row.image;
        pic.hidden = !src;
        if (src && pic.getAttribute('src') !== src) pic.src = src;
        if (!src) pic.removeAttribute('src');
        choose.textContent = src ? 'Substituir fotografia' : 'Carregar fotografia';
        removePhoto.hidden = !src;
        title.textContent = row.name.trim() || (extra ? 'Nova opção' : 'Apresentação padrão');
        const price = extra && cents(row.price);
        badge.textContent = extra ? (row.active ? 'Ativa' : 'Inativa')+' · '+(price === null ? 'Preço por definir' : euro.format(price/100)) : 'Padrão · Incluída sem custo adicional';
        if (extra) {
          if (row.replaces_box) badge.textContent += ' · Substitui a embalagem';
          const note = !row.stock_ref ? (row.bag?'Liga cada tamanho ao seu próprio artigo em stock.':'Sem ligação a um artigo, esta opção não desconta stock.')
            : !materials.some(r => r.name === row.stock_ref) ? 'Confirma o artigo em stock antes de ativar esta opção.'
            : 'A confirmação da encomenda reserva as unidades escolhidas. Ao concluir a produção, o sistema desconta essas unidades. Ao anular a produção, repõe o stock.';
          const summary = row.stock_ref ? profileTools.stockNote(materials.find(r=>r.name===row.stock_ref),bagReservations[row.stock_ref]??0) : null;
          const detail = summary ? summary.text+' '+note : note;
          if (stockInfo.textContent !== detail) stockInfo.textContent = detail;
          stockInfo.classList.toggle('ce-warn',!!summary?.warning);
        }
        badge.classList.toggle('ce-muted',extra && !row.active);
      }
      if(refreshBoxes)box.addEventListener('toggle',()=>{if(box.open&&box.isConnected)refreshBoxes()});
      update();
      rows.append(box);
    }
    editor(draft.standard,-1);
    draft.options.forEach(editor);
    controls();
  }
  function serialize(simulation=false) {
    const names = new Set(), materials = new Set(stockList().map(r => r.name));
    function fail(row,key,message) {
      const box = boxFor(row);
      box.open = true;
      const field = box.querySelector('[data-key="'+key+'"]') || box.querySelector('input[type=text]');
      field.setAttribute('aria-invalid','true');
      const label = field.closest('label')||field;
      label.querySelector('.ce-validation')?.remove();
      label.append(node('small','ce-validation ce-error',message));
      field.focus();
      throw Error(message);
    }
    function measures(row,v){
      const sizes={};
      for(const key of ['w','d','h']){
        sizes[key]=mm(v[key]);
        if(!inRange(sizes[key],3000))fail(row,key,'Indica uma medida de 0,1 a 300 cm com, no máximo, uma casa decimal.');
      }
      if(!/^\d{1,6}$/.test(v.g.trim())||!inRange(Number(v.g),100000))fail(row,'g','Indica o peso em gramas, de 1 a 100 000.');
      return {...sizes,g:Number(v.g)};
    }
    const boxNames=new Set(),mapped=new Set(),styles=new Map();
    const bag_boxes=draft.bag_boxes.map(row=>{
      if(!validText(row.name,80)||boxNames.has(keyOf(row.name))) fail(row,'name','Escolhe um nome diferente para cada caixa.');
      boxNames.add(keyOf(row.name));
      const dims=measures(row,row);
      if(!inRange(row.refs.length,100))fail(row,'refs','Seleciona de 1 a 100 produtos para esta caixa.');
      for(const ref of row.refs){
        if(mapped.has(keyOf(ref)))fail(row,'refs','A referência '+ref+' já tem outra caixa associada.');
        mapped.add(keyOf(ref));
      }
      let weights;
      try { weights=profileTools.weightsForSave(row); } catch(error) { fail(row,'refs',error.message); }
      if(row.stock_ref&&(!materials.has(row.stock_ref)||row.stock_ref!==row.stock_ref.trim()))
        fail(row,'box_stock','Confirma a caixa em stock ou retira a ligação à ficha.');
      if(row.stock_ref&&draft.options.some(o=>o.bag&&o.stock_ref===row.stock_ref))
        fail(row,'box_stock','A caixa e o saco têm de usar artigos de stock diferentes.');
      return {id:row.id,name:row.name.trim(),refs:row.refs.slice(),...dims,
        ...(row.stock_ref?{stock_ref:row.stock_ref}:{}),...(Object.keys(weights).length?{weights}:{})};
    });
    function pack(row) {
      const b=row.bag,style=b.style.trim(),size=b.size.trim();
      if(!simulation&&!row.stock_ref.trim())fail(row,'stock_ref','Liga este saco ao artigo correspondente em stock.');
      if(row.stock_ref&&draft.options.some(other=>other!==row&&other.stock_ref===row.stock_ref))
        fail(row,'stock_ref','Usa um artigo de stock exclusivo para cada tamanho de saco.');
      if(!validText(style,50))fail(row,'style','Indica o modelo do saco.');
      if(!validText(size,20))fail(row,'size','Indica o tamanho deste saco.');
      const model=styles.get(keyOf(style))||{style,sizes:new Set()};
      if(model.style!==style)fail(row,'style','Usa a mesma escrita para o modelo «'+model.style+'».');
      if(model.sizes.has(keyOf(size)))fail(row,'size','Este tamanho já existe neste modelo.');
      model.sizes.add(keyOf(size));styles.set(keyOf(style),model);
      const dims=measures(row,b);
      if(!b.boxes.length)fail(row,'boxes','Associa pelo menos uma caixa compatível a este saco.');
      for(const id of b.boxes){
        const box=draft.bag_boxes.find(x=>x.id===id);
        if(!box||!fits(b,box))fail(row,'boxes','Revê a caixa «'+(box?.name||'')+'». Excede as medidas úteis ou a carga do saco.');
      }
      return {style,size,boxes:b.boxes.slice(),...dims};
    }
    function common(row) {
      const name = row.name.trim();
      if (!name || name.length > 80) fail(row,'name','Preenche o nome com até 80 caracteres.');
      const lower = name.normalize('NFC').toLocaleLowerCase('pt-PT');
      if (names.has(lower)) fail(row,'name','Usa nomes distintos para que o cliente possa escolher.');
      names.add(lower);
      return {name,description:row.description.trim(),image:row.image};
    }
    const standard = common(draft.standard);
    const options = draft.options.map(row => {
      const data = common(row);
      const price_cents = cents(row.price), cost_cents = cents(row.cost);
      if (price_cents === null) fail(row,'price','Indica o preço entre 0 e 9 999,99 € com até duas casas decimais.');
      if (cost_cents === null) fail(row,'cost','Indica o custo entre 0 e 9 999,99 € com até duas casas decimais.');
      if (!/^[1-9]\d?$/.test(row.limit)) fail(row,'limit','Indica um máximo de 1 a 99 unidades por encomenda.');
      if (row.stock_ref && row.active && !materials.has(row.stock_ref))
        fail(row,'stock_ref','Confirma a ligação ao stock ou desativa a opção até reveres o artigo.');
      return {id:row.id,...data,price_cents,cost_cents,max_qty:Number(row.limit),stock_ref:row.stock_ref,replaces_box:row.replaces_box,active:row.active,...(row.bag?{bag:pack(row)}:{})};
    });
    return {standard,options,...(draft.hasBoxKey||bag_boxes.length?{bag_boxes}:{})};
  }
  async function saveConfig() {
    if (!dirty() || busy) return;
    const s = session;
    try {
      const config = serialize();
      const affected=profileTools.affected(base,draft);
      if(affected.length&&!confirm('Disponibilizar no Catálogo as alterações a estes sacos?\n\n'+
         affected.map(r=>r.name+' · '+r.bag.size+' · '+euro.format(cents(r.price)/100)).join('\n')+
         '\n\nConfirma a compatibilidade das caixas, o peso embalado, a carga máxima e o stock.'))return;
      if([base,draft].some(c=>c.bag_boxes.some(b=>b.stock_ref||Object.keys(b.weights).length)))config.bag_profiles_version=2;
      busy = true;
      controls();
      notify('A confirmar a sessão…');
      await identify(s);
      // A validação final é feita na gravação. Antes de um envio público de imagens,
      // verifica se a edição já foi ultrapassada noutro dispositivo.
      if ([...photos.values()].some(p => !p.uploaded)) {
        const {data,error} = await s.client.rpc('catalog_extras_admin_v1');
        guard(s);
        if (error || data?.revision !== base.revision)
          throw Error('A versão guardada ficou por verificar. Não enviámos as fotografias. Confirma a ligação e revê as opções antes de recarregar.');
      }
      for (const row of [config.standard,...config.options]) {
        const photo = photos.get(id(row));
        if (!photo) continue;
        if (!photo.uploaded) {
          const store = s.client.storage.from(bucket);
          const ext = photo.blob.type === 'image/webp' ? 'webp' : 'jpg';
          const path = s.uid+'/'+crypto.randomUUID()+'.'+ext;
          const url = store.getPublicUrl(path).data?.publicUrl;
          if (!url || !validImage(url,s)) throw Error('Endereço da fotografia por confirmar. Revê a ligação à Cloud.');
          notify('A enviar a fotografia…');
          guard(s);
          const result = await store.upload(path,photo.blob,{upsert:false,cacheControl:'31536000',contentType:photo.blob.type});
          guard(s);
          if (result.error) throw Error('A fotografia não foi enviada. A edição continua disponível.');
          photo.uploaded = url;
        }
        row.image = photo.uploaded;
      }
      guard(s);
      notify('A guardar as opções…');
      const {data,error} = await s.client.rpc('catalog_extras_save_v1',{p_expected_revision:base.revision,p_config:config});
      guard(s);
      if (error?.code === '40001' || /EXTRAS_CHANGED/.test(error?.message))
        throw Error('As opções mudaram noutro dispositivo. A tua edição continua aberta. Revê as diferenças antes de recarregar.');
      if(error?.message==='EXTRAS_INVALID'&&config.bag_profiles_version===2)
        throw Error('A Cloud não aceitou os dados das caixas. Confirma os pesos e a atualização das embalagens. A edição continua aberta.');
      if (error?.message==='EXTRAS_STOCK_REFERENCE')throw Error('O artigo em stock mudou. Confirma o nome e a unidade antes de guardar.');
      if (error || !Number.isSafeInteger(data?.revision) || data.revision <= base.revision)
        throw Error('A gravação ficou por confirmar. Verifica a ligação e revê as opções antes de tentares novamente.');
      const expected = readConfig({...config,revision:data.revision},s);
      if (JSON.stringify(readConfig(data,s)) !== JSON.stringify(expected))
        throw Error('A resposta da Cloud difere da edição. Verifica a versão guardada antes de continuar.');
      accept(data,s);
      notify('Embalagens e extras guardados na Cloud.');
    } catch (e) {
      notify(e instanceof TypeError ? 'Ligação à Cloud por confirmar. Mantém a edição aberta.' : e.message,true);
    } finally { busy = false; controls(); checkSession(); }
  }

  window.addEventListener('beforeunload',event => {
    if (busy || dirty()) { event.preventDefault(); event.returnValue = true; }
  });
  const gates = new MutationObserver(checkSession);
  for (const gate of ['authGateV1880','lockScreen']) {
    const el = document.getElementById(gate);
    if (el) gates.observe(el,{attributes:true,attributeFilter:['class','hidden','style']});
  }
  document.addEventListener('visibilitychange',checkSession);
  controls();
})();
