/* ArtEssencia Production UI: progressive display only; no production logic changes. */
(function(){'use strict';
function init(){
 const root=document.getElementById('production'),stack=root?.querySelector('.production-stack-v1729');
 if(!stack||document.getElementById('aeProductionTabs'))return;
 const sections=[...stack.querySelectorAll(':scope > .production-section-v1729')];
 const ids=['productionOrders','productionProducts','productionRecipe','productionStockCheck','productionPackaging','productionHistory'];
 if(sections.length!==ids.length||sections.some((s,i)=>!s.querySelector('#'+ids[i])))return;
 const date=root.querySelector('#prodDate'),dates=root.querySelector('#aeProductionDates');
 const context=root.querySelector('#orderProductionContextV1915');
 const review=root.querySelector('#aeReviewProduction'),complete=root.querySelector('.production-complete-action');
 review?.addEventListener('click',()=>{
  show(0);buttons[0].focus({preventScroll:true});tabbar.scrollIntoView({block:'center'});
 });
 if(date&&dates){
  // Navegar apenas entre dias. A seleção de uma encomenda continua a ter
  // prioridade e a confirmação usa exclusivamente o circuito original.
  const valid=day=>{
   if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
   const at=new Date(day+'T12:00:00Z');
   return Number.isFinite(at.getTime())&&at.toISOString().slice(0,10)===day;
  };
  globalThis.renderProductionDatesUI=(orders,pending,selected,today)=>{
   if(!root.classList.contains('active'))return;
   const days=new Set();
   if((!context||context.hidden)&&valid(today)){
    for(const o of orders){
     const day=o?.delivery;
     if(!day||o.voidedAt||days.has(day)||!valid(day))continue;
     // Um registo incompleto noutro dia não deve impedir a consulta do dia atual.
     try{if(pending(o))days.add(day)}catch{continue}
    }
   }
   // Quando ainda é preciso iniciar, encaminhar para a lista. Nunca ativar a conclusão.
   if(review)review.hidden=!complete?.disabled||!days.has(selected);
   const sorted=[...days].sort();
   const other=sorted.find(day=>day>=today&&day!==selected);
   const targets=[sorted.find(day=>day<today&&day!==selected),other].filter(Boolean);
   dates.hidden=!targets.length;
   dates.replaceChildren();
   if(dates.hidden)return;
   const title=document.createElement('small');title.textContent='Por produzir · dados deste dispositivo';
   dates.append(title);
   for(const day of targets){
    const button=document.createElement('button');button.type='button';button.className='btn';
    button.setAttribute('aria-controls',date.id);
    button.textContent=(day<today?'Em atraso':day===today?'Hoje':'Próxima entrega')+' · '+day.split('-').reverse().join('/');
    if(day<today)button.classList.add('ae-production-late');
    button.addEventListener('click',()=>{
     if(date.disabled||(context&&!context.hidden))return;
     date.value=day;
     date.dispatchEvent(new Event('change',{bubbles:true}));
     date.focus({preventScroll:true});
    });
    dates.append(button);
   }
  };
 }
 const tabbar=document.createElement('nav');tabbar.id='aeProductionTabs';tabbar.className='ae-production-tabs';tabbar.setAttribute('aria-label','Vistas da produção');
 const labels=['Encomendas','Por produto','Materiais','Stock','Embalagens','Concluídas'];
 const buttons=labels.map((label,i)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-pressed','false');b.addEventListener('click',()=>show(i));tabbar.append(b);return b});
 stack.before(tabbar);
 function show(i){sections.forEach((s,j)=>{s.hidden=j!==i;buttons[j].setAttribute('aria-pressed',String(i===j))})}
 // O resumo operacional e os alertas acima desta navegação permanecem sempre visíveis.
 show(0);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();