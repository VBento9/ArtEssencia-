'use strict';
// Correr na raiz do Backoffice com Playwright e Chromium. Nenhum acesso à rede.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');

async function run() {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:360,height:720}});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(3000);
    await page.route('**/*',route=>route.request().url()==='https://ensaio.invalid/' ? route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><html lang="pt-PT"><body><div id="lockScreen" hidden></div><section id="catalogExtrasV1"></section></body></html>'}) : route.abort());
    await page.goto('https://ensaio.invalid/');
    await page.evaluate(()=>{
      const user = {id:'12345678-2222-4344-8111-111111111111'};
      const origin = 'https://exemplo.invalid';
      const client = {
        auth:{getUser:async()=>({data:{user}})},
        storage:{from:bucket=>{
          if (bucket !== 'catalog-extras') throw Error('Bucket incorreto');
          return {
            getPublicUrl:path=>({data:{publicUrl:origin+'/storage/v1/object/public/'+bucket+'/'+path}}),
            upload:async(path,blob,options)=>{
              const bitmap = await createImageBitmap(blob);
              window.uploads.push({path,options,width:bitmap.width,height:bitmap.height});
              bitmap.close();
              return {error:null};
            }
          };
        }},
        rpc:async(name,params)=>{
          window.calls.push(name);
          if (name==='catalog_extras_admin_v1') return {data:structuredClone(window.remote)};
          if (name!=='catalog_extras_save_v1') throw Error('RPC inválida');
          if (window.stale) return {error:{message:'EXTRAS_CHANGED'}};
          if (window.delay) await new Promise(resolve=>{window.resumeSave=resolve});
          if (params.p_expected_revision!==window.remote.revision) return {error:{code:'40001'}};
          window.remote = {revision:window.remote.revision+1,...params.p_config};
          return {data:structuredClone(window.remote)};
        }
      };
      Object.assign(window,{
        cloudUser:user,unlocked:true,cloudCfg:()=>({url:origin}),localAccountMismatchV1:()=>false,initCloudClient:()=>client,
        db:{stock:[{name:'Saco A',unit:'un',qty:4},{name:'Fita B',unit:'cm',qty:5},
          {name:'Nome duplicado',unit:'un',qty:2},{name:'Nome duplicado',unit:'un',qty:3}]},
        calls:[],uploads:[],remote:{revision:0,standard:{name:'Apresentação padrão',description:'',image:''},options:[]}
      });
    });
    await page.addStyleTag({path:'catalog-extras-admin-v1.css'});
    await page.addScriptTag({path:'catalog-packaging-profiles-v2.js'});
    await page.addScriptTag({path:'packaging-simulator-v1.js'});
    await page.addScriptTag({path:'catalog-extras-admin-v1.js'});
    const root = page.locator('#catalogExtrasV1');
    const btn = name=>root.getByRole('button',{name,exact:true});
    const options = root.locator('.ce-rows details:not([data-id="standard"])'), first=options.first();
    const status = root.locator('.ce-status');
    const field = (row,key) => row.locator('[data-key="'+key+'"]');
    const state = () => page.evaluate(()=>({calls,remote,uploads,dirty:catalogExtrasEditorV1.dirty()}));
    const save = btn('Guardar alterações');
    assert.deepEqual((await state()).calls,[]);
    await btn('Gerir opções').click();
    await root.locator('details').waitFor();
    assert.deepEqual((await state()).calls,['catalog_extras_admin_v1']);
    await root.locator('summary').click();
    await field(root.locator('details').first(),'description').fill('Inclui embalagem');
    await btn('+ Adicionar opção').click();
    await field(first,'name').fill('Saco <b>A</b>');
    await field(first,'price').fill('1,505');
    await field(first,'cost').fill('0.78');
    await field(first,'limit').fill('4');
    assert.equal(await field(root.locator('[data-id="standard"]'),'replaces_box').count(),0);
    assert.equal(await field(first,'replaces_box').inputValue(),'false');
    assert.equal(await field(first,'replaces_box').locator('option:checked').innerText(),'Acrescentar à embalagem');
    await field(first,'replaces_box').selectOption({label:'Substituir a embalagem'});
    assert.match(await first.locator('summary').innerText(),/Substitui a embalagem/);
    assert.match(await first.innerText(),/materiais da ficha técnica mantêm-se/);
    assert.equal(await field(first,'stock_ref').locator('option').count(),2);
    const stockInfo = row=>row.locator('[id^="ce-stock-"]');
    assert.match(await stockInfo(first).innerText(),/não desconta stock/);
    await field(first,'stock_ref').selectOption({value:'Saco A'});
    assert.match(await stockInfo(first).innerText(),/reserva .*concluir a produção.*desconta.*anular a produção.*repõe/);
    await save.click();
    assert.match(await status.textContent(),/preço/);
    assert.equal((await state()).calls.length,1);
    await field(first,'price').fill('1,50');
    await btn('+ Adicionar opção').click();
    await field(options.last(),'name').fill('Cartão de oferta');
    await field(options.last(),'price').fill('2');
    await field(options.last(),'active').uncheck();
    await options.last().getByRole('button',{name:'↑ Subir'}).click();
    assert.equal(await field(first,'name').inputValue(),'Cartão de oferta');
    assert.equal(await root.locator('b').count(),0);
    const photo = options.last().locator('[type=file]');
    await photo.setInputFiles({name:'arquivo.png',mimeType:'image/png',buffer:Buffer.from('inválido')});
    await root.locator('.ce-error').waitFor();
    assert.equal((await state()).uploads.length,0);
    const fakeImage = await page.evaluate(()=>{
      const c=document.createElement('canvas');
      c.width=960; c.height=480; c.getContext('2d').fillRect(0,0,500,500);
      return c.toDataURL('image/png').split(',')[1];
    });
    await photo.setInputFiles({name:'imagem.png',mimeType:'image/png',buffer:Buffer.from(fakeImage,'base64')});
    await root.getByText('Fotografia preparada.',{exact:false}).waitFor();
    assert.equal((await state()).uploads.length,0);
    for(const width of [320,390,800,1280]){
      await page.setViewportSize({width,height:720});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    await page.evaluate(()=>{window.stale=true});
    await save.click();
    await root.getByText('As opções mudaram',{exact:false}).waitFor();
    assert.equal((await state()).dirty,true);
    assert.equal((await state()).remote.revision,0);
    await btn('Fechar opções').click();
    await btn('Retomar alterações').click();
    assert.equal((await state()).calls.length,3);
    await page.evaluate(()=>{window.stale=false});
    await save.click();
    await root.getByText('Embalagens e extras guardados na Cloud.').waitFor();
    const result = await state();
    assert.equal(result.dirty,false);
    assert.equal(result.remote.revision,1);
    assert.equal(result.remote.standard.description,'Inclui embalagem');
    assert.equal(result.remote.options[0].active,false);
    assert.equal(result.remote.options[0].price_cents,200);
    assert.equal(result.remote.options[0].stock_ref,'');
    assert.equal(result.remote.options[0].replaces_box,false);
    assert.ok(!('replaces_box' in result.remote.standard));
    const item = result.remote.options[1];
    assert.equal(item.name,'Saco <b>A</b>');
    assert.equal(item.price_cents,150);
    assert.equal(item.cost_cents,78);
    assert.equal(item.max_qty,4);
    assert.equal(item.stock_ref,'Saco A');
    assert.equal(item.replaces_box,true);
    assert.equal(result.uploads.length,1);
    const upload=result.uploads[0];
    assert.equal(upload.width,640);
    assert.equal(upload.height,320);
    assert.equal(upload.options.upsert,false);
    assert.match(upload.path,/^12345678-2222-4344-8111-111111111111\/[a-f0-9-]{36}\.(webp|jpg)$/);
    assert.ok(item.image.endsWith(upload.path));
    assert.deepEqual(await page.evaluate(()=>db.stock.map(x=>x.qty)),[4,5,2,3]);
    // O editor lê o formato anterior sem o transformar numa substituição.
    await page.evaluate(()=>{delete window.remote.options[0].replaces_box});
    await btn('Recarregar').click();
    await root.getByText('Opções carregadas.').waitFor();
    assert.equal(await field(first,'replaces_box').inputValue(),'false');
    assert.equal(await field(options.last(),'replaces_box').inputValue(),'true');
    assert.equal((await state()).dirty,false);
    // Não interpretar a string "false" como uma ordem para substituir a embalagem.
    await page.evaluate(()=>{window.remote.options[0].replaces_box='false'});
    await btn('Recarregar').click();
    await root.getByText('A configuração recebida não é válida.',{exact:false}).waitFor();
    await page.evaluate(()=>{delete window.remote.options[0].replaces_box});
    await btn('Recarregar').click();
    await root.getByText('Opções carregadas.').waitFor();
    await options.last().locator('summary').click();
    await field(options.last(),'replaces_box').selectOption('false');
    const stockBefore = await page.evaluate(()=>structuredClone(db.stock));
    await page.evaluate(()=>{db.stock.shift()});
    await save.click();
    assert.match(await status.textContent(),/Confirma a ligação ao stock/);
    assert.equal((await state()).remote.revision,1);
    await page.evaluate(data=>{db.stock=data},stockBefore);
    await save.click();
    await root.getByText('Embalagens e extras guardados na Cloud.').waitFor();
    assert.equal((await state()).remote.options[1].replaces_box,false);
    assert.deepEqual(await page.evaluate(()=>db.stock),stockBefore);
    await first.locator('summary').click();
    page.once('dialog',d=>d.accept());
    await first.getByRole('button',{name:'Remover opção'}).click();
    assert.equal(await options.count(),1);
    page.once('dialog',d=>d.dismiss());
    await btn('Recarregar').click();
    assert.equal(await options.count(),1);
    // O extra já guardado continua livre. Uma caixa e um tamanho novo fazem parte da mesma revisão.
    await page.evaluate(()=>{
      db.products=[{code:'ENS-1',name:'Rena grande'},{code:'ENS-2',name:'Vela pinheiro'}];
      db.stock.push({name:'Saco kraft M',unit:'un',qty:5});
    });
    const oneBox=root.locator('.ce-profiles details').first(),sack=options.last();
    const fill=async (row,values)=>{for(const [k,v] of Object.entries(values))await field(row,k).fill(v)};
    await btn('+ Adicionar caixa').click();
    await fill(oneBox,{name:'Caixa de 10 cm',w:'10',d:'10',h:'10',g:'280'});
    await oneBox.getByPlaceholder('Pesquisar referência ou produto').fill('ENS-1');
    await oneBox.getByRole('checkbox',{name:/Rena grande/}).check();
    assert.equal(await oneBox.getByRole('checkbox').count(),1);
    await oneBox.locator('summary').click();
    await btn('+ Adicionar saco').click();
    await fill(sack,{name:'Saco kraft médio',price:'0,50',cost:'0,25',style:'Kraft natural',size:'M',w:'22',d:'12,5',h:'27',g:'250'});
    await save.click();
    assert.match(await status.textContent(),/Liga este saco/);
    await field(sack,'stock_ref').selectOption({value:'Saco A'});
    await save.click();
    assert.match(await status.textContent(),/exclusivo/);
    await field(sack,'stock_ref').selectOption({value:'Saco kraft M'});
    const allowed=sack.getByRole('checkbox',{name:/Caixa de 10/});
    assert.equal(await allowed.isDisabled(),true);
    await field(sack,'g').fill('500');
    await allowed.check();
    await field(sack,'d').fill('9');
    await save.click();
    assert.match(await status.textContent(),/Excede as medidas/);
    await field(sack,'d').fill('12,5');
    assert.equal((await state()).remote.revision,2);
    for (const width of [320,390,800,1280]){
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    await save.click();
    await root.getByText('Embalagens e extras guardados na Cloud.').waitFor();
    const bags=(await state()).remote;
    assert.equal(bags.options[1].active,false);
    assert.equal(bags.revision,3); assert.ok(!('bag' in bags.options[0]));
    const boxId=bags.bag_boxes[0].id;
    assert.deepEqual(bags.bag_boxes,[{id:boxId,name:'Caixa de 10 cm',refs:['ENS-1'],w:100,d:100,h:100,g:280}]);
    assert.deepEqual(bags.options[1].bag,{style:'Kraft natural',size:'M',boxes:[boxId],w:220,d:125,h:270,g:500});
    await btn('Recarregar').click();
    await root.getByText('Opções carregadas.').waitFor();
    await sack.locator('summary').click();
    assert.equal(await allowed.isChecked(),true);
    assert.equal(await field(sack,'d').inputValue(),'12,5');
    assert.equal((await state()).dirty,false);
    await oneBox.locator('summary').click();
    await field(oneBox,'g').fill('600');
    assert.match(await field(sack,'boxes').innerText(),/Excede as medidas/);
    await field(oneBox,'g').fill('280');
    assert.doesNotMatch(await field(sack,'boxes').innerText(),/Excede as medidas/);
    await btn('+ Adicionar caixa').click();
    const nextBox=root.locator('.ce-profiles details').last();
    assert.equal(await nextBox.getByRole('checkbox',{name:/Rena grande/}).isDisabled(),true);
    await oneBox.getByRole('checkbox',{name:/Rena grande/}).uncheck();
    assert.equal(await nextBox.getByRole('checkbox',{name:/Rena grande/}).isDisabled(),false);
    page.once('dialog',d=>d.accept());
    await btn('Recarregar').click();
    await root.getByText('Opções carregadas.').waitFor();
    await sack.locator('summary').click();
    await field(sack,'size').fill('Médio');
    await page.evaluate(()=>{window.delay=true});
    await save.click();
    await page.waitForFunction(()=>!!window.resumeSave);
    assert.ok(await save.isDisabled());
    await page.evaluate(()=>{
      window.cloudUser={id:'outra-conta'};
      document.getElementById('lockScreen').hidden=false;
      window.resumeSave();
    });
    await page.waitForFunction(()=>!window.catalogExtrasEditorV1.saving());
    assert.equal(await root.locator('details').count(),0);
    assert.ok(await btn('Gerir opções').isVisible());
    assert.deepEqual(errors,[]);
    console.log('OK · Configuração, fotos, ordenação, caixas por referência, dimensões, carga, sacos automáticos, stock, embalagem adicional ou de substituição, formato anterior, validação, conflito, rascunho e troca de conta.');
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
