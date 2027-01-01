/* Adaptador em memória, sem autenticação real nem ligações externas. */
(()=>{
'use strict';
const records=new Map(), user='ensaio-ficticio',entity='operational_tasks_v1';
const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon',year:'numeric',month:'2-digit',day:'2-digit'});
const today=fmt.format(new Date());
const offset=n=>{const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const clone=value=>JSON.parse(JSON.stringify(value));
let revision=0;
function add(id,data){
 records.set(id,{record_id:id,user_id:user,entity,deleted_at:null,client_updated_at:'ensaio-'+(++revision),data:{kind:'task',status:'pendente',priority:'normal',category:'Produção',due_date:today,planned_date:today,estimate_min:25,...data}});
}
const requests=['Preparar 3 velas de lavanda','Confirmar cores de 2 velas decorativas','Planear vela personalizada de baunilha','Preparar orçamento de lembranças','Rever prazo de 4 velas de soja','Confirmar aroma de vela em lata','Planear 2 velas de canela','Verificar molde de flores'];
requests.forEach((title,i)=>add('pedido-'+i,{title,source:'manual-request',priority:i===0?'alta':'normal',estimate_min:i===0?45:15,details:'Pedido fictício de cliente, ainda sem encomenda.'}));
add('manual-1',{title:'Organizar materiais do atelier',source:'manual',category:'Gestão',estimate_min:20});
add('manual-2',{title:'Rever fornecedores de embalagens',category:'Gestão',estimate_min:15});
add('edition',{title:'Preparar amostra de uma edição fictícia',source:'edition-plan',estimate_min:30});
add('concluida',{title:'Pedido de demonstração concluído',source:'manual-request',status:'concluida',completed_at:new Date().toISOString()});
add('amanha',{title:'Preparar vela para pedido de amanhã',source:'manual-request',due_date:offset(1),planned_date:offset(1)});
window.cloudClient=Object.freeze({
 auth:Object.freeze({async getSession(){return {data:{session:{user:{id:user}}}}}}),
 from(table){
  if(table!=='artessencia_cloud_records')throw Error('Tabela fora do ensaio.');
  const filters=new Map();let patch=null;
  const matches=r=>[...filters].every(([key,v])=>r[key]===v);
  const values=()=>[...records.values()].filter(matches).sort((a,b)=>a.record_id.localeCompare(b.record_id));
  const q={
   eq(key,value){filters.set(key,value);return this},
   is(key,value){filters.set(key,value);return this},
   order(){return this},
   select(){if(!patch)return this;const changed=values();for(const r of changed)records.set(r.record_id,{...r,...clone(patch)});return Promise.resolve({data:changed.map(r=>({record_id:r.record_id}))})},
   async range(start,end){return {data:clone(values().slice(start,end+1))}},
   async limit(n){return {data:clone(values().slice(0,n))}},
   upsert(record,options){
    if(record.user_id!==user||record.entity!==entity)throw Error('Registo fora do ensaio.');
    const duplicate=options?.ignoreDuplicates&&records.has(record.record_id);
    if(!duplicate)records.set(record.record_id,clone(record));
    return {select:async()=>({data:duplicate?[]:[{record_id:record.record_id}]})};
   },
   update(data){patch=data;return this}
  };return q;
 }
});
window.specialEditionsAdmin=[{id:'edicao-exemplo',name:'Edição fictícia de Primavera',starts_at:offset(60),ends_at:offset(90),active:true}];
window.loadSpecialEditionsAdmin=async()=>{};
window.go=id=>{if(id==='specialEditions')window.alert('A edição especial fica apenas em demonstração.');else window.scrollTo(0,0)};
})();
