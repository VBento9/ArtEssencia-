/* Ligações explícitas a materiais de embalagem. Não altera fichas, preços nem saldos. */
((host) => {
  'use strict';
  const key = value => String(value ?? '').trim().normalize('NFC').toLocaleLowerCase('pt-PT');
  function candidates(box, boxes, products, recipes, materials) {
    const matches=[], review=[];
    if (!box.stock_ref || !materials.some(m=>m.name===box.stock_ref)) return {matches,review};
    const known=new Set(boxes.map(b=>b.stock_ref).filter(Boolean));
    const mapped=new Map(boxes.flatMap(b=>b.refs.map(ref=>[key(ref),b])));
    const counts=new Map();
    for (const p of products) counts.set(key(p?.code),(counts.get(key(p?.code))||0)+1);
    for (const p of products) {
      const ref=p?.code;
      if (typeof ref!=='string'||ref!==ref.trim()||ref.length>45||!ref||/[\u0000-\u001f\u007f]/.test(ref)
          ||p.archivedV1803||p.active===false||!Array.isArray(recipes?.[ref])) continue;
      const lines=recipes[ref].filter(r=>r?.item===box.stock_ref);
      if (!lines.length || mapped.get(key(ref))===box) continue;
      const otherBox=recipes[ref].some(r=>r?.item!==box.stock_ref && Number(r?.qty)>0 &&
        (known.has(r.item)||/\b(?:caixas?|box(?:es)?)\b/i.test(r.item)));
      const reason=counts.get(key(ref))!==1?'Referência repetida'
        :mapped.has(key(ref))?'Já tem outra caixa'
        :lines.length!==1||Number(lines[0].qty)!==1?'A quantidade da caixa não é uma unidade'
        :otherBox?'A ficha tem mais de uma caixa':'';
      const item={ref,name:String(p.name||ref)};
      if (reason) review.push({...item,reason}); else matches.push(item);
    }
    return {matches,review};
  }
  // Uma referência pode deixar a caixa ou ter um peso próprio, inclusive ao recarregar do servidor.
  function readWeights(box) {
    const weights=box.weights;
    if (weights===undefined) return {};
    if (!weights||typeof weights!=='object'||Array.isArray(weights)) throw Error('Pesos individuais inválidos.');
    const entries=Object.entries(weights);
    if(entries.some(([ref,g])=>!box.refs.includes(ref)||!Number.isInteger(g)||g<1||g>100000))
      throw Error('Confirma as referências e os pesos da caixa.');
    return Object.fromEntries(box.refs.filter(r=>Object.hasOwn(weights,r)).map(r=>[r,String(weights[r])]));
  }
  function weightsForSave(box) {
    return Object.fromEntries(box.refs.filter(r=>Object.hasOwn(box.weights||{},r)&&String(box.weights[r]).trim()!=='')
      .map(r=>{
        const weight=String(box.weights[r]).trim();
        if (!/^\d{1,6}$/.test(weight)||Number(weight)<1||Number(weight)>100000)
          throw Error('Confirma o peso de '+r+' entre 1 e 100 000 g.');
        return [r,Number(weight)];
      }));
  }
  function minWeight(box) {
    if (!box.refs.length) return Number(box.g);
    return Math.min(...box.refs.map(r=>Number(Object.hasOwn(box.weights||{},r)&&box.weights[r]||box.g)));
  }
  function affected(before,after) {
    const signature=(config,o)=>JSON.stringify([o,config.bag_boxes.filter(b=>o.bag.boxes.includes(b.id))]);
    return after.options.filter(o=>{
      if(!o.active||!o.bag)return false;
      const old=before.options.find(v=>v.id===o.id);
      return !old?.active||!old.bag||signature(before,old)!==signature(after,o);
    });
  }
  function stockNote(material,reserved) {
    if(!material || !Number.isFinite(material.qty)||!Number.isFinite(reserved)||reserved<0)
      return {text:'Quantidades por confirmar.',warning:true};
    const free=material.qty-reserved;
    const min=Number(material.min)||0;
    const warning=free<=min;
    return {text:'Livres '+free+' un. · Comprometidas '+reserved+' un.'+(min>0?' · Mínimo '+min:'')+
      (free<=0?' · Sem stock livre':warning?' · Repor stock':''),warning};
  }
  const api=Object.freeze({candidates,readWeights,weightsForSave,minWeight,affected,stockNote});
  if (typeof module!=='undefined'&&module.exports) module.exports=api;
  else host.catalogPackagingProfilesV2=api;
})(globalThis);
