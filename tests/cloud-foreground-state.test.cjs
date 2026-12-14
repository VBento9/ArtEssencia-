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
