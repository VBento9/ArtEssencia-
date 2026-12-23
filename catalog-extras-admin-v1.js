/* Configuração de extras. Os movimentos de stock pertencem à encomenda e à produção. */
(() => {
  'use strict';
  const root = document.getElementById('catalogExtrasV1');
  if (!root) return;
  const bucket = 'catalog-extras';
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const euro = new Intl.NumberFormat('pt-PT',{style:'currency',currency:'EUR'});
  const clone = value => JSON.parse(JSON.stringify(value));
  let base = null, draft = null, session = null, busy = false, expanded = false;
  const photos = new Map(), opened = new Set();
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
  const add = button('+ Adicionar opção',() => {
    if (!draft || draft.options.length >= 30) return;
    const row = {id:crypto.randomUUID(),name:'',description:'',image:'',price:'',cost:'0,00',limit:'1',stock_ref:'',replaces_box:false,active:true};
    draft.options.push(row);
    opened.add(row.id);
    draw(); changed();
    boxFor(row).querySelector('input[type="text"]').focus();
  });
  header.append(intro,toggle);
  const actions = node('div','ce-actions');
  actions.append(save,reload);
  fields.append(node('legend','','Apresentação e opções por encomenda'),rows,add);
  panel.append(fields,node('p','ce-note','O cliente pode combinar várias opções. Os preços são por unidade e os custos são internos.'),info,actions);
  root.append(header,panel);

  function notify(message, error=false) {
    info.textContent = message;
    info.classList.toggle('ce-error',error);
  }
  function controls() {
    toggle.textContent = expanded ? 'Fechar opções' : dirty() ? 'Retomar alterações' : 'Gerir opções';
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.disabled = reload.disabled = fields.disabled = busy;
    fields.hidden = !draft;
    panel.hidden = !expanded;
    save.disabled = busy || !dirty();
    add.disabled = (draft?.options.length || 0) >= 30;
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
    for (const key of photos.keys()) forget(key);
    opened.clear();
    rows.replaceChildren();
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
    const options = data.options.map(r => {
      if (!r || typeof r.id !== 'string' || !uuid.test(r.id) || ids.has(r.id) || typeof r.active !== 'boolean' ||
          !isCents(r.price_cents) || !isCents(r.cost_cents) || typeof r.stock_ref !== 'string' ||
          (r.replaces_box !== undefined && typeof r.replaces_box !== 'boolean') ||
          !Number.isInteger(r.max_qty) || r.max_qty < 1 || r.max_qty > 99) fail();
      ids.add(r.id);
      return {id:r.id,...common(r),price:decimal(r.price_cents),cost:decimal(r.cost_cents),limit:String(r.max_qty),stock_ref:r.stock_ref,replaces_box:r.replaces_box === true,active:r.active};
    });
    return {revision:data.revision,standard,options};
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
  const boxFor = row => rows.querySelector('[data-id="'+id(row)+'"]');
  function draw() {
    rows.replaceChildren();
    const materials = stockList();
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
      field(extra ? 'Nome da opção' : 'Apresentação incluída','name').className = 'ce-wide';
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
        const mode = node('select');
        mode.add(new Option('Acrescentar à embalagem','false'));
        mode.add(new Option('Substituir a embalagem','true'));
        addField('Embalagem da encomenda','replaces_box',mode,value=>value === 'true').className = 'ce-wide';
        const modeInfo = node('p','ce-note ce-wide','A substituição aplica-se apenas à embalagem da encomenda. Os materiais da ficha técnica mantêm-se.');
        modeInfo.id = 'ce-box-'+key;
        mode.setAttribute('aria-describedby',modeInfo.id);
        fields.append(modeInfo);
        const stock = node('select');
        stock.add(new Option('Sem ligação ao stock',''));
        for (const item of materials) stock.add(new Option(item.name+' · '+(Number.isFinite(item.qty) ? item.qty+' un.' : 'quantidade por confirmar'),item.name));
        if (row.stock_ref && !materials.some(r => r.name === row.stock_ref))
          stock.add(new Option(row.stock_ref+' · referência por rever',row.stock_ref));
        addField('Artigo em stock (opcional)','stock_ref',stock).className = 'ce-wide';
        stockInfo.id = 'ce-stock-'+key;
        stockInfo.setAttribute('aria-live','polite');
        stock.setAttribute('aria-describedby',stockInfo.id);
        fields.append(stockInfo);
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
          const note = !row.stock_ref ? 'Sem ligação a um artigo, esta opção não desconta stock.'
            : !materials.some(r => r.name === row.stock_ref) ? 'Confirma o artigo em stock antes de ativar esta opção.'
            : 'A confirmação da encomenda reserva as unidades escolhidas. Ao concluir a produção, o sistema desconta essas unidades. Ao anular a produção, repõe o stock.';
          if (stockInfo.textContent !== note) stockInfo.textContent = note;
        }
        badge.classList.toggle('ce-muted',extra && !row.active);
      }
      update();
      rows.append(box);
    }
    editor(draft.standard,-1);
    draft.options.forEach(editor);
    controls();
  }
  function serialize() {
    const names = new Set(), materials = new Set(stockList().map(r => r.name));
    function fail(row,key,message) {
      const box = boxFor(row);
      box.open = true;
      const field = box.querySelector('[data-key="'+key+'"]');
      field.setAttribute('aria-invalid','true');
      const label = field.closest('label');
      label.querySelector('.ce-validation')?.remove();
      label.append(node('small','ce-validation ce-error',message));
      field.focus();
      throw Error(message);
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
      return {id:row.id,...data,price_cents,cost_cents,max_qty:Number(row.limit),stock_ref:row.stock_ref,replaces_box:row.replaces_box,active:row.active};
    });
    return {standard,options};
  }
  async function saveConfig() {
    if (!dirty() || busy) return;
    const s = session;
    try {
      const config = serialize();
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
