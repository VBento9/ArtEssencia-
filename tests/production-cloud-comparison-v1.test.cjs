const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
function block(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i,a);return html.slice(i,j)}
const source=block('function stableStringify(v){','function dataFingerprint(')+block('const CLOUD_OPERATIONAL_KEYS_V139=','/* Uma revisão operacional')+block('const TECHNICAL_CATEGORY_BASE_V1863=','function technicalProductionTypeV1863(');
function setup(){const c={};vm.createContext(c);vm.runInContext(source+`
function relClone(v){return JSON.parse(JSON.stringify(v))}
var db={settings:{technicalCategoriesV1863:[...TECHNICAL_CATEGORY_BASE_V1863].sort((a,b)=>a.name.localeCompare(b.name,'pt'))},stock:[{name:'ENS-Cera',qty:100,unit:'g'}],productRecipes:{ENS:[{item:'ENS-Cera',qty:10}]},productionRuns:[],products:[{code:'ENS',category:'Velas em molde',productionType:'wax_mold'}]};
var catalogFamiliesAdminV1823=[{categories:['Velas em molde']}];
var remote={data:relClone(db)};
var equal=()=>stableStringify(operationalCloudSnapshotV139())===stableStringify(operationalCloudRowSnapshotV1858(remote));`,c);return c}
test('category reads do not invalidate confirmed Cloud state',()=>{const c=setup();assert.ok(c.equal());const before=JSON.stringify(c.db);for(let i=0;i<3;i++)c.technicalCategoriesV1863();assert.equal(JSON.stringify(c.db),before);assert.ok(c.equal())});
test('real stock or recipe edits still fail the strict comparison',()=>{const c=setup();c.technicalCategoriesV1863();c.db.stock[0].qty=99;assert.equal(c.equal(),false);c.db.stock[0].qty=100;assert.ok(c.equal());c.db.productRecipes.ENS[0].qty=11;assert.equal(c.equal(),false)});
test('missing settings are not created by a read',()=>{const c=setup();c.db={products:[]};c.technicalCategoriesV1863();assert.equal(Object.hasOwn(c.db,'settings'),false)});
test('derived categories are detached from stored settings',()=>{const c=setup();const a=c.technicalCategoriesV1863();a[0].aliases.push('ENS');a[0].type='ENS';assert.ok(c.equal())});
test('production preflight logs only differing operational keys before the RPC',()=>{const fn=block('async function completeProductionAtomicV1926(','function productionPendingRpcV20261202(');assert.match(fn,/stableStringify\(localOperational\)!==stableStringify\(remoteOperational\)/);assert.ok(fn.indexOf("divergência operacional:")<fn.indexOf('localStorage.setItem(PRODUCTION_PENDING_V1926'));assert.match(fn,/throw new Error\('O stock ou as fichas técnicas mudaram/);});
