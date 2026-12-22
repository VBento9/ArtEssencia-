'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function setup(cached){
 const origin='https://backoffice.invalid',events={},requests=[];
 const cache={match:async()=>cached,put:async()=>{}};
 const context=vm.createContext({
  self:{location:{origin},addEventListener:(name,fn)=>events[name]=fn},
  caches:{open:async()=>cache},URL,Response,
  fetch:async req=>{requests.push(req.url);return new Response('rede')}
 });
 vm.runInContext(fs.readFileSync('sw.js','utf8'),context);
 function read(url){
  let result;
  events.fetch({request:{url,method:'GET',mode:'no-cors'},respondWith:p=>result=p});
  return result;
 }
 return {requests,read,origin,sdk:vm.runInContext('SUPABASE_SDK',context)};
}
test('Entrada usa a versão instalada do SDK sem esperar pela rede',async()=>{
 const {sdk,read,requests}=setup(new Response('instalada'));
 assert.equal(await (await read(sdk)).text(),'instalada');
 assert.deepEqual(requests,[]);
 assert.equal(read(sdk+'?outra'),undefined);
});
test('SDK ausente ou inválido volta à rede',async()=>{
 for(const item of [undefined,Response.error()]){
  const {sdk,read,requests}=setup(item);
  assert.equal(await (await read(sdk)).text(),'rede');
  assert.deepEqual(requests,[sdk]);
 }
});
test('A preferência pela cache exclui autenticação, API e versão',async()=>{
 const {origin,read,requests}=setup(new Response('instalada'));
 assert.equal(read('https://data.invalid/auth/v1/user'),undefined);
 const urls=['/version.json','/api/estado','/sw.js','/pwa-update.js'].map(x=>origin+x);
 for(const url of urls)assert.equal(await (await read(url)).text(),'rede');
 assert.deepEqual(requests,urls);
});
