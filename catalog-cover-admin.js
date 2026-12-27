/* A fotografia da entrada geral é independente dos campos do Hero e das edições. */
(() => {
  'use strict';
  const table = 'artessencia_shop_settings';
  function checkOwner(userId) {
    if (!userId || (typeof cloudUser !== 'undefined' && cloudUser?.id !== userId))
      throw Error('A conta mudou. Confirma a sessão e atualiza a página inicial.');
  }
  // A capa, as definições e o fundo partilham a mesma linha. Uma leitura anterior
  // a outra gravação nunca deve repor a versão antiga dessa linha.
  async function saveSettings(client, userId, row, data) {
    checkOwner(userId);
    const previous = Date.parse(row?.updated_at);
    const next = new Date(Math.max(Date.now(), Number.isFinite(previous) ? previous + 1 : 0));
    const payload = {data, updated_at:next.toISOString()};
    const settings = client.from(table);
    let query;
    if (row) {
      if (!Object.hasOwn(row,'updated_at')) throw Error('Falta a versão das definições. Volta a carregar a página.');
      query = settings.update(payload).eq('user_id',userId);
      query = row.updated_at === null ? query.is('updated_at',null) : query.eq('updated_at',row.updated_at);
    } else {
      query = settings.insert({...payload, user_id:userId});
    }
    const result = await query.select('user_id').maybeSingle();
    checkOwner(userId);
    if (result.error && result.error.code !== '23505')
      throw Error('Não foi possível confirmar a gravação. A edição continua disponível.');
    if (result.error || result.data?.user_id !== userId)
      throw Error('As definições mudaram noutro separador. Confere a versão atual antes de voltar a guardar.');
  }
  window.saveShopSettingsV1 = saveSettings;
  const root = document.getElementById('catalogCoverEditor');
  if (!root) return;
  const flowers = './ramo-artessencia.webp';
  const flowersAlt = 'Ramo de flores em cera da ArtEssencia sobre uma base de madeira';
  const field = 'catalogCoverImageV1';
  const bucket = 'artessencia-shop';
  const demo = root.hasAttribute('data-ensaio');
  const reloadMessage = 'A capa mudou noutro dispositivo. Cancela a edição e toca em «Atualizar» antes de voltar a escolher.';
  const id = name => root.querySelector('[data-cover="'+name+'"]');
  const file = id('file'), preview = id('preview'), alt = id('alt'), status = id('status');
  let saved = null, owner = '', ready = false, busy = false, pending = null, revision = 0;
  let demoPhoto = null, savedRaw;
  const snapshot = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  function same(a,b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && same(a[k],b[k]));
  }
  const dirty = () => !!pending || !!saved && saved.alt !== alt.value.trim();
  const current = () => pending ? pending.config : saved;
  const notify = (text, error = false) => {
    status.textContent = text;
    status.classList.toggle('has-error', error);
  };
  function controls() {
    const blocked = busy || !ready;
    file.disabled = id('choose').disabled = blocked;
    id('reset').disabled = blocked || !current();
    id('cancel').disabled = id('save').disabled = blocked || !dirty();
    id('description').hidden = !current();
    alt.disabled = blocked;
    root.setAttribute('aria-busy', String(busy));
  }
  function render() {
    const config = current();
    alt.value = config?.alt || '';
    const src = config?.url || flowers;
    preview.alt = config ? config.alt || 'Criação artesanal da ArtEssencia' : flowersAlt;
    preview.onerror = () => {
      if (preview.getAttribute('src') !== src || src === flowers) return;
      preview.onerror = null;
      preview.src = flowers;
      preview.alt = flowersAlt;
      notify('Não foi possível mostrar a fotografia. O Catálogo usa as flores quando a imagem falha.', true);
    };
    if (preview.getAttribute('src') !== src) preview.src = src;
    controls();
  }
  function discard() {
    if (pending?.config) URL.revokeObjectURL(pending.config.url);
    pending = null;
    file.value = '';
  }
  function loaded(config, userId, raw) {
    if (busy || (owner === userId && dirty())) return;
    discard();
    owner = userId;
    ready = true;
    saved = config;
    savedRaw = snapshot(raw);
    render();
    notify(demo ? 'Ensaio local. Nada será enviado.' : config ? 'Fotografia guardada.' : 'Está a ser usado o ramo de flores original.');
  }
  function validUrl(url, userId) {
    if (typeof url !== 'string') return false;
    const origin = new URL(cloudCfg().url).origin;
    const prefix = origin+'/storage/v1/object/public/'+bucket+'/'+userId+'/homepage/';
    return origin.startsWith('https://') && url.startsWith(prefix) &&
      /^catalog-cover-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(webp|jpg|png)$/.test(url.slice(prefix.length));
  }
  function readConfig(homepage, userId) {
    const value = homepage?.[field];
    if (!validUrl(value?.url, userId)) return null;
    return {url:value.url, alt:typeof value.alt === 'string' ? value.alt.trim().slice(0,200) : ''};
  }
  // Reutiliza a leitura da página inicial. Uma resposta antiga não descarta uma edição.
  window.catalogCoverEditorV1 = {
    begin() { return ++revision; },
    accepts(token) { return token === revision && !demo && !busy; },
    load(token, homepage, userId) {
      if (token !== revision || demo || busy) return;
      loaded(readConfig(homepage, userId), userId, homepage?.[field]);
    },
    fail(token) {
      if (token !== revision || demo || busy) return;
      if (!dirty()) { ready = false; controls(); }
      notify('Não foi possível consultar a capa. Verifica a ligação e toca em «Atualizar».', true);
    },
    dirty,
    saving() { return busy; }
  };
  // A imagem é recodificada localmente, sem metadados pessoais nem o nome original.
  async function prepare(input) {
    if (!['image/jpeg','image/webp','image/png'].includes(input.type) || !input.size || input.size > 8*1024*1024)
      throw Error('Escolhe um ficheiro JPG, PNG ou WebP até 8 MB.');
    let image;
    try {
      image = await createImageBitmap(input);
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const encode = type => new Promise(resolve => canvas.toBlob(resolve, type, 0.86));
      let blob = await encode('image/webp');
      if (blob?.type !== 'image/webp') blob = await encode('image/jpeg');
      if (!blob || !['image/webp','image/jpeg'].includes(blob.type) || blob.size > 8*1024*1024) throw Error();
      return blob;
    } catch {
      throw Error('Não foi possível ler a fotografia. Experimenta outra imagem.');
    } finally { image?.close(); }
  }
  id('choose').onclick = () => file.click();
  file.onchange = async () => {
    const input = file.files?.[0];
    file.value = '';
    if (!input || busy || !ready) return;
    busy = true;
    controls();
    notify('A preparar a fotografia…');
    try {
      const blob = await prepare(input);
      discard();
      pending = {blob, config:{url:URL.createObjectURL(blob), alt:''}};
      render();
      notify('Pré-visualização. A fotografia ainda não foi guardada.');
    } catch (e) { notify(e.message, true); }
    finally { busy = false; controls(); }
  };
  alt.oninput = () => {
    preview.alt = alt.value.trim() || 'Criação artesanal da ArtEssencia';
    notify(dirty() ? 'Alterações por guardar.' : 'Sem alterações.');
    controls();
  };
  id('reset').onclick = () => {
    discard();
    if (saved) pending = {config:null};
    render();
    notify(saved ? 'Guarda a capa para repor as flores.' : 'Ramo de flores original. Sem alterações.');
  };
  id('cancel').onclick = () => {
    discard();
    render();
    notify('Alterações à capa canceladas.');
  };
  for (const button of root.querySelectorAll('[data-format]')) {
    button.onclick = () => {
      id('frame').classList.toggle('wide', button.dataset.format === 'wide');
      for (const item of root.querySelectorAll('[data-format]')) item.setAttribute('aria-pressed', String(item === button));
    };
  }
  async function writeCover(config) {
    if (typeof homepageWritesV1 !== 'undefined' && homepageWritesV1 > 0) throw Error('A página inicial está a ser guardada. Volta a tentar.');
    const client = initCloudClient(), user = await ensureCloudSession();
    if (!client || !user || user.id !== owner) throw Error('Confirma a sessão e atualiza a página inicial.');
    const {data:row, error} = await client.from(table).select('data,updated_at').eq('user_id', owner).maybeSingle();
    if (error) throw Error('Não foi possível consultar a capa. Volta a tentar.');
    const settings = row?.data || {}, homepage = {...settings.homepage};
    const remote = homepage[field];
    checkOwner(owner);
    // Uma alteração de texto não deve remover metadados introduzidos por outra versão.
    if (config && !pending && saved) config = {...savedRaw, ...config};
    if (pending?.uploaded && config) config.url = pending.uploaded;
    if (same(remote,config ?? undefined)) {
      homepageAdminV12637 = {...homepageAdminV12637, [field]:config};
      return config;
    }
    if (!same(remote,savedRaw)) throw Error(reloadMessage);
    if (pending?.blob) {
      const store = client.storage.from(bucket);
      if (!pending.uploaded) {
        const ext = pending.blob.type === 'image/webp' ? 'webp' : 'jpg';
        const path = owner+'/homepage/catalog-cover-'+crypto.randomUUID()+'.'+ext;
        const url = store.getPublicUrl(path).data?.publicUrl;
        if (!validUrl(url, owner)) throw Error('Não foi possível confirmar o endereço da fotografia.');
        const upload = await store.upload(path, pending.blob, {upsert:false, cacheControl:'31536000', contentType:pending.blob.type});
        if (upload.error) throw Error('Não foi possível enviar a fotografia. Volta a tentar.');
        pending.uploaded = url;
      }
      config.url = pending.uploaded;
    }
    if (config) homepage[field] = config;
    else delete homepage[field];
    await saveSettings(client,owner,row,{...settings, homepage});
    homepageAdminV12637 = {...homepageAdminV12637, [field]:config};
    return config;
  }
  id('save').onclick = async () => {
    if (!ready || busy || !dirty()) return;
    busy = true;
    ++revision;
    controls();
    notify('A guardar a capa…');
    try {
      const config = current() ? {url:current().url, alt:alt.value.trim().slice(0,200)} : null;
      if (demo) {
        if (pending) {
          if (demoPhoto) URL.revokeObjectURL(demoPhoto);
          demoPhoto = pending.config?.url || null;
          pending = null;
        }
        saved = config;
      } else {
        saved = await writeCover(config);
        savedRaw = snapshot(saved ?? undefined);
      }
      discard();
      render();
      notify(demo ? 'Simulação concluída neste separador. Nada foi enviado.' : saved ? 'Capa guardada na Cloud.' : 'Ramo de flores reposto na Cloud.');
    } catch (e) { notify(e instanceof TypeError ? 'Falha de ligação. A edição continua disponível.' : e.message, true); }
    finally { ++revision; busy = false; controls(); }
  };
  if (demo) {
    id('save').textContent = 'Simular gravação';
    loaded(null, 'ensaio');
  } else {
    controls();
    window.addEventListener('beforeunload', event => {
      if (dirty() || busy) { event.preventDefault(); event.returnValue = ''; }
    });
  }
})();
