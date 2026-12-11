'use strict';
// Candidate dialog. No writes, no RPC, no mutation of the order or stock.
// Caller must revalidate the returned choices against the locked transaction.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./production-packaging-alternatives-v1.js'));else root.ArtEssenciaProductionPackagingReviewV1=factory(root.ArtEssenciaProductionPackagingV1);})(typeof globalThis!=='undefined'?globalThis:this,function(planner){
 function createReview(snapshot){
  const source=JSON.parse(JSON.stringify(snapshot));
  const choices=Object.create(null);
  function review(){return planner.reviewBatch({...source,choices});}
  return {
   review,
   choose(id,actual){
    const row=review().rows.find(x=>x.id===id);
    if(!row||!row.options.some(x=>x.name===actual))return false;
    choices[id]=actual;return true;
   },
   clear(id){delete choices[id];},
   confirm(confirmed){
    const r=review();
    if(confirmed!==true||!r.ready)return null;
    return {choices:r.audit.map(x=>({orderId:x.orderId,original:x.original,actual:x.actual,qty:x.qty,confirmed:true})),preview:r};
   }
  };
 }
 function request(snapshot,doc=document){
  if(doc.getElementById('productionPackagingReviewV1'))return Promise.resolve(null);
  const state=createReview(snapshot);
  return new Promise(resolve=>{
   const dialog=doc.createElement('dialog');dialog.id='productionPackagingReviewV1';dialog.setAttribute('aria-labelledby','productionPackagingReviewTitleV1');dialog.style.cssText='width:min(600px,calc(100vw - 28px));max-height:90dvh;overflow:auto;box-sizing:border-box;padding:20px;border-radius:14px';
   const form=doc.createElement('form'),title=doc.createElement('h2');title.id='productionPackagingReviewTitleV1';title.textContent='Confirmar embalagens utilizadas';
   const note=doc.createElement('p');note.textContent='Seleciona apenas embalagens efetivamente utilizadas. O preço acordado com o cliente não muda. A capacidade indicada não substitui a verificação do tamanho físico.';
   const host=doc.createElement('div'),alert=doc.createElement('p');alert.setAttribute('role','alert');
   const label=doc.createElement('label'),check=doc.createElement('input');check.type='checkbox';label.append(check,doc.createTextNode(' Confirmo as embalagens e quantidades realmente utilizadas.'));
   const actions=doc.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:12px';
   const cancel=doc.createElement('button');cancel.type='button';cancel.className='btn';cancel.textContent='Cancelar';cancel.onclick=()=>dialog.close();
   const submit=doc.createElement('button');submit.type='submit';submit.className='btn primary';submit.textContent='Confirmar seleção';actions.append(cancel,submit);
   const eur=n=>Number(n).toLocaleString('pt-PT',{style:'currency',currency:'EUR'});let result=null;
   function render(){
    const r=state.review();host.replaceChildren();check.checked=false;check.disabled=!r.ready;submit.disabled=true;
    for(const row of r.rows){
     const card=doc.createElement('div');card.className='card';card.style.cssText='margin:10px 0;padding:12px';
     const heading=doc.createElement('strong');heading.textContent=row.id+' · '+row.qty+' un.';const line=doc.createElement('p');line.textContent='Prevista: '+row.original;card.append(heading,line);
     if(row.chosen){
      const chosen=doc.createElement('p');chosen.textContent='Selecionada: '+row.actual+' · '+eur(row.totalCost||0)+(row.status==='insufficient'?' · stock insuficiente':'');card.append(chosen);
      const reset=doc.createElement('button');reset.type='button';reset.className='btn';reset.textContent='Alterar escolha';reset.onclick=()=>{state.clear(row.id);render()};card.append(reset);
     }else if(row.status==='original'){
      const ok=doc.createElement('p');ok.textContent='Embalagem original disponível';card.append(ok);
     }else if(row.options.length){
      const select=doc.createElement('select');select.setAttribute('aria-label','Alternativa para '+row.id);
      const initial=doc.createElement('option');initial.value='';initial.textContent='Escolher embalagem alternativa…';select.append(initial);
      for(const opt of row.options){const o=doc.createElement('option');o.value=opt.name;o.textContent=opt.name+' · '+opt.available+' un. disponíveis · capacidade '+opt.capacity+' · '+eur(opt.totalCost);select.append(o)}
      select.onchange=()=>{if(select.value&&state.choose(row.id,select.value))render();else select.value=''};card.append(select);
     }else{const warning=doc.createElement('p');warning.textContent='Sem alternativa segura. Revê o stock ou a embalagem.';card.append(warning);}
     host.append(card);
    }
    alert.textContent=r.issues.concat(r.shortages?.map(x=>x.name+': necessita '+x.needed+', disponível '+x.available)||[]).join(' · ');
    check.onchange=()=>{submit.disabled=!check.checked||!state.review().ready};
   }
   form.onsubmit=e=>{e.preventDefault();const verified=state.confirm(check.checked);if(!verified)return;result=verified;dialog.close()};
   dialog.addEventListener('close',()=>{dialog.remove();resolve(result)},{once:true});
   form.append(title,note,host,alert,label,actions);dialog.append(form);doc.body.append(dialog);render();dialog.showModal();
  });
 }
 return Object.freeze({createReview,request});
});
