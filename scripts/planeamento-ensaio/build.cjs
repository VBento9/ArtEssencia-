'use strict';
// Demonstração autónoma, não faz parte da publicação de produção.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
function build(){
 let manager=read('task-manager-v2.js');
 // Os módulos dinâmicos são incorporados a seguir, para abrir também sem Internet.
 const pattern=/^import\('\.\/(?:edition-calendar-v1|task-capacity-v1)\.js'\).*$/gm;
 assert.equal([...manager.matchAll(pattern)].length,2);
 manager=manager.replace(pattern,'');
 manager=manager.replace("style.rel='stylesheet';style.href='/task-manager-v2.css';document.head.append(style);","style.type='text/css';document.head.append(style);");
 // As mensagens de confirmação da aplicação são identificadas como simulação.
 manager=manager.replaceAll('Alteração guardada na Cloud.','Alteração simulada em memória.').replaceAll('Gestão diária · Cloud','Gestão diária · Ensaio').replace('As tarefas são pessoais e sincronizadas na Cloud.','As tarefas deste ensaio são fictícias e ficam apenas em memória.');
 const scripts=[read('scripts/planeamento-ensaio/fixture.js'),read('edition-calendar-v1.js'),read('task-capacity-v1.js'),manager];
 for(const source of scripts){new vm.Script(source);assert(!/<\/script|https?:\/\/|\b(fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|WebSocket|serviceWorker)\b/i.test(source))}
 const css=[read('backoffice-typography.css'),read('task-manager-v2.css'),read('task-capacity-v1.css')];
 for(const source of css)assert(!/<\/style|@import|url\(/i.test(source));
 return `<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'"><title>ArtEssencia — Ensaio do Planeamento</title><style>
 *{box-sizing:border-box}body{margin:0;background:#f8f3ec;color:#46372d;font:15px system-ui,sans-serif}.demo-wrap{max-width:1180px;margin:auto;padding:16px}.demo-header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid #d5c8bc;padding:10px 0}.demo-header strong{font:700 22px Georgia,serif}.demo-header p{margin:0;font-size:13px;color:#67564a}.btn{border:1px solid #dfcfbf;border-radius:8px;padding:8px 12px;color:#4b372a;background:#fff;cursor:pointer;font:600 13px system-ui}.btn.primary{background:#684d3c;color:white;border-color:#684d3c}.demo-notice{margin:14px 0;padding:12px;background:#fffcf6;border:1px solid #e4d7c8;border-radius:10px;line-height:1.5}.screen:not(.active){display:none}.ae-task-screen-intro-v19165{display:none!important}.demo-wrap .ae-task-shell{width:100%;margin:0!important}.demo-wrap #dashboard{display:none!important}@media(max-width:480px){.demo-wrap{padding:10px}.demo-header strong{font-size:20px}}
 ${css.join('\n')}</style></head><body><main class="demo-wrap app"><header class="demo-header"><strong>ArtEssencia · Planeamento de Tarefas</strong><p>1.9.389 · Ensaio privado</p></header><p class="demo-notice"><strong>Dados fictícios.</strong> Experimenta criar, editar, concluir e pesquisar tarefas. Não são criadas encomendas nem movimentos de stock. Todas as alterações desaparecem ao recarregar a página.</p><section id="dashboard"></section><section id="taskPlanning" class="screen active"></section></main>${scripts.map(code=>'<script>'+code+'</script>').join('')}</body></html>`;
}
module.exports=build;
if(require.main===module){assert(process.argv[2],'Indicar ficheiro de saída');fs.writeFileSync(process.argv[2],build());}
