// Exclusivo dos ensaios locais. Sem rede, cookies ou armazenamento persistente.
function sampleRequests(products,day){
 const requests=new Map(),documents=[],user={id:'00000000-0000-4000-8000-000000000057'};
 const copy=value=>JSON.parse(JSON.stringify(value));
 const offset=n=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
 const clock=()=>new Date().toISOString();
 function write(id,fields,old,action){
  const {history,target,...snapshot}=fields;
  if(action==='converted')snapshot.target=target;
  const stamp=clock();
  const data={...snapshot,history:[...old?.data.history||[],{date:stamp,status:snapshot.status,action,snapshot}]};
  const row=copy({id,revision:(old?.revision||0)+1,data,updated_at:stamp});
  requests.set(id,row);return copy(row);
 }
 const seed=[
  ['ready','Cliente de ensaio A','Confirmar o prazo de entrega',0,'Etiqueta em papel kraft',2],
  ['waiting','Cliente de ensaio B','Pedir a escolha da fragrância',-1,'Tons de areia',4],
  ['pending','Cliente de ensaio C','Confirmar a quantidade',2,'Fita de algodão','']
 ];
 seed.forEach(([status,client,nextAction,days,personalization,qty],i)=>{
  const p=products[i];
  write('50000000-0000-4000-8000-00000000000'+i,{client,contact:i===2?'':'90000000'+i,email:'',
   items:[{name:p.name,code:p.code,qty:String(qty)}],personalization,desiredDate:i===2?'':offset(12+i),
   notes:'',nextAction,followUp:offset(days),status},null,'created');
 });
 const api={
  requests,documents,user,fail:'',calls:[],
  from(name){
   if(name!=='artessencia_pending_requests_v1')throw Error('Tabela inesperada');
   const keys={};
   return {
    select(){return this},eq(k,v){keys[k]=v;return this},order(){return this},
    async range(start,end){
     if(keys.user_id!==user.id||api.fail==='read')throw Error('READ');
     return {data:copy([...requests.values()].slice(start,end+1).map(({id,revision,data,updated_at})=>({id,revision,...data,updated_at})))};
    },
    async maybeSingle(){return {data:keys.user_id===user.id?copy(requests.get(keys.id)||null):null}}
   };
  },
  async rpc(name,args){
   api.calls.push(name);
   if(api.fail==='write')throw Error('WRITE');
   const {p_account,p_id,p_revision,p_data,p_document,p_kind}=args;
   if(p_account!==user.id)throw Error('AUTH_REQUIRED');
   const old=requests.get(p_id);
   if((old?.revision||0)!==p_revision)throw Error('REQUEST_CONFLICT');
   if(old?.data.status==='converted')throw Error('REQUEST_CONVERTED');
   let result;
   if(name==='artessencia_save_request_v1'){
    const action=!old?'created':p_data.status==='archived'?'archived':old.data.status==='archived'?'restored':old.data.status===p_data.status?'edited':'status';
    result=write(p_id,p_data,old,action);
   }else if(name==='artessencia_convert_request_v1'){
    if(old?.data.status!=='ready')throw Error('REQUEST_NOT_READY');
    const doc={...p_document,_rid:crypto.randomUUID(),sourcePendingRequestId:p_id};
    const target={kind:p_kind,id:doc.id,rid:doc._rid};
    const request=write(p_id,{...old.data,status:'converted',target},old,'converted');
    documents.push({kind:p_kind,doc});result={request,kind:p_kind,document:doc,reused:false};
   }else throw Error('RPC inesperada');
   if(api.fail==='reply')throw Error('REPLY');
   return {data:result};
  }
 };
 return api;
}
module.exports=sampleRequests;
