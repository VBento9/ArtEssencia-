const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('index.html','utf8');
const read=source.slice(source.indexOf('let cloudReadErrorV1='),source.indexOf('async function revalidateCloudConflictV19106'));
function setup(){
 const data=new Map();
 let seq=0;
 const s={
  localStorage:{getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)},
  window:{addEventListener(name,fn){this[name]=fn},dispatchEvent(){}},Event,CLOUD_META:'meta',uid:()=>String(++seq),
  cloudClient:{},cloudUser:{id:'A'},cloudValidationFailureV19131:'',cloudErrText:e=>e.message,
  cloudLogMsg:()=>{},renderCloudUI:()=>{},productionBlockedV1926:()=>false,hasRestorePendingV12645:()=>false,
  cloudMeta:()=>({verified:true}),operationalLocalPendingV1949:()=>false,relOrderPendingSet:()=>new Set(),
  pullOperationalCloudStateV139:async(u,{verification})=>{verification.checked=true},
  relationalHydrateCore:async()=>true,pullOnlineOrders:async()=>true
 };
 vm.runInNewContext(read,s);
 s.check=()=>s.cloudPullNow(false,{verifyStock:true});
 s.fail=()=>s.noteCloudReadErrorV1(s.cloudUser,Error('Leitura interrompida'));
 return s;
}
test('a falha transitória só desaparece quando terminam todas as leituras',async()=>{
 const s=setup();s.fail();
 s.pullOnlineOrders=async()=>false;
 assert.equal(await s.check(),false);assert.equal(s.cloudValidationFailureV19131,'Leitura interrompida');
 s.pullOnlineOrders=async()=>true;
 assert.equal(await s.check(),true);assert.equal(s.cloudValidationFailureV19131,'');
});
test('a receção de stock não apaga uma falha de outra conta, ligação ou operação',async()=>{
 for(const change of [s=>s.cloudUser={id:'B'},s=>s.cloudClient={},s=>s.cloudValidationFailureV19131='Falha ao guardar']){
  const s=setup();s.fail();change(s);
  const original=s.cloudValidationFailureV19131;
  assert.equal(await s.check(),false);assert.equal(s.cloudValidationFailureV19131,original);
 }
});
test('a contagem não fica disponível com revisão incerta, conflito ou encomenda local por enviar',async()=>{
 for(const change of [s=>s.pullOperationalCloudStateV139=async()=>false,s=>s.operationalLocalPendingV1949=()=>true,
  s=>s.cloudMeta=()=>({verified:false}),s=>s.relOrderPendingSet=()=>new Set(['AE-002'])]){
  const s=setup();s.fail();change(s);
  assert.equal(await s.check(),false);assert.equal(s.cloudValidationFailureV19131,'Leitura interrompida');
 }
});
test('uma nova falha durante a retoma não fica escondida por uma resposta anterior',async()=>{
 const s=setup();s.fail();
 s.pullOnlineOrders=async()=>{s.fail();return true};
 assert.equal(await s.check(),false);
 assert.equal(s.cloudValidationFailureV19131,'Leitura interrompida');
});
test('a proteção de stock fica associada à conta e só a leitura mais recente a pode retirar',()=>{
 const s=setup(),a=s.cloudUser,first=s.stockCheckV1(a);
 first.beforeWrite(3);
 assert.equal(s.aeStockReadPendingV1(),true);
 s.cloudUser={id:'B'};
 assert.equal(s.aeStockReadPendingV1(),false);
 first.finish();
 s.cloudUser=a;
 assert.equal(s.aeStockReadPendingV1(),true);
 const second=s.stockCheckV1(a);
 second.beforeWrite(4);first.finish();
 assert.equal(s.aeStockReadPendingV1(),true);
 second.finish();
 assert.equal(s.aeStockReadPendingV1(),false);
});
test('a contagem incompleta persiste até receber também as vendas',async()=>{
 const s=setup();
 s.stockCheckV1(s.cloudUser).beforeWrite(3);
 s.relationalHydrateCore=async()=>false;
 assert.equal(await s.check(),false);assert.equal(s.aeStockReadPendingV1(),true);
 s.relationalHydrateCore=async()=>true;
 assert.equal(await s.check(),true);assert.equal(s.aeStockReadPendingV1(),false);
});
test('se não há espaço para a proteção, a leitura para antes de substituir o inventário',async()=>{
 const s=setup();let wrote=false;
 s.localStorage.setItem=()=>{throw Error('Sem espaço')};
 s.pullOperationalCloudStateV139=async(u,{verification})=>{verification.beforeWrite(4);wrote=true;verification.checked=true};
 assert.equal(await s.check(),false);assert.equal(wrote,false);
 assert.equal(s.cloudValidationFailureV19131,'Sem espaço');
});
test('a confirmação noutro separador não atualiza as vendas em memória neste separador',async()=>{
 const s=setup(),key=s.stockCheckKeyV1('A');
 s.stockCheckV1(s.cloudUser).beforeWrite(3);
 const old=s.stockCheckV1(s.cloudUser);
 s.localStorage.removeItem(key);s.window.storage({key,newValue:null});
 old.finish();
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.equal(await s.check(),true);assert.equal(s.aeStockReadPendingV1(),false);
 s.window.storage({key,newValue:'4'});s.window.storage({key,newValue:null});
 assert.equal(s.aeStockReadPendingV1(),true);
 assert.equal(await s.check(),true);assert.equal(s.aeStockReadPendingV1(),false);
});
