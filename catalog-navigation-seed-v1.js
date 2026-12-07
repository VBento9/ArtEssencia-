/* Backoffice only: proposed initial taxonomy and legacy rules. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ArtEssenciaCatalogNavigationSeedV1=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const category=(id,label,sort_order,subs)=>({id,label,sort_order,enabled:true,subcategories:subs.map(([sid,name],i)=>({id:sid,label:name,sort_order:(i+1)*10,enabled:true}))});
const initialTaxonomy=()=>({version:1,categories:[
 category('velas','Velas',10,[['velas-decorativas','Decorativas'],['velas-recipiente','Em lata ou copo']]),
 category('aromas','Aromas e queimadores',20,[['aromas-wax-melts','Wax melts'],['aromas-queimadores','Queimadores'],['aromas-descoberta','Conjuntos de descoberta'],['aromas-difusores','Difusores']]),
 category('casa','Decoração e casa',30,[['casa-decoracao','Peças decorativas'],['casa-bases','Bases e suportes'],['casa-florais','Florais'],['casa-banho','Acessórios de casa de banho'],['casa-sabonetes','Sabonetes']]),
 category('presentes','Presentes e conjuntos',40,[['presentes-essencia','Conjuntos Essência'],['presentes-boxes','Boxes de oferta'],['presentes-eventos','Lembranças para eventos'],['presentes-empresas','Presentes empresariais']])
]});
/* Suggestions only: do not auto-publish, write product fields, or infer ambiguous material/type. */
function suggestLegacy(p){
 const g=p?.catalogGroupV191,s=p?.catalogSubgroupV191;
 const choice=(category_id,subcategory_id)=>({category_id,subcategory_id,requires_review:true});
 if(g==='velas-decorativas')return choice('velas','velas-decorativas');
 if(g==='velas-recipiente')return choice('velas','velas-recipiente');
 if(g==='wax-melts')return choice('aromas','aromas-wax-melts');
 if(g==='acessorios'&&s==='queimadores')return choice('aromas','aromas-queimadores');
 if(g==='arranjos-florais')return choice('casa','casa-florais');
 if(g==='sabonetes')return choice('casa','casa-sabonetes');
 if(g==='resina-organica'&&['bases','bandejas'].includes(s))return choice('casa','casa-bases');
 if(g==='resina-organica'&&s==='decoracao')return choice('casa','casa-decoracao');
 if(g==='resina-organica'&&s==='saboneteiras')return choice('casa','casa-banho');
 if(g==='conjuntos'&&s==='boxes')return choice('presentes','presentes-boxes');
 return null;
}
function initialRules(){
 const result=[];
 const add=(group,subgroup,category_id,subcategory_id)=>result.push({group,subgroup,category_id,subcategory_id});
 add('velas-decorativas',null,'velas','velas-decorativas');
 add('velas-recipiente',null,'velas','velas-recipiente');
 add('wax-melts',null,'aromas','aromas-wax-melts');
 add('acessorios','queimadores','aromas','aromas-queimadores');
 add('arranjos-florais',null,'casa','casa-florais');
 add('sabonetes',null,'casa','casa-sabonetes');
 for(const s of ['bases','bandejas'])add('resina-organica',s,'casa','casa-bases');
 add('resina-organica','decoracao','casa','casa-decoracao');
 add('resina-organica','saboneteiras','casa','casa-banho');
 add('conjuntos','boxes','presentes','presentes-boxes');
 return result;
}
return Object.freeze({initialTaxonomy,suggestLegacy,initialRules});

});
