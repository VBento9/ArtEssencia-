'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function part(first,next){
 const a=html.indexOf(first),b=html.indexOf(next,a+first.length);
 assert.ok(a>=0&&b>a,first);
 return html.slice(a,b);
}
function editor(){
 const fields={};
 for(const id of ['socialCreateV2','socialSelectedProductV2','socialNetworkV2','socialFormatV2','socialGoalV2','socialToneV4',
  'socialCopyV3','socialTagsV3','socialScheduledForV7','socialReviewStatusV5']){
  fields[id]={value:'',dataset:{},classList:{remove(k){fields[id].removed=k}},scrollIntoView(){}};
 }
 const writes=[],alerts=[],copied=[];
 const draft={id:'R-1',product_id:'P-1',network:'Facebook',format:'Reel',goal:'Apresentar produto',tone:'Natural',
  copy:'Rascunho existente',hashtags:['#Teste'],status:'draft',scheduled_for:'2027-01-03T11:00'};
 const api={
  select:()=>({eq:(key,id)=>({single:async()=>({data:{...draft,id}})})}),
  insert:async row=>{writes.push({row});return {}},
  update:row=>({eq:async(key,id)=>{writes.push({row,id});return {}}})
 };
 const ctx=vm.createContext({
  db:{products:[{id:'P-1',name:'Caixa'},{id:'P-2',name:'Fita'}]},
  document:{getElementById:id=>fields[id]},navigator:{clipboard:{writeText:async text=>copied.push(text)}},
  initCloudClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'ficticio'}}})},from:()=>api}),
  loadSocialPublicationsV7:async()=>{},confirm:()=>false,toast:t=>alerts.push(t),operationWarning:assert.fail
 });
 vm.runInContext(part("let socialSelectedProductKeyV3=",'async function loadSocialMetaStatusV11('),ctx);
 return {ctx,fields,writes,copied,alerts};
}
test('A rota antiga dá acesso à escrita manual e ao histórico sem controlos ou chamadas de geração',()=>{
 const social=part('<section id="socialAI"', '<section id="campaigns"');
 assert.match(html,/\['socialAI','Redes Sociais'\]/);
 assert.match(social,/Texto da publicação/);
 assert.match(social,/Novo texto/);
 assert.match(social,/Planeamento e histórico/);
 assert.match(social,/Guardar rascunho/);
 assert.match(social,/onclick="renderSocialSuggestionsV1\(\)"/);
 assert.doesNotMatch(social,/\bIA\b|Gerar proposta|Gerar outra|Texto sugerido/);
 assert.doesNotMatch(html,/\/api\/(?:social|product-description)-ai|generateSocialProposalV3|renderLocalSocialProposalV6|descriptionPhoto|PhotoDescription|description-photo-ai/i);
 assert.match(html,/id="prodShopDescription"/);
 assert.match(html,/id="prodShopImageFile"/);
});
test('Selecionar um produto permite escrever e copiar sem guardar automaticamente',async()=>{
 const {ctx,fields,writes,copied,alerts}=editor();
 ctx.selectSocialProductV2('P-1');
 assert.equal(fields.socialCreateV2.removed,'hidden');
 assert.equal(fields.socialCopyV3.value,'');
 await ctx.saveSocialPublicationV7();
 assert.match(alerts.at(-1),/Escreve primeiro/);
 fields.socialCopyV3.value='Texto manual';
 fields.socialTagsV3.value='#Atelier';
 await ctx.copySocialProposalV3();
 assert.deepEqual(copied,['Texto manual\n\n#Atelier']);
 assert.equal(writes.length,0);
 await ctx.saveSocialPublicationV7('draft');
 assert.equal(writes.length,1);assert.equal(writes[0].row.status,'draft');
 assert.equal(writes[0].row.copy,'Texto manual');assert.equal(writes[0].row.product_id,'P-1');
});
test('Abrir e guardar um rascunho atualiza o registo selecionado',async()=>{
 const {ctx,fields,writes}=editor();
 await ctx.openSocialDraftV9('R-1');
 assert.equal(fields.socialCopyV3.value,'Rascunho existente');
 assert.equal(fields.socialTagsV3.value,'#Teste');
 assert.equal(fields.socialScheduledForV7.value,'2027-01-03T11:00');
 assert.equal(fields.socialNetworkV2.value,'Facebook');
 fields.socialCopyV3.value='Revisão';
 await ctx.saveSocialPublicationV7();
 assert.equal(writes[0].id,'R-1');assert.equal(writes[0].row.copy,'Revisão');
});
test('Trocar de produto protege alterações locais e evita sobrescrever o rascunho anterior',async()=>{
 const {ctx,fields,writes}=editor();
 await ctx.openSocialDraftV9('R-1');
 fields.socialCopyV3.value='Em edição';
 ctx.selectSocialProductV2('P-1');
 assert.equal(ctx.selectSocialProductV2('P-2'),false);
 await ctx.openSocialDraftV9('R-2');
 assert.equal(fields.socialCopyV3.value,'Em edição');
 ctx.confirm=()=>true;
 ctx.selectSocialProductV2('P-2');
 for(const id of ['socialCopyV3','socialTagsV3','socialScheduledForV7'])assert.equal(fields[id].value,'');
 fields.socialCopyV3.value='Fita de algodão';
 await ctx.saveSocialPublicationV7();
 assert.equal(writes.length,1);assert.equal(writes[0].id,undefined);
 assert.equal(writes[0].row.product_id,'P-2');
});
test('Novo texto no mesmo produto deixa intacto o rascunho anterior',async()=>{
 const {ctx,fields,writes}=editor();
 await ctx.openSocialDraftV9('R-1');
 ctx.selectSocialProductV2('P-1',true);
 assert.equal(fields.socialCopyV3.value,'');
 fields.socialCopyV3.value='Segundo texto';
 await ctx.saveSocialPublicationV7();
 assert.equal(writes.length,1);assert.equal(writes[0].id,undefined);
});
test('Os modelos locais respeitam o texto manual e continuam a permitir acrescentar ou substituir',()=>{
 const field={value:'Descrição manual',dispatchEvent(){},focus(){}};
 const ctx=vm.createContext({
  document:{getElementById:id=>id==='prodShopDescription'?field:null},
  confirm:()=>false,Event:class {},selectedDescriptionTemplateV1852:'short',
  descriptionContextV1888:()=>({name:'Teste',type:['uma','vela'],motifs:[],process:'wax_mold',facts:[]})
 });
 vm.runInContext(part('function descriptionListV1888(','function descriptionProductTypeV1888(')+
  part('function descriptionUseV1888(','function renderDescriptionTemplatesV1852(')+
  part('function applyDescriptionTemplateV1852(','function resetDescriptionAssistantV1888('),ctx);
 ctx.applyDescriptionTemplateV1852('replace');
 assert.equal(field.value,'Descrição manual');
 ctx.applyDescriptionTemplateV1852('append');
 assert.match(field.value,/^Descrição manual\n\n«Teste»/);
 const appended=field.value;
 ctx.applyDescriptionTemplateV1852('append');
 assert.equal(field.value,appended);
 ctx.confirm=()=>true;ctx.applyDescriptionTemplateV1852('replace');
 assert.match(field.value,/^«Teste»/);
});
