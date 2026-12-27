const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const html=require('node:fs').readFileSync('index.html','utf8');
const src=html.slice(html.indexOf('async function fetchCloudRow(user,'),html.indexOf('// Only the manual fragrance library'));
async function scenario(revisions,foreground){
 const calls=[],user={id:'a'};
 const c={AbortController,setTimeout,clearTimeout,cloudSleep:async()=>{},cloudLogMsg(){},
 boundedCloudAuthV19134:async()=>({data:{session:{user}}}),cloudStateQuery:()=>({
 select(fields){calls.push(fields.split(',').includes('data'));return this},eq(){return this},limit(){return this},
 abortSignal(){const revision=revisions.shift();return {data:[{user_id:'a',revision,updated_at:'r'+revision,...(calls.at(-1)?{data:{revision}}:{})}]}}
 })};
 vm.runInNewContext(src,c);
 const row=await c.fetchCloudRowAuthoritative(user,{foreground});
 return [calls,row.data.revision];
}
test('passive pull reads payload once and checks two revisions',async()=>assert.deepEqual(await scenario([1,1,1],true),[[true,false,false],1]));
test('last sample changes and requires fresh payload',async()=>assert.deepEqual(await scenario([1,1,2,2],true),[[true,false,false,true],2]));
test('manual and write paths keep all samples',async()=>assert.deepEqual(await scenario([1,2,1],false),[[true,true,true],2]));
test('missing revision disables reuse',async()=>assert.deepEqual(await scenario([null,null,null],true),[[true,true,true],null]));
test('event enquiries are only loaded when Quotes is visible during global renders',()=>{
 const render=html.slice(html.indexOf('let eventRenderReadV242='),html.indexOf(" const sel=document.getElementById('quoteProduct')",html.indexOf('function renderQuotes(){')))+'}';
 let active=false,reads=0,now=100;
 const c={cloudClient:{},cloudUser:{id:'u'},Date:{now:()=>now},document:{getElementById:id=>id==='quotes'?{classList:{contains:k=>active&&k==='active'}}:null},loadEventRequestsV1276:()=>reads++};
 vm.runInNewContext(render,c);
 for(let i=0;i<5;i++)c.renderQuotes();
 assert.equal(reads,0);
 active=true;
 for(now of [100,111,540])c.renderQuotes();
 assert.equal(reads,1);
 now=2201;c.renderQuotes();assert.equal(reads,2);
 c.cloudUser={id:'other'};c.renderQuotes();assert.equal(reads,3);
 c.cloudClient={};c.renderQuotes();assert.equal(reads,4);
 assert.ok(html.includes('onclick="loadEventRequestsV1276(true)"'));
 assert.ok(html.includes('try{await loadEventRequestsV1276(false)}catch(err)'));
});

function operationalFixture(){
 const user={id:'a'},calls=[],writes=[];
 const c={cloudUser:user,cloudClient:{},cloudValidationFailureV19131:'',cloudLogMsg(){},
  stableStringify:JSON.stringify,cloudSleep:async()=>{},productionBlockedV1926:()=>false,operationalLocalPendingV1949:()=>false,
  cloudMeta:()=>c.meta,readShadowV19245:()=>c.shadow,operationalCloudSnapshotV139:()=>c.local,
  operationalCloudRowSnapshotV1858:row=>row.data,applyOperationalCloudRowSafelyV1949(row){
   writes.push(row.revision);c.local=structuredClone(row.data);c.shadow=structuredClone(row);
   c.meta={verified:true,baseRevision:row.revision,remoteRevision:row.revision};return true
  },remote:{revision:7,updated_at:'a7',device_id:'mac',user_id:'a',data:{stock:[{qty:10}]}}};
 const pull=html.slice(html.indexOf('async function pullOperationalCloudStateV139('),html.indexOf('// V1.7.55 — hidratação operacional'));
 assert.ok(pull.length);
 vm.runInNewContext(src+'\n'+pull,c);
 c.fetchCloudRow=async(u,{metadataOnly})=>{
  calls.push(metadataOnly?'meta':'full');
  c.onRead?.(calls.length);
  const row=structuredClone(c.remote);if(metadataOnly&&row)delete row.data;return row
 };
 return {c,calls,writes,run:(force=false)=>c.pullOperationalCloudStateV139(user,{foreground:true,force})}
}
test('returning to a confirmed revision needs only metadata and no new storage write',async()=>{
 const {calls,writes,run}=operationalFixture();
 await run();await run();await run(true);
 assert.deepEqual(calls,['full','meta','meta','meta','meta','meta','full','full','full']);
 assert.deepEqual(writes,[7,7]);
});
test('a change on another device during the last check reloads stock',async()=>{
 const {c,calls,writes,run}=operationalFixture();await run();
 c.onRead=n=>{if(n===6)c.remote={...c.remote,device_id:'mobile',revision:8,updated_at:'b8',data:{stock:[{qty:9}]}}};
 await run();assert.equal(c.local.stock[0].qty,9);assert.deepEqual(writes,[7,8]);assert.equal(calls.length,7);
});
test('missing comparison, new client, local divergence or unverified state require full read',async()=>{
 for(const change of [c=>c.shadow=null,c=>c.cloudClient={},c=>c.local.stock[0].qty=11,c=>c.meta.verified=false]){
  const {c,calls,run}=operationalFixture();await run();change(c);await run();assert.equal(calls[3],'full');
 }
});
test('pending local edits, changes of account and failed refetch cannot confirm a new revision',async()=>{
 for(const mode of ['edit','account','failure']){
  const {c,writes,run}=operationalFixture();await run();
  c.onRead=n=>{
   if(n===4){
    c.remote.revision=8;
    if(mode==='edit')c.operationalLocalPendingV1949=()=>true;
    if(mode==='account')c.cloudUser={id:'b'};
   }
   if(n===5&&mode==='failure')c.remote=null;
  };
  if(mode==='edit')assert.equal(await run(),false);else await assert.rejects(run());
  assert.deepEqual(writes,[7]);
 }
});

function pagesFixture(fault=''){
 const rows=Array.from({length:1201},(_,i)=>({id:String(i+1).padStart(6,'0'),user_id:'a'}));
 const c={AbortController,setTimeout,clearTimeout,cloudUser:{id:'a'},cloudClient:{from(table){
  assert.equal(table,'clients');let after='';
  return {select(_,options){assert.equal(options.count,'exact');return this},eq(k,v){assert.equal(k,'user_id');assert.equal(v,'a');return this},
   order(k){assert.equal(k,'id');return this},gt(k,id){assert.equal(k,'id');after=id;return this},
   limit(n){assert.equal(n,500);return this},abortSignal(){
    const remaining=rows.filter(r=>r.id>after),data=remaining.slice(0,320);
    if(after&&fault==='network')return {error:Error('connection lost')};
    if(after&&fault==='account')c.cloudUser=null;
    if(after&&fault==='duplicate')data[0]=rows[0];
    if(after&&fault==='owner')data[0]={id:'other',user_id:'b'};
    return {data,count:remaining.length+(after&&fault==='count'?1:0)}
   }}
 }}};
 vm.runInNewContext(html.slice(html.indexOf('async function relFetchAll('),html.indexOf('async function relDeleteMissing(')),c);
 return ()=>c.relFetchAll('clients')
}
test('reassembles 1201 rows when the server caps pages below the requested size',async()=>{
 const rows=await pagesFixture()();assert.equal(rows.length,1201);assert.equal(rows.at(-1).id,'001201');
});
test('rejects partial, duplicate or wrong-account results before applying any page',async()=>{
 for(const fault of ['network','account','count','duplicate','owner'])await assert.rejects(pagesFixture(fault)());
});
test('routine reconciliation does not fetch complete product and order tables',()=>{
 const body=html.slice(html.indexOf('async function relationalSyncCore('),html.indexOf('async function relationalHydrateCore('));
 assert.match(body,/relFetchAll\(REL_TABLES.clients\)/);
 assert.match(body,/relFetchAll\(REL_TABLES.quotes\)/);
 assert.doesNotMatch(body,/relFetchAll\(REL_TABLES\.(products|orders)\)/);
 assert.match(body,/syncSingleOrderToCloud/);
});
