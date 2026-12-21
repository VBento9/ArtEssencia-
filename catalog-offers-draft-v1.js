/* Grelha de revisão do Backoffice. Não abre encomendas nem faz gravações. */
(function(root){
 'use strict';
 const titles = {
   obrigado:'Para agradecer', aniversario:'Aniversário', casa:'Casa nova',
   casamento:'Lembrancinhas · Casamento', batizado:'Lembrancinhas · Batizado',
   comunhao:'Lembrancinhas · Comunhão e profissão de fé',
   'lembranca-aniversario':'Lembrancinhas · Aniversário',
   empresas:'Lembrancinhas · Empresas', gesso:'Peças em gesso'
 };
 const el = (tag, text) => {
   const node = document.createElement(tag);
   if (text) node.textContent = text;
   return node;
 };
 root.previewOfferDraftV1 = function({id,items,check}){
   if (!Object.hasOwn(titles,id) || !Array.isArray(items)) throw Error('A seleção ficou por confirmar.');
   if (document.getElementById('oe-draft')) return;
   check?.();
   const dialog = el('dialog'), title = el('h2',titles[id]);
   dialog.id = 'oe-draft';
   title.id = 'oe-draft-title';
   dialog.setAttribute('aria-labelledby',title.id);
   const top = el('div'), back = el('button','Voltar ao editor');
   back.type = 'button';
   back.id = 'oe-return';
   back.onclick = () => dialog.close();
   top.append(el('strong','Rascunho'),back);
   dialog.append(top,title);
   if (!items.length){
     dialog.append(el('p',id==='gesso'?'Sem peças visíveis. A categoria fica oculta.':
       'Sem sugestões visíveis. O Catálogo apresenta «Pedir orçamento».'));
   } else {
     const grid = el('ul');
     const more = el('button','Ver mais');
     more.type = 'button';
     for (const [i,item] of items.entries()){
       const tile = el('li');
       tile.dataset.code = item.code;
       if (item.photo && /^(https:\/\/|data:image\/webp;base64,|\/amostras\/)/.test(item.photo)){
         const img = el('img');
         img.referrerPolicy = 'no-referrer';
         img.alt = '';
         img.loading = 'lazy';
         img.src = item.photo;
         tile.append(img);
       }
       tile.append(el('strong',item.name),el('small',item.code),el('span',item.priceLabel || 'Preço a confirmar'));
       if (i>=4 && id!=='gesso') tile.hidden = true;
       grid.append(tile);
     }
     dialog.append(grid);
     if (items.length>4 && id!=='gesso'){
       more.onclick = () => {
         for (const tile of grid.children) tile.hidden = false;
         more.remove();
         grid.children[4].tabIndex = -1;
         grid.children[4].focus();
       };
       dialog.append(more);
     }
   }
   const verify = () => { try { check?.(); } catch { dialog.close(); } };
   dialog.addEventListener('close',()=>{
     document.removeEventListener('visibilitychange',verify);
     dialog.remove();
     document.getElementById('oe-preview')?.focus({preventScroll:true});
   },{once:true});
   document.addEventListener('visibilitychange',verify);
   document.body.append(dialog);
   dialog.showModal();
 };
})(window);
