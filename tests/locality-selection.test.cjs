const assert=require('node:assert/strict');
const {createMapsClient}=require('../lib/heigit-maps.cjs');
const feature=(name,municipality,district,id,coords=[-7.35,40.35])=>({properties:{name,county:municipality,localadmin:municipality,region:district,gid:id,layer:'locality',country_a:'PRT'},geometry:{coordinates:coords}});
(async()=>{
 let features=[],requests=[];
 const maps=createMapsClient({apiKey:'fixture',fetchImpl:async(url,options)=>{requests.push({url:String(url),options});return {ok:true,json:async()=>({features})}}});
 for(const name of ['Belmonte','Covilhã','Guarda','Castelo Branco','Fundão']){features=[feature(name,name,name==='Guarda'?'Guarda':'Castelo Branco','id:'+name)];assert.equal((await maps.referenceLocality(name)).label,name)}
 features=[feature('Belmonte','Belmonte','Castelo Branco','one'),feature('Belmonte','parish','Faro','two',[-7.65,37.126])];
 await assert.rejects(maps.referenceLocality('Belmonte'),e=>e.code==='reference_locality_unresolved'&&e.candidates.length===2);
 assert.equal((await maps.referenceLocality('Belmonte',{district:'Faro',municipality:'Tavira',candidateId:'two'})).id,'two');
 await assert.rejects(maps.referenceLocality('Belmonte',{candidateId:'forged'}));
 features=[feature('Teste','Teste','Guarda','one'),feature('Teste','Teste','Guarda','two',[-7.36,40.36])];
 await assert.rejects(maps.referenceLocality('Teste'));assert.equal((await maps.referenceLocality('Teste',{candidateId:'two'})).id,'two');
 features=[feature('Teste','Teste','Madeira','island',[-16.9,32.6]),feature('Outro','Teste','Guarda','wrong')];assert.deepEqual(await maps.localityCandidates('Teste'),[]);
 features=[feature('Castelo Branco','wrong parish','Castelo Branco','castelo',[-7.49,39.82])];assert.equal((await maps.referenceLocality('Castelo Branco',{district:'Castelo Branco',municipality:'Castelo Branco',candidateId:'castelo'})).id,'castelo');assert.equal(new URL(requests.at(-1).url).searchParams.get('text'),'Castelo Branco, Portugal');
 features=[];assert.equal((await maps.referenceLocality('Donas')).coordinates[0],-7.47509);assert.equal((await maps.referenceLocality('Aldeia Nova do Cabo')).coordinates[0],-7.52937);
 assert(requests.every(x=>new URL(x.url).searchParams.get('boundary.country')==='PRT'));assert(requests.every(x=>x.options.redirect==='error'));
 console.log('PASS locality selection: named cities, homonyms, administrative scope, forged/stale IDs, distinct points, islands, exact names, reviewed baseline points, provider restrictions');
})().catch(e=>{console.error(e);process.exitCode=1});
