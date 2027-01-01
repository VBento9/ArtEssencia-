'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {JSDOM}=require('jsdom');
const script=fs.readFileSync(path.resolve(__dirname,'..','packaging-simulator-v1.js'),'utf8');
function setup(t,customize=()=>{}) {
  const dom=new JSDOM('<body></body>',{runScripts:'outside-only',url:'https://ensaio.invalid/'});
  const w=dom.window,d=w.document;
  t.after(()=>w.close());
  let requests=0;
  w.fetch=()=>{requests++;throw Error('Rede desativada');};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
  const bag=(size,w,price_cents,active)=>({id:size,name:'Kraft '+size,stock_ref:size,price_cents,active,max_qty:10,
    cost_cents:25,bag:{style:'Kraft',size,w,d:100,h:110,g:550,boxes:['A']}});
  const ctx={
    products:[{name:'Flor',code:'F',price:5,cost:2},{name:'Árvore <b>teste</b>',code:'A',price:8,cost:3},
      {name:'Arquivo',code:'Z',archivedV1803:true},{name:'Pendente',code:'Q',active:false}],
    config:{bag_boxes:[{name:'Caixa',id:'A',stock_ref:'Caixa',refs:['A','F'],w:90,d:90,h:100,g:200,weights:{A:220}}],
      options:[bag('S',100,45,false),bag('M',200,70,true)]},
    reserved:{M:1},boxReserved:{Caixa:1},stock:['Caixa','M','S'].map(name=>({name,unit:'un',qty:5,unitCost:.25}))
  };
  customize(ctx);
  const old=structuredClone(ctx);
  w.eval(script);
  const api=w.packagingSimulatorV1;
  api.open(ctx);
  const get=sel=>d.querySelector(sel);
  const action=name=>[...d.querySelectorAll('button')].find(e=>e.textContent===name).click();
  const fill=(el,value)=>{el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));};
  t.after(()=>{assert.equal(requests,0);assert.deepEqual(ctx,old);});
  return {d,w,api,get,action,fill};
}
test('Filtra por referência ou nome, compara sacos e desenha a base sem gravar',t=>{
  const {get,d,w,action,fill}=setup(t);
  assert.ok(get('dialog[open]'));
  assert.equal(get('select').options.length,2);
  assert.ok(!get('input[type=checkbox]').checked);
  assert.match(get('dialog').textContent,/não reserva stock/);
  fill(get('input[type=search]'),'arvore');
  assert.equal(get('select').value,'A');
  assert.equal(get('select').options.length,1);
  fill(get('.ps-entry input'),'2');
  action('Adicionar');
  assert.equal(get('dialog b'),null);
  assert.match(get('.ps-report').textContent,/2 caixas · 440 g/);
  assert.match(get('.ps-plans').textContent,/1 × M/);
  assert.match(get('.ps-plans').textContent,/2 × M/);
  get('input[type=checkbox]').click();
  assert.match(get('.ps-plans').textContent,/2 × S/);
  assert.match(get('.ps-plans').textContent,/inativos/);
  const layout=get('.ps-plans details');
  layout.open=true;
  layout.dispatchEvent(new w.Event('toggle'));
  assert.equal(d.querySelectorAll('.ps-floor span').length,2);
  fill(get('.ps-product input'),'1');
  assert.doesNotMatch(get('.ps-report').textContent,/Sacos individuais/);
  action('Retirar');
  assert.equal(get('.ps-product'),null);
  fill(get('input[type=search]'),'F');
  assert.equal(get('select').value,'F');
  action('Fechar');
  assert.equal(get('dialog'),null);
});
test('Sem stock o tamanho adequado permanece indisponível e fechar limpa o diálogo',t=>{
  const {api,get,action}=setup(t,c=>{c.reserved.M=5;});
  action('Adicionar');
  assert.match(get('.ps-plans').textContent,/Indisponível/);
  assert.match(get('.ps-plans').textContent,/0 livres/);
  api.close(); api.close();
  assert.equal(get('dialog'),null);
});
test('A lista vazia e a quantidade inválida impedem selecionar por engano',t=>{
  const {get,action,fill}=setup(t);
  fill(get('input[type=search]'),'inexistente');
  assert.ok(get('.ps-primary').disabled);
  fill(get('input[type=search]'),'');
  fill(get('.ps-entry input'),'1.5');
  action('Adicionar');
  assert.match(get('[role=alert]').textContent,/99 unidades/);
  assert.equal(get('.ps-product'),null);
});

test('A indicação das reservas, das faltas e do saldo previsto distingue uma unidade de várias',t=>{
  const {get,action,fill}=setup(t,c=>{c.stock[0].qty=2;c.stock[1].qty=3;});
  fill(get('.ps-entry input'),'2');action('Adicionar');
  const paragraphs=selector=>Array.from(get(selector).querySelectorAll('p'),p=>p.textContent).join('\n');
  const boxes=paragraphs('.ps-boxes');
  assert.match(boxes,/2 em stock · 1 un\. reservada · 1 livre\b/);
  assert.match(boxes,/Falta 1 un\. para preparar a encomenda/);
  fill(get('.ps-product input'),'1');
  assert.match(paragraphs('.ps-plans'),/Após esta encomenda · 1 un\. livre\b/);
});

test('O saldo previsto desconta a reserva e as unidades do cenário sem tocar no stock',t=>{
  const {get,action,fill}=setup(t,c=>{c.stock[0].min=2;c.stock[1].min=2;});
  fill(get('.ps-entry input'),'2');action('Adicionar');
  assert.match(get('.ps-boxes').textContent,/Após esta encomenda · 2 un. livres · Mínimo 2 · Repor stock/);
  const plans=get('.ps-plans').textContent;
  assert.match(plans,/Após esta encomenda · 3 un. livres · Mínimo 2/);
  assert.match(plans,/Após esta encomenda · 2 un. livres · Mínimo 2 · Repor stock/);
});
