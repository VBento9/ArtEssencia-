'use strict';
// First portable artifact: configuration only. No application or network execution.
const fs=require('node:fs');
const path=require('node:path');
const {readPortableConfig,browserConfig}=require('./config.cjs');
function generate(env,out){
 const config=readPortableConfig(env);
 const root=path.resolve(out);
 if(fs.existsSync(root))throw Error('Output directory already exists');
 fs.mkdirSync(root,{recursive:false});
 try{
  for(const app of ['backoffice','catalog']){
   const dir=path.join(root,app);fs.mkdirSync(dir);
   fs.writeFileSync(path.join(dir,'runtime-config.json'),JSON.stringify(browserConfig(config,app),null,2)+'\n',{flag:'wx'});
  }
  fs.writeFileSync(path.join(root,'manifest.json'),JSON.stringify({format:1,environment:'isolated',kind:'configuration-only',deployable:false,applications:['backoffice','catalog']},null,2)+'\n',{flag:'wx'});
 }catch(e){fs.rmSync(root,{recursive:true,force:true});throw e}
 return root;
}
if(require.main===module){
 try{if(process.argv.length!==3)throw Error('Usage: node portability/generate-config.cjs NEW_OUTPUT_DIRECTORY');generate(process.env,process.argv[2]);console.log('Isolated configuration generated; not deployable');}
 catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={generate};
