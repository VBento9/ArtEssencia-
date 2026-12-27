/* ArtEssencia — apresentação compacta de Produtos. Não altera dados nem handlers de negócio. */
(function(){
'use strict';
function init(){
 const root=document.getElementById('products');
 if(!root||document.getElementById('aeProductsCompact'))return;
 const hero=root.querySelector('.products-hero'),form=root.querySelector('.products-form-card'),list=root.querySelector('.products-list-card');
 const filters=root.querySelectorAll('.products-filter-group-v1853');
 if(!hero||!form||!list||filters.length<2)return;
 const bar=document.createElement('div');bar.id='aeProductsCompact';bar.className='ae-products-compact-bar';
 const make=(label)=>{const el=document.createElement('button');el.type='button';el.textContent=label;return el};
 const showList=make('Lista de produtos'),showForm=make('Editor de produto'),filterButton=make('Filtros avançados');
 bar.setAttribute('role','group');bar.setAttribute('aria-label','Vista de Produtos');
 bar.append(showList,showForm);
 const searchActions=root.querySelector('.products-search-actions-v1101');
 if(searchActions)searchActions.prepend(filterButton);
 else bar.append(filterButton);
 filterButton.setAttribute('aria-controls','productsStateFiltersV1101');
 hero.before(bar);
 let active='list',advanced=false;
 function select(which){
   active=which;form.hidden=which!=='editor';list.hidden=which!=='list';
   showList.setAttribute('aria-pressed',String(which==='list'));
   showForm.setAttribute('aria-pressed',String(which==='editor'));
   bar.dataset.activeView=which;
 }
 function filtersApply(){
   // Nunca apaga valores de filtros já escolhidos.
   filters.forEach((group,i)=>{group.hidden=i>0&&!advanced});
   filterButton.setAttribute('aria-expanded',String(advanced));
   filterButton.textContent=advanced?'Recolher filtros':'Filtros avançados';
 }
 const jumpToBar=()=>bar.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 showList.addEventListener('click',()=>{select('list');jumpToBar()});
 showForm.addEventListener('click',()=>{select('editor');jumpToBar()});
 // Atalho junto aos controlos de gravação, sem alterar o formulário ou persistir dados.
 const editorActions=form.querySelector('.product-actions-v147');
 if(editorActions&&!editorActions.querySelector('.ae-products-return-list')){
  const returnButton=make('Ver lista sem guardar');
  returnButton.className='btn ghost ae-products-return-list';
  returnButton.title='Voltar à listagem. O editor permanece disponível, mas este botão não grava alterações.';
  returnButton.addEventListener('click',()=>{select('list');jumpToBar()});
  editorActions.append(returnButton);
 }
 filterButton.addEventListener('click',()=>{advanced=!advanced;filtersApply()});
 // Mostrar o filtro do alerta e os resultados sem perder o rascunho do editor.
 root.addEventListener('ae:product-alert-filter',()=>{
   select('list');advanced=true;filtersApply();
 });
 // Editar é uma ação original da listagem: mostrar o editor antes de executar o handler.
 root.addEventListener('click',e=>{
   const action=e.target.closest?.('[onclick]');
   if(!action)return;
   const source=action.getAttribute('onclick')||'';
   if(source.includes('editProduct('))select('editor');
   if(source.includes('cancelProductEditV145('))select('list');
 },true);
 // Se um filtro avançado estiver ativo, mantê-lo visível no carregamento.
 const secondary=[...filters].slice(1).flatMap(g=>[...g.querySelectorAll('select')]);
 advanced=secondary.some(el=>el.value&&el.value!=='all'&&el.value!=='active');
 filtersApply();
 const cancel=document.getElementById('productCancelEditBtnV145');
 const editing=cancel&&!cancel.classList.contains('hidden');
 select(editing?'editor':'list');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
