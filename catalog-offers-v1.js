/*
 * Adaptação de catalog-navigation-admin-v1.js, initGiftIdeas, e do bloco
 * catalogGiftCard de index.html. Conserva uma lista ordenada de referências
 * por ocasião, os controlos de posição e a verificação antes de guardar.
 * O adaptador fornece leitura, pré-visualização e gravação por sessão.
 * Os IDs distinguem «Aniversário» do cartão homónimo em «Lembrancinhas».
 * O editor nunca altera dados da ficha, material ou regras de visibilidade.
 */
(function (root) {
  'use strict';
  const E = id => document.getElementById(id);
  const clone = x => JSON.parse(JSON.stringify(x));
  // JSONB pode devolver chaves noutra ordem. A ordem das referências conta.
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
  }
  const searchKey = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-PT').replace(/[^a-z0-9]/g, '');

  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }

  function button(parent, action, label, title, fn, disabled, cls) {
    const b = node('button', label, cls);
    b.type = 'button';
    b.dataset.action = action;
    b.setAttribute('aria-label', title);
    b.title = title;
    b.disabled = disabled;
    b.onclick = fn;
    parent.append(b);
  }

  // O formato de intercâmbio contém apenas a ordem das referências. Nunca
  // aceitar revisões, instruções de escrita, produtos ou alterações de categorias.
  function readProposal(text, api, base) {
    const invalid = 'Escolhe o ficheiro JSON criado em «Guardar referências» para as oito ocasiões.';
    const fail = () => { throw Error(invalid); };
    let data;
    try { data = JSON.parse(text); } catch { fail(); }
    const exact = (obj,keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
      Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj,k));
    const expected = api.cards.map(c => (c.group === 'Lembrancinhas' ? 'Lembrancinhas · ' : '') + c.label);
    if (expected.length !== 8 || !exact(data,['titulo','estado','data_catalogo','p_groups']) ||
        data.titulo !== 'ArtEssencia · Ofertas e ocasiões' || !['proposta privada','seleção aprovada'].includes(data.estado) ||
        typeof data.data_catalogo !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(data.data_catalogo) ||
        !Number.isFinite(Date.parse(data.data_catalogo)) ||
        new Date(data.data_catalogo).toISOString().slice(0,10) !== data.data_catalogo ||
        !exact(data.p_groups,expected)) fail();
    // JSON.parse conservaria só a última ocorrência de uma chave repetida.
    const keys = text.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length-1;
    if (keys !== 4 + expected.length) fail();
    const groups = {}, index = new Map(), blocked = new Set(base.plaster);
    for (const p of api.products) {
      if (index.has(p.code)) blocked.add(p.code);
      index.set(p.code,p);
    }
    const issues = [], all = [];
    for (const [i,label] of expected.entries()) {
      const codes = data.p_groups[label];
      if (!Array.isArray(codes) || codes.some(c => typeof c !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(c))) fail();
      if (new Set(codes).size !== codes.length) throw Error('Referência repetida em «' + label + '».');
      for (const code of codes) {
        const p = index.get(code);
        const info = p && [p.name,p.category,p.material,p.materialAlt].filter(Boolean).join(' ');
        if (!p || blocked.has(code) || /gesso|gypsum|plaster|estuque/i.test(info) || api.reason(code)) {
          issues.push(code + ' em «' + label + '»');
        }
      }
      all.push(...codes);
      groups[api.cards[i].id] = codes;
    }
    if (issues.length) throw Error('Confirma as referências excluídas antes de voltar a importar. ' +
      issues.slice(0,3).join(', ') + (issues.length > 3 ? ' e mais ' + (issues.length-3) : '') + '.');
    if (!all.length) throw Error('O ficheiro está vazio. Mantive a seleção atual.');
    return {groups, approved:data.estado === 'seleção aprovada', labels:expected, count:all.length, unique:new Set(all).size, date:data.data_catalogo};
  }

  function initGiftIdeas(api) {
    const panel = E('catalogGiftEditor'), list = E('catalogGiftRows');
    const toggle = E('catalogGiftOpen'), plasterToggle = E('oe-plaster-open');
    const card = E('oe-card'), occasion = E('oe-occasion');
    const search = E('oe-search'), results = E('oe-results');
    const plasterSearch = E('oe-plaster-search'), plasterList = E('oe-plaster-list');
    const saveButton = E('catalogGiftSave'), previewButton = E('oe-preview');
    let products;
    const group = 'Lembrancinhas', groupId = 'lembrancinhas';
    let base = clone(api.load()), draft = clone(base), plasterMode = false, conflict = false;
    const activeId = () => plasterMode ? 'gesso' : card.value === groupId ? occasion.value : card.value;
    const selected = () => draft.groups[activeId()];
    const canAssign = p => p?.material === 'Gesso' && p.confirmed === true;

    for (const { id, label, group: parent } of api.cards) {
      (parent === group ? occasion : card).add(new Option(label, id));
    }
    if (occasion.length) card.add(new Option(group, groupId));

    function say(message, state = '') {
      const output = E('catalogGiftStatus');
      output.textContent = message;
      output.dataset.state = state;
    }

    // Só se altera a base local depois de o utilizador rever as duas seleções.
    // Enquanto o diálogo está aberto não há gravações nem atualizações do rascunho.
    const reviewable = typeof api.review === 'function' && typeof api.adopt === 'function';
    const compare = node('button', 'Comparar versões');
    compare.type = 'button';
    compare.id = 'oe-compare';
    compare.hidden = true;
    if (reviewable) saveButton.after(compare);
    let reviewing = false;
    function markConflict() {
      conflict = true;
      showImport();
      saveButton.disabled = true;
      if (reviewable) {
        saveButton.hidden = true;
        compare.hidden = false;
        say('Há outra versão guardada. O teu rascunho está neste separador.', 'error');
      } else {
        say('Há outra versão guardada. Mantive o rascunho e bloqueei a gravação. Antes de recarregares, copia as tuas alterações.', 'error');
      }
    }

    compare.onclick = async () => {
      if (!conflict || reviewing || api.loading?.() || panel.getAttribute('aria-busy') === 'true') return;
      reviewing = true;
      const dialog = node('dialog');
      dialog.id = 'oe-review';
      dialog.setAttribute('aria-labelledby', 'oe-review-title');
      const body = node('div', undefined, 'oe-review-content');
      const title = node('h2','Comparar versões');
      title.id = 'oe-review-title';
      const lead = node('p','A ler a seleção guardada…');
      const footer = node('div', undefined, 'oe-review-footer');
      const feedback = node('p');
      feedback.setAttribute('role','status');
      const cancel = node('button','Cancelar'), apply = node('button','Preparar rascunho');
      cancel.type = apply.type = 'button';
      cancel.id = 'oe-keep';
      apply.id = 'oe-use';
      apply.disabled = true;
      body.append(title, lead);
      footer.append(feedback, cancel, apply);
      dialog.append(body,footer);
      document.body.append(dialog);
      let adopting = false;
      const close = () => {
        if (dialog.open) dialog.close();
        reviewing = false;
        dialog.remove();
      };
      dialog.onclose = () => { if (dialog.isConnected) close(); };
      dialog.oncancel = e => { if (adopting) e.preventDefault(); };
      cancel.onclick = close;
      dialog.showModal();
      try {
        const saved = clone(await api.review());
        if (!dialog.open) return;
        const proposal = clone(saved);
        const versions = [
          ...api.cards.map(c => ({ name:(c.group === group ? group + ' · ' : '') + c.label, id:c.id }))];
        const fields = [];
        const get = (s,id) => id === 'gesso' ? s.plaster : s.groups[id];
        const put = (id,val) => { if (id === 'gesso') proposal.plaster = clone(val); else proposal.groups[id] = clone(val); };
        const enable = () => {
          apply.disabled = fields.some(field => !field.querySelector('input:checked'));
          feedback.textContent = apply.disabled ? 'Escolhe uma versão em cada lista com alterações dos dois lados.' : '';
        };
        let count = 0;
        for (const {id,name} of versions) {
          const was = get(base,id), mine = get(draft,id), theirs = get(saved,id);
          if (same(mine,theirs)) continue;
          count++;
          const field = node('fieldset');
          field.append(node('legend',name));
          const both = !same(was,mine) && !same(was,theirs);
          const choice = (label,codes,side) => {
            const row = node(both ? 'label' : 'div',undefined,both ? '' : 'oe-static');
            if (both) {
              const pick = node('input');
              pick.type = 'radio';
              pick.name = 'oe-pick-' + id;
              pick.value = side;
              pick.onchange = () => { put(id,codes); enable(); };
              row.append(pick);
            } else put(id,codes);
            row.append(node('strong',label));
            if (!codes.length) row.append(node('p','Sem artigos.'));
            else {
              const items = node('ol');
              for (const code of codes) {
                const name = products.get(code)?.name;
                items.append(node('li',name ? name + ' · ' + code : code));
              }
              row.append(items);
            }
            field.append(row);
          };
          if (both) {
            fields.push(field);
            choice('Versão guardada',theirs,'saved');
            choice('O meu rascunho',mine,'draft');
          } else if (same(was,mine)) choice('Mantém a versão guardada',theirs,'saved');
          else choice('Mantém o meu rascunho',mine,'draft');
          body.append(field);
        }
        lead.textContent = count
          ? 'As alterações em listas diferentes ficam juntas. Revê a seleção antes de guardar. Este passo não grava nada.'
          : 'As listas já coincidem. Podes atualizar o editor sem voltar a gravar.';
        if (!count) apply.textContent = 'Atualizar editor';
        enable();
        apply.onclick = async () => {
          if (adopting || apply.disabled || !dialog.open) return;
          adopting = true;
          cancel.disabled = apply.disabled = true;
          for (const field of fields) field.disabled = true;
          feedback.textContent = 'A confirmar a versão guardada…';
          try {
            const baseline = clone(await api.adopt(saved));
            if (!dialog.open) return;
            base = baseline;
            draft = proposal;
            draft.revision = baseline.revision;
            conflict = false;
            compare.hidden = true;
            saveButton.hidden = false;
            close();
            draw();
            edit('Seleção revista.');
            if (!saveButton.disabled) previewButton.focus({preventScroll:true});
          } catch (error) {
            if (!dialog.open) return;
            feedback.textContent = error.code === '40001'
              ? 'A seleção voltou a mudar. Cancela e compara de novo. O rascunho mantém-se.'
              : 'Não consegui confirmar a versão. Cancela e volta a comparar.';
            cancel.disabled = false;
          } finally { adopting = false; }
        };
      } catch {
        if (dialog.open) lead.textContent = 'Não consegui ler a seleção. O teu rascunho mantém-se. Cancela e tenta de novo.';
      }
    };
    // Na pré-visualização só existe o exemplo incorporado. No editor nativo,
    // a leitura é local e apenas o botão de guardar pode enviar as referências.
    const demo = !api.live && typeof api.sampleProposal === 'function';
    const bar = node('div', undefined, 'oe-import-bar');
    const start = node('button', demo ? 'Ensaiar as 8 ocasiões' : 'Importar proposta');
    const undo = node('button','Anular importação');
    const hint = node('p');
    start.type = undo.type = 'button';
    start.id = 'oe-import';
    start.setAttribute('aria-haspopup','dialog');
    undo.id = 'oe-import-undo';
    bar.append(start,undo,hint);
    let imported = null, reading = false;
    const modified = () => !same(base,draft) || !!api.pending?.();
    const available = () => !plasterMode && !reading && !conflict && !reviewing && !modified() &&
      !api.loading?.() && panel.getAttribute('aria-busy') !== 'true' && api.active?.() !== false;
    function showImport() {
      if (imported && (!same(imported,draft) || !modified() || conflict || api.pending?.())) imported = null;
      undo.hidden = !imported;
      start.hidden = !!imported;
      start.disabled = reading || modified() || conflict;
      hint.textContent = imported ? 'Só neste rascunho. Revê a seleção antes de guardar.' :
        start.disabled ? 'Conclui a revisão das alterações pendentes antes de importar.' :
        demo ? 'Exemplo fictício. Não usa ficheiros pessoais.' : 'Revê as oito listas de um ficheiro JSON antes de guardar.';
    }
    undo.onclick = () => {
      if (!imported || conflict || !same(imported,draft) || api.pending?.() || api.loading?.() ||
          panel.getAttribute('aria-busy') === 'true' || api.active?.() === false) return;
      draft = clone(base);
      draw();
      edit('Importação anulada.');
      start.focus({preventScroll:true});
    };
    async function inspectProposal(text) {
      if (!available()) return;
      const proposal = readProposal(text,api,base);
      const original = base;
      if (proposal.approved) {
        let matches = false;
        try { matches = !demo && await api.approved?.(proposal.date,proposal.groups); }
        catch { throw Error('Não foi possível verificar a seleção aprovada neste navegador.'); }
        if (!matches) throw Error('O ficheiro não coincide com as oito listas aprovadas. Mantive a seleção atual.');
        if (original !== base || !available()) return;
      }
      if (same(proposal.groups,base.groups)) {
        return say(proposal.approved ? 'A seleção aprovada já está guardada nas oito ocasiões.' :
          'As oito listas já coincidem. Nada a guardar.','ok');
      }
      const dialog = node('dialog'), title = node('h2','Rever as 8 ocasiões');
      dialog.id = 'oe-import-review';
      title.id = 'oe-import-title';
      dialog.setAttribute('aria-labelledby',title.id);
      const body = node('div',undefined,'oe-review-content');
      body.tabIndex = 0;
      body.append(title,node('p',(demo ? 'Ensaio fictício' : proposal.date.split('-').reverse().join('/')) +
        ' · ' + proposal.count + (proposal.count === 1 ? ' sugestão' : ' sugestões') +
        ' · ' + proposal.unique + (proposal.unique === 1 ? ' produto' : ' produtos')));
      if (proposal.approved) body.append(node('p','Seleção aprovada · referências e ordem confirmadas.'));
      const display = (field,caption,codes) => {
        const area = node('div',undefined,'oe-static');
        area.append(node('strong',caption));
        if (codes.length) {
          const ol = node('ol');
          for (const code of codes) {
            const name = products.get(code)?.name || 'Ficha indisponível';
            ol.append(node('li',name + ' · ' + code + (api.reason(code) ? ' · Oculta' : '')));
          }
          area.append(ol);
        } else area.append(node('p','Sem sugestões. O Catálogo apresenta «Pedir orçamento».'));
        field.append(area);
      };
      for (const [i,c] of api.cards.entries()) {
        const field = node('fieldset'), before = original.groups[c.id], after = proposal.groups[c.id];
        field.append(node('legend',proposal.labels[i]));
        const changed = !same(before,after);
        if (changed && before.length) display(field,'Lista atual a substituir',before);
        display(field,changed ? 'Proposta' : 'Sem alterações',after);
        body.append(field);
      }
      const foot = node('div',undefined,'oe-review-footer'), msg = node('p');
      const cancel = node('button','Cancelar'), apply = node('button','Preparar rascunho');
      cancel.type = apply.type = 'button';
      cancel.id = 'oe-import-cancel';
      apply.id = 'oe-import-apply';
      msg.setAttribute('role','status');
      msg.textContent = 'Este passo só altera o rascunho. As fichas e as categorias mantêm-se.';
      foot.append(msg,cancel,apply);
      dialog.append(body,foot);
      cancel.onclick = () => dialog.close();
      dialog.onclose = () => dialog.remove();
      apply.onclick = async () => {
        if (apply.disabled || !dialog.open) return;
        apply.disabled = true;
        msg.textContent = 'A confirmar a versão guardada…';
        try {
          const latest = api.review ? await api.review() : api.load();
          if (!dialog.open || api.active?.() === false) return;
          if (!available() || base !== original || !same(latest,original) || !same(api.load(),original)) {
            msg.textContent = 'A seleção mudou. Cancela e volta a abrir «Ofertas e ocasiões» para atualizar.';
            return;
          }
          // O ficheiro nunca fornece a versão da Cloud nem a lista de gesso.
          const checked = readProposal(text,api,original);
          draft = {...clone(original),groups:checked.groups};
          imported = clone(draft);
          dialog.close();
          draw();
          edit(checked.approved ? 'Seleção aprovada em rascunho.' : 'Rascunho preparado para as oito ocasiões.');
          undo.focus({preventScroll:true});
        } catch {
          if (dialog.open) msg.textContent = 'Não foi possível confirmar a seleção. Cancela e tenta de novo. O rascunho mantém-se.';
        }
      };
      document.body.append(dialog);
      dialog.showModal();
    }
    if (demo || api.live === true) {
      E('catalogGiftFields').querySelector('.oe-fields').before(bar);
      if (demo) {
        start.onclick = async () => {
          try { await inspectProposal(JSON.stringify(api.sampleProposal())); }
          catch (error) { say(error.message,'error'); }
        };
      } else {
        const file = node('input');
        file.id = 'oe-import-file';
        file.type = 'file';
        file.accept = '.json,application/json';
        file.hidden = true;
        bar.append(file);
        start.onclick = () => { if (available()) file.click(); };
        file.onchange = async () => {
          const source = file.files?.[0], original = base;
          file.value = '';
          if (!source || !available()) return;
          if (!source.size || source.size > 65536) return say('Escolhe um ficheiro JSON com conteúdo até 64 KB.','error');
          reading = start.disabled = true;
          let text;
          try { text = await source.text(); }
          catch { return say('Não foi possível abrir o ficheiro. Mantive a seleção atual.','error'); }
          finally { reading = false; showImport(); }
          if (base !== original || !available()) return say('A seleção mudou. Volta a verificar o rascunho.','error');
          try { await inspectProposal(text); }
          catch (error) { say(error.message,'error'); }
        };
      }
    }

    function edit(message) {
      showImport();
      if (conflict) return markConflict();
      const changed = !same(draft, base) || !!api.pending?.();
      saveButton.disabled = !changed;
      say([message, changed ? 'Alterações por guardar.' : 'Sem alterações por guardar.'].filter(Boolean).join(' '));
    }

    function rowFor(code, position) {
      const product = products.get(code);
      const reason = product ? api.reason(code) : 'Ficha indisponível.';
      const row = node('li', undefined, 'oe-row');
      row.dataset.code = code;
      const body = node('div', undefined, 'oe-product');
      if (product?.photo) {
        const image = node('img');
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        image.src = product.photo;
        image.alt = '';
        body.append(image);
      }
      const info = node('div');
      const name = product?.name || 'Produto indisponível';
      info.append(node('strong', (position ? position + '. ' : '') + name));
      info.append(node('small', plasterMode ? code + ' · ' + product.material : code));
      if (reason) info.append(node('small', reason, 'oe-reason'));
      body.append(info);
      const controls = node('div', undefined, 'oe-controls');
      row.append(body, controls);
      return { row, controls, info, name, reason };
    }

    function filtered(input) {
      const terms = input.value.split(/\s+/).map(searchKey).filter(Boolean);
      return api.products.filter(p => {
        const text = searchKey(p.name + ' ' + p.code);
        return terms.every(term => text.includes(term));
      });
    }

    function fill(host, rows, emptyText = 'Sem resultados. Experimenta outro nome ou referência.') {
      host.replaceChildren(...(rows.length ? rows : [node('li', emptyText, 'oe-empty')]));
    }

    function drawResults() {
      const available = p => !api.reason(p.code) && !selected().includes(p.code);
      const matches = filtered(search).sort((a, b) => Number(available(b)) - Number(available(a)));
      const rows = matches.map(({ code }) => {
        const { row, controls, name, reason } = rowFor(code);
        const added = selected().includes(code);
        const label = added ? 'Adicionado' : 'Adicionar';
        button(controls, 'add', label, label + ' ' + name, () => {
          const codes = selected();
          if (api.reason(code) || codes.includes(code)) return;
          codes.push(code);
          edit('Adicionaste «' + name + '».');
          draw();
          const next = results.children[rows.indexOf(row)]?.querySelector('button:enabled');
          (next || results.querySelector('button:enabled') || search).focus({ preventScroll: true });
        }, added || !!reason);
        return row;
      });
      const count = rows.length === 1 ? '1 ficha encontrada' : rows.length + ' fichas encontradas';
      E('oe-matches').textContent = count + ' · ' + matches.filter(available).length + ' por adicionar';
      fill(results, rows);
    }

    const jump = node('div', undefined, 'oe-order-jump');
    const summary = node('span'), arrange = node('button','Editar ordem');
    arrange.type = 'button';
    arrange.id = 'oe-arrange';
    arrange.setAttribute('aria-controls', 'catalogGiftRows');
    arrange.onclick = () => {
      const title = E('oe-order');
      title.tabIndex = -1;
      title.focus({ preventScroll:true });
      title.scrollIntoView({block:'start', behavior:'instant'});
    };
    jump.append(summary, arrange);
    E('catalogGiftFields').querySelector('.oe-panes').before(jump);
    function drawSelection(focusIndex, action) {
      const codes = selected();
      // A numeração segue a grelha. As referências restritas mantêm a sua posição
      // no registo, mesmo quando se trocam duas sugestões visíveis.
      const slots = [], excluded = [];
      codes.forEach((code,i) => (products.has(code) && !api.reason(code) ? slots : excluded).push(i));
      const visible = slots.length;
      const hidden = codes.length - visible;
      jump.hidden = !codes.length;
      summary.textContent = (visible === 1 ? '1 visível' : visible + ' visíveis') +
        (hidden ? ' · ' + hidden + ' de fora' : '');
      arrange.textContent = codes.length > 1 ? 'Editar ordem' : 'Ver seleção';
      E('oe-count').textContent = visible === 0 ? 'Sem sugestões visíveis nesta ocasião.'
        : visible === 1 ? '1 sugestão visível.' : visible + ' sugestões visíveis.';
      const rows = slots.concat(excluded).map((slot, j) => {
        const code = codes[slot], shown = j < visible;
        const { row, controls, name } = rowFor(code, shown ? j + 1 : 0);
        if (!shown) {
          row.classList.add('oe-blocked');
          if (j === visible) row.prepend(node('strong','Fora da grelha · ' + hidden,'oe-blocked-title'));
        }
        if (shown) for (const [delta, key, label, symbol] of [[-1, 'up', 'Subir', '↑'], [1, 'down', 'Descer', '↓']]) {
          const target = j + delta;
          button(controls, key, symbol, label + ' ' + name, () => {
            [codes[slot], codes[slots[target]]] = [codes[slots[target]], codes[slot]];
            edit('Alteraste a ordem.');
            drawSelection(target, key);
          }, target < 0 || target >= visible, 'oe-move');
        }
        button(controls, 'remove', 'Retirar', 'Retirar ' + name + ' desta ocasião', () => {
          codes.splice(slot, 1);
          edit('Retiraste «' + name + '» desta ocasião.');
          drawResults();
          drawSelection(Math.min(j, codes.length - 1), 'remove');
        }, false, 'oe-remove');
        return row;
      });
      fill(list, rows, 'Escolhe «Adicionar» junto dos produtos que queres sugerir.');
      if (focusIndex !== undefined) {
        const line = rows[focusIndex];
        (line?.querySelector('[data-action="' + action + '"]:enabled') ||
          line?.querySelector('button:enabled') || search).focus();
      }
    }

    function drawPlaster() {
      const sorted = filtered(plasterSearch).sort((a, b) => Number(canAssign(b)) - Number(canAssign(a)));
      const rows = sorted.map(product => {
        const { code } = product;
        const { row, controls, info, name } = rowFor(code);
        if (!canAssign(product)) {
          info.append(node('small', product.unavailable || 'Sem gesso confirmado. Categoria indisponível.', 'oe-reason'));
          return row;
        }
        const assigned = draft.plaster.includes(code);
        if (assigned) info.append(node('small', 'Peças em gesso', 'oe-assigned'));
        const label = assigned ? 'Retirar' : 'Atribuir';
        button(controls, assigned ? 'unassign' : 'assign', label, label + ' categoria em ' + name, () => {
          if (!canAssign(products.get(code))) return;
          const categories = new Set(draft.plaster);
          if (assigned) categories.delete(code);
          else categories.add(code);
          draft.plaster = [...categories];
          edit(assigned ? 'Categoria retirada.' : 'Categoria atribuída.');
          drawPlaster();
          plasterList.children[rows.indexOf(row)].querySelector('button').focus({ preventScroll: true });
        }, false, assigned ? 'oe-remove' : '');
        return row;
      });
      fill(plasterList, rows);
    }

    function draw() {
      showImport();
      products = new Map(api.products.map(p => [p.code, p]));
      api.selected?.(activeId());
      if (plasterMode) return drawPlaster();
      E('oe-occasion-field').hidden = card.value !== groupId;
      drawResults();
      drawSelection();
    }

    function setMode(plaster) {
      plaster = !!plaster && !plasterToggle.hidden;
      plasterMode = plaster;
      toggle.setAttribute('aria-pressed', String(!plaster));
      plasterToggle.setAttribute('aria-pressed', String(plaster));
      E('catalogGiftCard').hidden = plaster;
      E('oe-plaster').hidden = !plaster;
      draw();
    }

    function validate() {
      for (const { id } of api.cards) {
        const codes = draft.groups[id];
        if (new Set(codes).size !== codes.length) throw Error('Há uma sugestão repetida na mesma ocasião.');
        for (const code of codes) {
          if (!base.groups[id].includes(code) && (!products.has(code) || api.reason(code))) {
            throw Error('O produto ' + code + ' deixou de estar disponível para esta ocasião.');
          }
        }
      }
      const before = new Set(base.plaster), after = new Set(draft.plaster);
      if ([...new Set([...before, ...after])].some(code =>
        before.has(code) !== after.has(code) && !canAssign(products.get(code)))) {
        throw Error('A categoria exige uma ficha com gesso confirmado.');
      }
    }

    async function saveIdeas() {
      if (conflict) return markConflict();
      if ((same(base, draft) && !api.pending?.()) || panel.getAttribute('aria-busy') === 'true' || api.loading?.()) return;
      saveButton.disabled = true;
      const lock = E('oe-editor').querySelector('.oe-shell');
      lock.inert = true;
      say(api.live ? 'A guardar…' : 'A guardar no ensaio…');
      panel.setAttribute('aria-busy', 'true');
      try {
        validate();
        base = clone(await api.save(clone(draft)));
        draft = clone(base);
        draw();
        say(api.live ? 'Guardado e confirmado no Catálogo.' : api.cloud === true ? 'Guardado no ensaio e confirmado no Catálogo.' : 'Guardado no ensaio. Nada foi publicado.', 'ok');
      } catch (error) {
        if (error.conflict === true || ['CONFLICT', '40001', '23505'].includes(error.code)) return markConflict();
        try {
          if (!same(base, api.load())) return markConflict();
        } catch { /* A falha de ligação não substitui o rascunho. */ }
        saveButton.disabled = false;
        say(error.message + ' Mantém a página aberta para preservar o rascunho.', 'error');
      } finally {
        panel.setAttribute('aria-busy', 'false');
        lock.inert = false;
        showImport();
      }
    }


    card.onchange = occasion.onchange = () => {
      search.value = '';
      results.scrollTop = 0;
      draw();
    };
    search.oninput = () => { drawResults(); results.scrollTop = 0; };
    plasterSearch.oninput = drawPlaster;
    previewButton.onclick = async () => {
      try {
        validate();
        await api.preview(clone(draft), activeId());
      } catch (error) {
        say(error.message, 'error');
      }
    };
    saveButton.onclick = saveIdeas;
    // A revisão comum é comparada ao regressar ao editor e ao gravar.
    function applyLatest() {
      if (reviewing || panel.getAttribute('aria-busy') === 'true') return;
      const latest = clone(api.load());
      if (!same(latest, base)) {
        if (conflict || !same(draft, base)) markConflict();
        else {
          base = latest;
          draft = clone(latest);
          saveButton.disabled = true;
          say('Seleção atualizada.', 'ok');
        }
      }
      draw();
    }
    E('oe-editor').addEventListener('offer-refresh', () => {
      try { applyLatest(); }
      catch (error) { say(error.message, 'error'); }
    });
    say(api.live ? 'Confirma o rascunho antes de guardar.' : 'As alterações ficam apenas no ensaio.');
    draw();
    return { setMode, applyLatest, dirty: () => conflict || !same(draft,base) || !!api.pending?.() };
  }


  root.createOffersEditorV1 = initGiftIdeas;
})(window);
