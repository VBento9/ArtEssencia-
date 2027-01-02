/* Caixa: formulário, rascunhos e revisão. O lançamento continua a passar por addCash. */
(function(){'use strict';
function init(){
 const root=document.getElementById('cash'),body=document.getElementById('cashBody'),form=root?.querySelector('.cash-form-card'),list=root?.querySelector('.cash-list-card');
 if(!body||!form||!list||document.getElementById('aeCashToolbar'))return;
 root.classList.add('ae-cash-compact');
 const caption=document.createElement('p');caption.className='ae-cash-summary-note';caption.textContent='Resumo global de Caixa. Os filtros abaixo aplicam-se à lista de movimentos.';document.getElementById('cashKpis')?.before(caption);
 const button=text=>{const b=document.createElement('button');b.type='button';b.className='btn';b.textContent=text;return b};
 const bar=document.createElement('div');bar.id='aeCashToolbar';bar.className='ae-cash-toolbar';
 const history=button('Ver movimentos'),editor=button('Abrir formulário');bar.append(history,editor);form.before(bar);
 let page=0,size=10,preservePage=false,lastAction='',dirty=false;
 const field=id=>document.getElementById(id);
 const value=field('cashValue'),submit=field('cashSaveBtn'),cashTitle=form.querySelector('.section-title');
 const warning=document.createElement('small');warning.id='cashValueError';warning.setAttribute('role','alert');value.after(warning);
 value.setAttribute('aria-describedby',warning.id);
 const issue=document.createElement('p');issue.id='cashSaveIssueV1';issue.tabIndex=-1;issue.setAttribute('role','alert');issue.className='ae-edit-error';issue.hidden=true;form.append(issue);
 window.showCashSaveIssueV1=message=>{
  dirty=true;issue.textContent=message;issue.hidden=false;
  issue.focus({preventScroll:true});issue.scrollIntoView?.({block:'center'});
 };
 function clearError(){value.removeAttribute('aria-invalid');warning.textContent='';issue.textContent='';issue.hidden=true}
 function resetForm(){dirty=false;clearError();cashTitle.textContent='Novo movimento'}
 function canDiscard(){return !dirty||confirm('Descartar as alterações por guardar neste movimento de Caixa?')}
 function show(open){
  if(!open&&!form.hidden&&dirty&&!confirm('Há alterações por guardar. Ocultar o formulário e manter a edição nesta página?'))return false;
  form.hidden=!open;editor.setAttribute('aria-expanded',String(open));
  editor.textContent=open?'Ocultar formulário':'Abrir formulário';
  editor.title=!open&&dirty?'Continuar a edição por guardar':'';
  return true;
 }
 form.addEventListener('input',e=>{dirty=true;issue.hidden=true;issue.textContent='';if(e.target===value)clearError()});
 form.addEventListener('change',()=>{dirty=true});
 const drafts=new Map(),keys=['cashDate','cashType','cashDesc','cashMethod','cashValue'];
 const owner=()=>typeof cloudUser==='undefined'?null:cloudUser?.id||null;
 let session=0;
 // Um bloqueio cancela a autorização, mas conserva os campos nesta conta e neste separador.
 window.suspendCashEditorV1=()=>{
  session++;
  const dialog=field('cashReviewDialog');
  if(dialog?.open)dialog.close();
  dialog?.remove();
  if((dirty||editingCashId||dialog)&&owner()){
   drafts.set(owner(),{id:editingCashId,base:editCash.original,visible:!form.hidden,dirty,
    warning:issue.textContent,values:keys.map(id=>field(id).value)});
  }
  cancelCashEdit();resetForm();show(false);
 };
 window.resumeCashEditorV1=()=>{
  const draft=drafts.get(owner());
  if(!draft||!cashEditorReadyV1())return;
  drafts.delete(owner());show(draft.visible);
  editingCashId=draft.id;editCash.original=draft.base;
  if(draft.id){
   cashTitle.textContent='Corrigir movimento de Caixa';submit.textContent='Guardar correção';
   field('cashCancelBtn').classList.remove('hidden');
  }
  keys.forEach((id,i)=>{field(id).value=draft.values[i]});
  dirty=draft.dirty;
  issue.textContent=draft.warning;issue.hidden=!draft.warning;
 };
 window.addEventListener('beforeunload',event=>{if(dirty||[...drafts.values()].some(d=>d.dirty)){event.preventDefault();event.returnValue=''}});

 // Só a camada visual pede confirmação. A gravação continua no fluxo addCash.
 function review(){
  if(!cashEditorReadyV1()||document.getElementById('cashReviewDialog'))return;
  const fields=manualCashFieldsV1(),amount=fields.value,account=owner(),revision=session;
  if(!Number.isFinite(amount)||amount<=0||!value.validity.valid){
   warning.textContent='Indica um valor positivo com até duas casas decimais.';
   value.setAttribute('aria-invalid','true');value.focus();return;
  }
  clearError();
  const id=editingCashId,old=id?db.cash.find(c=>c.id===id):null;
  const oldSnapshot=JSON.stringify(old);
  if(id&&(!old||oldSnapshot!==editCash.original)){
   window.showCashSaveIssueV1('O movimento mudou. Confere a lista de movimentos e reabre a edição antes de corrigir.');return;
  }
  if(!fields.date||!fields.method||!fields.type){
   window.showCashSaveIssueV1('Confirma a data, o tipo e o meio do movimento.');return;
  }
  const previous=old?manualCashCentsV1(old):0;
  if(previous==null||old&&!['Entrada','Saída','Despesa'].includes(old.type)){
   window.showCashSaveIssueV1('Confirma o valor e o tipo do movimento original.');return;
  }
  const signed=(type,cents)=>type==='Entrada'?cents:-cents;
  const type=fields.type,change=signed(type,Math.round(amount*100))-(old?signed(old.type,previous):0);
  if(!Number.isSafeInteger(change)){
   window.showCashSaveIssueV1('O valor da correção excede o limite permitido.');return;
  }
  const describe=(type,n)=>type+' · '+euro(n);
  const dialog=document.createElement('dialog');dialog.id='cashReviewDialog';dialog.className='ae-edit-dialog ae-edit-sheet';
  dialog.setAttribute('aria-labelledby','cashReviewTitle');
  const heading=document.createElement('h2');heading.id='cashReviewTitle';heading.textContent=id?'Corrigir movimento de Caixa':'Registar movimento de Caixa';
  const content=document.createElement('div');content.className='ae-edit-scroll';dialog.append(content);content.append(heading);
  const line=text=>{const el=document.createElement('p');el.textContent=text;content.append(el)};
  line([fields.desc,fields.method].filter(Boolean).join(' · '));
  line('Data · '+fields.date.split('-').reverse().join('/'));
  if(old)line('Antes · '+describe(old.type,previous/100));
  line((old?'Depois · ':'')+describe(type,amount));
  line(change?(change>0?'O saldo aumenta em ':'O saldo diminui em ')+euro(Math.abs(change)/100)+'.':'O saldo mantém-se.');
  const actions=document.createElement('div');actions.className='ae-edit-actions';
  const cancel=button('Cancelar'),saveButton=button(id?'Guardar correção':'Registar movimento');
  saveButton.classList.add('primary');saveButton.id='cashReviewSave';
  cancel.autofocus=true;actions.append(cancel,saveButton);dialog.append(actions);
  cancel.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  saveButton.onclick=()=>{
   if(saveButton.disabled||!dialog.open||!dialog.isConnected)return;
   saveButton.disabled=true;dialog.close();
   if(session!==revision||owner()!==account||!cashEditorReadyV1())return;
   if(editingCashId!==id||JSON.stringify(manualCashFieldsV1())!==JSON.stringify(fields)||(id&&JSON.stringify(db.cash.find(c=>c.id===id))!==oldSnapshot)){
    window.showCashSaveIssueV1('O movimento mudou. Confere os valores antes de voltar a confirmar.');return;
   }
   if(addCash())resetForm();
  };
  document.body.append(dialog);dialog.showModal();window.aeFitEditorV1?.(dialog);
 }
 submit.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();review()},true);

 // Mostrar apenas a classificação já conhecida. A Caixa não dispara novas consultas à campanha.
 const reductions=field('cashReductions');
 function renderReductions(){
  if(!reductions?.isConnected||typeof reportDiscounts!=='function')return;
  const x=reportDiscounts(db.orders.filter(o=>o.status==='Entregue'&&!o.voidedAt));
  reductions.hidden=!x.total;reductions.replaceChildren();if(!x.total)return;
  const name=document.createElement('strong');name.textContent='Vouchers e descontos nas encomendas entregues';
  const amounts=document.createElement('p');
  amounts.textContent=[['Vouchers utilizados',x.used],['Outros descontos',x.other],...(x.reserved?[['Vouchers reservados',x.reserved]]:[]),...(x.unknown?[['Por classificar',x.unknown]]:[])].map(([label,n])=>label+' '+euro(n)).join(' · ');
  const hint=document.createElement('small');
  hint.textContent='Já deduzidos ao preço. Sem movimento de Caixa.'+(x.unknown?' Consulta os códigos em Relatórios.':'');
  reductions.append(name,amounts,hint);
 }
 if(!document.documentElement.classList.contains('business-account')){
  new MutationObserver(renderReductions).observe(field('cashKpis'),{childList:true});
  renderReductions();
 }
 function back(){if(!show(false))return;list.scrollIntoView({block:'start'});[...body.querySelectorAll('button[onclick]')].find(b=>b.getAttribute('onclick')===lastAction&&!b.closest('tr').hidden)?.focus({preventScroll:true})}
 history.addEventListener('click',back);editor.addEventListener('click',()=>{show(form.hidden);if(!form.hidden)document.getElementById('cashDesc')?.focus()});
 if(document.documentElement.classList.contains('business-account')){
   const month=root.querySelector('#accountCashMonth');
   month.closest('label').hidden=false;
   const expense=button('Registar despesa');
   expense.classList.add('primary');
   bar.prepend(expense);
   expense.addEventListener('click',()=>{
     const editing=!document.getElementById('cashCancelBtn').classList.contains('hidden');
     if(!canDiscard())return;
     if(editing||dirty)cancelCashEdit();
     resetForm();
     document.getElementById('cashType').value='Despesa';
     show(true);
     document.getElementById('cashDesc').focus();
   });
   month.addEventListener('change',()=>{page=0;preservePage=false});
 }
 const returnButton=button('Voltar aos movimentos');returnButton.addEventListener('click',back);form.querySelector('.cash-form-head').append(returnButton);

 const pages=[];
 function pager(){const el=document.createElement('div');el.className='ae-cash-pages';const prev=button('Anterior'),next=button('Seguinte'),label=document.createElement('span');label.setAttribute('aria-live','polite');prev.addEventListener('click',()=>{page--;apply();list.scrollIntoView({block:'start'})});next.addEventListener('click',()=>{page++;apply();list.scrollIntoView({block:'start'})});el.append(prev,label,next);pages.push({prev,next,label});return el}
 const anchor=list.querySelector('.tablewrap'),top=pager();anchor.before(top);anchor.after(pager());
 const label=document.createElement('label');label.append(document.createTextNode('Movimentos por página '));const select=document.createElement('select');select.setAttribute('aria-label','Movimentos por página');[10,20,50].forEach(n=>{const o=document.createElement('option');o.value=String(n);o.textContent=String(n);select.append(o)});label.append(select);top.append(label);select.addEventListener('change',()=>{size=Number(select.value);page=0;apply()});
 const headers=[...list.querySelectorAll('thead th')].map(th=>th.textContent.trim());
 function apply(){const rows=[...body.rows].filter(row=>!row.querySelector('td[colspan]')),count=Math.max(1,Math.ceil(rows.length/size));page=Math.max(0,Math.min(page,count-1));rows.forEach((row,i)=>{row.hidden=i<page*size||i>=(page+1)*size;[...row.cells].forEach((cell,j)=>{cell.dataset.cashLabel=headers[j]||''})});pages.forEach(p=>{p.prev.disabled=page===0;p.next.disabled=page>=count-1;p.label.textContent=`${rows.length?page*size+1:0}–${Math.min((page+1)*size,rows.length)} de ${rows.length} movimentos`})}
 new MutationObserver(()=>{if(!preservePage)page=0;apply()}).observe(body,{childList:true});
 root.addEventListener('click',event=>{
  const b=event.target.closest?.('button'),action=b?.getAttribute('onclick')||'';
  if(!action.includes('editCash(')&&b?.id!=='cashCancelBtn')return;
  if(!canDiscard()){event.preventDefault();event.stopImmediatePropagation();return}
  resetForm();
  if(action.includes('editCash(')){
   preservePage=true;lastAction=action;show(true);cashTitle.textContent='Corrigir movimento de Caixa';
   requestAnimationFrame(()=>field('cashDesc').focus());
  }else{show(false);queueMicrotask(back)}
 },true);
 ['cashSearch','cashMethodFilter','cashTypeFilter'].forEach(id=>document.getElementById(id)?.addEventListener(id==='cashSearch'?'input':'change',()=>{page=0;preservePage=false}));
 show(!document.getElementById('cashCancelBtn')?.classList.contains('hidden'));apply();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
