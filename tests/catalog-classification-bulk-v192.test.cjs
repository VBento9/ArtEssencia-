'use strict';
// Executa os eventos do diálogo com DOM, armazenamento e Cloud simulados.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isDeepStrictEqual:same}=require('node:util');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const load=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const html=load('index.html');
const seed=require('../catalog-navigation-seed-v1.js');
const copy=x=>JSON.parse(JSON.stringify(x));
const owner='11111111-1111-4111-8111-111111111111',field='catalogNavigationV1';
const target={category_id:'aromas',subcategory_id:'aromas-descoberta'};
const cleared={category_id:null,subcategory_id:null};
const saved={category_id:'velas',subcategory_id:'velas-decorativas'};
const navigation={taxonomy:seed.initialTaxonomy(),legacy_rules:seed.initialRules()};
navigation.taxonomy.categories.reverse(); // A estrutura enviada deve conservar a ordem original.
navigation.taxonomy.categories.find(c=>c.id==='aromas').label='Aromas de ensaio';
const groupFields=['catalogGroupV191','catalogSubgroupV191'];
const groupsOf=data=>Object.fromEntries(groupFields.filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]]));
const saveGroups='artessencia_save_catalog_groups_v191',saveNavigation='artessencia_save_catalog_classifications_v1';
const adminRead='artessencia_catalog_navigation_admin_v1',publicRead='store_public_navigation_v1';
const classify=data=>({present:Object.hasOwn(data,field),value:data[field]??null});
const version=n=>'2026-01-01T00:00:'+String(n).padStart(2,'0')+'.111111+00:00';
function row(n,fields={}){
 const label=String(n).padStart(2,'0');
 return {id:'22222222-2222-4222-8222-'+String(n).padStart(12,'0'),updated_at:version(0),
  data:{code:'TEST-'+label,name:'Amostra '+label,category:'Molde',price:n+0.5,cost:n,stock:7,
    shopVisible:n%2===0,mixVisible:true,shopDescription:'Exemplo',shopImageUrl:'',archivedV1803:false,
    seasonal:n%3===0,editionIds:['temporária-'+n],catalogThemesV191:['Festa'],
    recipe:{tags:['origem'],grams:15},...fields}};
}
function storage(){
 const data=new Map();
 return {getItem:key=>data.get(key)??null,setItem:(key,val)=>data.set(key,String(val)),removeItem:key=>data.delete(key)};
}
function dom(){
 const ids=new Map();
 function element(tag){
  return {tag,value:'',checked:false,disabled:false,children:[],textContent:'',dataset:{},classList:{toggle(){},add(){},remove(){}},
   append(...items){this.children.push(...items);for(const x of items)if(x.id)ids.set(x.id,x)},
   appendChild(node){this.append(node)},replaceChildren(...items){this.children=[];this.append(...items)},
   insertAdjacentElement(position,node){this.after=node},setAttribute(name,value){this[name]=value},
   showModal(){this.open=true},close(){this.open=false},focus(){},addEventListener(e,fn){this['on'+e]=fn},
   set innerHTML(markup){
    this.markup=markup;
    for(const [,type,id] of markup.matchAll(/<([a-z]+)\b[^>]*\sid="([^"]+)"/g))ids.set(id,element(type));
    this.children=[];
    for(const [,key,value] of markup.matchAll(/<input\b[^>]* data-([a-z]+)="([^"]+)"[^>]*>/g)){
     const input=element('input');input.dataset[key]=value;this.append(input);
    }
   },
   get innerHTML(){return this.markup||''},
   querySelectorAll(selector){
    const key=selector.match(/^\[data-([a-z]+)\]$/)?.[1];
    return this.children.filter(x=>key?key in x.dataset:x.tag===selector);
   }
  };
 }
 ids.set('catalogClassificationProgressV191',element('span'));
 return {readyState:'complete',body:element('body'),head:element('head'),createElement:element,getElementById:id=>ids.get(id)||null};
}
function fromIndex(start,stop){
 const i=html.indexOf(start),j=html.indexOf(stop,i);
 assert.ok(i>=0&&j>i,start);return html.slice(i,j);
}
async function fixture(rows=[row(1)],settings={}){
 const state={rows:copy(rows),nav:copy(navigation),accept:true,dirty:false,writes:[],reads:[],prompts:[],warnings:[],unexpected:[],procedures:[],...settings};
 const document=dom(),E=document.getElementById;
 const no=()=>false,noop=()=>{};
 const conflict={error:{code:'40001',message:'Produto alterado noutra sessão.'}};
 const local=()=>copy(ctx.db.products);
 const cloud={
  async rpc(name,input){
   state.procedures.push(name);
   if(name===adminRead||name===publicRead){
    if(state.fail===name)return {data:null,error:{message:'Leitura indisponível'}};
    if(state.missing===name)return {error:null};
    const nav=name===publicRead&&Object.hasOwn(state,'publicNav')?state.publicNav:state.nav;
    return {data:copy(nav),error:null};
   }
   const groups=name===saveGroups;
   if(!groups&&name!==saveNavigation){state.unexpected.push(name);throw Error(name)}
   const call=copy(input);
   state.writes.push(call);
   if(state.fail==='network')throw Error('Falha simulada de ligação');
   if(state.fail==='unavailable')return {error:{code:'PGRST202',message:'Função indisponível'}};
   const publicNav=Object.hasOwn(state,'publicNav')?state.publicNav:state.nav;
   if(state.fail==='conflict'||(groups?state.nav!==null||publicNav!==null:!state.nav||!same(call.p_expected_navigation,state.nav)))return conflict;
   // Validação anterior à alteração de qualquer linha, como na transação SQL.
   const staged=copy(state.rows),receipts=[];
   for(const change of call.p_changes){
    const rec=staged.find(r=>r.id===change.id);
    if(!rec||rec.updated_at!==change.expected_updated_at||!same(change.before,groups?groupsOf(rec.data):classify(rec.data)))return conflict;
    if(groups){
     for(const key of groupFields){
      if(Object.hasOwn(change.after,key))rec.data[key]=change.after[key];
      else delete rec.data[key];
     }
    }else if(change.after.present)rec.data[field]=change.after.value;
    else delete rec.data[field];
    rec.updated_at=version(state.writes.length);
    receipts.push({id:rec.id,before:change.before,after:change.after,updated_at:rec.updated_at});
   }
   state.rows=staged;
   if(state.fail==='lost')throw Error('Resposta perdida após gravação');
   if(state.fail==='receipt')receipts[0].before={present:true,value:cleared};
   return {data:copy(receipts)};
  },
  from(table){
   return {select(columns){this.columns=columns;return this},eq(k,v){this.scope=[k,v];return this},
    async in(key,ids){
     state.reads.push({table,columns:this.columns,scope:this.scope,key,ids:copy(ids)});
     if(state.fail==='read')return {error:{message:'Leitura de confirmação indisponível'}};
     const result=copy(state.rows.filter(r=>ids.includes(r.id)).reverse());
     if(state.fail==='different')result[0].data.price=111;
     return {data:result};
    }};
  }
 };
 const ctx={document,structuredClone,crypto:require('node:crypto'),console,setTimeout,clearTimeout,location:{host:'ensaio.invalid'},navigator:{onLine:true},
  initCloudClient:()=>cloud,cloudClient:cloud,cloudUser:{id:owner},ensureCloudSession:async()=>ctx.cloudUser,
  cloudConflict:null,cloudValidationFailureV19131:"",cloudBusy:false,cloudPushRunning:false,cloudPushPending:false,cloudHydrating:false,productSyncBusyV19104:false,cloudStartupDone:true,
  cloudMeta:()=>({dirty:state.dirty,verified:true,conflict:false,localOwnerV1:owner}),cloudErrText:e=>e.message,
  productionBlockedV1926:no,hasRestorePendingV12645:no,localAccountMismatchV1:no,hasPendingProductEditsV19102:no,pendingProductEditsV19102:()=>({}),
  KEY:'test-db',REL_DIRTY:'dirty',REL_TABLES:{products:'products'},localStorage:storage(),sessionStorage:storage(),
  db:{products:rows.map(r=>({...copy(r.data),_rid:r.id}))},relClone:copy,productReadCacheV19231:null,
  readProductRowsV19231:async id=>{if(id!==owner)state.unexpected.push('user_id');return copy(state.rows)},
  confirm:message=>{state.prompts.push(message);return state.accept},toast:m=>state.warnings.push(m),
  save:()=>state.unexpected.push('save'),renderProducts:noop,renderAll:noop,updateCatalogFiltersV191:noop,renderCloudUI:noop};
 ctx.localStorage.setItem(ctx.KEY,JSON.stringify(ctx.db));
 ctx.window=ctx;
 vm.createContext(ctx);
 for(const name of ['catalog-navigation-v1.js','catalog-navigation-seed-v1.js','catalog-navigation-admin-v1.js'])
  vm.runInContext(load(name),ctx,{filename:name});
 vm.runInContext([
  fromIndex('function stableStringify(','function dataFingerprint('),
  fromIndex('const CATALOG_FAMILIES_V191=','function updateCatalogSubgroupsV191(')
 ].join('\n'),ctx);
 vm.runInContext(load('catalog-classification-bulk-v192.js'),ctx);
 const trigger=E('catalogClassificationProgressV191').after;
 assert.equal(trigger.textContent,'Classificar em lote');
 const el=name=>E('bulk'+name+'192');
 const status=()=>[el('Status')?.textContent,...state.warnings].join(' ');
 const click=async name=>{const b=el(name);assert.ok(b&&!b.disabled,name+': '+status());await b.onclick()};
 const change=(name,value,event='onchange')=>{const input=el(name);input.value=value;input[event]?.({target:input})};
 const choose=async (family=target.category_id,sub=target.subcategory_id)=>{
  await click('SelectPage');change('Family',family);change('Sub',sub);
 };
 const open=()=>trigger.onclick();
 if(!settings.deferOpen)await open();
 return {state,ctx,local,el,click,change,choose,open,status};
}

const legacy={catalogGroupV191:'wax-melts',catalogSubgroupV191:'tabletes'};
const examples=()=>[
 row(1,legacy),row(2,{...legacy,[field]:null}),row(3,{...legacy,[field]:cleared}),
 row(4,{...legacy,[field]:saved}),row(5,{[field]:target})
];
const byId=rows=>rows.slice().sort((a,b)=>a.id.localeCompare(b.id));
const asLocal=rows=>rows.map(r=>({...r.data,_rid:r.id}));
const statusOf=f=>f.status()+' '+(f.el('Count')?.textContent||'');
test('Confirmação mostra os produtos e o destino da estrutura guardada. Cancelar não escreve',async()=>{
 const rows=examples(),f=await fixture(rows,{accept:false});
 f.change('State','all');await f.choose();await f.click('Apply');
 assert.equal(f.state.prompts.length,1,statusOf(f));
 const text=f.state.prompts[0];
 assert.match(f.el('Preview').textContent,/Wax melts.*→.*Conjuntos de descoberta/);
 assert.match(text,/Aromas de ensaio/);
 assert.match(text,/Conjuntos de descoberta/);
 assert.match(text,/Wax melts/);
 assert.match(text,/Decorativas/);
 for(const r of rows.slice(0,4))assert.ok(text.includes(r.data.code),text);
 assert.equal(f.state.writes.length,0);
 assert.deepEqual(f.local(),asLocal(rows));
 assert.deepEqual(f.state.unexpected,[]);
});

test('Aplicar e desfazer preservam ausência, null, escolha vazia, valor explícito e todos os outros campos',async()=>{
 const rows=examples(),f=await fixture(rows);
 f.change('State','all');await f.choose();await f.click('Apply');
 assert.equal(f.state.writes.length,1,statusOf(f));
 assert.ok(!f.state.prompts[0].includes(rows[4].data.code),'Não inclui os artigos já classificados da mesma forma');
 const ids=rows.slice(0,4).map(r=>r.id);
 const expected=rows.slice(0,4).map(r=>({id:r.id,expected_updated_at:r.updated_at,
  before:classify(r.data),after:{present:true,value:target}}));
 const verify=(call,changes)=>assert.deepEqual({...call,p_changes:byId(call.p_changes)},
  {p_expected_navigation:navigation,p_draft_navigation:null,p_changes:changes});
 verify(f.state.writes[0],expected);
 const changed=rows.map(r=>({...r,data:{...r.data,[field]:target}}));
 assert.deepEqual(f.state.rows.map(r=>r.data),changed.map(r=>r.data));
 assert.deepEqual(f.local(),asLocal(changed),statusOf(f));
 assert.deepEqual(JSON.parse(f.ctx.localStorage.getItem(f.ctx.KEY)).products,asLocal(changed));
 await f.click('Undo');
 assert.equal(f.state.writes.length,2,statusOf(f));
 verify(f.state.writes[1],expected.map(c=>({id:c.id,expected_updated_at:version(1),before:c.after,after:c.before})));
 assert.equal(f.state.prompts.length,2);
 assert.deepEqual(f.state.rows.map(r=>r.data),rows.map(r=>r.data));
 assert.deepEqual(f.local(),asLocal(rows),statusOf(f));
 assert.deepEqual(JSON.parse(f.ctx.localStorage.getItem(f.ctx.KEY)).products,asLocal(rows));
 for(const read of f.state.reads){
  assert.deepEqual({...read,ids:read.ids.slice().sort()},{table:'products',columns:'id,data,updated_at',scope:['user_id',owner],key:'id',ids});
 }
 assert.ok(f.state.reads.length>=2);
 assert.deepEqual(f.state.unexpected,[]);
});

test('O filtro distingue o mapeamento antigo da remoção explícita e não usa o nome para classificar',async()=>{
 const rows=examples().concat(row(6,{name:'Wax melts de ensaio'}));
 const f=await fixture(rows);
 f.change('State','missing');await f.choose();await f.click('Apply');
 assert.deepEqual(f.state.writes[0]?.p_changes.map(x=>x.id).sort(),[rows[2].id,rows[5].id],statusOf(f));
 assert.deepEqual(f.state.unexpected,[]);
});
test('Pesquisa, categoria técnica e subcategoria opcional limitam o lote às linhas pretendidas',async()=>{
 const f=await fixture([row(1),row(2,{category:'Copo'}),row(3,{category:'Copo',name:'Outro artigo'})]);
 f.change('State','all');f.change('Technical','Copo');f.change('Search','amosTRA','oninput');
 await f.choose('casa','');await f.click('Apply');
 assert.deepEqual(f.state.writes[0]?.p_changes,[{id:row(2).id,expected_updated_at:version(0),
  before:{present:false,value:null},after:{present:true,value:{category_id:'casa',subcategory_id:null}}}],statusOf(f));
});
test('Uma subcategoria de outra família não pode ser enviada',async()=>{
 const f=await fixture();await f.choose('aromas','velas-decorativas');
 await f.el('Apply').onclick();
 assert.equal(f.state.writes.length,0);
});
test('Não classifica sem conseguir confirmar a estrutura do Catálogo na Cloud',async()=>{
 const f=await fixture(undefined,{nav:null,fail:publicRead});
 assert.ok(f.el('Fields').disabled);
 assert.ok(f.el('Apply').disabled);
 assert.ok(f.status().length>0);
 assert.deepEqual(f.state.writes,[]);
 assert.deepEqual(f.state.unexpected,[]);
});
test('Um pedido pendente de sincronização bloqueia uma alteração comercial',async()=>{
 const f=await fixture();await f.choose();f.state.dirty=true;
 await f.el('Apply').onclick();
 assert.deepEqual(f.state.writes,[]);
 assert.deepEqual(f.state.unexpected,[]);
});
for(const [fail,label] of [['conflict','Conflito de versões'],['network','Falha de rede']])
test(label+' preserva as fichas locais e impede uma reversão sem confirmação',async()=>{
 const rows=[row(1)],f=await fixture(rows,{fail});await f.choose();await f.click('Apply');
 assert.equal(f.state.writes.length,1,statusOf(f));
 assert.deepEqual(f.state.rows,rows);
 assert.deepEqual(f.local(),asLocal(rows));
 assert.ok(f.el('Undo').disabled,statusOf(f));
 assert.match(f.status(),fail==='conflict'?/conflito/i:/confirmar/i);
 await f.el('Apply').onclick();
 assert.equal(f.state.writes.length,1);
 assert.deepEqual(f.state.unexpected,[]);
});
test('Mudança alheia entre seleção e confirmação não pode originar um lote parcial',async()=>{
 const rows=[row(1),row(2)],f=await fixture(rows);await f.choose();
 f.state.rows[1].updated_at=version(21);f.state.rows[1].data.price=111;
 const current=copy(f.state.rows);
 await f.click('Apply');
 assert.deepEqual(f.state.rows,current,statusOf(f));
 assert.ok(f.local().every(product=>!Object.hasOwn(product,field)));
});
test('A resposta perdida depois da gravação não duplica o envio',async()=>{
 const f=await fixture(undefined,{fail:'lost'});await f.choose();await f.click('Apply');
 assert.deepEqual(f.state.rows[0].data[field],target);
 assert.equal(f.state.writes.length,1);
 f.state.fail=null;
 await f.open();
 assert.equal(f.state.writes.length,1);
 assert.ok(f.el('Undo').disabled,statusOf(f));
 assert.match(f.status(),/resposta|valores pedidos/i);
 f.change('State','complete');
 assert.match(f.el('Rows').innerHTML,/Aromas de ensaio/);
});

test('A receção incremental e a leitura completa eliminam a chave retirada noutro dispositivo',async()=>{
 const f=await fixture([row(1,{[field]:saved})]);
 const {ctx}=f;
 ctx.REL_MIGRATED='migrated';ctx.setCloudMeta=()=>{};
 vm.runInContext(fromIndex('function mergeRemoteRelationalRow(','async function subscribeCloud('),ctx);
 const merge=vm.runInContext(fromIndex('const mergeRows=(localRows,remoteRows,kind)=>','db.clients=mergeRows(localClients')+'\nmergeRows',ctx);
 for(const patch of [{},{[field]:null},{[field]:cleared}]){
  const before=asLocal([row(1,{[field]:saved})]),remote=row(1,patch);
  ctx.db.products=copy(before);
  ctx.mergeRemoteRelationalRow('products',remote);
  assert.deepEqual(copy(classify(ctx.db.products[0])),classify(remote.data));
  assert.deepEqual(copy(classify(merge(before,[remote],'product')[0])),classify(remote.data));
 }
});
test('Uma categoria ou subcategoria desativada não é um destino permitido',async()=>{
 const nav=copy(navigation);
 nav.taxonomy.categories.find(c=>c.id==='velas').enabled=false;
 nav.taxonomy.categories.find(c=>c.id==='aromas').subcategories.find(s=>s.id===target.subcategory_id).enabled=false;
 const f=await fixture(undefined,{nav});
 assert.doesNotMatch(f.el('Family').innerHTML,/value="velas"/);
 await f.choose();
 assert.doesNotMatch(f.el('Sub').innerHTML,/aromas-descoberta/);
 assert.ok(f.el('Apply').disabled);
});
test('Uma referência repetida ou sem versão impede a gravação',async()=>{
 for(const item of [row(2,{code:row(1).data.code}),{...row(2),id:row(1).id},{...row(2),updated_at:null}]){
  const f=await fixture([row(1),item]);
  assert.match(f.status(),/repetid|identificação|revisão/i);
  assert.ok(f.el('Fields').disabled);
  assert.deepEqual(f.state.writes,[]);
 }
});
test('A seleção manual usa identificadores e escapa texto vindo da Cloud',async()=>{
 const f=await fixture([row(1,{name:'<b>Teste&</b>'}),row(2)]);
 assert.doesNotMatch(f.el('Rows').innerHTML,/<b>Teste&<\/b>/);
 const option=f.el('Rows').querySelectorAll('[data-id]').find(el=>el.dataset.id===row(2).id);
 option.checked=true;option.onchange();f.change('Family','velas');
 await f.click('Apply');
 assert.deepEqual(f.state.writes[0]?.p_changes.map(x=>x.id),[row(2).id]);
});
test('A reversão só permanece disponível quando a revisão do lote não mudou',async()=>{
 const f=await fixture();
 await f.choose();await f.click('Apply');
 await f.open();
 assert.equal(f.el('Undo').disabled,false,statusOf(f));
 f.state.rows[0].updated_at=version(19);
 await f.open();
 assert.ok(f.el('Undo').disabled);
 assert.match(f.status(),/reversão.*bloqueada/i);
 assert.equal(f.state.writes.length,1);
});
test('Uma mudança de conta bloqueia a confirmação do lote anterior',async()=>{
 const f=await fixture();
 await f.choose();f.ctx.cloudUser={id:'outra-conta'};
 await f.el('Apply').onclick();
 assert.deepEqual(f.state.writes,[]);
 assert.deepEqual(f.local(),asLocal([row(1)]));
});
test('Selecionar uma segunda página não ultrapassa o limite de 25 nem guarda uma página incompleta',async()=>{
 const rows=Array.from({length:26},(_,i)=>row(i+1));
 const f=await fixture(rows);await f.choose();
 assert.match(f.el('Count').textContent,/^18 de 25/);
 await f.click('Next');await f.click('SelectPage');
 assert.match(f.el('Count').textContent,/^18 de 25/);
 for(const input of f.el('Rows').querySelectorAll('[data-id]')){input.checked=true;input.onchange()}
 assert.match(f.el('Count').textContent,/^25 de 25/);
 await f.click('Apply');
 assert.deepEqual(f.state.writes[0].p_changes.map(x=>x.id),rows.slice(0,25).map(r=>r.id));
 assert.deepEqual(f.state.rows.at(-1),rows.at(-1));
});
test('Uma edição local independente não é reescrita pelo retorno da Cloud',async()=>{
 const f=await fixture();
 f.ctx.db.products[0].draftOnly='texto local';
 const stored=JSON.parse(f.ctx.localStorage.getItem(f.ctx.KEY));
 stored.products[0].cacheOnly='cópia anterior';
 f.ctx.localStorage.setItem(f.ctx.KEY,JSON.stringify(stored));
 await f.choose();await f.click('Apply');
 assert.deepEqual(f.local()[0],{...asLocal([row(1)])[0],draftOnly:'texto local',[field]:target});
 const cache=JSON.parse(f.ctx.localStorage.getItem(f.ctx.KEY));
 assert.deepEqual(cache.products[0],{...stored.products[0],[field]:target});
 assert.deepEqual(f.state.rows[0].data,{...row(1).data,[field]:target});
});
test('Falha ao guardar a recuperação local impede o envio do lote',async()=>{
 const f=await fixture();
 f.ctx.sessionStorage.setItem=()=>{throw Error('Sem espaço local')};
 await f.choose();await f.click('Apply');
 assert.equal(f.state.writes.length,0);
 assert.deepEqual(f.local(),asLocal([row(1)]));
 assert.equal(f.ctx.cloudBusy,false);
});
for(const [fail,label] of [['read','Leitura indisponível'],['different','Divergência de preço'],['receipt','Recibo divergente']])
test(label+' impede a atualização das cópias locais e a repetição automática',async()=>{
 const f=await fixture(undefined,{fail});
 await f.choose();await f.click('Apply');
 assert.equal(f.state.writes.length,1);
 assert.equal(f.ctx.cloudBusy,false);
 assert.deepEqual(f.state.rows[0].data[field],target);
 assert.deepEqual(f.local(),asLocal([row(1)]));
 assert.deepEqual(JSON.parse(f.ctx.localStorage.getItem(f.ctx.KEY)).products,asLocal([row(1)]));
 assert.ok(f.el('Fields').disabled,statusOf(f));
 await f.el('Apply').onclick();
 assert.equal(f.state.writes.length,1);
});
test('Só permite gravar com a sincronização confirmada e sem conflitos ou falhas',async()=>{
 for(const patch of [{cloudConflict:{}},{cloudValidationFailureV19131:'erro'},{cloudPushPending:true},
    {cloudMeta:()=>({verified:false})},{editingProductCodeV147:'TEST-01'}]){
  const f=await fixture();await f.choose();
  Object.assign(f.ctx,patch);await f.click('Apply');
  assert.equal(f.state.writes.length,0);assert.equal(f.ctx.cloudBusy,false);
 }
});
test('Uma resposta atrasada não substitui uma revisão mais recente nem por um microssegundo',async()=>{
 const f=await fixture();await f.choose();
 const storage=f.ctx.localStorage,k='ae_product_revisions_19107',prior=f.local();
 const newer={'TEST-01':version(1).replace('.111111','.111112')};
 const read=f.ctx.cloudClient.from;
 f.ctx.cloudClient.from=(...args)=>{storage.setItem(k,JSON.stringify(newer));return read(...args)};
 await f.click('Apply');
 assert.equal(f.state.writes.length,1);
 assert.deepEqual(JSON.parse(storage.getItem(k)),newer);
 assert.deepEqual(f.local(),prior);
 assert.match(f.status(),/por concluir/);
});
test('Com uma revisão local posterior à apresentada no diálogo, nenhum pedido é enviado',async()=>{
 const f=await fixture();await f.choose();
 f.ctx.localStorage.setItem('ae_product_revisions_19107',JSON.stringify({'TEST-01':version(1)}));
 await f.click('Apply');
 assert.equal(f.state.writes.length,0);assert.match(f.status(),/mais recente/);
});

// Sem hierarquia configurada, o Catálogo apresenta as famílias e subcategorias de index.html.
const soap={catalogGroupV191:'resina-organica',catalogSubgroupV191:'saboneteiras'};
const groupFixture=(rows,settings={})=>fixture(rows,{nav:null,...settings});
const chooseSoap=f=>f.choose(soap.catalogGroupV191,soap.catalogSubgroupV191);
const writeNames=f=>f.state.procedures.filter(n=>n===saveGroups||n===saveNavigation);
function verifyGroups(f,expected){
 assert.deepEqual(f.state.rows.map(r=>r.data),expected.map(r=>r.data),statusOf(f));
 assert.deepEqual(f.local(),asLocal(expected),statusOf(f));
 assert.deepEqual(JSON.parse(f.ctx.localStorage.getItem(f.ctx.KEY)).products,asLocal(expected),statusOf(f));
 assert.deepEqual(f.state.unexpected,[]);
}
test('V191 só ativa as famílias do Catálogo depois de confirmar as duas leituras nulas',async()=>{
 const f=await groupFixture();
 assert.ok(f.state.procedures.includes(adminRead));
 assert.ok(f.state.procedures.includes(publicRead));
 assert.equal(f.el('Fields').disabled,false,statusOf(f));
 const families=vm.runInContext('CATALOG_FAMILIES_V191',f.ctx);
 for(const family of families){
  assert.ok(f.el('Family').innerHTML.includes('value="'+family.id+'"'),family.name);
  f.change('Family',family.id);
  for(const [id,label] of family.subs)assert.ok(f.el('Sub').innerHTML.includes('value="'+id+'"'),label);
 }
 assert.deepEqual(f.state.writes,[]);
});
test('V191 guarda e desfaz apenas os campos pedidos, incluindo ausências, null e valores vazios',async()=>{
 const prior=[
  {},{catalogGroupV191:null},{catalogSubgroupV191:''},
  {catalogGroupV191:'',catalogSubgroupV191:null},legacy,{catalogGroupV191:'velas-decorativas'},soap
 ];
 const navigationStates=[{},{[field]:null},{[field]:saved},{[field]:cleared}];
 const rows=prior.map((fields,i)=>row(i+1,{...fields,...navigationStates[i%navigationStates.length]}));
 const f=await groupFixture(rows);
 f.change('State','all');await chooseSoap(f);
 assert.match(f.el('Preview').textContent,/Saboneteiras/);
 assert.match(f.el('Preview').textContent,/Wax melts.*Tabletes/);
 await f.click('Apply');
 assert.deepEqual(writeNames(f),[saveGroups],statusOf(f));
 assert.equal(f.state.prompts.length,1);
 const expected=rows.slice(0,-1).map((r,i)=>({id:r.id,expected_updated_at:r.updated_at,before:prior[i],after:soap}));
 assert.deepEqual(f.state.writes[0],{p_changes:expected});
 verifyGroups(f,rows.map(r=>({...r,data:{...r.data,...soap}})));
 await f.click('Reload');await f.click('Undo');
 assert.deepEqual(writeNames(f),[saveGroups,saveGroups]);
 assert.deepEqual(f.state.writes[1],{p_changes:expected.map(x=>({...x,expected_updated_at:version(1),before:x.after,after:x.before}))});
 verifyGroups(f,rows);
});
test('V191 distingue uma mudança de família da reposição de uma subcategoria já vazia',async()=>{
 const base={catalogGroupV191:'resina-organica'};
 const none={...base,catalogSubgroupV191:''};
 const prior=[base,{...base,catalogSubgroupV191:null},none,soap,legacy,{}];
 const rows=prior.map((fields,i)=>row(i+1,fields));
 const f=await groupFixture(rows);
 f.change('State','all');await f.choose(base.catalogGroupV191,'');await f.click('Apply');
 assert.deepEqual(f.state.writes,[{p_changes:rows.slice(3).map((r,i)=>({
  id:r.id,expected_updated_at:r.updated_at,before:prior[i+3],after:none
 }))}]);
 verifyGroups(f,rows.map((r,i)=>i<3?r:{...r,data:{...r.data,...none}}));
 await f.click('Undo');verifyGroups(f,rows);
});
test('V191 evita pedidos e confirmações quando a classificação não muda',async()=>{
 const rows=[row(1,soap),row(2,{...soap,[field]:saved})];
 const f=await groupFixture(rows);
 f.change('State','all');await chooseSoap(f);
 assert.ok(f.el('Apply').disabled);
 await f.el('Apply').onclick();
 assert.deepEqual(f.state.prompts,[]);
 assert.deepEqual(f.state.writes,[]);
 verifyGroups(f,rows);
});
test('V191 não permite misturar subcategorias de famílias diferentes',async()=>{
 const f=await groupFixture();
 await f.choose('wax-melts',soap.catalogSubgroupV191);
 assert.ok(f.el('Apply').disabled);
 await f.el('Apply').onclick();
 assert.deepEqual(f.state.writes,[]);
});
test('V191 não disponibiliza a edição perante hierarquia pública ativa, falha ou resposta incompleta',async()=>{
 for(const patch of [{publicNav:navigation},{fail:adminRead},{fail:publicRead},{missing:adminRead},{missing:publicRead}]){
  const f=await groupFixture(undefined,patch);
  assert.ok(f.el('Fields').disabled,JSON.stringify(patch));
  assert.ok(f.el('Apply').disabled);
  assert.deepEqual(f.state.writes,[]);
  assert.deepEqual(f.state.unexpected,[]);
 }
});
for(const [fail,scenario] of [['unavailable','função por instalar'],['conflict','conflito de versão'],['network','falha de ligação']])
test('V191 protege o produto sem enviar a ficha completa em caso de '+scenario,async()=>{
 const rows=[row(1,{[field]:null})],f=await groupFixture(rows,{fail});
 f.change('State','all');await chooseSoap(f);await f.click('Apply');
 assert.deepEqual(writeNames(f),[saveGroups],statusOf(f));
 assert.ok(f.el('Undo').disabled);
 assert.ok(f.el('Fields').disabled);
 await f.el('Apply').onclick();
 assert.deepEqual(writeNames(f),[saveGroups]);
 verifyGroups(f,rows);
});
test('V191 não classifica se a hierarquia for ativada depois da abertura do diálogo',async()=>{
 for(const source of ['nav','publicNav']){
  const rows=[row(1)],f=await groupFixture(rows);
  await chooseSoap(f);
  f.state[source]=copy(navigation);
  await f.click('Apply');
  assert.ok(writeNames(f).length<=1);
  assert.ok(!writeNames(f).includes(saveNavigation));
  assert.ok(f.el('Undo').disabled);
  verifyGroups(f,rows);
 }
});
test('A reversão de um lote não atravessa uma mudança de modo de classificação',async()=>{
 for(const v191 of [true,false]){
  const f=await fixture(undefined,{nav:v191?null:copy(navigation)});
  if(v191)await chooseSoap(f);else await f.choose();
  await f.click('Apply');
  assert.equal(f.el('Undo').disabled,false,statusOf(f));
  f.state.nav=v191?copy(navigation):null;
  await f.click('Reload');
  assert.ok(f.el('Undo').disabled,statusOf(f));
  assert.equal(f.state.writes.length,1);
 }
});
test('Após desfazer V191, as duas formas de sincronização removem as chaves ausentes e preservam a navegação',async()=>{
 const {ctx}=await groupFixture();
 ctx.REL_MIGRATED='migrated';ctx.setCloudMeta=()=>{};
 vm.runInContext(fromIndex('function mergeRemoteRelationalRow(','async function subscribeCloud('),ctx);
 const merge=vm.runInContext(fromIndex('const mergeRows=(localRows,remoteRows,kind)=>','db.clients=mergeRows(localClients')+'\nmergeRows',ctx);
 for(const patch of [{},{catalogGroupV191:null},{catalogSubgroupV191:''},{catalogGroupV191:'wax-melts',catalogSubgroupV191:null}]){
  const before=asLocal([row(1,{...soap,[field]:saved})]),remote=row(1,{...patch,[field]:saved});
  ctx.db.products=copy(before);
  ctx.mergeRemoteRelationalRow('products',remote);
  assert.deepEqual(copy(ctx.db.products),asLocal([remote]));
  assert.deepEqual(copy(merge(before,[remote],'product')),asLocal([remote]));
 }
});
test('V191 filtra as famílias atuais sem usar uma classificação de navegação inativa',async()=>{
 const rows=[row(1,{[field]:saved}),row(2,{...legacy,[field]:cleared})],f=await groupFixture(rows);
 f.change('State','missing');
 assert.match(f.el('Rows').innerHTML,/TEST-01/);
 assert.doesNotMatch(f.el('Rows').innerHTML,/TEST-02/);
 await chooseSoap(f);await f.click('Apply');
 assert.deepEqual(f.state.writes[0]?.p_changes.map(item=>item.id),[rows[0].id]);
 verifyGroups(f,[{...rows[0],data:{...rows[0].data,...soap}},rows[1]]);
});
test('V191 respeita uma subcategoria com o mesmo identificador em duas famílias',async()=>{
 const prev={catalogGroupV191:'resina-organica',catalogSubgroupV191:'decoracao'};
 const next={catalogGroupV191:'resina-epoxi',catalogSubgroupV191:'decoracao'};
 const rows=[row(1,prev),row(2,next)],f=await groupFixture(rows);
 f.change('State','all');await f.choose(next.catalogGroupV191,next.catalogSubgroupV191);
 await f.click('Apply');
 assert.deepEqual(f.state.writes,[{p_changes:[{id:rows[0].id,expected_updated_at:version(0),before:prev,after:next}]}]);
 await f.click('Undo');verifyGroups(f,rows);
});
test('Os cartões só usam as famílias em vez da atribuição dormente após confirmar o modo do Catálogo',async()=>{
 const p={...legacy,[field]:saved},f=await groupFixture([row(1,p)],{deferOpen:true});
 const {catalogBrowseCardLabelV1:label,catalogBrowseAssignmentV1:assignment,ArtEssenciaNavigationAdminV1:admin}=f.ctx;
 assert.equal(label(p),'Classificação comercial por sincronizar');
 assert.equal(assignment(p),null);
 assert.equal(admin.isGroupsMode(),false);
 await f.open();
 assert.equal(admin.isGroupsMode(),true);
 assert.equal(label(p),'Wax melts · Tabletes');
 assert.deepEqual(copy(assignment(p)),{category_id:'wax-melts',subcategory_id:'tabletes'});
 assert.equal(label({[field]:saved}),'Categoria comercial por definir');
 f.state.nav=copy(navigation);
 await f.click('Reload');
 assert.equal(admin.isGroupsMode(),false);
 assert.equal(label(p),'Velas · Decorativas');
 assert.deepEqual(copy(assignment(p)),saved);
 assert.deepEqual(f.state.writes,[]);
 assert.deepEqual(f.local(),asLocal([row(1,p)]));
});
test('Guardar outro detalhe da ficha não cria campos comerciais em branco nem substitui um lote entretanto confirmado',async()=>{
 const {ctx}=await groupFixture();
 vm.runInContext(fromIndex('function productMergeV19107(','function productSyncStatesV19107(')+
  fromIndex('function productEditorDraftV1(','function productCodeKeyV147('),ctx);
 for(const old of [{},{catalogGroupV191:null},{catalogSubgroupV191:null},{catalogGroupV191:'',catalogSubgroupV191:null}]){
  const [base]=asLocal([row(1,{...old,[field]:saved})]);
  for(const current of [base,{...base,...soap}]){
   const fields={name:'Novo nome',catalogGroupV191:'',catalogSubgroupV191:''};
   const result=ctx.productEditorDraftV1(base,current,fields);
   assert.equal(result.conflicts.length,0);
   assert.deepEqual(copy(result.merged),{...current,name:fields.name});
  }
 }
});
test('Uma edição simultânea não combina a família de uma versão com a subcategoria de outra',async()=>{
 const {ctx}=await groupFixture();
 vm.runInContext(fromIndex('function productMergeV19107(','function productSyncStatesV19107('),ctx);
 const [base]=asLocal([row(1,{catalogGroupV191:'resina-organica',catalogSubgroupV191:'decoracao'})]);
 const local={...base,catalogGroupV191:'resina-epoxi'},remote={...base,catalogSubgroupV191:'saboneteiras'};
 const initial=ctx.productMergeV19107(base,local,remote);
 assert.equal(initial.conflicts.length,1);
 const id=JSON.stringify(initial.conflicts[0].path);
 for(const [choice,expected] of [['local',local],['remote',remote]]){
  const result=ctx.productMergeV19107(base,local,remote,{[id]:choice});
  assert.equal(result.conflicts.length,0);
  assert.deepEqual(copy(result.merged),expected);
 }
});
test('Os cartões confirmam as famílias ao entrar em Produtos e perdem a confirmação se a conta mudar',async()=>{
 const {ctx,state}=await groupFixture(undefined,{deferOpen:true});
 const admin=ctx.ArtEssenciaNavigationAdminV1,p={...soap,[field]:saved};
 await admin.load();
 assert.equal(admin.isGroupsMode(),true);
 assert.equal(ctx.catalogBrowseCardLabelV1(p),'Resina orgânica / Jesmonite · Saboneteiras');
 ctx.cloudUser={id:'outra-conta'};
 assert.equal(admin.isGroupsMode(),false);
 assert.equal(admin.batchReady(true),false);
 assert.equal(ctx.catalogBrowseCardLabelV1(p),'Classificação comercial por sincronizar');
 state.fail=publicRead;await admin.load();
 assert.equal(admin.isGroupsMode(),false);
 assert.deepEqual(state.writes,[]);
});
test('Não cria classificações híbridas na estrutura configurável e conserva edições independentes',async()=>{
 const {ctx}=await groupFixture();
 vm.runInContext(fromIndex('function productMergeV19107(','function productSyncStatesV19107('),ctx);
 const [base]=asLocal([row(1,{[field]:{category_id:'velas',subcategory_id:null}})]);
 const local={...base,price:8,[field]:saved};
 const remote={...base,stock:5,[field]:{category_id:'aromas',subcategory_id:null}};
 const initial=ctx.productMergeV19107(base,local,remote);
 assert.deepEqual(copy(initial.conflicts.map(x=>x.path)),[[field]]);
 for(const [choice,expected] of [['local',local],['remote',remote]]){
  const result=ctx.productMergeV19107(base,local,remote,{[JSON.stringify([field])]:choice});
  assert.equal(result.conflicts.length,0);
  assert.deepEqual(copy(result.merged),{...expected,price:8,stock:5});
 }
});
test('Um lote revertido noutro dispositivo não volta a aparecer ao guardar uma alteração de preço',async()=>{
 const {ctx}=await groupFixture();
 vm.runInContext(fromIndex('function productMergeV19107(','function productSyncStatesV19107(')+
  fromIndex('function productEditorDraftV1(','function productCodeKeyV147('),ctx);
 for(const old of [{},{catalogGroupV191:null,catalogSubgroupV191:''},legacy]){
  const [base,current]=asLocal([row(1,soap),row(1,old)]);
  const result=ctx.productEditorDraftV1(base,current,{...soap,price:11});
  assert.equal(result.conflicts.length,0);
  assert.deepEqual(copy(result.merged),{...current,price:11});
 }
});
test('A lista de famílias e subcategorias do servidor coincide com a do Backoffice',async()=>{
 const {ctx}=await groupFixture();
 const families=copy(vm.runInContext('CATALOG_FAMILIES_V191',ctx));
 const sql=load('supabase/sql/catalog_groups_safe_v191.sql');
 const allowed=JSON.parse(sql.match(/families constant jsonb := '([^']+)'::jsonb/)[1]);
 assert.deepEqual(allowed,Object.fromEntries(families.map(c=>[c.id,c.subs.map(s=>s[0])])));
});

// Ensaio do plano em memória. Só há referências fictícias neste teste.
for(const [qty,stale] of [[4,false],[5,false],[5,true]]){
 test('V191 · duas saboneteiras, '+qty+' velas e '+(stale?'conflito no comprovativo anterior':'reversão dos dois lotes'),async()=>{
  const rows=Array.from({length:7},(_,i)=>row(i+1,{
   category:i<2?'Resina e Jesmonite':'Velas em recipiente',
   name:i<2?'Saboneteira fictícia '+i:i===6&&qty===4?'Pendente de confirmação':'Vela fictícia '+i,
   seasonalTagsV1761:i===2?['Natal de ensaio']:[],exclusive:i===6,association:'ensaio-'+i,
   ...(i===1?{catalogGroupV191:null,catalogSubgroupV191:''}:{})
  }));
  const f=await groupFixture(rows);
  f.change('Search','Saboneteira fictícia','oninput');
  await chooseSoap(f);
  await f.click('Apply');
  const first=copy(rows);
  first.slice(0,2).forEach(r=>Object.assign(r.data,soap));
  verifyGroups(f,first);
  const proof=JSON.parse(f.ctx.sessionStorage.getItem('ae_catalog_groups_recovery_v191_'+owner)).undo;
  assert.equal(proof.length,2);
  f.change('Search','Vela fictícia','oninput');
  await f.choose('velas-recipiente','');
  await f.click('Apply');
  const second=copy(first);
  second.slice(2,2+qty).forEach(r=>Object.assign(r.data,{catalogGroupV191:'velas-recipiente',catalogSubgroupV191:''}));
  verifyGroups(f,second);
  assert.deepEqual(f.state.writes.map(x=>x.p_changes.length),[2,qty]);
  await f.click('Close');await f.open();await f.click('Undo');
  verifyGroups(f,first);
  assert.equal(f.el('Undo').disabled,true);
  // «Desfazer» só cobre o último lote. Aqui um operador reutiliza o comprovativo
  // anterior no simulador do mesmo contrato, sem qualquer escrita em rede.
  if(stale){
   f.state.rows[1].updated_at=version(9);
   f.state.rows[1].data.name='Edição concorrente de ensaio';
  }
  const protectedRows=copy(f.state.rows);
  const result=await f.ctx.cloudClient.rpc(saveGroups,{p_changes:proof});
  if(stale){
   assert.equal(result.error.code,'40001');
   assert.deepEqual(f.state.rows,protectedRows);
  }else{
   assert.equal(result.data.length,2);
   assert.deepEqual(f.state.rows.map(r=>r.data),rows.map(r=>r.data));
  }
  assert.deepEqual(writeNames(f),Array(4).fill(saveGroups));
  assert.deepEqual(f.state.unexpected,[]);
 });
}
