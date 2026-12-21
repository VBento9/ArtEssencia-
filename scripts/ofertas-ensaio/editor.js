'use strict';

function startPreview(remote) {
  const el = id => document.getElementById(id);
  const {config, demo} = JSON.parse(el('offerFixture').textContent);
  const {cards, reasons} = demo;
  const products = demo.products.map(p => ({
    ...p, photo: 'data:image/webp;base64,' + demo.images[p.photo]
  }));
  const byCode = new Map(products.map(p => [p.code,p]));
  // O cenário antigo conserva as referências privadas. Não as apresentar ou
  // apagar ao reorganizar artigos visíveis. A ligação continua a usar só a amostra.
  const excluded = new Set(products.filter(p=>/gesso|plaster|gypsum|estuque/i.test([p.name,p.material].join(' '))).map(p=>p.code));
  const display = state => ({
    revision:state.revision, plaster:[],
    groups:Object.fromEntries(cards.map(({id})=>[id,state.groups[id].filter(code=>!excluded.has(code))]))
  });
  const busy = () => el('catalogGiftEditor').getAttribute('aria-busy') === 'true';
  const version = n => { el('editorVersion').textContent = 'Versão ' + n; };
  const link = el('oe-saved');
  const active = () => !remote || remote.active();
  // A pré-visualização não aceita ficheiros. Usa só referências da amostra.
  function sampleProposal() {
    const example = {
      obrigado:[1,3,4,5], aniversario:[5,4,3,2], casa:[6,8,1,9],
      casamento:[2,3,1], batizado:[3,2,9], comunhao:[9,1,2],
      'lembranca-aniversario':[4,5,3], empresas:[8,4,6]
    };
    return {
      titulo:'ArtEssencia · Ofertas e ocasiões',estado:'proposta privada',data_catalogo:'2026-12-21',
      p_groups:Object.fromEntries(cards.map(({id,group,label})=>[
        (group==='Lembrancinhas'?'Lembrancinhas · ':'')+label,
        example[id].map(n=>'SIM-'+String(n).padStart(3,'0'))
      ]))
    };
  }
  let selectedId, editor, uncertain, refreshing = false, local = demo.initial;

  function check(state) {
    if (!Number.isSafeInteger(state?.revision) || state.revision < 0 ||
        Object.keys(state.groups || {}).length !== cards.length) throw Error('A versão é inválida.');
    const valid = (list, test) => Array.isArray(list) && list.length === new Set(list).size && list.every(test);
    for (const card of cards) {
      if (!valid(state.groups[card.id], code => byCode.has(code))) throw Error('Confirma as sugestões desta ocasião.');
    }
    if (!valid(state.plaster, code => byCode.get(code)?.confirmed && byCode.get(code).material === 'Gesso')) {
      throw Error('Confirma o material das peças em gesso.');
    }
    return structuredClone(state);
  }
  const load = () => check(remote ? remote.load() : local);
  const review = async () => check(await remote.fresh());
  const conflict = () => Object.assign(Error('Outra sessão alterou a seleção.'),{code:'40001'});
  const dataOf = x => JSON.stringify([x.plaster, ...cards.map(c => x.groups[c.id])]);
  const visible = codes => codes.filter(code => !excluded.has(code) && !reasons[code]);
  const publicView = d => ({
    plaster:visible(d.plaster),
    groups:Object.fromEntries(cards.map(c => [c.id,visible(d.groups[c.id])]))
  });
  async function confirmPublic(saved) {
    const message = 'Falta confirmar a seleção no Catálogo. Tenta guardar de novo para verificar.';
    let current;
    try { current = check(await remote.read()); } catch { throw Error(message); }
    if (current.revision > saved.revision) throw conflict();
    if (current.revision !== saved.revision || dataOf(display(current)) !== dataOf(publicView(saved))) throw Error(message);
  }
  function accept(state) {
    if (remote) remote.accept(state);
    else local = structuredClone(state);
    uncertain = null;
    version(state.revision);
    return structuredClone(state);
  }
  async function adopt(expected) {
    const latest = await review();
    if (latest.revision !== expected.revision || dataOf(latest) !== dataOf(expected)) throw conflict();
    return accept(latest);
  }
  async function save(draft) {
    const d = check(draft);
    if (!remote) {
      if (local.revision !== draft.revision) throw conflict();
      if (dataOf(local) !== dataOf(d)) d.revision++;
      return accept(d);
    }
    // Uma resposta perdida não justifica repetir a escrita. Ler antes de reenviar.
    if (uncertain) {
      const current = await review();
      if (current.revision !== uncertain.revision) {
        if (current.revision !== uncertain.revision + 1 || dataOf(current) !== dataOf(uncertain)) throw conflict();
        await confirmPublic(current);
        if (dataOf(current) === dataOf(d)) return accept(current);
      }
      d.revision = current.revision;
    }
    uncertain = structuredClone(d);
    let saved;
    try { saved = check(await remote.write(d)); }
    catch (error) {
      if (error.code === '22023') {
        if ((await review()).revision !== d.revision) throw conflict();
        uncertain = null;
      }
      throw error;
    }
    if (dataOf(saved) !== dataOf(d)) throw Error('Falta confirmar a seleção no Backoffice.');
    await confirmPublic(saved);
    return accept(saved);
  }
  function selected(id) {
    const card = cards.find(c => c.id === id);
    if (!card) throw Error('Esta ocasião não está disponível.');
    selectedId = id;
    link.hidden = !config.target;
    link.removeAttribute('href');
    if (!config.target || busy() || !active()) return;
    const label = card ? (card.group === 'Lembrancinhas' ? 'Lembrancinhas · ' : '') + card.label : 'Peças em gesso';
    link.setAttribute('aria-label','Abrir a seleção guardada de «' + label + '» noutro separador');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.href = config.target + '?ocasiao=' + encodeURIComponent(id);
  }
  function preview(draft,id) {
    if (!active()) return;
    const d = check(draft);
    if (!cards.some(card=>card.id===id)) throw Error('Esta ocasião não está disponível.');
    const items = visible(d.groups[id]).map(code => {
      const {name,photo} = byCode.get(code);
      return {code,name,photo,priceLabel:'Preço a confirmar'};
    });
    return window.previewOfferDraftV1({id,items});
  }
  function open() {
    if (!active()) return;
    version(load().revision);
    el('trialPanel').hidden = false;
    if (!editor) {
      const restore = async draft => {
        const previous = load(), d = check(draft);
        if (d.plaster.length) throw Error('Não é possível alterar categorias.');
        d.plaster = previous.plaster;
        for (const {id} of cards) {
          if (d.groups[id].some(code=>excluded.has(code))) throw Error('Sugestão indisponível.');
          const old = previous.groups[id];
          // Guardar outras listas não deve reordenar uma lista intacta.
          d.groups[id] = JSON.stringify(d.groups[id]) === JSON.stringify(old.filter(code=>!excluded.has(code))) ?
            old : d.groups[id].concat(old.filter(code=>excluded.has(code)));
        }
        return display(await save(d));
      };
      const use = async shown => {
        const previous = await review();
        if (previous.revision!==shown.revision || dataOf(display(previous))!==dataOf(shown)) throw conflict();
        return display(await adopt(previous));
      };
      el('oe-plaster-open').hidden = true;
      editor = window.createOffersEditorV1({
        cloud:!!remote, load:()=>display(load()), save:restore, preview, selected, cards, sampleProposal, active,
        products:products.filter(p=>!excluded.has(p.code)),
        loading:()=>refreshing,
        reason:code => excluded.has(code) ? 'Peça oculta.' : reasons[code] || '', pending:() => !!uncertain,
        ...(remote ? {review:async()=>display(await review()),adopt:use} : {})
      });
      el('catalogGiftOpen').onclick = () => editor.setMode(false);
      editor.setMode(false);
    } else editor.applyLatest();
  }
  if (!remote) return open();
  remote.boot(open, () => !!uncertain || busy());
  function controls() {
    el('refresh').disabled = !!uncertain || refreshing || busy();
    el('logout').disabled = refreshing || busy();
    if (selectedId) selected(selectedId);
  }
  new MutationObserver(controls).observe(el('catalogGiftEditor'),{attributes:true,attributeFilter:['aria-busy']});
  el('refresh').onclick = async () => {
    if (!active() || busy() || uncertain || refreshing) return;
    refreshing = true;
    const shell = el('oe-editor');
    shell.inert = true;
    controls();
    try {
      const latest = await review();
      remote.accept(latest);
      open();
    } catch {
      const status = el('catalogGiftStatus');
      status.dataset.state = 'error';
      status.textContent = 'Não consegui atualizar a seleção. Mantive o rascunho.';
    } finally { shell.inert = false; refreshing = false; controls(); }
  };
}
