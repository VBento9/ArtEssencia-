'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('Sem o módulo de Boxes, o botão Apagar mantém a ficha e avisa o utilizador',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const start=html.indexOf('function deleteThemedBox(');
 const end=html.indexOf('function syncThemedPackagingSelect(',start);
 assert.ok(start>=0&&end>start);
 const db={themedBoxes:[{id:'BOX-A',name:'Ensaio'}]};
 let writes=0,warning='';
 vm.runInNewContext(html.slice(start,end)+"\ndeleteThemedBox('BOX-A');",{
  db,confirm:()=>true,save(){writes++},toast(){},operationWarning(s){warning=s}
 });
 assert.equal(writes,0);
 assert.equal(db.themedBoxes.length,1);
 assert.match(warning,/Box/);
});
