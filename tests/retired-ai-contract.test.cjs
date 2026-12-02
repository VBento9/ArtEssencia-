'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
test('no retired runtime, worker schedule, or browser loading',()=>{
  assert.equal(fs.existsSync('intelligence'),false);
  assert.equal(fs.existsSync('.github/workflows/intelligence-remote.yml'),false);
  const config=JSON.parse(fs.readFileSync('vercel.json','utf8'));
  assert.ok(!(config.crons||[]).some(c=>c.path==='/api/intelligence-worker'));
  for(const path of ['index.html','sw.js','stock-compact-ui.js','scripts/build_backoffice_preview.cjs']) {
    assert.doesNotMatch(fs.readFileSync(path,'utf8'), /(?:\/intelligence\/|ae-intelligence|INTELLIGENCE_|['"]intelligence['"])/i);
  }
});
test('all four legacy AI endpoints return 410 without external dependencies',async()=>{
  for(const file of ['intelligence-worker','digital-insights-ai','product-description-ai','social-ai']){
    const source=fs.readFileSync('api/'+file+'.js','utf8');
    assert.doesNotMatch(source,/\b(?:import|fetch|require|process\.env)\b/);
    const {default:handler}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
    for(const method of ['GET','POST']){
      let status,body;
      const res={setHeader(){return this},status(s){status=s;return this},json(b){body=b;return this}};
      await handler({method},res);
      assert.equal(status,410);
      assert.ok(body);
    }
  }
});
