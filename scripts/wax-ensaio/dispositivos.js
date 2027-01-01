// Adaptador de ensaio. A única linha aceite tem a referência e o conteúdo integral desta prova.
// Não chamar o arranque global, o restauro nem qualquer fluxo de vendas.
const $=id=>document.getElementById(id);
const db={orders:[]},cache=new Map(),trialMemory={
 getItem:k=>cache.get(k)??null,setItem:(k,v)=>cache.set(k,v)
};
const REL_TABLES={orders:'artessencia_v1_orders'},CLOUD_TABLE='estado-desligado';
const KEY='pedido',REL_ORDER_PENDING='fila',REL_ORDER_SHADOW='versoes',REL_DIRTY='alterada';
const productionBlockedV1926=()=>false,pendingProductEditsV19102=()=>({}),cloudMeta=()=>({});
const cloudApplying=false,cloudConflict=false,renderCloudUI=()=>{},setCloudMeta=()=>{},cloudLogMsg=()=>{},renderAll=()=>{};
let client,cloudUser,cloudChannel,cloudClient,code,rid,role,remote,own,other,timeout,confirmed;
let step=0,running=false,ready=false,stop=false,busy=false,closed=false,removed=false;
const box='Caixa de ensaio',sku='WM-437';
const product={code:sku,productionType:'wax_melt',name:'Wax melt de ensaio',manufactured:true,price:2,cost:.5};
const library=['Coco','Peónia Exótica'].map((name,i)=>FragranceLedger.apply({id:'a'+i,name,movements:[],catalogMinimumUnitsV1:0},
  {id:'entrada-'+i,type:'refill',quantity:'10',date:'2090-02-01'}));
const recipe=[{item:'Fragrância',qty:.5,unit:'ml'},{item:'Cera',qty:7,unit:'g'},{item:'Invólucro',qty:1,unit:'un'}];
const snapshot={orders:[],productionRuns:[],stock:[{name:'Cera',unit:'g',qty:70},{name:'Fragrância',unit:'ml',qty:5},
 {name:'Invólucro',unit:'un',qty:10},{name:box,qty:2,unit:'un'}],productRecipes:{[sku]:recipe},packaging:[{name:box,capacity:5,cost:.75}]};
function fixture(n,author){
 const plan=WaxMeltBoxes.plan({orderId:'TESTE-437-'+code,product,library,recipe,totalDoses:10,state:snapshot,
  boxes:[n,5-n].map(k=>({box,capacity:5,doses:[{id:'a0',qty:k},{id:'a1',qty:5-k}]}))});
 return {...plan,_rid:rid,items:[{...product,...plan.items[0]}],waxMeltProductCodeV1:sku,boxCostSnapshot:.75,
  client:'Cliente fictício',status:'Pedido',created:'2090-02-01',delivery:'2090-03-05',paid:0,paymentHistory:[],total:20,subtotal:20,
  trial437:{ref:code,n,author}};
}
function valid(row){
 const t=row?.data?.trial437;
 return row?.id===rid&&row.user_id===cloudUser?.id&&row.status==='Pedido'&&row.total===20&&row.subtotal===20&&
  row.order_date==='2090-02-01'&&row.client_id===null&&row.notes===null&&row.due_at===null&&
  Number.isFinite(Date.parse(row.updated_at))&&t?.ref===code&&[1,2,3].includes(t.n)&&
  typeof t.author==='string'&&/^[0-9a-f-]{36}$/.test(t.author)&&
  stableStringify(row.data)===stableStringify(fixture(t.n,t.author));
}
function message(text,warn=false){
 $('state').textContent=text;$('state').dataset.warn=warn?'1':'0';
}
function log(text){
 const item=document.createElement('li');
 item.textContent=new Date().toLocaleTimeString('pt-PT')+' · '+text;
 $('events').append(item);
}
function halt(text){
 if(closed||stop)return;
 ready=false;stop=true;clearTimeout(timeout);
 $('action').disabled=true;$('next').textContent='Prova interrompida. Guarda a referência para a limpeza.';
 message(text,true);log('Prova incompleta.');
}
function sentByMe(n){return role===(n===2?'B':'A')}
function show(){
 if(stop||closed)return;
 clearTimeout(timeout);
 if(role==='limpeza'){
  $('next').textContent=confirmed?'Confere os 12 algarismos antes de remover. As outras tentativas ficam intactas.':
   'Verifica a referência. Para procurar outra, volta a abrir a página.';
  return;
 }
 if(step){
  const [a,b]=db.orders[0].thematicBoxes.map(v=>v.waxMeltDosesV1.map(d=>d.qty));
  $('boxes').textContent='Coco + Peónia Exótica\nCaixa 1 · '+a.join(' + ')+' doses\nCaixa 2 · '+b.join(' + ')+' doses';
 }
 const mine=sentByMe(step+1);
 $('action').disabled=!ready||busy||!mine||step===3;
 $('action').hidden=step===3||!mine;
 $('action').textContent=['Criar o pedido em A','Guardar a redistribuição em B','Guardar a última alteração em A'][step]||'';
 $('next').textContent=step===3?'Confirma «Receção automática 3/3» em B e as mesmas caixas nos dois ecrãs. Guarda o resultado de cada aparelho. Depois remove o pedido em A.':
  !ready?'A estabelecer a ligação em tempo real…':!mine?'Mantém esta página aberta. A próxima alteração deve aparecer sozinha.':
  step===0?'Introduz a referência em B. Só cria o pedido quando B indicar «Escuta ativa».':
  'Guarda a alteração e observa o outro aparelho sem tocar no ecrã.';
 if(!mine&&ready&&step<3)timeout=setTimeout(()=>message('Ainda sem alteração. Confirma que o outro aparelho enviou o pedido. Não recarregues.',true),45000);
}
function apply(row,event,callback){
 if(stop||closed||!ready||!valid(row))return halt('A encomenda recebida não corresponde a este ensaio.');
 const {n,author}=row.data.trial437;
 if(author===own||n<=step)return;
 if(n!==step+1||sentByMe(n)||busy||document.hidden||event.eventType!==(n===1?'INSERT':'UPDATE')||(other&&author!==other))
  return halt('Sequência incompleta ou aparelho inesperado. Repete com outra referência.');
 other=author;
 try{
  callback(event);
  if(db.orders.length!==1||stableStringify(db.orders[0])!==stableStringify(row.data)||
     stableStringify(parseLocal(KEY).orders)!==stableStringify(db.orders))throw Error();
  remote=relClone(row);step=n;log('Receção automática '+n+'/3 · '+event.eventType);
  message(step===3?'B recebeu a última distribuição automaticamente.':'Alteração recebida automaticamente.');show();
 }catch{halt('O pedido chegou mas não foi aplicado corretamente.')}
}
function adapter(){
 return {
  from(table){if(table!==REL_TABLES.orders)throw Error();return client.from(table)},
  removeChannel:()=>client.removeAllChannels(),
  channel(){
   const channel=client.channel('wm437-'+code);
   return {
    on(kind,options,callback){
     // Apenas o UUID desta prova. Excluir até os avisos de outros pedidos do mesmo titular.
     if(kind!=='postgres_changes'||options.table!==REL_TABLES.orders||options.filter!=='user_id=eq.'+cloudUser.id)return;
     for(const event of ['INSERT','UPDATE'])channel.on(kind,
      {schema:'public',table:REL_TABLES.orders,filter:'id=eq.'+rid,event},
      payload=>apply(payload.new,payload,callback));
    },
    subscribe(notify){
     channel.subscribe(status=>{
      if(closed||stop||step===3)return;
      if(status!=='SUBSCRIBED'||ready)return halt('Escuta interrompida. Não foi possível confirmar a sequência.');
      ready=true;notify(status);message('Escuta ativa · aparelho '+role);log('Escuta ativa.');show();
     });
    }
   };
  }
 };
}
function reference(input){
 const ref=input.replace(/ /g,'');
 if(!/^\d{12}$/.test(ref))return false;
 code=ref;rid='e437a001-0000-4000-8000-'+code;
 $('token').textContent=ref.match(/.{4}/g).join(' ');
 $('confirm').textContent='Confirmar remoção · '+ref.slice(-4);
 return true;
}
async function start(which){
 if(!cloudUser||running||closed)return;
 const input=which==='A'?Array.from(crypto.getRandomValues(new Uint16Array(3)),x=>String(x%10000).padStart(4,'0')).join(''):$('ref').value;
 if(!reference(input))return message('Indica os 12 algarismos da referência de A.',true);
 running=true;role=which;
 $('roles').hidden=true;$('test').hidden=false;$('role').textContent=role==='limpeza'?'Limpeza do pedido':'Aparelho '+role;
 $('clean').hidden=which==='B';
 if(which==='limpeza'){$('action').hidden=true;return inspect()}
 own=crypto.randomUUID();show();
 try{cloudClient=adapter();await subscribeCloud()}
 catch{halt('Não foi possível iniciar a escuta.')}
}
async function send(){
 if(!ready||stop||closed||busy||step>=3||!sentByMe(step+1)||document.hidden)return;
 busy=true;show();
 try{
  const n=step+1,order=fixture(n,own);
  const row={user_id:cloudUser.id,id:rid,status:'Pedido',data:order,total:20,subtotal:20,
   updated_at:new Date().toISOString(),order_date:'2090-02-01',client_id:null,notes:null,due_at:null};
  const result=await writeWaxOrderV1(row,remote);
  if(result.error||stop||closed)throw Error();
  remote=relClone(row);db.orders=[relClone(order)];
  trialMemory.setItem(KEY,JSON.stringify(db));relShadowRememberOrder(order);
  step=n;log('Gravação confirmada '+n+'/3.');
  message(n===3?'Confirma a receção automática em B.':'Gravação confirmada. Observa o outro aparelho.');
 }catch{halt('A gravação não foi confirmada. Verifica a limpeza antes de repetir.')}
 finally{busy=false;show()}
}
function scoped(q){
 return q.eq('user_id',cloudUser.id).eq('id',rid).eq('data->>id','TESTE-437-'+code).eq('data->trial437->>ref',code);
}
async function read(){
 const result=await scoped(client.from(REL_TABLES.orders).select('id,user_id,status,total,subtotal,order_date,client_id,notes,due_at,updated_at,data')).maybeSingle();
 if(result.error||result.data&&!valid(result.data))throw Error();
 return result.data;
}
async function inspect(){
 if(closed||busy||!cloudUser||!code||role==='B')return;
 busy=true;confirmed=null;$('confirm').hidden=true;
 try{
  const row=await read();
  if(!row){message('Sem pedido identificado para a referência terminada em '+code.slice(-4)+'. Confere a referência antes de sair.',true);return}
  confirmed=row;
  $('confirm').hidden=false;message('Pedido de ensaio terminado em '+code.slice(-4)+'. Guarda os resultados antes de remover apenas este pedido.');
 }catch{message('Limpeza bloqueada. Não foi possível confirmar a referência e o conteúdo.',true)}
 finally{busy=false;show()}
}
async function clean(){
 if(!confirmed||closed||busy||role==='B')return;
 busy=true;stop=true;ready=false;clearTimeout(timeout);$('action').disabled=true;$('confirm').hidden=true;
 try{
  const row=await read();
  if(!row||stableStringify(row)!==stableStringify(confirmed))throw Error();
  const result=await scoped(client.from(REL_TABLES.orders).delete()).eq('updated_at',row.updated_at)
   .eq('status','Pedido').eq('total',20).eq('subtotal',20).eq('order_date','2090-02-01')
   .is('client_id',null).is('notes',null).is('due_at',null).eq('data',JSON.stringify(row.data)).select('id');
  if(result.error||result.data?.length!==1||result.data[0].id!==rid)throw Error();
  const after=await client.from(REL_TABLES.orders).select('id').eq('user_id',cloudUser.id).eq('id',rid).maybeSingle();
  if(after.error||after.data!==null)throw Error();
  removed=true;
  $('clean').hidden=true;$('action').hidden=true;$('next').textContent='Termina a sessão nos dois aparelhos.';
  log('Limpeza confirmada. Referência terminada em '+code.slice(-4)+'.');
  message('O pedido fictício terminado em '+code.slice(-4)+' foi removido e a ausência foi confirmada. Esta confirmação só se aplica a esta referência.');
 }catch{
  $('next').textContent='Guarda a referência e volta a verificar o pedido.';
  message('Limpeza por confirmar para a referência terminada em '+code.slice(-4)+'.',true);
 }
 finally{busy=false;confirmed=null}
}
async function signOut(){
 if(busy||closed)return;
 if(role==='A'&&!removed&&(step||stop)&&!window.confirm('Limpeza por confirmar. Guarda a referência para removeres o pedido depois. Queres sair?'))return;
 closed=true;clearTimeout(timeout);$('exit').disabled=true;
 $('test').hidden=$('roles').hidden=true;
 try{
  try{await client.removeAllChannels()}catch{}
  const result=await client.auth.signOut({scope:'local'});
  if(result.error)throw Error();
  message('Sessão terminada neste aparelho.'+(removed?' Remoção confirmada apenas para a referência terminada em '+code.slice(-4)+'.':''));
 }catch{message('Não foi possível confirmar a saída. Fecha este separador.',true)}
 finally{cache.clear();cloudUser=null;cloudClient=null;client=null}
}
async function login(e){
 e.preventDefault();
 if(closed||busy||cloudUser)return;
 busy=true;$('enter').disabled=true;
 try{
  const request=client.auth.signInWithPassword({email:$('email').value.trim(),password:$('pass').value});
  $('pass').value='';
  const signed=await request;
  if(signed.error||!signed.data?.user?.id||signed.data.session?.user?.id!==signed.data.user.id)throw Error();
  const identity=await client.auth.getUser(),user=identity.data?.user;
  if(identity.error||!user||user.id!==signed.data.user.id||user.app_metadata?.artessencia_promo_test!==true)throw Error();
  cloudUser={id:user.id};$('email').value='';$('login').hidden=true;$('roles').hidden=$('exit').hidden=false;
  message('Conta de ensaio confirmada.');
 }catch{
  try{if((await client.auth.signOut({scope:'local'})).error)throw Error()}
  catch{closed=true;client=null;$('login').hidden=true;return message('Entrada não confirmada. Fecha o separador e tenta novamente.',true)}
  message('Acesso não confirmado. Verifica a conta autorizada do ambiente de testes.',true);
 }finally{$('pass').value='';busy=false;$('enter').disabled=false}
}
function setup(){
 if(window.top!==window||location.protocol!=='https:'||location.host!==config.host||!globalThis.supabase?.createClient)
  return message('Abre o endereço protegido da pré-visualização e confirma a ligação.',true);
 client=supabase.createClient(config.url,config.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'ae-wm437-'+crypto.randomUUID()}});
 $('login').addEventListener('submit',login);
 $('create').onclick=()=>start('A');$('join').onclick=()=>start('B');$('recover').onclick=()=>start('limpeza');
 $('action').onclick=send;$('clean').onclick=inspect;$('confirm').onclick=clean;$('exit').onclick=signOut;
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&running&&step<3&&role!=='limpeza')halt('A página deixou de estar visível. O resultado não é conclusivo.');
 });
 $('login').hidden=false;message('Página protegida · apenas dados fictícios.');
}
try{setup()}catch{message('Ligação indisponível. Volta a abrir a página protegida.',true)}
