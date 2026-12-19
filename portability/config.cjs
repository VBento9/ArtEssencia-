'use strict';
// Portable deployment configuration, separate from the existing Vercel build.
// Only public client configuration may leave this module.
function origin(value,label){
 if(typeof value!=='string'||!value.trim())throw Error(label+' required');
 let u;try{u=new URL(value)}catch{throw Error(label+' invalid')}
 if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error(label+' must be an HTTPS origin');
 return u.origin;
}
function readPortableConfig(env){
 const mode=env.AE_ENV;
 if(mode!=='isolated')throw Error('Only isolated portable builds are enabled');
 const backoffice=origin(env.AE_BACKOFFICE_ORIGIN,'Backoffice origin');
 const catalog=origin(env.AE_CATALOG_ORIGIN,'Catalog origin');
 const api=origin(env.AE_SUPABASE_URL,'Database API origin');
 if(new Set([backoffice,catalog,api]).size!==3)throw Error('Origins must be separate');
 const productionHosts=new Set(['ihtsonqnnlrxvorfrarl.supabase.co','artessenciatlier.pt','catalogo.artessenciatlier.pt']);
 for(const value of [backoffice,catalog,api]){
  const host=new URL(value).hostname;
  if(productionHosts.has(host)||host.endsWith('.artessenciatlier.pt')||host.endsWith('.vercel.app'))throw Error('Production or legacy host forbidden in portable isolation');
 }
 // Require a second explicit independently provided origin assertion.
 if(api!==origin(env.AE_APPROVED_ISOLATED_API_ORIGIN,'Approved isolated API origin'))throw Error('Isolated API mismatch');
 const key=env.AE_SUPABASE_PUBLISHABLE_KEY;
 if(typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))throw Error('Public client key required');
 return Object.freeze({mode,backoffice,catalog,api,publishableKey:key});
}
function browserConfig(config,app){
 if(!['backoffice','catalog'].includes(app))throw Error('Unknown application');
 return Object.freeze({environment:config.mode,app,origin:config[app],url:config.api,key:config.publishableKey});
}
module.exports={readPortableConfig,browserConfig};
