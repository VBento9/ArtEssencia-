'use strict';
// Contratos verificáveis no GitHub sem credenciais, dependências ou acesso à base.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const read=name=>fs.readFileSync(path.join(__dirname,'../supabase/sql/',name),'utf8').replaceAll('\r\n','\n');
const up=read('catalog_offers_v1.sql'),down=read('catalog_offers_v1_rollback.sql');
const editor='public.artessencia_offers_editor_v1()';
const save='public.artessencia_save_offers_v1(jsonb,jsonb,jsonb,jsonb)';
const body=(s,tag)=>{const a=s.split('$'+tag+'$');assert.equal(a.length,3);return a[1]};
test('Ofertas · as duas funções novas mantêm o controlo do titular e respeitam RLS',()=>{
  assert.equal(up.match(/security invoker set search_path=''/gi)?.length,2);
  for(const tag of ['editor','save']){
    const source=body(up,tag);
    assert(source.includes('auth.uid()'));
    assert(source.includes('artessencia_catalog_navigation_is_owner_v1()'));
    assert.equal(source.match(/row_security_active/g)?.length,2);
    assert(source.includes("errcode='42501'"));
    assert(down.includes(createHash('sha256').update(source).digest('hex')));
  }
  assert(up.includes('revoke all on function '+editor+','+save+' from public,anon,authenticated;'));
  assert(up.includes('grant execute on function '+editor+','+save+' to authenticated;'));
  assert.equal(up.match(/^grant /gmi)?.length,1);
});
test('Ofertas · aplicar e reverter dependem da versão exata do conteúdo',()=>{
  const versions=s=>Array.from(s.matchAll(/convert_to\(body,'UTF8'\)\),'hex'\)<>'([0-9a-f]{64})'/g),m=>m[1]);
  const ids=versions(up);
  assert.equal(new Set(ids).size,2);
  assert.deepEqual(versions(down),ids.reverse());
  for(const script of [up,down]){
    assert.match(script,/^begin;$/m);
    assert.match(script,/commit;\s*$/);
    assert.doesNotMatch(script,/\b(alter table|truncate|cascade|disable trigger|create policy)\b/i);
  }
  assert(down.includes('raw_ideas is distinct from public_ideas'));
  assert(down.includes('drop function '+editor+';'));
  assert(down.includes('drop function '+save+';'));
  assert.doesNotMatch(down,/\b(update |insert into |delete from )/i);
});
test('Ofertas · projeção filtrada e alterações limitadas às opções de ofertas e classificação',()=>{
  const filter=body(up,'extra').split('/* ae_offers_01 */\n')[1].split('\n/* ae_offers_02 */')[0];
  assert(body(up,'editor').includes(filter.slice(0,-1)));
  for (const k of ['shopVisible','publicReleasePendingV1803','archivedV1803','ae_exclusivos','sp.active and sp.available']){
    assert(filter.includes(k));
  }
  assert(body(up,'filtered').includes("jsonb_build_object('label',a->>'label','code',e.code,'enabled',true)"));
  const write=body(up,'save');
  assert(write.includes("p_revision is distinct from before_state->'revision'"));
  assert(write.includes('public.artessencia_save_catalog_classifications_v1(p_navigation,null,updates)'));
  assert.doesNotMatch(write,/\b(update|insert into|delete from) public\.(?!artessencia_shop_settings\b)/i);
});
