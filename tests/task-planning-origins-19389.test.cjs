const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const manager=fs.readFileSync(require('node:path').resolve(__dirname,'../task-manager-v2.js'),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Lisbon'}).format(new Date());
async function setup(t){
 const dom=new JSDOM('<section id="dashboard"></section>',{runScripts:'outside-only'});
 const w=dom.window,d=w.document; t.after(()=>w.close());
 w.HTMLElement.prototype.scrollIntoView=()=>{};
 const records=new Map(),writes=[];
 function add(id,data){records.set(id,{record_id:id,client_updated_at:'initial',data:{kind:'task',title:id,status:'pendente',due_date:today,estimate_min:15,...data}})}
 for(const id of ['ae-routine-daily-comms-v2','ae-routine-daily-priorities-v2'])add(id,{kind:'recurring_rule',active:false});
 for(let i=1;i<=8;i++)add('Pedido '+i,{source:'manual-request'});
 add('Manual anterior',{});add('Manual novo',{source:'manual'});add('Rotina',{origin_rule_id:'r',occurrence_date:today});add('Edição',{source:'edition-plan'});
 add('Pedido concluído',{source:'manual-request',status:'concluida'});
 w.cloudClient={auth:{async getSession(){return {data:{session:{user:{id:'ficticio'}}}}}},from(table){
  assert.equal(table,'artessencia_cloud_records');
  return {select(){return this},eq(){return this},is(){return this},order(){return this},async range(){return {data:[...records.values()]}},
   upsert(record){assert.equal(record.entity,'operational_tasks_v1');writes.push(record);records.set(record.record_id,record);return {select:async()=>({data:[{record_id:record.record_id}]})}},
   update(payload){let key;return {eq(field,value){if(field==='record_id')key=value;return this},is(){return this},async select(){const old=records.get(key);assert.ok(old);records.set(key,{...old,...payload});writes.push({...payload,record_id:key});return {data:[{record_id:key}]}}}}
  }
 }};
 w.eval(manager);await tick();d.getElementById('taskPlanning').classList.add('active');await tick();await tick();
 const click=(label,host=d)=>{const b=[...host.querySelectorAll('button')].find(x=>x.textContent.trim()===label);assert.ok(b,label);b.click()};
 const group=key=>d.querySelector('[data-task-origin="'+key+'"]');
 const cards=key=>[...group(key).querySelectorAll('article')].map(x=>x.querySelector('strong').textContent);
 const field=label=>[...d.querySelectorAll('form label')].find(x=>x.querySelector('span').textContent===label)?.querySelector('input,select');
 return {d,w,records,writes,click,group,cards,field};
}
test('separa origens legadas e novas; pagina sem perder outras tarefas; pesquisa',async t=>{
 const {d,w,writes,click,group,cards}=await setup(t);
 assert.match(group('request').textContent,/Pedidos por registar · 8/);
 assert.equal(cards('request').length,6);
 assert.deepEqual(cards('manual'),['Manual anterior','Manual novo']);assert.deepEqual(cards('automatic'),['Edição','Rotina']);
 click('Seguinte',group('request'));assert.equal(cards('request').length,2);assert.equal(cards('manual').length,2);
 const q=d.querySelector('input[type=search]');q.value='pedido 8';q.dispatchEvent(new w.Event('change'));
 assert.deepEqual(cards('request'),['Pedido 8']);assert.equal(cards('automatic').length,0);assert.equal(writes.length,0);
});
test('semana, calendário, histórico, origem em detalhe',async t=>{
 const {click,group,cards,d,writes}=await setup(t);
 click('Semana');assert.match(group('request').textContent,/· 8/);assert.equal(cards('automatic').length,2);
 click('Calendário');assert.match(group('request').textContent,/· 9/);
 click('Concluídas');assert.deepEqual(cards('request'),['Pedido concluído']);click('Ver detalhes',group('request'));
 assert.match(d.querySelector('.ae-tm-detail').textContent,/OrigemPedido por registar/);assert.equal(writes.length,0);
});
test('pedido manual guarda apenas tarefa, sem encomenda ou stock; edição automática mantém origem',async t=>{
 const {d,w,click,field,writes,group,records}=await setup(t);
 click('+ Nova tarefa');field('O que fazer?').value='Pedido fictício de vela';
 field('Tipo de trabalho').value='manual-request';field('Tipo de trabalho').dispatchEvent(new w.Event('change'));
 assert.equal(field('Área').value,'Produção');
 d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();await tick();
 assert.equal(writes.length,1);assert.equal(writes[0].data.source,'manual-request');assert.equal(writes[0].data.category,'Produção');
 assert.equal(writes[0].data.title,'Pedido fictício de vela');
 click('Editar',group('automatic'));assert.equal(field('Tipo de trabalho'),undefined);
 field('O que fazer?').value='Edição revista';
 d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();await tick();
 assert.equal(writes.length,2);assert.equal(records.get('Edição').data.source,'edition-plan');
});
