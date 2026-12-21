const assert=require('node:assert/strict');const {administration:a}=require('../lib/planning-administration.cjs');
for(const [point,municipality,district] of [[[-7.35,40.35],'Belmonte','Castelo Branco'],[[-7.65,37.126],'Tavira','Faro'],[[-7.47509,40.13065],'Fundão','Castelo Branco'],[[-9.14,38.72],'Lisboa','Lisboa'],[[-8.61,41.15],'Porto','Porto']])assert.deepEqual([a(point)?.municipality,a(point)?.district],[municipality,district]);
for(const p of [[-16.9,32.65],[-25.67,37.74],[-6,39.1],[0,0],['-7.35',40.35],null])assert.equal(a(p),null);
const dataset=JSON.parse(require('node:zlib').gunzipSync(Buffer.from(require('../data/mainland-municipal-boundaries.cjs'),'base64')));assert.equal(dataset.length,278);assert.equal(new Set(dataset.map(x=>x.id)).size,278);
console.log('PASS official administration: all 278 mainland municipalities present; real points resolve correct municipality/district; islands, Spain and malformed points rejected');
