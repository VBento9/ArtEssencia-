(function(root){
 'use strict';
 // A ordem e os identificadores são os dos filtros existentes no Catálogo.
 const fields=[
  ['title','Explorar produtos','Título da linha'],
  ['all','Todos','Botão para todos os produtos'],
  ['velas-decorativas','Velas decorativas'],
  ['velas-recipiente','Velas em recipiente'],
  ['arranjos-florais','Flores em cera'],
  ['wax-melts','Ceras perfumadas'],
  ['resina-organica','Peças em resina'],
  ['acessorios','Acessórios'],
  ['conjuntos','Conjuntos']
 ];
 const defaults=Object.fromEntries(fields.map(([id,text])=>[id,text]));
 const same=(a,b)=>fields.every(([id])=>a[id]===b[id]);
 const invalid=(id,message)=>{throw Object.assign(Error(message),{id})};
 function labelsOf(values){
  if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(id=>!Object.hasOwn(defaults,id)))
   throw Error('Estrutura desconhecida.');
  const labels={},names=new Set();
  for(const [id,initial] of fields){
   const raw=Object.hasOwn(values,id)?values[id]:initial;
   if(typeof raw!=='string'||/[<>\p{Cc}]/u.test(raw))invalid(id,'Retira os sinais < e > e os caracteres de controlo.');
   const text=raw.normalize('NFC').trim().replace(/\s+/gu,' ');
   if(!text||[...text].length>40)invalid(id,'Cada nome precisa de 1 a 40 caracteres.');
   const key=text.toLocaleLowerCase('pt-PT').replace(/ /g,'');
   if(names.has(key))invalid(id,'Escolhe um nome diferente. Este já está em uso.');
   names.add(key);
   if(text!==initial)labels[id]=text;
  }
  return labels;
 }
 function snapshot(data){
  if(typeof data?.revision!=='string'||!data.revision)throw Error('Revisão em falta.');
  return {labels:labelsOf(data.labels),revision:data.revision};
 }
 function node(tag,text,className){
  const element=document.createElement(tag);
  if(text)element.textContent=text;
  if(className)element.className=className;
  return element;
 }
 function button(text,action,primary=false){
  const control=node('button',text,primary?'btn primary':'btn');
  control.type='button';
  control.addEventListener('click',action);
  return control;
 }
 root.mountCatalogTypeLabelsV1=function mount(host,adapter){
  if(!host||typeof adapter?.load!=='function'||typeof adapter?.save!=='function')throw Error('Editor de nomes indisponível.');
  let base=null,pending=null,busy=false,conflict=false;
  const inputs={},heading=node('div',null,'ctl-head'),intro=node('div');
  intro.append(node('h3','Explorar produtos'),node('p','Edita os nomes públicos dos filtros. As categorias técnicas e a ordem dos produtos mantêm-se.'));
  const toggle=button('Editar nomes',()=>panel.hidden?open():show(false));
  const panel=node('div'),form=node('div',null,'ctl-fields'),actions=node('div',null,'ctl-actions'),status=node('p',null,'ctl-status');
  panel.id='catalogTypeLabelsPanelV1';
  status.id='catalogTypeLabelsStatusV1';
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  toggle.setAttribute('aria-controls',panel.id);
  heading.append(intro,toggle);
  for(const [id,initial,label] of fields){
   const field=node('label',label||initial),input=node('input');
   input.type='text';input.dataset.labelId=id;input.autocomplete='off';
   input.setAttribute('aria-describedby',status.id);
   input.addEventListener('input',()=>{if(!busy&&!conflict&&!pending)update()});
   inputs[id]=input;field.append(input);form.append(field);
  }
  const reset=button('Repor nomes de origem',()=>{fill({});update()});
  const refresh=button('Recarregar',()=>reload());
  const save=button('Guardar nomes',submit,true);
  actions.append(save,reset,refresh);
  panel.append(form,status,actions);
  host.classList.add('catalog-type-labels');
  host.replaceChildren(heading,panel);
  function show(visible){
   panel.hidden=!visible;
   toggle.textContent=visible?'Fechar':'Editar nomes';
   toggle.setAttribute('aria-expanded',String(visible));
  }
  function fill(labels){for(const [id,initial] of fields)inputs[id].value=labels[id]??initial}
  function dirty(){return !!base&&fields.some(([id,initial])=>inputs[id].value!==(base.labels[id]??initial))}
  function update(message){
   const locked=busy||!base||conflict||!!pending;
   toggle.disabled=busy;
   form.hidden=!base;
   for(const input of Object.values(inputs)){
    input.disabled=locked;input.removeAttribute('aria-invalid');
   }
   refresh.disabled=busy;refresh.hidden=!!pending;
   reset.hidden=save.hidden=!base;
   reset.disabled=locked||fields.every(([id,initial])=>inputs[id].value===initial);
   save.disabled=busy||conflict||!dirty();
   save.textContent=pending?'Verificar gravação':'Guardar nomes';
   status.textContent=message||(dirty()?'Alterações por guardar.':'Cada nome pode ter até 40 caracteres.');
  }
  function accept(next,message){
   base=next;pending=null;conflict=false;busy=false;
   fill(base.labels);update(message);
  }
  function changed(){
   pending=null;conflict=true;busy=false;
   update('Os nomes mudaram noutro dispositivo. Recarrega a versão guardada antes de voltar a editar.');
  }
  async function reload(){
   if(busy||pending||dirty()&&!root.confirm('Descartar as alterações locais e carregar os nomes guardados?'))return;
   busy=true;update('A carregar os nomes…');
   try{accept(snapshot(await adapter.load()))}
   catch{busy=false;conflict=true;update('Não foi possível carregar os nomes. Confirma a sessão e a ligação e volta a carregar.')}
  }
  async function open(){show(true);if(!base)await reload()}
  // Uma confirmação incerta só pode originar uma leitura. Não repetir a escrita.
  async function check(){
   const latest=snapshot(await adapter.load());
   if(latest.revision!==base.revision&&same(latest.labels,pending.labels)&&
      (!pending.revision||pending.revision===latest.revision))accept(latest,'Nomes guardados.');
   else if(latest.revision===base.revision&&same(latest.labels,base.labels)&&!pending.revision){
    busy=false;pending=null;update('Os nomes guardados continuam iguais. Revê o rascunho e tenta novamente.');
   }else changed();
  }
  async function submit(){
   if(busy||conflict||!dirty())return;
   if(!pending){
    let labels;
    try{labels=labelsOf(Object.fromEntries(fields.map(([id])=>[id,inputs[id].value])))}
    catch(e){
     update(e.message);
     const field=inputs[e.id];field.setAttribute('aria-invalid','true');field.focus();return;
    }
    fill(labels);
    if(!dirty())return update('Os nomes já estão guardados.');
    busy=true;pending={labels};update('A guardar os nomes…');
    try{
     const saved=snapshot(await adapter.save({p_labels:{...labels},p_revision:base.revision}));
     if(saved.revision===base.revision||!same(labels,saved.labels))return changed();
     pending.revision=saved.revision;
    }catch(e){
     if(e?.code==='40001')return changed();
     if(e?.code==='22023'){
      busy=false;pending=null;return update('Revê os nomes. Não foi possível guardá-los.');
     }
    }
   }
   busy=true;update('A confirmar os nomes…');
   try{await check()}catch{
    busy=false;update('Gravação por confirmar. Verifica a ligação e escolhe «Verificar gravação».');
   }
  }
  show(false);update();
  return {open,dirty,saving:()=>busy&&!!pending};
 };
})(window);
