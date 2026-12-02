'use strict';
// ArtEssencia Intelligence has been retired. Legacy callers must fail closed.
async function generate(){ throw Error('Serviço de IA descontinuado.'); }
function createLegacyService(){ return generate; }
module.exports={generate,createLegacyService};
